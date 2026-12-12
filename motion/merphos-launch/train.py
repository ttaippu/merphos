"""Trains the real models whose numbers the film draws. Writes ml.js. Run with Merphos's own libraries."""
import json, sys
import numpy as np, pandas as pd, torch
from torch import nn
from sklearn.datasets import load_digits
from sklearn.manifold import TSNE
torch.manual_seed(4); np.random.seed(4); torch.set_num_threads(4)
a = pd.read_csv(sys.argv[1])
out = {}
r = lambda v, k=3: np.round(np.asarray(v, float), k).tolist()

# 1. a straight line, gradient descent from a bad guess
h = a.horsepower.values.astype(float); y = a.mpg.values
z = (h - h.mean()) / h.std()
w, b, steps = 2.0, 9.0, []
for _ in range(9):
    steps.append([b - w * h.mean() / h.std(), w / h.std()])
    e = w * z + b - y
    w -= 0.52 * (e * z).mean(); b -= 0.52 * e.mean()
out["line"] = r(steps, 5)

# 2. a small neural network bends into a curve (starts at the fitted line)
X = torch.tensor(z, dtype=torch.float32)[:, None]; Y = torch.tensor(y, dtype=torch.float32)[:, None]
g = torch.linspace(38, 238, 61); G = ((g - h.mean()) / h.std())[:, None]
net = nn.Sequential(nn.Linear(1, 32), nn.Tanh(), nn.Linear(32, 32), nn.Tanh(), nn.Linear(32, 1))
opt = torch.optim.Adam(net.parameters(), lr=0.004)
lin = (steps[-1][0] + steps[-1][1] * h)
for _ in range(1500):
    opt.zero_grad(); ((net(X) - torch.tensor(lin, dtype=torch.float32)[:, None]) ** 2).mean().backward(); opt.step()
curves = []
for k in range(601):
    if k in (0, 4, 8, 14, 22, 34, 50, 75, 110, 160, 230, 330, 450, 600): curves.append(r(net(G).detach()[:, 0], 2))
    opt.zero_grad(); loss = ((net(X) - Y) ** 2).mean(); loss.backward(); opt.step()
out["curveX"] = r(g, 1); out["curves"] = curves

# 3. a deeper network on four columns; its weights and what each neuron does for a few cars
cols = ["horsepower", "weight", "displacement", "year"]
F = torch.tensor(((a[cols] - a[cols].mean()) / a[cols].std()).values, dtype=torch.float32)
sizes = [4, 10, 12, 10, 1]
layers = []
for i in range(4): layers += [nn.Linear(sizes[i], sizes[i + 1])] + ([nn.Tanh()] if i < 3 else [])
deep = nn.Sequential(*layers); opt = torch.optim.Adam(deep.parameters(), lr=0.004)
Yn = (Y - Y.mean()) / Y.std()
for _ in range(700):
    opt.zero_grad(); loss = ((deep(F) - Yn) ** 2).mean(); loss.backward(); opt.step()
print("deep net loss", float(loss))
lin_layers = [m for m in deep if isinstance(m, nn.Linear)]
out["sizes"] = sizes; out["weights"] = [r(m.weight.detach().numpy(), 2) for m in lin_layers]
acts = []
for c in (0, 330, 60, 250, 391):
    v = F[c:c + 1]; row = [r(v[0] / 2.5, 2)]
    for m in deep:
        v = m(v)
        if isinstance(m, nn.Tanh): row.append(r(v[0].detach(), 2))
    row.append([round(float(v[0, 0] * Y.std() + Y.mean()), 1)]); acts.append(row)
out["acts"] = acts

# 4. that network's loss around its solution, along two random directions scaled to each weight's size
P = [p.detach().clone() for p in deep.parameters()]
def direction():
    d = []
    for p in P:
        q = torch.randn_like(p)
        if p.dim() > 1: q *= p.norm(dim=1, keepdim=True) / (q.norm(dim=1, keepdim=True) + 1e-9)
        else: q *= p.norm() / (q.norm() + 1e-9)
        d.append(q)
    return d
def loss_at(u, v, d1, d2):
    with torch.no_grad():
        for p, p0, e, f in zip(deep.parameters(), P, d1, d2): p.copy_(p0 + u * e + v * f)
        return float(((deep(F) - Yn) ** 2).mean())
NX, NY = 110, 74
torch.manual_seed(11); d1, d2 = direction(), direction()
xs, ys = np.linspace(-1.25, 1.25, NX), np.linspace(-1.25, 1.25, NY)
S = np.array([[loss_at(u, v, d1, d2) for u in xs] for v in ys])
L = np.log(S); L = (L - L.min()) / (L.max() - L.min())
print("loss surface", S.min(), S.max())
# walk downhill on it from a high edge
from scipy.interpolate import RectBivariateSpline
sp = RectBivariateSpline(ys, xs, L, s=0.02)
best = None
for u0, v0 in [(a0, b0) for a0 in (-1.05, 1.05, 0, .7, -.7) for b0 in (-1.05, 1.05, -.8, .8)]:
    u, v, path, mu, mv = u0, v0, [], 0, 0
    for _ in range(160):
        path.append([u, v]); gv, gu = sp(v, u, dx=1)[0, 0], sp(v, u, dy=1)[0, 0]
        mu, mv = .8 * mu - .012 * gu, .8 * mv - .012 * gv
        u, v = np.clip(u + mu, -1.2, 1.2), np.clip(v + mv, -1.2, 1.2)
    drop = sp(v0, u0)[0, 0] - sp(v, u)[0, 0]; ln = np.hypot(np.diff([p[0] for p in path]), np.diff([p[1] for p in path])).sum()
    if best is None or drop + .25 * ln > best[0]: best = (drop + .25 * ln, path, drop)
print("descent drop", best[2])
out["surf"] = {"nx": NX, "ny": NY, "z": r(L.ravel(), 3)}
out["path"] = [[round((u + 1.25) / 2.5, 4), round((v + 1.25) / 2.5, 4), round(float(sp(v, u)[0, 0]), 4)] for u, v in best[1]]

# 5. 1,797 handwritten digits, laid out by t-SNE, which never sees the labels
D = load_digits()
T = TSNE(n_components=2, perplexity=32, init="pca", random_state=3).fit_transform(D.data / 16)
T = (T - T.mean(0)) / np.abs(T - T.mean(0)).max(0)
out["digits"] = {"y": "".join(map(str, D.target)), "t": r(T.ravel(), 3),
                 "img": "".join("0123456789abcdefg"[int(v)] for v in D.data.ravel())}
open("ml.js", "w").write("const ML = " + json.dumps(out, separators=(",", ":")) + ";\n")
print("digits", len(D.target))
