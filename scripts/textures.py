"""Makes the finishes in frontend/public/materials. Needs numpy, scipy and Pillow; run it only to change a finish.

Everything repeats without a seam and is drawn here from noise, so there is no licence to track.
Per finish: NAME-map.webp holds two grey pictures, one above the other: brightness (grey 0.8 is "as chosen")
and roughness. NAME-normal.webp holds the relief. NAME-over.webp, if any, holds veins, chips or joints.
"""
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

OUT = Path(__file__).parent.parent / "frontend" / "public" / "materials"
S = 1024
Y, X = np.mgrid[0:S, 0:S].astype(np.float32)


def noise(rng, beta=2.0, sx=1.0, sy=1.0, low=0.0, high=1e9, size=None):
    """Seamless noise with mean 0 and deviation 1. sx and sy above 1 stretch it along x and y."""
    size = size or S
    fy, fx = np.fft.fftfreq(size)[:, None] * size * sy, np.fft.rfftfreq(size)[None] * size * sx
    f = np.hypot(fx, fy)
    f[0, 0] = 1
    a = f ** (-beta / 2) * (f >= low) * (f <= high)
    a[0, 0] = 0
    n = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((size, size))) * a, s=(size, size)).astype(np.float32)
    return (n - n.mean()) / n.std()


def warp(img, dx, dy):
    return map_coordinates(img, [(Y + dy) % S, (X + dx) % S], order=1, mode="grid-wrap")


def normal(h, strength):
    """h is a height in pixels."""
    gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.dstack([-gx, gy, np.ones_like(h) * 2])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


