"""Thin API object exposed to the page (pywebview js_api, or the dev HTTP shim)."""


class Api:
    def __init__(self, session, chat=None):
        self._s = session
        self._chat = chat

    def ask_claude(self, question, current_id, sources, selection=None):
        for cid, text in (sources or {}).items():
            self._s.set_source(cid, text)   # Claude must see what is on screen
        self._chat.ask(question, self._s.get_state()["cells"], current_id, selection)

    def agent_model(self):
        return self._chat.model

    def set_agent_model(self, name):
        return self._chat.set_model(name)

    def claude_width(self):
        return self._chat.width

    def set_claude_width(self, pixels):
        self._chat.set_width(pixels)

    def claude_login(self):
        self._chat.login()

    def stop_claude(self):
        self._chat.stop()

    def clear_claude(self):
        self._chat.clear()

    def open_data_folder(self):
        import subprocess
        subprocess.Popen(["open", str(self._s.data_dir)])

    def get_state(self):
        return self._s.get_state()

    def set_source(self, cid, text):
        self._s.set_source(cid, text)

    def insert_cell(self, cid, index):
        self._s.insert_cell(cid, index)

    def delete_cell(self, cid):
        return self._s.delete_cell(cid)

    def restore_cell(self, cid, index, drop_id=None):
        return self._s.restore_cell(cid, index, drop_id)

    def run(self, cid):
        self._s.run(cid)

    def run_all(self):
        self._s.run_all()

    def stop(self):
        self._s.stop()

    def restart(self):
        self._s.restart()

    def save(self, sources):
        """Explicit save: take every cell's current text from the page, write everything to disk now."""
        for cid, text in (sources or {}).items():
            self._s.set_source(cid, text)
        self._s.flush_save()
        import time
        return time.strftime("%H:%M:%S")
