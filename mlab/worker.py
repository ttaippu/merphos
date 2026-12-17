"""Merphos worker process: runs notebook cells in one persistent namespace.

Protocol: one JSON object per line.
  parent -> worker   {"op": "run", "id": str, "code": str}   |   {"op": "exit"}
  worker -> parent   {"ev": "ready"}
                     {"ev": "stream", "id": str, "text": str}
                     {"ev": "done", "id": str, "value": str|None, "error": str|None,
                      "images": [base64 png], "warnings": [str]}

Run as a script (never imported by the UI process) so a crash in torch or
numpy can only ever take down this process, not the window.
"""
import ast
import base64
import io
import json
import keyword
import os
import re
import queue
import signal
import sys
import threading
import time
import warnings

os.environ.setdefault("MPLBACKEND", "Agg")
os.environ.setdefault("HF_HUB_VERBOSITY", "error")        # no "set a HF_TOKEN" notice under cells
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

NS = {"__name__": "__main__", "__doc__": None}
FIG_DPI = 200
MAX_WARNINGS = 5


class Channel:
    """Thread-safe JSON-lines writer to the parent."""

    def __init__(self, fh):
        self._fh = fh
        self._lock = threading.Lock()

    def send(self, obj):
        line = json.dumps(obj, ensure_ascii=False)
        with self._lock:
            try:
                self._fh.write(line + "\n")
                self._fh.flush()
            except (BrokenPipeError, ValueError):
                os._exit(0)  # parent is gone


class StreamWriter(io.TextIOBase):
    """Replacement for sys.stdout / sys.stderr: coalesces writes, flushes ~25x/s."""

    def __init__(self, chan):
        self._chan = chan
        self._buf = []
        self._lock = threading.Lock()
        self.cell_id = None
        threading.Thread(target=self._pump, daemon=True).start()

    def writable(self):
        return True

    def isatty(self):
        return False

    @property
    def encoding(self):
        return "utf-8"

    def write(self, s):
        if not isinstance(s, str):
            s = str(s)
        if s:
            with self._lock:
                self._buf.append(s)
        return len(s)

    def flush(self):
        with self._lock:
            text, self._buf = "".join(self._buf), []
            cell_id = self.cell_id
        if text and cell_id is not None:
            self._chan.send({"ev": "stream", "id": cell_id, "text": text})

    def _pump(self):
        while True:
            time.sleep(0.04)
            self.flush()


