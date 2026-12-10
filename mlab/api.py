"""Thin API object exposed to the page (pywebview js_api, or the dev HTTP shim)."""


class Api:
    def __init__(self, session):
        self._s = session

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
