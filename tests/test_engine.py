import json
import os
import signal
import sys
import time

from conftest import Harness


def test_preload_bad_lines_are_skipped(nb):
    out = nb.run("a", "np.arange(3).sum()")
    assert out["error"] is None and out["text"] == "np.int64(3)"


def test_shared_state_between_cells(nb):
    nb.run("a", "x = 41")
    out = nb.run("b", "x + 1")
    assert out["text"] == "42"


def test_print_and_last_expression(nb):
    out = nb.run("a", "print('hello')\nprint('world')\n1 + 1")
    assert out["text"] == "hello\nworld\n2"
    assert nb.run("b", "None")["text"] == ""
    assert nb.run("c", "y = 5")["text"] == ""


def test_error_is_one_line_with_cell_line_number(nb):
    out = nb.run("a", "x = 1\ny = 2\nraise ValueError('bad   value\\nsecond line')\nz = 3")
    assert out["error"] == "ValueError: bad value second line (line 3)"
    assert "Traceback" not in json.dumps(out)


def test_error_inside_function_reports_the_call_line(nb):
    nb.run("a", "def f(x):\n    return 1 / x")
    out = nb.run("b", "a = 1\nb = f(0)")
    assert out["error"] == "ZeroDivisionError: division by zero (line 2)"


def test_error_inside_library_reports_cell_line(nb):
    out = nb.run("a", "import numpy as np\n\nnp.ones((2, 3)) @ np.ones((2, 3))")
    assert out["error"].startswith("ValueError:") and out["error"].endswith("(line 3)")
    assert "\n" not in out["error"]


def test_syntax_error_line(nb):
    out = nb.run("a", "x = 1\nif x ==\n    pass")
    assert out["error"].startswith("SyntaxError:") and "(line 2)" in out["error"]


def test_name_error_and_input_do_not_hang(nb):
    assert nb.run("a", "undefined_thing")["error"] == "NameError: name 'undefined_thing' is not defined (line 1)"
    assert nb.run("b", "input('x')")["error"].startswith("EOFError")


def test_error_stops_queue_and_keeps_output_before_it(nb):
    nb.cell("a", "print('before')\n1/0")
    nb.cell("b", "print('never')")
    nb.session.run("a"); nb.session.run("b")
    nb.wait(lambda: any(e["t"] == "done" and e["id"] == "a" for e in nb.events))
    time.sleep(0.5)
    assert nb.session._cell("a")["out"]["text"] == "before"
    assert nb.session._cell("b")["out"] is None


def test_plot_captured_without_show(nb):
    out = nb.run("a", "plt.plot([1, 2, 3])\nplt.title('t')")
    assert len(out["images"]) == 1 and out["text"] == ""  # Line2D list is suppressed
    png = nb.session.store.get_image_b64(out["images"][0])
    assert png and png.startswith("iVBOR")
    assert nb.run("b", "1")["images"] == []  # figures do not leak into the next cell


def test_show_and_two_figures(nb):
    out = nb.run("a", "plt.plot([1]); plt.show()\nplt.figure(); plt.plot([2])\nplt.figure(); plt.plot([3])")
    assert len(out["images"]) == 3


def test_warning_is_one_deduped_line(nb):
    out = nb.run("a", "import warnings\nfor _ in range(5): warnings.warn('careful', UserWarning)\n7")
    assert out["warnings"] == ["UserWarning: careful"] and out["text"] == "7"


def test_carriage_return_progress_bar(nb):
    out = nb.run("a", "import sys\nfor i in range(4): sys.stdout.write(f'\\r{i*25}%'); sys.stdout.flush()\nprint()\nprint('done')")
    assert out["text"] == "75%\ndone"


def test_streaming_output_arrives_before_cell_finishes(nb):
    nb.cell("a", "import time\nprint('start', flush=True)\ntime.sleep(2)\nprint('end')")
    nb.session.run("a")
    nb.wait(lambda: any(e["t"] == "out" and "start" in e["text"] for e in nb.events), 10)
    assert nb.session.running == "a"
    nb.wait(lambda: nb.session.running is None, 20)


def test_stop_interrupts_long_cell_and_keeps_variables(nb):
    nb.run("a", "kept = 123")
    nb.cell("b", "import time\nfor i in range(10_000):\n    time.sleep(0.05)")
    nb.session.run("b")
    nb.wait(lambda: nb.session.running == "b")
    time.sleep(0.5)
    t = time.time()
    nb.session.stop()
    nb.wait(lambda: nb.session.running is None, 10)
    assert time.time() - t < 3
    assert nb.session._cell("b")["out"]["error"] == "Interrupted (line 3)"
    assert nb.run("c", "kept")["text"] == "123"


