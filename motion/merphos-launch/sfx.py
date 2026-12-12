import json
import os
import sys

sys.path.append(os.path.expanduser("~/.claude/skills/motion-video/scripts"))
import sfx_lib as L


def place_cue(c):
    k, t = c["kind"], c["t"]
    if k == "pop":
        L.pop(t, pan=-0.25 + 0.05 * c["i"], gain=0.03, f=760 + 45 * c["i"])
        L.crisp(t, 0.0, 0.012, 3400)
    elif k == "data":      # the rest of the dots, a light rain that thickens
        half = c["span"] / 2
        L.data(t, half, 18, 0.006, 1)
        L.data(t + half, half * 0.95, 60, 0.008, 2)
    elif k == "tick":
        L.crisp(t, 0.1, 0.014, 3000)
    elif k == "land":
        L.body(t, 0.035, 130, 50)
        L.shutter(t, 0.012)
    elif k == "step":
        L.crisp(t, -0.2 + 0.05 * c["i"], 0.013, 2600 + 160 * c["i"])
    elif k == "gather":
        L.data(t, 0.55, 26, 0.008, 5)
    elif k == "signal":    # a signal crossing four layers
        for j in range(5):
            L.crisp(t + j * 0.115, -0.5 + 0.25 * j, 0.012, 2800 + 260 * j)
    elif k == "drop":      # the song does the hit; only a bright edge on top
        L.crack(t, 0.03)
        L.data(t + 0.02, 0.6, 50, 0.008, 7)
    elif k == "roll":
        L.crisp(t, 0.15 * (1 if c["i"] % 2 else -1), 0.016, 3300 + 90 * c["i"])
    elif k == "key":
        L.keyclick(t, 0.026, c.get("pan", 0.0))
    elif k in ("cut", "click", "snap"):
        L.shutter(t, 0.013)
    elif k == "air":
        L.air(t - 0.25, 0.6, 0.02)


def main():
    if len(sys.argv) < 3:
        sys.exit("usage: sfx.py events.json out.wav   (events.json comes from: render.py <project> events events.json)")
    g = json.load(open(sys.argv[1]))
    tl = g["timeline"]
    L.init(tl["end"])
    for c in tl["cues"]:
        place_cue(c)
    L.write_stem(sys.argv[2], rms_db=-30, peak_db=-6)


if __name__ == "__main__":
    main()