class Runner:
    def __init__(self, chan):
        self.chan = chan
        self.out = StreamWriter(chan)
        self.running = False
        self.images = []
        self.warns = []
        self.data_dir = os.getcwd()   # the worker starts inside the Merphos Data folder
        self.seen = {}                # csv path -> (mtime, size) already loaded
        self.dataset_names = set()    # variables Merphos created from csv files

    # ---- setup -------------------------------------------------------
    def preload(self, path):
        """Execute the preload file statement by statement; a bad line never blocks the rest."""
        try:
            with open(path, encoding="utf-8") as fh:
                source = fh.read()
        except OSError as e:  # unreadable config: start empty
            sys.__stderr__.write(f"preload unreadable: {e}\n")
            return
        try:
            nodes = ast.parse(source).body
        except SyntaxError:  # one broken line must not cost the others
            nodes = []
            for n, line in enumerate(source.splitlines(), 1):
                try:
                    for node in ast.parse(line).body:
                        ast.increment_lineno(node, n - 1)
                        nodes.append(node)
                except SyntaxError:
                    sys.__stderr__.write(f"preload line {n} skipped: invalid syntax\n")
        for node in nodes:
            try:
                exec(compile(ast.Module([node], []), path, "exec"), NS)
            except BaseException as e:  # noqa: BLE001
                sys.__stderr__.write(f"preload line {node.lineno} failed: {type(e).__name__}: {e}\n")
        self._setup_matplotlib()
        self._setup_pandas()
        self.sync_datasets()

    def _setup_pandas(self):
        """'?' marks a missing value in many course datasets (Auto.csv); read it as NaN so numeric
        columns stay numeric. Pass na_values yourself and that choice wins."""
        pd = NS.get("pd")
        if pd is None:
            return
        # pandas assumes an 80-character terminal and hides columns behind "..."; the window can scroll.
        if pd.get_option("display.width") == 80 and pd.get_option("display.max_columns") in (0, 20):
            pd.set_option("display.width", 250, "display.max_columns", 20)
        import functools
        original = pd.read_csv

        @functools.wraps(original)
        def read_csv(*args, **kwargs):
            if "na_values" not in kwargs and "keep_default_na" not in kwargs:
                kwargs["na_values"] = ["?"]
            return original(*args, **kwargs)
        pd.read_csv = read_csv

    def _setup_matplotlib(self):
        plt = sys.modules.get("matplotlib.pyplot")
        if plt is None:
            return
        import matplotlib as mpl

        bg, fg, grid = "#1e1e1e", "#d4d4d4", "#3c3c3c"
        mpl.rcParams.update({
            "figure.facecolor": bg, "axes.facecolor": bg, "savefig.facecolor": bg,
            "axes.edgecolor": "#6e6e6e", "axes.labelcolor": fg, "text.color": fg,
            "xtick.color": fg, "ytick.color": fg, "grid.color": grid,
            "axes.grid": True, "axes.axisbelow": True,
            "legend.facecolor": "#252526", "legend.edgecolor": grid,
            "figure.figsize": (6.4, 4.0),
            "axes.prop_cycle": mpl.cycler(color=[
                "#4fc1ff", "#ce9178", "#b5cea8", "#dcdcaa", "#c586c0", "#4ec9b0", "#f48771", "#9cdcfe"]),
        })
        plt.show = lambda *a, **k: self._grab_figures()
        # Figure.show on Agg would only warn; make it silent too.
        mpl.figure.Figure.show = lambda self_, *a, **k: None

    # ---- datasets ----------------------------------------------------
    MAX_AUTO_BYTES = 200_000_000

    def sync_datasets(self):
        """Every .csv in the data folder becomes a DataFrame named after the file (Auto.csv -> Auto).
        New or changed files are picked up before each cell; your own variables are never overwritten."""
        pd = NS.get("pd")
        if pd is None:
            return
        try:
            entries = [e for e in os.scandir(self.data_dir) if e.name.lower().endswith(".csv") and not e.name.startswith(".")]
        except OSError:
            return
        for e in entries:
            try:
                st = e.stat()
            except OSError:
                continue
            sig = (st.st_mtime_ns, st.st_size)
            if self.seen.get(e.path) == sig:
                continue
            self.seen[e.path] = sig
            name = re.sub(r"\W+", "_", e.name[:-4]).strip("_") or "data"
            if name[0].isdigit() or keyword.iskeyword(name):
                name = "_" + name
            if name in NS and name not in self.dataset_names:
                continue  # a name you or a library already uses
            if st.st_size > self.MAX_AUTO_BYTES:
                continue  # too big to load behind your back; use pd.read_csv yourself
            try:
                NS[name] = pd.read_csv(e.path, na_values=["?"])
                self.dataset_names.add(name)
            except Exception as ex:  # noqa: BLE001
                self.warns.append(f"{e.name} could not be read: {type(ex).__name__}")

    # ---- figures / warnings -----------------------------------------
    def _grab_figures(self):
        plt = sys.modules.get("matplotlib.pyplot")
        if plt is None:
            return
        for num in plt.get_fignums():
            fig = plt.figure(num)
            self._declutter(fig)
            buf = io.BytesIO()
            try:
                fig.savefig(buf, format="png", dpi=FIG_DPI, bbox_inches="tight")
            except Exception as e:  # noqa: BLE001
                self.warns.append(f"plot failed: {type(e).__name__}: {e}")
                continue
            self.images.append(base64.b64encode(buf.getvalue()).decode("ascii"))
        plt.close("all")

    @staticmethod
    def _declutter(fig):
        """A text column on an axis makes one tick (and one grid line) per distinct value.
        With many values that is unreadable, so thin it to about ten ticks."""
        try:
            from matplotlib.ticker import MaxNLocator
            for ax in fig.axes:
                for axis in (ax.xaxis, ax.yaxis):
                    if type(axis.get_converter()).__name__ == "StrCategoryConverter" \
                            and len(axis.get_majorticklocs()) > 20:
                        axis.set_major_locator(MaxNLocator(nbins=10, integer=True))
        except Exception:  # never let cosmetics break a plot
            pass

    def _show_warning(self, message, category, filename, lineno, file=None, line=None):
        text = f"{category.__name__}: {' '.join(str(message).split())}"
        if text not in self.warns and len(self.warns) < MAX_WARNINGS:
            self.warns.append(text[:300])

    # ---- running a cell ---------------------------------------------
    def run(self, cell_id, code):
        filename = f"<cell:{cell_id}>"
        self.images, self.warns = [], []
        self.out.cell_id = cell_id
        value_text, error = None, None
        self.sync_datasets()
        old = (sys.stdout, sys.stderr, sys.stdin, warnings.showwarning)
        sys.stdout = sys.stderr = self.out
        sys.stdin = io.StringIO("")
        warnings.showwarning = self._show_warning
        warnings.simplefilter("always")
        self.running = True
        try:
            value = self._exec(code, filename)
            if value is not None and not self._suppress(value):
                value_text = repr(value)
        except BaseException as e:  # noqa: BLE001  (KeyboardInterrupt, SystemExit included)
            error = self._format_error(e, filename)
        finally:
            self.running = False
            try:
                self._grab_figures()
            except BaseException:  # a late interrupt must not lose the result
                pass
            sys.stdout, sys.stderr, sys.stdin, warnings.showwarning = old
        self.out.flush()
        self.out.cell_id = None
        self.chan.send({"ev": "done", "id": cell_id, "value": value_text, "error": error,
                        "images": self.images, "warnings": self.warns})

    def _exec(self, code, filename):
        tree = ast.parse(code, filename)
        last = None
        if tree.body and isinstance(tree.body[-1], ast.Expr):
            last = ast.Expression(tree.body.pop().value)
        exec(compile(tree, filename, "exec"), NS)
        if last is not None:
            return eval(compile(last, filename, "eval"), NS)
        return None

    def _suppress(self, value):
        """Hide matplotlib return values (Line2D lists, Axes...): the plot itself is the output."""
        def is_mpl(v):
            return type(v).__module__.split(".")[0] in ("matplotlib", "seaborn")
        if is_mpl(value):
            return True
        if isinstance(value, (list, tuple)):
            return any(is_mpl(v) for v in value)
        return False

    @staticmethod
    def _format_error(e, filename):
        if isinstance(e, KeyboardInterrupt):
            name, msg = "Interrupted", ""
        elif isinstance(e, SystemExit):
            name, msg = "SystemExit", str(e.code if e.code is not None else "")
        else:
            name, msg = type(e).__name__, str(e)
        line = None
        if isinstance(e, SyntaxError) and e.filename == filename:
            line = e.lineno
            msg = e.msg
        tb = e.__traceback__
        while tb is not None and not isinstance(e, SyntaxError):
            if tb.tb_frame.f_code.co_filename == filename:
                line = tb.tb_lineno  # keeps the deepest frame inside this cell
            tb = tb.tb_next
        msg = " ".join(msg.split())
        if len(msg) > 300:
            msg = msg[:297] + "..."
        text = f"{name}: {msg}" if msg else name
        return f"{text} (line {line})" if line else text


