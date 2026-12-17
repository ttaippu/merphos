"""End-to-end with the shipped preload.py and the real libraries (the cells you will actually write)."""
import time
from pathlib import Path

import pytest

from conftest import Harness

PRELOAD = Path(__file__).resolve().parent.parent / "mlab" / "preload.py"


@pytest.fixture(scope="module")
def real(tmp_path_factory):
    h = Harness(tmp_path_factory.mktemp("real") / "home", PRELOAD)
    yield h
    h.close()


def test_all_names_preloaded(real):
    names = "np pd plt sns sp sm smf sklearn torch nn F ISLP ModelSpec summarize poly sklearn_sm load_data".split()
    out = real.run("n", "[n for n in %r if n not in globals()]" % names)
    assert out["text"] == "[]", out


def test_islp_regression(real):
    out = real.run("r", "Auto = load_data('Auto')\nX = sm.add_constant(Auto[['horsepower']])\nsummarize(sm.OLS(Auto['mpg'], X).fit())")
    assert out["error"] is None and "horsepower" in out["text"]
    out = real.run("f", "smf.ols('mpg ~ horsepower', Auto).fit().params.round(2).to_dict()")
    assert "-0.16" in out["text"]


def test_numpy_linear_algebra_no_recursion(real):
    out = real.run("l", "a = np.random.rand(400, 400)\nnp.linalg.inv(a @ a.T + np.eye(400)).shape")
    assert out["text"] == "(400, 400)"


def test_torch_training_step(real):
    out = real.run("t", "m = nn.Linear(3, 1)\nopt = torch.optim.SGD(m.parameters(), lr=0.1)\n"
                        "x, y = torch.randn(32, 3), torch.randn(32, 1)\n"
                        "loss = F.mse_loss(m(x), y); loss.backward(); opt.step()\nloss.item() > 0")
    assert out["error"] is None and out["text"] == "True"


def test_seaborn_plot(real):
    out = real.run("p", "sns.scatterplot(data=Auto, x='horsepower', y='mpg')")
    assert out["error"] is None and len(out["images"]) == 1 and out["text"] == ""


def test_interrupt_torch_loop(real):
    real.cell("s", "while True:\n    torch.randn(200, 200) @ torch.randn(200, 200)")
    real.session.run("s")
    real.wait(lambda: real.session.running == "s")
    time.sleep(1)
    real.session.stop()
    real.wait(lambda: real.session.running is None, 10)
    assert real.session._cell("s")["out"]["error"] == "Interrupted (line 2)"
    assert real.run("after", "Auto.shape")["text"] == "(392, 8)"  # variables survived the stop


def test_cold_start_time(tmp_path):
    t = time.time()
    h = Harness(tmp_path / "home", PRELOAD)
    try:
        print("ready after %.1fs" % (time.time() - t))
        assert time.time() - t < 25
    finally:
        h.close()


def test_text_columns_are_object_like_the_book(real):
    out = real.run("o", "pd.DataFrame({'a': ['x', 'y']})['a'].dtype")
    assert out["error"] is None and out["text"] == "dtype('O')", out


def test_plain_read_csv_treats_question_mark_as_missing(real, tmp_path):
    f = tmp_path / "q.csv"
    f.write_text("hp,cyl\n130,8\n?,4\n95,4\n")
    out = real.run("q", f"d = pd.read_csv({str(f)!r})\n(str(d.hp.dtype), int(d.hp.isna().sum()))")
    assert out["error"] is None and out["text"] == "('float64', 1)", out
    out = real.run("q2", f"pd.read_csv({str(f)!r}, na_values=['zzz']).hp.dtype == object")
    assert out["text"] == "True"      # an explicit na_values is respected
    out = real.run("q3", f"plt.scatter(d.hp, d.cyl)")
    assert out["error"] is None and len(out["images"]) == 1


def test_text_axis_with_many_values_is_thinned(real):
    out = real.run("t1", "vals = [f'v{i}' for i in range(300)]\nplt.scatter(vals, list(range(300)))\nfig = plt.gcf(); n = len(plt.gca().xaxis.get_major_ticks())\nn")
    assert out["error"] is None and len(out["images"]) == 1
    out = real.run("t2", "plt.scatter(vals, list(range(300))); ax = plt.gca(); plt.show()\nlen(ax.get_xticks())")
    assert out["error"] is None and int(out["text"]) <= 15, out


def test_plain_plot_shows_no_warning(real):
    out = real.run("w", 'pd.DataFrame({"a": [1, 2], "b": [3, 4]}).plot.scatter(x="a", y="b")')
    assert out["error"] is None and not out["warnings"]


def test_hugging_face_installed_and_works_offline(real):
    out = real.run("hf", "import datasets, accelerate, sentencepiece, torchvision, openpyxl\n"
                         "from transformers import BertConfig, BertModel, pipeline\n"
                         "m = BertModel(BertConfig(hidden_size=16, num_hidden_layers=1, num_attention_heads=2, intermediate_size=16))\n"
                         "m(torch.tensor([[1, 2, 3]])).last_hidden_state.shape")
    assert out["error"] is None and "[1, 3, 16]" in out["text"], out


def test_tables_show_every_column(real):
    out = real.run("wide", "pd.DataFrame(1.5, index=range(3), columns=[f'a_long_column_{i}' for i in range(12)])")
    assert "..." not in out["text"] and "a_long_column_11" in out["text"].splitlines()[0], out
