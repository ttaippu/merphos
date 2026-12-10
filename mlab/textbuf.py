"""Plain-text output buffer that understands carriage returns (tqdm-style progress bars)."""

MAX_CHARS = 300_000


class TextBuffer:
    def __init__(self):
        self.lines = [""]
        self.col = 0
        self.size = 0
        self.truncated = False

    def write(self, s):
        for ch in s:
            if self.size > MAX_CHARS:
                self.truncated = True
                return
            if ch == "\n":
                self.lines.append("")
                self.col = 0
                self.size += 1
            elif ch == "\r":
                self.col = 0
            else:
                line = self.lines[-1]
                self.lines[-1] = line[:self.col] + ch + line[self.col + 1:]
                self.col += 1
                self.size += 1

    @property
    def text(self):
        t = "\n".join(self.lines)
        return t + "\n... output truncated" if self.truncated else t

    def finish(self, value=None):
        """Final text: trailing blank lines removed, then the cell's value (if any) below."""
        t = self.text.rstrip("\n")
        if value:
            t = f"{t}\n{value}" if t else value
        return t
