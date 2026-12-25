"""Timbre UI — original procedural album artwork.

Layered atmospheric ridge landscapes with pine silhouettes, screenprint
texture and film grain. Pure numpy + Pillow, fully deterministic.

    uv run --with numpy --with pillow python studio/art/make_art.py

Outputs (next to this script): sunset.webp (12:7 hero), ocean.webp, violet.webp
"""
import io
import os
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SS = 3  # supersampling for silhouettes


# ---------- helpers ----------
def hexc(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def noise1d(n, rng, freq=3.0, octaves=6, rough=0.5, ridged=False):
    x = np.linspace(0, 1, n)
    out = np.zeros(n)
    amp, tot, f = 1.0, 0.0, freq
    for _ in range(octaves):
        pts = rng.random(int(f) + 3)
        xi = x * f
        i = xi.astype(int)
        t = xi - i
        t = t * t * (3 - 2 * t)
        v = pts[i] * (1 - t) + pts[i + 1] * t
        if ridged:
            v = 1 - np.abs(2 * v - 1)
        out += v * amp
        tot += amp
        amp *= rough
        f *= 2.07
    return out / tot


def fbm2d(w, h, rng, bx=3, by=3, octaves=5, rough=0.55):
    out = np.zeros((h, w), np.float32)
    amp = 1.0
    for o in range(octaves):
        g = rng.random((int(by * 2 ** o) + 2, int(bx * 2 ** o) + 2)).astype(np.float32)
        out += np.asarray(Image.fromarray(g).resize((w, h), Image.BICUBIC)) * amp
        amp *= rough
    out = (out - out.mean()) / (out.std() + 1e-6)
    return np.clip(out * 0.18 + 0.5, 0, 1)


def blur(a, passes=1):
    k = (0.25, 0.5, 0.25)
    for _ in range(passes):
        a = k[0] * np.roll(a, 1, 0) + k[1] * a + k[2] * np.roll(a, -1, 0)
        a = k[0] * np.roll(a, 1, 1) + k[1] * a + k[2] * np.roll(a, -1, 1)
    return a


def tips(w, rng, hmax, spacing):
    """Tiny conifer-tip sawtooth to roughen a ridge line."""
    out = np.zeros(w)
    xs = np.arange(w)
    x = 0.0
    while x < w:
        h = hmax * rng.uniform(0.25, 1)
        hw = h * rng.uniform(0.26, 0.4) + 1
        lo, hi = int(max(0, x - hw)), int(min(w, x + hw + 1))
        out[lo:hi] = np.maximum(out[lo:hi], h * np.clip(1 - np.abs(xs[lo:hi] - x) / hw, 0, 1))
        x += rng.uniform(0.4, 1.7) * spacing
    return out


# ---------- pine silhouette ----------
def draw_pine(d, rng, x, yb, h, lean=0.0):
    tw = max(2.0, h * 0.0105)
    crown_end = rng.uniform(0.70, 0.80)
    sway_a, sway_p = rng.uniform(-0.006, 0.006) * h, rng.uniform(0, 6.28)

    def tx(t):  # trunk x at fraction t from top
        return x + lean * h * (1 - t) + sway_a * np.sin(t * 5 + sway_p) * (1 - t)

    ts = np.linspace(0, 1, 40)
    left = [(tx(t) - tw * (0.08 + 0.92 * t ** 0.8), yb - h * (1 - t)) for t in ts]
    right = [(tx(t) + tw * (0.08 + 0.92 * t ** 0.8), yb - h * (1 - t)) for t in ts]
    d.polygon(left + right[::-1], fill=255)
    # root flare
    d.polygon([(x - tw * 2.6, yb + tw), (x - tw, yb - h * 0.035), (x + tw, yb - h * 0.035), (x + tw * 2.6, yb + tw)], fill=255)

    lmax = h * rng.uniform(0.135, 0.165)
    t = 0.012
    while t < crown_end:
        rel = t / crown_end
        env = rel ** 0.72 * (1 - 0.42 * smooth(0.72, 1.0, rel))
        ty = yb - h * (1 - t)
        for side in (-1, 1):
            if rng.random() < 0.13:
                continue
            L = lmax * (0.06 + env) * rng.uniform(0.55, 1.12)
            droop = rng.uniform(0.28, 0.5) * (0.4 + 0.6 * rel)
            rise = rng.uniform(0.02, 0.16) * (1.4 - rel)
            n = max(5, int(L / (h * 0.006)))
            prev = (tx(t), ty)
            for k in range(1, n + 1):
                s = k / n
                bx = tx(t) + side * L * s
                by = ty + L * (droop * s * s - rise * s)
                d.line([prev, (bx, by)], fill=255, width=max(1, int(tw * 0.5 * (1 - s) + 1)))
                prev = (bx, by)
                if s < 0.12:
                    continue
                rr = L * 0.125 * (1.15 - 0.65 * s) * rng.uniform(0.55, 1.3) + h * 0.0012
                cx = bx + rng.uniform(-0.4, 0.4) * rr
                cy = by + rr * rng.uniform(0.1, 0.6)
                d.ellipse([cx - rr * 1.55, cy - rr * 0.72, cx + rr * 1.55, cy + rr * 0.72], fill=255)
                for _ in range(4):  # needle spikes
                    a = rng.uniform(-0.5, 3.6) if side > 0 else rng.uniform(-0.45, 3.6)
                    ln = rr * rng.uniform(1.3, 2.3)
                    d.line([(cx, cy), (cx + side * np.cos(a) * ln, cy + abs(np.sin(a)) * ln * 0.6 - ln * 0.12)],
                           fill=255, width=max(1, SS - 1))
        t += rng.uniform(0.015, 0.03) * (0.6 + 0.6 * rel)
    # dead stubs on the bare lower trunk
    for _ in range(int(rng.integers(3, 7))):
        t = rng.uniform(crown_end, 0.93)
        side = rng.choice((-1, 1))
        L = h * rng.uniform(0.012, 0.045)
        ty = yb - h * (1 - t)
        d.line([(tx(t), ty), (tx(t) + side * L, ty - L * rng.uniform(-0.1, 0.45))], fill=255, width=max(1, int(tw * 0.45)))


# ---------- scene ----------
def render(name, W, H, seed, pal, sun, cliffs, trees):
    rng = np.random.default_rng(seed)
    sc = H / 896
    yy = np.arange(H, dtype=np.float32)[:, None] / H
    xx = np.arange(W, dtype=np.float32)[None, :] / W
    Y = yy * H
    X = xx * W

    # sky: smooth gradient blended with soft screenprint bands
    stops = np.array([hexc(c) for c in pal["sky"]])
    pos = np.linspace(0, 1, len(stops))
    t = yy / 0.60 + 0.07 * (fbm2d(W, H, rng, 2, 3) - 0.5)
    t = np.clip(lerp(t, np.floor(t * 11) / 11 + 0.045, 0.42), 0, 1)
    img = np.stack([np.interp(t, pos, stops[:, c]) for c in range(3)], -1).astype(np.float32)

    # sun + halo
    cx, cy, R = sun[0] * W, sun[1] * H, sun[2] * H
    dpx = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2)
    glow, sunc, mist = hexc(pal["glow"]), hexc(pal["sun"]), hexc(pal["mist"])
    img = lerp(img, glow, (0.22 * np.exp(-dpx / (R * 3.2)))[..., None])
    img = lerp(img, glow, (0.60 * np.exp(-np.maximum(dpx - R, 0) / (R * 0.55)))[..., None])
    disc = np.clip(R - dpx + 0.5, 0, 1)
    sun_col = lerp(sunc, glow, (smooth(-R * 0.2, R, Y - cy) * 0.55 + 0 * xx)[..., None])
    img = lerp(img, sun_col, disc[..., None])

    # thin poster clouds drifting across the sun
    cn = fbm2d(W, H, rng, 2, 18, octaves=4)
    env = np.exp(-((yy - (sun[1] + 0.07)) / 0.15) ** 2)
    cl = smooth(0.60, 0.72, cn) * env * 0.82
    img = lerp(img, hexc(pal["cloud"]), cl[..., None])
    hi = smooth(0.66, 0.80, fbm2d(W, H, rng, 2, 14, octaves=4)) * np.exp(-((yy - 0.14) / 0.12) ** 2) * 0.35
    img = lerp(img, glow, hi[..., None])

    # receding ridges with pooled mist
    ridge = [hexc(c) for c in pal["ridge"]]
    N = len(ridge)
    sun_g = np.exp(-(dpx / (R * 2.6)) ** 2)
    for i, col in enumerate(ridge):
        f = i / (N - 1)
        af = max(1.0, W / H * 0.8)
        n = 0.66 * noise1d(W, rng, lerp(3.4, 2.3, f) * af, 7, 0.55, ridged=True) + 0.34 * noise1d(W, rng, 1.7 * af, 4)
        sgn = 1 if (i + seed) % 2 else -1
        prof = H * (lerp(0.485, 0.85, f ** 1.05) - lerp(0.075, 0.15, f) * (n - 0.5) * 2
                    + sgn * lerp(0.03, 0.13, f) * (np.arange(W) / W - 0.5))
        if i >= 2:
            prof -= tips(W, rng, lerp(1.5, 16, f ** 1.6) * sc, lerp(5, 11, f) * sc)
        dd = Y - prof[None, :]
        mask = np.clip(dd + 0.5, 0, 1)
        mn = fbm2d(W, H, rng, 3, 10, octaves=4)
        m = smooth(0.0, 1.0, dd / (H * lerp(0.11, 0.17, f))) * (0.45 + 0.75 * mn) * lerp(0.92, 0.70, f)
        mcol = lerp(mist, ridge[max(i - 3, 0)], 0.10 + 0.75 * f)
        c = lerp(col, mcol, np.clip(m, 0, 1)[..., None])
        # faint brush striation inside the ink
        c = c * (1 + 0.05 * (fbm2d(W, H, rng, 6, 40, octaves=3) - 0.5))[..., None]
        c = lerp(c, glow, (sun_g * 0.42 * (1 - f) ** 2)[..., None])
        img = lerp(img, c, mask[..., None])

    # foreground cliffs + pines (supersampled mask)
    ws, hs = W * SS, H * SS
    u = np.arange(ws) / ws
    ch = np.zeros(ws)
    for side, width, plateau, hmax in cliffs:
        uu = u if side == "L" else 1 - u
        ch = np.maximum(ch, hmax * (1 - smooth(plateau, width, uu)) ** 0.85)
    env_c = np.clip(ch * 9, 0, 1)
    rock = (noise1d(ws, rng, 9, 6, 0.6, ridged=True) - 0.5) * 0.10 + (noise1d(ws, rng, 46, 3, 0.6, ridged=True) - 0.5) * 0.016
    base = 0.035 + 0.045 * noise1d(ws, rng, 4, 5)
    fg_y = hs * (1 - np.maximum(base, ch + rock * env_c))
    fg_y -= tips(ws, rng, 11 * sc * SS, 9 * sc * SS) * (0.35 + 0.65 * (1 - env_c))
    m = Image.new("L", (ws, hs), 0)
    d = ImageDraw.Draw(m)
    d.polygon([(0, hs)] + list(zip(np.arange(ws).tolist(), fg_y.tolist())) + [(ws, hs)], fill=255)
    for xf, topf, lean in trees:
        xi = int(xf * ws)
        yb = float(fg_y[max(0, xi - 8):xi + 8].max()) + 5 * SS
        draw_pine(d, rng, xi, yb, yb - topf * hs, lean)
    fgm = np.asarray(m.resize((W, H), Image.LANCZOS), np.float32) / 255
    fgc = lerp(hexc(pal["fg"]), ridge[-1], (0.35 * fbm2d(W, H, rng, 5, 5))[..., None])
    img = lerp(img, fgc, fgm[..., None])

    # ---------- print + film finish ----------
    lum = img.mean(2)
    img *= (1 + 0.07 * (fbm2d(W, H, rng, 4, 4, octaves=6) - 0.5))[..., None]        # ink mottle
    sp = blur(rng.normal(0, 1, (H, W)).astype(np.float32), 1)
    drop = smooth(0.62, 0.9, sp) * (0.10 + 0.30 * (1 - lum))                        # ink dropout specks
    img = lerp(img, lerp(img, mist, 0.5), drop[..., None])
    img *= (1 - smooth(0.74, 1.0, -sp) * 0.14)[..., None]                           # dark dust
    vig = ((xx - 0.5) ** 2 * 1.1 + (yy - 0.5) ** 2 * 1.6)
    img *= (1 - 0.20 * vig)[..., None]
    g = blur(rng.normal(0, 1, (H, W)).astype(np.float32), 1)
    g = g / g.std()
    amp = 0.026 * (0.65 + 0.7 * (1 - np.abs(2 * lum - 1)))
    img += (g * amp)[..., None]
    img += blur(rng.normal(0, 0.012, (H, W, 3)).astype(np.float32), 1)
    # gentle filmic toe: keep blacks rich but not crushed
    img = np.clip(img, 0, 1)
    img = img * (0.94 + 0.06 * img) + 0.012

    out = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    path = os.path.join(HERE, name + ".webp")
    for q in (88, 84, 80, 76, 72, 68, 64, 60, 56, 52, 48, 44, 40):
        buf = io.BytesIO()
        out.save(buf, "WEBP", quality=q, method=6)
        if buf.tell() < 148_000:
            break
    with open(path, "wb") as fh:
        fh.write(buf.getvalue())
    print(f"{name}.webp {W}x{H} q={q} {buf.tell() / 1024:.0f}KB")