def main():
    proto = os.fdopen(os.dup(1), "w", encoding="utf-8")
    cmd_in = os.fdopen(os.dup(0), "r", encoding="utf-8")
    devnull = os.open(os.devnull, os.O_RDWR)
    os.dup2(devnull, 0)  # child processes must not read our command pipe
    os.dup2(2, 1)        # stray C-level prints go to the log, not the protocol
    chan = Channel(proto)
    runner = Runner(chan)

    def on_sigint(signum, frame):
        if runner.running:
            raise KeyboardInterrupt
    signal.signal(signal.SIGINT, on_sigint)

    jobs = queue.Queue()

    def reader():
        for line in cmd_in:
            try:
                jobs.put(json.loads(line))
            except ValueError:
                continue
        os._exit(0)  # parent closed the pipe (app quit or was killed): never linger as an orphan
    threading.Thread(target=reader, daemon=True).start()

    if len(sys.argv) > 1:
        runner.preload(sys.argv[1])
    chan.send({"ev": "ready"})

    while True:
        job = jobs.get()
        if job.get("op") == "exit":
            break
        if job.get("op") == "run":
            try:
                runner.run(job["id"], job["code"])
            except KeyboardInterrupt:  # Stop landed in the gap between cell end and cleanup
                chan.send({"ev": "done", "id": job["id"], "value": None, "error": "Interrupted",
                           "images": [], "warnings": []})


if __name__ == "__main__":
    main()