def grid(nx, ny, gap, shift=0.0):
    """Cells of a grid: distance to the joint in pixels, cell number, and place inside the cell."""
    w, h = S / nx, S / ny
    row = (Y // h).astype(int)
    x = (X + 0.5 + (row % 2) * shift * w) % S
    col = (x // w).astype(int)
    u, v = x % w, (Y + 0.5) % h
    d = np.minimum(np.minimum(u, w - u), np.minimum(v, h - v)) - gap / 2
    return d, row * nx + col, u, v


def per_cell(rng, cells, lo, hi):
    return rng.uniform(lo, hi, cells.max() + 1).astype(np.float32)[cells]


def save(name, shade, rough, height=None, strength=1.0, over=None):
    OUT.mkdir(parents=True, exist_ok=True)
    grey = np.vstack([np.clip(np.broadcast_to(a, (S, S)), 0, 1) for a in (shade, rough)])
    Image.fromarray((grey * 255).astype(np.uint8)).save(OUT / f"{name}-map.webp", quality=88, method=6)
    if height is not None:
        n = normal(height.astype(np.float32), strength)
        Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(OUT / f"{name}-normal.webp", quality=80, method=6)
    if over is not None:
        rgb, alpha = over
        a = np.dstack([np.broadcast_to(np.asarray(rgb, np.float32), (S, S, 3)) * 255, np.clip(alpha, 0, 1) * 255])
        Image.fromarray(a.astype(np.uint8), "RGBA").save(OUT / f"{name}-over.webp", quality=85, method=6)
    print(name)


def veins(rng, cells, n):
    """A marble field. Each slab shows a different part of it."""
    bend, small, mask, cloud = noise(rng, 3.4, high=14), noise(rng, 2.4, low=5, high=90), noise(rng, 3), noise(rng, 2.8)
    line = lambda f, w: np.exp(-np.abs(f) / w)
    turn = 2 * np.pi / S
    big = np.sin(turn * (2 * X + 3 * Y) + bend * 1.05 + small * 0.1)
    thin = np.sin(turn * (5 * X - 2 * Y) + np.roll(bend, 300, 1) * 1.5 + small * 0.16)
    v = 0.95 * line(big, 0.03) * np.clip(mask * 0.6 + 0.55, 0.05, 1) + 0.28 * line(big, 0.22) * np.clip(mask * 0.5 + 0.4, 0, 1)
    v += 0.45 * line(thin, 0.028) * np.clip(0.35 - mask * 0.6, 0, 1)
    ox, oy, flip = (rng.integers(0, S, n)[cells], rng.integers(0, S, n)[cells], np.where(rng.random(n) < 0.5, -1, 1)[cells])
    at = [(Y * 1.0 + oy) % S, (X * flip + ox) % S]
    return map_coordinates(np.clip(v, 0, 1), at, order=1, mode="grid-wrap"), map_coordinates(cloud, at, order=1, mode="grid-wrap")


def joint(d, soft=1.2):
    return 1 - np.clip(d / soft, 0, 1)


def marble():
    rng = np.random.default_rng(3)
    d, c, _, _ = grid(4, 4, 1.2)
    v, cloud = veins(rng, c, 16)
    j = joint(d)
    save("marble", 0.8 + cloud * 0.012 + per_cell(rng, c, -0.012, 0.012) - j * 0.2, 0.13 + v * 0.05 + cloud * 0.01 + j * 0.5, np.minimum(d, 2) * 0.5, 0.6, ((1, 1, 1), v * 0.8))


def travertine():
    rng = np.random.default_rng(5)
    d, c, _, _ = grid(4, 4, 1.4)
    band, holes = noise(rng, 2.0, 0.16, 1.6, high=200), noise(rng, 0.6, 0.35, 1.4, low=20)
    oy = rng.integers(0, S, 16)[c]
    band, holes = (map_coordinates(q, [(Y + oy) % S, X], order=1, mode="grid-wrap") for q in (band, holes))
    pit = np.clip((holes - 1.9) * 1.6, 0, 1) * (np.roll(band, 40, 0) > -0.3)
    j = joint(d)
    save("travertine", 0.8 + band * 0.035 + per_cell(rng, c, -0.03, 0.02) - pit * 0.22 - j * 0.16, 0.38 + band * 0.03 + pit * 0.4 + j * 0.3, np.minimum(d, 2) * 0.5 - gaussian_filter(pit, 0.8) * 1.6, 0.7)


def granite():
    rng = np.random.default_rng(4)
    d, c, _, _ = grid(4, 4, 1.2)
    fine, mid, big = noise(rng, 0.7, low=30, high=260), noise(rng, 0.9, low=14, high=110), noise(rng, 2)
    j = joint(d)
    shade = 0.78 + np.tanh(mid * 1.6) * 0.09 + np.clip(fine - 0.8, 0, 2) * 0.1 - np.clip(-fine - 0.9, 0, 2) * 0.28 + big * 0.015
    save("granite", shade - j * 0.25, 0.16 + np.clip(-fine - 0.9, 0, 1) * 0.1 + j * 0.5, np.minimum(d, 2) * 0.5, 0.6)


def slate():
    rng = np.random.default_rng(6)
    d, c, _, _ = grid(4, 4, 5)
    ox = rng.integers(0, S, 16)[c]
    f = map_coordinates(noise(rng, 2.4, 1.0, 0.8), [Y, (X + ox) % S], order=1, mode="grid-wrap")
    layers = np.round(f * 2.2) / 2.2
    h = gaussian_filter(layers, 1.0) * 2.2 + noise(rng, 1.4, low=8) * 0.25
    j = joint(d, 3)
    save("slate", 0.78 + f * 0.035 + per_cell(rng, c, -0.09, 0.07) - j * 0.2, 0.62 + f * 0.04 + j * 0.3, h * (1 - j) - j * 4, 0.55)


def tiles(name, seed, n, gap, tone, blotch, rough, wave):
    rng = np.random.default_rng(seed)
    d, c, u, v = grid(n, n, gap)
    j, q = joint(d, 2), S / n
    f = noise(rng, 2.6, high=80)
    tilt = per_cell(rng, c, -1, 1) * (u / q - 0.5) + per_cell(rng, c, -1, 1) * (v / q - 0.5)
    h = np.clip(d, 0, 5) ** 0.6 * 1.6 + tilt * wave * 5 + f * wave
    grout = 1 if rough < 0.5 else 0.75
    save(name, 0.8 + per_cell(rng, c, -tone, tone) + f * blotch, np.where(j > 0.5, 0.85, rough + f * 0.02), h, 0.6, ((0.78 * grout, 0.74 * grout, 0.7 * grout), j))


def hexagon():
    rng = np.random.default_rng(12)
    nx, ny = 8, 8  # rows are squeezed by 1.55 % so the pattern repeats
    w, h = S / nx, S / ny
    best, second, cell = np.full((S, S), 1e9, np.float32), np.full((S, S), 1e9, np.float32), np.zeros((S, S), int)
    k = (np.sqrt(3) / 2 * w) / h
    for j in range(-1, ny + 1):
        for i in range(-1, nx + 1):
            cx, cy = (i + 0.5 * (j % 2) + 0.25) * w, (j + 0.5) * h
            r = np.hypot(X + 0.5 - cx, (Y + 0.5 - cy) * k)
            near = r < best
            second = np.where(near, best, np.minimum(second, r))
            cell = np.where(near, (j % ny) * nx + i % nx, cell)
            best = np.where(near, r, best)
    d = (second**2 - best**2) / (2 * w) - 1.4
    jn = joint(d, 1.6)
    save("hexagon", 0.8 + per_cell(rng, cell, -0.035, 0.035), np.where(jn > 0.5, 0.85, 0.28), np.clip(d, 0, 4) ** 0.7 * 1.4, 0.6, ((0.72, 0.69, 0.66), jn))


def terrazzo():
    rng = np.random.default_rng(8)
    base = noise(rng, 1.0, low=20)
    n = 1500
    px, py, pr = rng.uniform(0, S, n), rng.uniform(0, S, n), rng.pareto(2.4, n) * 6 + 4
    pal = np.array([[0.62, 0.3, 0.2], [0.2, 0.2, 0.21], [0.8, 0.62, 0.32], [0.5, 0.56, 0.5], [0.95, 0.94, 0.92], [0.55, 0.47, 0.41], [0.72, 0.7, 0.68]], np.float32)
    rgb, a = np.zeros((S, S, 3), np.float32) + 0.8, np.zeros((S, S), np.float32)
    for x, y, r in zip(px, py, np.minimum(pr, 26)):
        m = int(r) + 2
        yy, xx = np.mgrid[-m : m + 1, -m : m + 1]
        inside = np.full(xx.shape, 9.0)
        t = rng.uniform(0, 6.28)
        for i in range(rng.integers(5, 8)):  # broken stone: the common part of a few half planes
            t += rng.uniform(0.7, 1.4)
            inside = np.minimum(inside, r * rng.uniform(0.55, 1) - xx * np.cos(t) - yy * np.sin(t))
        inside = np.minimum(inside, r - np.hypot(xx, yy))
        iy, ix = (int(y) + yy) % S, (int(x) + xx) % S
        k = np.clip(inside + 0.5, 0, 1).astype(np.float32)
        if (a[iy, ix] * k).max() > 0.6:
            continue
        rgb[iy, ix] = np.where(k[..., None] > 0, pal[rng.integers(7)] * rng.uniform(0.9, 1.08), rgb[iy, ix])
        a[iy, ix] = np.maximum(a[iy, ix], k)
    save("terrazzo", 0.8 + base * 0.012, 0.2 + base * 0.01, base * 0.05, 1, (np.clip(rgb, 0, 1), a))


def big(n):
    """Draws the next finish n pixels wide."""
    global S, X, Y
    S = n
    Y, X = np.mgrid[0:S, 0:S].astype(np.float32)


def line(rng, n, low, high):
    """Seamless noise along one side."""
    f = np.fft.rfftfreq(n) * n
    a = np.where((f >= low) & (f <= high), np.maximum(f, 1) ** -1.2, 0)
    v = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * a, n)
    return (v / v.std()).astype(np.float32)


def grain(rng, w, h, px, flat):
    """One board cut from a log, running along x. px: pixels in a metre. flat: cut near the middle, which shows arches.

    Repeats along x when w is the whole picture.
    """
    x, y = np.arange(w), np.arange(h, dtype=np.float32) / px
    wide = h / px
    # how far this cut passes from the heart of the tree, along the board
    deep = (0.012 + 0.03 * (1 + line(rng, S, 1, 2)[x] * 0.7) if flat else rng.uniform(0.12, 0.2) + 0.004 * line(rng, S, 1, 2)[x])
    mid = wide * rng.uniform(0.3, 0.7) if flat else -rng.uniform(0.02, 0.12)
    # the fibres wander a little, more slowly than they are wide
    a, b = line(rng, S, 1, 5)[x] * 0.0022, line(rng, S, 1, 7)[x] * 0.0016
    t = (y / wide)[:, None]
    r = np.hypot(y[:, None] - mid + a * (1 - t) + b * t, deep)
    r = r + np.interp(r, np.linspace(0, 0.5, 90), rng.uniform(-1, 1, 90)) * 0.0016  # good and bad years
    fine = noise(rng, 1.0, 26, 1, low=2)[:h][:, x] if h <= S else 0
    ring = r * (240 if flat else 330) + fine * 0.05
    saw = ring % 1.0
    late = np.clip(saw * 1.25, 0, 1) ** 2 * np.clip((1 - saw) * 9, 0, 1)
    year = np.interp(ring, np.arange(400), rng.uniform(0.35, 1, 400))
    fibre = noise(rng, 0.5, 46, 1, low=6)[:h][:, x]
    pore = np.clip(noise(rng, 0.25, 20, 1, low=30)[:h][:, x] - 1.25, 0, 1.6) * (0.35 + 0.9 * (saw < 0.42))
    cloud = noise(rng, 2.6, 5, 1)[:h][:, x]
    # wide streaks along the board, where the tree took up more tannin
    streak = np.interp(r, np.linspace(0, 0.5, 260), gaussian_filter(rng.standard_normal(260), 1.1)) * 0.05
    streak = streak + noise(rng, 1.7, 34, 1, low=3)[:h][:, x] * 0.02
    return 0.82 - late * year * 0.12 + fibre * 0.026 + cloud * 0.026 + streak - pore * 0.15, pore


def boards(name, seed, place, metres, tone=0.06, gap=1.6, rough=0.42, flat=0.5, n=2048):
    """place gives, for every board, x, y, width, height and whether it stands upright, in pixels. metres: how wide the picture is."""
    big(n)
    rng = np.random.default_rng(seed)
    shade, pores, d = (np.zeros((S, S), np.float32) for _ in range(3))
    for x, y, w, h, up in place(rng):
        W, H = (h, w) if up else (w, h)
        ix, iy = np.arange(W), np.arange(H)
        a, b = grain(rng, W, H, S / metres, rng.random() < flat)
        a = a + rng.uniform(-tone, tone)
        e = np.minimum(np.minimum.outer(iy, ix), np.minimum.outer(iy[::-1], ix[::-1])).astype(np.float32)
        if up:
            a, b, e = a.T, b.T, e.T
        to = np.ix_((np.arange(h) + y) % S, (np.arange(w) + x) % S)
        shade[to], pores[to], d[to] = a, b, e
    j = joint(d, gap)
    save(name, shade * (1 - j * 0.6), rough + pores * 0.12 + (0.8 - shade) * 0.35 + j * 0.4, np.minimum(d, 3) * 0.5 - pores * 0.35, 0.6)
    big(1024)


def veneer():
    """Oak veneer without joints: leaves cut one after the other and opened like a book, so they mirror each other."""
    big(2048)
    rng = np.random.default_rng(44)
    a, p = grain(rng, S, S // 4, S / 1.3, True)
    b, q = grain(rng, S, S // 4, S / 1.3, False)
    # from an arched leaf into a straight one and back
    t = np.clip((np.arange(S // 4) / (S // 4) - 0.55) * 4, 0, 1)[:, None]
    c, r = a * (1 - t) + b * t, p * (1 - t) + q * t
    b2, q2 = grain(rng, S, S // 4, S / 1.3, False)
    u = np.clip(np.arange(S // 4) / 60, 0, 1)[:, None]
    low, lowp = c[::-1] * (1 - u) + b2 * u, r[::-1] * (1 - u) + q2 * u
    half, halfp = np.vstack([c, low]), np.vstack([r, lowp])
    shade, pores = np.vstack([half, half[::-1]]), np.vstack([halfp, halfp[::-1]])
    save("grain", shade, 0.42 + pores * 0.12 + (0.8 - shade) * 0.35, -pores * 0.35, 0.6)
    big(1024)


def slab():
    """One large slab of white marble that broke and healed: a band of angular dark cracks with grey pieces between
    them, and hair-thin veins around it. 2.4 by 2.6 m, not a repeating picture, and in its own colours."""
    n = 2048
    big(n)
    rng = np.random.default_rng(31)
    u, v = X / n, Y / n

    def cracks(count, bend, close=None):
        """Distance to the nearest crack in pixels, the number of the piece and of the crack, and the middle of every piece."""
        pts = rng.uniform(-0.1, 1.1, (count, 2))
        if close is not None:  # more, smaller pieces along the band
            keep = close(pts[:, 0], pts[:, 1]) + 0.12 > rng.uniform(0, 1, count)
            pts = pts[keep]
        wx = noise(rng, 3.4, low=3, high=90) * bend + noise(rng, 3, low=40, high=260) * bend * 0.07
        wy = noise(rng, 3.4, low=3, high=90) * bend + noise(rng, 3, low=40, high=260) * bend * 0.07
        at = np.stack([u + wx, v + wy], -1).reshape(-1, 2)
        far, who = cKDTree(pts).query(at, k=2)
        apart = np.linalg.norm(pts[who[:, 0]] - pts[who[:, 1]], axis=1)
        d = (far[:, 1] ** 2 - far[:, 0] ** 2) / (2 * apart) * n
        pair = who.min(1) * 7919 + who.max(1) * 104729
        return d.reshape(n, n), who[:, 0].reshape(n, n), pair.reshape(n, n), pts

    def band(x, y):
        """1 along a line that runs down from the top right, less further away"""
        line = 0.62 - (y - 0.05) * 0.62 + 0.09 * np.sin(y * 9)
        return np.exp(-(((x - line) / 0.17) ** 2)) * np.clip(1.25 - y * 0.75, 0.25, 1)

    def lot(pair, seed):
        """The same random number for every point of one crack"""
        return np.modf(np.abs(np.sin(pair * 12.9898 + seed)) * 43758.5453)[0].astype(np.float32)

    near = band(u, v)
    swell = np.exp(noise(rng, 1.8, low=6) * 0.55)
    base = np.array([0.935, 0.93, 0.92], np.float32) + (noise(rng, 2.6) * 0.012)[..., None]
    rgb = base
    grey, dark = np.array([0.55, 0.52, 0.485]), np.array([0.17, 0.145, 0.125])

    d, piece, pair, pts = cracks(420, 0.011, band)
    strong = np.clip(near * 1.5 - lot(pair, 1) * 0.75, 0, 1)
    # a few small pieces between the cracks are another stone
    small = np.bincount(piece.ravel(), minlength=len(pts)) < (n * 0.075) ** 2
    fill = small & (band(pts[:, 0], pts[:, 1]) > 0.5) & (lot(np.arange(len(pts)), 5) > 0.82)
    fill = gaussian_filter(fill[piece].astype(np.float32), 1.2) * np.clip(0.55 + noise(rng, 1.4, low=8) * 0.28, 0, 0.95)
    rgb = rgb + (grey - rgb) * fill[..., None]
    halo = np.exp(-d / 26) * strong * np.clip(0.42 + noise(rng, 2.0, low=5) * 0.22, 0, 0.8)
    rgb = rgb + (grey - rgb) * halo[..., None]
    core = np.clip(1.4 - d / (3.4 * swell * (0.3 + strong)), 0, 1) * np.clip(strong * 1.5, 0, 1)
    rgb = rgb + (dark - rgb) * (core * np.clip(0.82 + noise(rng, 0.9, low=20) * 0.14, 0, 1))[..., None]

    # thin veins, brown and grey, that come and go
    for count, bend, wide, most, seed in ((46, 0.03, 1.7, 0.75, 2), (150, 0.02, 1.0, 0.42, 3)):
        d, _, pair, _ = cracks(count, bend)
        some = np.clip(lot(pair, seed) * 1.7 - 0.75 + near * 0.35 + noise(rng, 2.4, low=2) * 0.22, 0, 1)
        thin = (np.clip(1.5 - d / (wide * swell), 0, 1) + np.exp(-d / 9) * 0.16) * some * most
        rgb = rgb + (np.array([0.4, 0.345, 0.29]) - rgb) * np.clip(thin, 0, 0.9)[..., None]
    # specks near the band
    speck = np.clip(noise(rng, 1.5, low=40) - 3.0 + near * 0.55, 0, 0.5)
    rgb = rgb + (dark - rgb) * speck[..., None]
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(OUT / "slab.webp", quality=88, method=6)
    print("slab")
    big(1024)


def oakpanel():
    """Large sheets of oak veneer from floor to ceiling, with thin dark joints between them."""
    boards("oakpanel", 52, lambda r: [(i * S // 4, 0, S // 4, S, True) for i in range(4)], 2.4, 0.03, 5, 0.5, 0.6)


def georug():
    """A cut-pile rug of sewn triangles and diamonds, 3 by 2.2 m, each piece brushed its own way."""
    w, h, k = 2048, 1502, 2048 / 3
    rng = np.random.default_rng(61)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    big(2048)
    pile, soft = noise(rng, 0.5, low=60)[:h], noise(rng, 2.4)[:h]
    big(1024)
    cell = 0.75 * k
    rgb, seam = np.zeros((h, w, 3), np.float32), np.full((h, w), 99.0, np.float32)
    tones = np.array([[196, 184, 166], [180, 165, 145], [210, 201, 187], [166, 151, 132], [202, 190, 170], [217, 209, 196]]) / 255
    for i in range(4):
        for j in range(3):
            u, v = x - i * cell, y - j * cell
            on = (u >= 0) & (u < cell) & (v >= 0) & (v < cell)
            # every square is cut from a point near its middle to its corners and to the middles of some sides
            cx, cy = cell * (0.5 + rng.uniform(-0.16, 0.16)), cell * (0.5 + rng.uniform(-0.16, 0.16))
            ends = [(0, 0), (cell, 0), (cell, cell), (0, cell)]
            ends += [e for e in ((cell / 2, 0), (cell, cell / 2), (cell / 2, cell), (0, cell / 2)) if rng.random() < 0.75]
            ang = np.sort([math.atan2(b - cy, a - cx) for a, b in ends])
            part = np.searchsorted(ang, np.arctan2(v - cy, u - cx)) % len(ang)
            tone = tones[rng.integers(0, len(tones), len(ang))] * rng.uniform(0.95, 1.05, (len(ang), 1))
            brush = rng.uniform(-0.05, 0.05, len(ang))
            rgb[on] = (tone[part] * (1 + brush[part] * 0.8)[..., None])[on]
            d = np.minimum(np.minimum(u, cell - u), np.minimum(v, cell - v))
            for a, b in ends:
                n = math.hypot(a - cx, b - cy)
                along = ((u - cx) * (a - cx) + (v - cy) * (b - cy)) / n
                d = np.where(along > 0, np.minimum(d, np.abs((u - cx) * (b - cy) - (v - cy) * (a - cx)) / n), d)
            seam[on] = np.minimum(seam, d)[on]
    s = np.exp(-((seam / 4.5) ** 2))
    rgb = rgb * (1 + pile * 0.045 + soft * 0.02)[..., None] * (1 - 0.3 * s)[..., None]
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(OUT / "georug.webp", quality=84, method=6)
    n = normal(pile * 0.7 - s * 5, 0.5)
    Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).resize((w // 2, h // 2)).save(OUT / "georug-normal.webp", quality=80, method=6)
    print("georug")


def planks(rng):
    n = 7
    ys = np.round(np.linspace(0, S, n + 1)).astype(int)
    for r in range(n):
        o = int(rng.integers(0, S))
        for x, w in ((0, 0.62), (0.62, 0.38)):
            a, b = int(x * S), int((x + w) * S)
            yield o + a, ys[r], b - a, ys[r + 1] - ys[r], False


def herring(rng):
    u = S // 8
    for i in range(8):
        yield i * u, i * u, 4 * u, u, False
        yield (i + 4) * u, (i - 3) * u, u, 4 * u, True


def panels(rng):
    u = S // 16
    for i in range(16):
        yield i * u, 0, u, S, True


def brick():
    rng = np.random.default_rng(21)
    wob = [noise(rng, 2.0, low=3, high=120) * 1.6 for _ in range(2)]
    nx, ny = 4, 12
    w, h = S / nx, S / ny
    y = Y + wob[0]
    row = np.floor(y / h).astype(int)
    x = X + wob[1] + (row % 2) * w / 2
    col = np.floor(x / w).astype(int)
    u, v = x % w, y % h
    d = np.minimum(np.minimum(u, w - u), np.minimum(v, h - v)) - 5.5
    c = (row % ny) * nx + col % nx
    rough, pit = noise(rng, 1.5, low=4), noise(rng, 0.8, low=30)
    j = np.clip(1 - d / 2.5, 0, 1)
    shade = 0.8 + per_cell(rng, c, -0.13, 0.09) + rough * 0.03 - np.clip(pit - 1.5, 0, 1) * 0.14
    body = np.clip(d, 0, 5) * 1.1 + rough * 0.7 - np.clip(pit - 1.3, 0, 2) * 1.2
    save("brick", shade, 0.88 + rough * 0.02, body * (1 - j) + j * (noise(rng, 1, low=20) * 0.35 - 2), 0.55, ((0.76, 0.72, 0.67), j))


def subway():
    rng = np.random.default_rng(22)
    d, c, u, v = grid(4, 8, 4, 0.5)
    j = joint(d, 1.5)
    f = noise(rng, 2.6, high=40)
    h = np.clip(d, 0, 9) ** 0.7 * 1.5 + f * 0.7
    save("subway", 0.8 + per_cell(rng, c, -0.02, 0.02), np.where(j > 0.5, 0.85, 0.12), h, 0.55, ((0.8, 0.78, 0.75), j))


def stone():
    """A wall of split stone in uneven courses."""
    rng = np.random.default_rng(23)
    ys = np.round(np.cumsum([0, 90, 130, 75, 110, 140, 85, 120, 100, 174])).astype(int)
    h, shade, d = np.zeros((S, S), np.float32), np.zeros((S, S), np.float32), np.zeros((S, S), np.float32)
    f, g = noise(rng, 2.3), noise(rng, 1.5, low=6)
    for a, b in zip(ys, ys[1:]):
        x, end, o = 0, S, int(rng.integers(0, S))
        while x < end:
            w = int(rng.integers(110, 330))
            w = end - x if end - x - w < 110 else w
            iy, ix = np.arange(b - a), np.arange(w)
            to = np.ix_(iy + a, (ix + x + o) % S)
            d[to] = np.minimum(np.minimum.outer(iy, ix), np.minimum.outer(iy[::-1], ix[::-1]))
            shade[to] = rng.uniform(-0.15, 0.1)
            h[to] = rng.uniform(0, 5) + (ix / w - 0.5) * rng.uniform(-5, 5) + (iy[:, None] / (b - a) - 0.5) * rng.uniform(-5, 5)
            x += w
    d = d + g * 1.5
    j = np.clip(1 - (d - 2) / 4, 0, 1)
    save("stone", 0.78 + shade + f * 0.035 + g * 0.025 - j * 0.38, 0.88 + g * 0.02, (h + f * 3 + g * 1.4 + np.clip(d, 0, 10) * 0.7) * (1 - j) - j * 5, 0.5)


def concrete():
    rng = np.random.default_rng(31)
    big, mid, fine = noise(rng, 2.8), noise(rng, 2, low=5), noise(rng, 0.8, low=60)
    pit = np.clip(noise(rng, 0.9, low=25, high=120) - 2.7, 0, 1)
    save("concrete", 0.8 + big * 0.028 + mid * 0.018 + fine * 0.01 - pit * 0.25, 0.62 + big * 0.045 + mid * 0.02, mid * 0.5 + fine * 0.12 - pit * 3, 0.4)


def plaster():
    rng = np.random.default_rng(32)
    a, b = noise(rng, 3, high=60), noise(rng, 3, high=60)
    f = warp(noise(rng, 2.3, 0.7, 1.3, high=160), a * 30, b * 30)
    g = warp(noise(rng, 2, low=6, high=300), b * 20, a * 20)
    save("plaster", 0.8 + f * 0.032 + g * 0.012, 0.6 - f * 0.05, f * 1.1 + g * 0.6, 0.35)


def paint():
    rng = np.random.default_rng(33)
    save("paint", 0.8 + noise(rng, 3, high=20) * 0.003, 0.82, noise(rng, 0.8, low=40, high=170) * 0.32, 0.5)


def carpet():
    rng = np.random.default_rng(34)
    n = 128  # tufts each way, a little out of line
    q = S / n
    jx, jy = (rng.uniform(-0.28, 0.28, (n, n)).astype(np.float32) for _ in range(2))
    near = np.full((S, S), 1e9, np.float32)
    cx, cy = (X // q).astype(int), (Y // q).astype(int)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            i, k = (cx + a) % n, (cy + b) % n
            near = np.minimum(near, np.hypot(X + 0.5 - (cx + a + 0.5 + jx[k, i]) * q, Y + 0.5 - (cy + b + 0.5 + jy[k, i]) * q))
    dome = np.sqrt(np.clip(1 - (near / (q * 0.62)) ** 2, 0, 1))
    fuzz, big = noise(rng, 0.5, low=120), noise(rng, 2.4)
    save("carpet", 0.55 + dome * 0.27 + fuzz * 0.04 + big * 0.02, 1.0, dome * 3.4 + fuzz * 0.7, 0.55)


def fabric():
    """A plain weave, used on furniture and for wall covering."""
    rng = np.random.default_rng(35)
    n = 160
    u, v = X / S * n * np.pi, Y / S * n * np.pi
    slub = noise(rng, 1.0, 0.1, 1, low=2), noise(rng, 1.0, 1, 0.1, low=2)
    warpy = (np.floor(X / S * n) + np.floor(Y / S * n)) % 2
    h = np.where(warpy > 0, np.abs(np.sin(v)) * (1 + slub[0] * 0.2), np.abs(np.sin(u)) * (1 + slub[1] * 0.2))
    save("fabric", 0.66 + h * 0.18 + np.where(warpy > 0, slub[0], slub[1]) * 0.028, 0.95, h * 2.2, 0.5)


def metal():
    rng = np.random.default_rng(36)
    f = noise(rng, 0.8, 0.02, 1, low=0.5)
    save("metal", 0.8 + f * 0.02, 0.32 + f * 0.05, f * 0.15, 0.4)


def leather():
    rng = np.random.default_rng(37)
    n = 2600
    px, py = rng.uniform(0, S, n), rng.uniform(0, S, n)
    seed = np.ones((S * 3, S * 3), bool)
    for a in range(3):
        for b in range(3):
            seed[(py + a * S).astype(int), (px + b * S).astype(int)] = False
    dist, (iy, ix) = distance_transform_edt(seed, return_indices=True)
    m = slice(S, 2 * S)
    lab = (iy[m, m] % S) * S + ix[m, m] % S
    edge = (lab != np.roll(lab, 1, 0)) | (lab != np.roll(lab, 1, 1))
    crease = np.clip(gaussian_filter(edge.astype(np.float32), 1.3, mode="wrap") * 2.4, 0, 1)
    big = noise(rng, 2.6)
    save("leather", 0.81 + big * 0.02 - crease * 0.1, 0.42 + crease * 0.2 + big * 0.02, -crease * 2.4 + big * 0.6, 0.5)


ALL = {
    "marble": marble, "travertine": travertine, "granite": granite, "slate": slate, "terrazzo": terrazzo, "hexagon": hexagon,
    "tile": lambda: tiles("tile", 9, 6, 3, 0.012, 0.004, 0.24, 0.12),
    "zellige": lambda: tiles("zellige", 10, 8, 2.5, 0.075, 0.03, 0.14, 0.55),
    "terracotta": lambda: tiles("terracotta", 11, 6, 6, 0.075, 0.03, 0.78, 0.3),
    "wood": lambda: boards("wood", 41, planks, 2.2), "herringbone": lambda: boards("herringbone", 42, herring, 0.96, 0.07),
    "panel": lambda: boards("panel", 43, panels, 1.6, 0.045, 8, 0.5), "grain": veneer, "slab": slab, "oakpanel": oakpanel, "georug": georug,
    "brick": brick, "subway": subway, "stone": stone, "concrete": concrete, "plaster": plaster, "paint": paint,
    "carpet": carpet, "fabric": fabric, "metal": metal, "leather": leather,
}
for name in sys.argv[1:] or ALL:
    ALL[name]()
