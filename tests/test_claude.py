import json
import os
import stat
import sys
import threading
import time

from conftest import Harness  # noqa: F401  (puts the project on sys.path)
from mlab.claude_chat import ClaudeChat, build_context

CELLS = [
    {"id": "a", "source": "x = 1", "out": {"text": "hello", "images": [], "warnings": [], "error": None}, "stale": False},
    {"id": "b", "source": "x['y']", "out": {"text": "", "images": ["data:image/png;base64,SECRETPNG"],
                                            "warnings": [], "error": "TypeError: nope (line 1)"}, "stale": False},
]


def fake_claude(tmp_path, body):
    """A stand-in `claude` that records how it was called."""
    p = tmp_path / "claude"
    p.write_text(f"#!{sys.executable}\nimport json, os, sys, time\nprompt = sys.stdin.read()\n"
                 f"json.dump({{'argv': sys.argv[1:], 'prompt': prompt, 'env': sorted(os.environ)}}, "
                 f"open({str(tmp_path / 'call.json')!r}, 'w'))\n" + body)
    p.chmod(p.stat().st_mode | stat.S_IEXEC)
    return str(p)


OK = """for part in ('Use ', 'x.y'):
    print(json.dumps({'type': 'stream_event', 'event': {'delta': {'type': 'text_delta', 'text': part}}}), flush=True)
print(json.dumps({'type': 'result', 'is_error': False, 'result': 'Use x.y'}))
"""


def chat_for(tmp_path, body):
    events, finished = [], threading.Event()

    def emit(ev):
        events.append(ev)
        if ev["kind"] != "delta":
            finished.set()
    return ClaudeChat(tmp_path / "home", emit, fake_claude(tmp_path, body)), events, finished


def test_context_marks_current_cell_and_never_sends_plots():
    text = build_context(CELLS, "b")
    assert "Cell 2 (the one the user is in)" in text and "TypeError: nope (line 1)" in text
    assert "SECRETPNG" not in text and "1 plot(s)" in text


def test_context_stays_in_budget_and_keeps_current_cell():
    cells = [{"id": str(i), "source": "y" * 5000, "out": None} for i in range(30)]
    cells[0]["source"] = "CURRENT"
    text = build_context(cells, "0")
    assert len(text) < 45_000 and "CURRENT" in text


def test_streams_reply_and_runs_locked_down(tmp_path, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "should-not-be-passed")
    chat, events, finished = chat_for(tmp_path, OK)
    chat.ask("why?", CELLS, "b")
    assert finished.wait(10)
    assert [e["kind"] for e in events] == ["delta", "delta", "done"] and events[-1]["text"] == "Use x.y"
    call = json.loads((tmp_path / "call.json").read_text())
    argv = call["argv"]
    assert argv[argv.index("--tools") + 1] == "" and "--no-session-persistence" in argv and "--safe-mode" in argv
    assert "ANTHROPIC_API_KEY" not in call["env"]
    assert call["prompt"].endswith("Question: why?")


def test_follow_up_includes_earlier_chat_and_clear_forgets_it(tmp_path):
    chat, events, finished = chat_for(tmp_path, OK)
    chat.ask("first?", CELLS, "a"); assert finished.wait(10); finished.clear()
    chat.ask("second?", CELLS, "a"); assert finished.wait(10); finished.clear()
    assert "User: first?" in json.loads((tmp_path / "call.json").read_text())["prompt"]
    chat.clear()
    chat.ask("third?", CELLS, "a"); assert finished.wait(10)
    assert "first?" not in json.loads((tmp_path / "call.json").read_text())["prompt"]


def test_failure_is_one_short_line(tmp_path):
    chat, events, finished = chat_for(tmp_path, "sys.stderr.write('boom\\n' * 200); sys.exit(1)\n")
    chat.ask("why?", CELLS, "a")
    assert finished.wait(10)
    assert events[-1]["kind"] == "error" and "\n" not in events[-1]["text"] and len(events[-1]["text"]) < 300


def test_stop_cancels_without_a_reply(tmp_path):
    chat, events, finished = chat_for(tmp_path, "time.sleep(30)\n")
    chat.ask("why?", CELLS, "a")
    time.sleep(1)
    chat.stop()
    time.sleep(1)
    assert events == []


def test_signed_out_offers_sign_in_and_login_reports_result(tmp_path):
    body = "print(json.dumps({'type': 'result', 'is_error': True, 'result': 'Not logged in · Please run /login'}))\n"
    chat, events, finished = chat_for(tmp_path, body)
    chat.ask("why?", CELLS, "a")
    assert finished.wait(10) and events[-1]["signin"] is True
    finished.clear()
    chat.login()
    assert finished.wait(10) and events[-1]["kind"] == "signin" and events[-1]["ok"] is True
    assert json.loads((tmp_path / "call.json").read_text())["argv"][:2] == ["auth", "login"]


def test_selected_text_is_sent_and_remembered(tmp_path):
    chat, events, finished = chat_for(tmp_path, OK)
    chat.ask("what is this?", CELLS, "a", "x['y']")
    assert finished.wait(10)
    prompt = json.loads((tmp_path / "call.json").read_text())["prompt"]
    assert "<selected>" in prompt and "x['y']" in prompt.split("<selected>")[1]
    finished.clear()
    chat.ask("and now?", CELLS, "a")
    assert finished.wait(10)
    prompt = json.loads((tmp_path / "call.json").read_text())["prompt"]
    assert "<selected>" not in prompt and "about this selected text" in prompt


def test_model_choice_is_used_remembered_and_checked(tmp_path):
    chat, events, finished = chat_for(tmp_path, OK)
    assert chat.model == "sonnet"
    assert chat.set_model("opus") == "opus"
    assert chat.set_model("--dangerous") == "opus"
    chat.ask("why?", CELLS, "a")
    assert finished.wait(10)
    argv = json.loads((tmp_path / "call.json").read_text())["argv"]
    assert argv[argv.index("--model") + 1] == "opus"
    assert ClaudeChat(tmp_path / "home", lambda e: None).model == "opus"


def test_panel_width_is_remembered(tmp_path):
    chat = ClaudeChat(tmp_path / "home", lambda e: None)
    assert chat.width == 0
    chat.set_width(512)
    chat.set_width("nonsense")
    assert ClaudeChat(tmp_path / "home", lambda e: None).width == 512