def test_stop_twice_restarts_stuck_engine(nb):
    nb.run("a", "kept = 1")
    # swallows KeyboardInterrupt, like C code that never checks for signals
    nb.cell("b", "import time\nwhile True:\n    try:\n        time.sleep(0.05)\n    except KeyboardInterrupt:\n        pass")
    nb.session.run("b")
    nb.wait(lambda: nb.session.running == "b")
    time.sleep(0.5)
    nb.session.stop()
    time.sleep(0.5)
    assert nb.session.running == "b"
    nb.session.stop()
    nb.wait(lambda: nb.session._status == "ready" and nb.session.running is None, 60)
    assert nb.run("c", "'kept' in globals()")["text"] == "False"


def test_restart_clears_variables_and_marks_outputs_stale(nb):
    nb.run("a", "v = 9\nprint(v)")
    by_id = lambda: {c["id"]: c for c in nb.session.get_state()["cells"]}
    assert by_id()["a"]["stale"] is False
    nb.session.restart()
    nb.wait(lambda: nb.session._status == "ready", 60)
    st = by_id()["a"]
    assert st["stale"] is True and st["out"]["text"] == "9"
    assert nb.run("b", "v")["error"].startswith("NameError")


def test_crash_is_reported_and_engine_recovers(nb):
    nb.run("a", "z = 1")
    nb.cell("b", "import os\nos._exit(1)")
    nb.session.run("b")
    nb.wait(lambda: nb.session._cell("b")["out"] is not None, 20)
    assert "Engine stopped unexpectedly" in nb.session._cell("b")["out"]["error"]
    nb.wait(lambda: nb.session._status == "ready", 60)
    assert nb.run("c", "1 + 1")["text"] == "2"


def test_queue_runs_in_order(nb):
    nb.cell("a", "order = ['a']"); nb.cell("b", "order.append('b')"); nb.cell("c", "order")
    nb.session.run_all()
    nb.wait(lambda: nb.session._cell("c")["out"] is not None)
    assert nb.session._cell("c")["out"]["text"] == "['a', 'b']"


# ---- persistence ------------------------------------------------------
def test_persistence_restores_cells_and_dimmed_outputs(nb):
    nb.run("a", "print('hi')\nplt.plot([1,2])")
    nb.session.flush_save()
    h2 = Harness(nb.home, nb.preload)
    try:
        c = h2.session.get_state()["cells"]
        assert [x["id"] for x in c] == ["c1", "a"]
        a = [x for x in c if x["id"] == "a"][0]
        assert a["source"].startswith("print('hi')") and a["out"]["text"] == "hi"
        assert a["stale"] is True and a["out"]["images"][0].startswith("data:image/png;base64,")
        assert h2.run("a")["error"] is None
        assert h2.session.get_state()["cells"][-1]["stale"] is False  # re-running makes it live again
    finally:
        h2.close()


def test_autosave_without_explicit_flush(nb):
    nb.cell("a", "typed but never run")
    time.sleep(0.8)
    saved = json.loads((nb.home / "notebook.json").read_text())
    assert saved["cells"][-1]["source"] == "typed but never run"


def test_force_killed_app_keeps_cells(tmp_path, preload_file):
    """Kill the whole app process (SIGKILL) after typing; cells must survive."""
    import subprocess
    home = tmp_path / "home"
    code = (
        "import sys, time; sys.path.insert(0, %r)\n"
        "from mlab.session import Session\n"
        "s = Session(%r, sys.executable, lambda e: None, %r)\n"
        "s.insert_cell('k', 1, 'important work')\n"
        "time.sleep(0.8)\n"
        "s.set_source('k', 'important work, edited')\n"
        "time.sleep(0.8)\n"
        "print('typed', flush=True); time.sleep(60)\n"
    ) % (str(__import__('pathlib').Path(__file__).resolve().parent.parent), str(home), str(preload_file))
    p = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, text=True)
    assert p.stdout.readline().strip() == "typed"
    p.send_signal(signal.SIGKILL)
    p.wait()
    from mlab.store import Store
    cells = Store(home).load()
    assert cells[-1]["source"] == "important work, edited"


def test_corrupt_notebook_falls_back_to_backup(tmp_path):
    from mlab.store import Store
    s = Store(tmp_path)
    s.save([{"id": "a", "source": "one", "out": None}])
    s.backups.joinpath("notebook-20260101-000000.json").write_text(s.path.read_text())
    s.path.write_text('{"cells": [{"id": "a", "sour')  # half-written
    assert Store(tmp_path).load()[0]["source"] == "one"