PALETTES = {
    "sunset": dict(
        sky=["#dc4038", "#ea5a3c", "#f47d45", "#fba463", "#fec88f", "#ffdcae"],
        sun="#fff6e0", glow="#ffe3b4", mist="#ffd0a2", cloud="#ef7f5c",
        ridge=["#f39a72", "#ea7a5d", "#d5584f", "#ac3c48", "#782840", "#431932", "#200e1e"],
        fg="#0e070e"),
    "ocean": dict(
        sky=["#173f6b", "#28608f", "#4a87ad", "#82b3c9", "#bcd8de", "#e2eee8"],
        sun="#f8fcf3", glow="#e3f1ea", mist="#d6e8e8", cloud="#6fa5bf",
        ridge=["#a3c7d3", "#7aacc1", "#5490ad", "#346f93", "#1f5076", "#123757", "#0a2139"],
        fg="#040d19"),
    "violet": dict(
        sky=["#4a2c8f", "#6f48b6", "#9a6dd3", "#c398e4", "#e2bdea", "#f8dfee"],
        sun="#fff3f0", glow="#fbe0ee", mist="#efd0ee", cloud="#a97bd4",
        ridge=["#cba2e0", "#ad80d4", "#8a5dbf", "#683f9e", "#492a77", "#2e1951", "#1a0d32"],
        fg="#0d061b"),
}

if __name__ == "__main__":
    render("sunset", 1536, 896, 7, PALETTES["sunset"], sun=(0.60, 0.39, 0.215),
           cliffs=[("L", 0.33, 0.15, 0.40), ("R", 0.20, 0.06, 0.25)],
           trees=[(0.052, 0.21, 0.01), (0.122, 0.055, -0.012), (0.198, 0.30, 0.015),
                  (0.905, 0.33, -0.01), (0.958, 0.47, 0.012)])
    render("ocean", 960, 960, 23, PALETTES["ocean"], sun=(0.40, 0.34, 0.15),
           cliffs=[("R", 0.40, 0.16, 0.40), ("L", 0.16, 0.04, 0.16)],
           trees=[(0.80, 0.09, 0.012), (0.905, 0.23, -0.01), (0.70, 0.36, 0.0)])
    render("violet", 960, 960, 41, PALETTES["violet"], sun=(0.63, 0.36, 0.17),
           cliffs=[("L", 0.40, 0.17, 0.42), ("R", 0.14, 0.03, 0.15)],
           trees=[(0.085, 0.20, 0.01), (0.185, 0.07, -0.012), (0.29, 0.33, 0.012)])