def test_delete_and_restore_cell_keeps_output(nb):
    nb.run("a", "q = 1\nprint('keep me')")
    info = nb.session.delete_cell("a")
    assert nb.session._cell("a") is None and info["replacement"] is None
    pub = nb.session.restore_cell("a", info["index"])
    assert pub["out"]["text"] == "keep me" and pub["stale"] is False


def test_restore_after_deleting_the_only_cell(nb):
    only = nb.session.cells[0]["id"]
    nb.cell("x", "work")
    nb.session.delete_cell(only)
    info = nb.session.delete_cell("x")
    assert info["replacement"] is not None
    nb.session.restore_cell("x", info["index"], info["replacement"]["id"])
    assert [c["id"] for c in nb.session.cells] == ["x"]


def test_deleting_last_cell_leaves_an_empty_one(nb):
    for c in list(nb.session.cells):
        nb.session.delete_cell(c["id"])
    assert len(nb.session.cells) == 1 and nb.session.cells[0]["source"] == ""


def test_explicit_save_writes_everything_now(nb):
    from mlab.api import Api
    nb.cell("a", "old text")
    api = Api(nb.session)
    stamp = api.save({"a": "newest text, typed a moment ago"})
    saved = json.loads((nb.home / "notebook.json").read_text())
    assert [c["source"] for c in saved["cells"] if c["id"] == "a"] == ["newest text, typed a moment ago"]
    assert len(stamp) == 8


def test_second_copy_cannot_open_same_data(tmp_path):
    import subprocess
    code = ("import sys, time; sys.path.insert(0, %r)\n"
            "import os; os.environ['MLAB_HOME'] = %r\n"
            "from mlab import app, paths; paths.ensure_home()\n"
            "print(app.single_instance(), flush=True); time.sleep(5)\n") % (
        str(__import__("pathlib").Path(__file__).resolve().parent.parent), str(tmp_path / "h"))
    first = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, text=True)
    assert first.stdout.readline().strip() == "True"
    second = subprocess.run([sys.executable, "-c", code.replace("time.sleep(5)", "")], capture_output=True, text=True)
    first.kill()
    assert second.stdout.strip() == "False"


def test_cells_run_inside_the_data_folder(tmp_path, preload_file):
    data = tmp_path / "Merphos Data"
    data.mkdir()
    (data / "Tiny.csv").write_text("a,b\n1,2\n3,4\n")
    h = Harness(tmp_path / "home", preload_file, data_dir=data)
    try:
        out = h.run("a", "np.loadtxt('Tiny.csv', delimiter=',', skiprows=1).sum()")
        assert out["error"] is None and out["text"] == "np.float64(10.0)"
        assert h.run("b", "import os; os.path.basename(os.getcwd())")["text"] == "'Merphos Data'"
    finally:
        h.close()


def test_csv_files_become_variables_automatically(tmp_path, preload_file):
    import pandas  # noqa: F401  (preload gives the worker `pd`)
    preload_file.write_text("import numpy as np\nimport pandas as pd\nimport matplotlib.pyplot as plt\n")
    data = tmp_path / "Merphos Data"
    data.mkdir()
    (data / "Auto.csv").write_text("mpg,horsepower\n18,130\n15,?\n")
    (data / "Boston Housing.csv").write_text("a,b\n1,2\n")
    (data / "x.csv").write_text("a\n1\n")                 # 'x' will be the user's own variable
    h = Harness(tmp_path / "home", preload_file, data_dir=data)
    try:
        assert h.run("a", "Auto.shape")["text"] == "(2, 2)"
        assert h.run("b", "Auto.horsepower.isna().sum()")["text"] == "np.int64(1)"   # '?' is a missing value
        assert h.run("c", "Boston_Housing.shape")["text"] == "(1, 2)"
        h.run("d", "Auto = Auto.dropna()")                 # your edit survives later cells
        assert h.run("e", "len(Auto)")["text"] == "1"
        # a file dropped in while the app is open appears before the next cell runs
        (data / "Wage.csv").write_text("wage\n10\n20\n30\n")
        assert h.run("f", "Wage.wage.sum()")["text"] == "np.int64(60)"
        (data / "broken.csv").write_bytes(b"\x00\x01\x02")
        out = h.run("g", "1")
        assert out["error"] is None
    finally:
        h.close()
