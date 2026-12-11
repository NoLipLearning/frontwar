#!/usr/bin/env python3
"""FrontWar map textures, generated entirely in code.

Every texture is seamless: all noise is built in the frequency domain (FFT-filtered
white noise tiles by construction), all distance fields use wrapped (toroidal)
distances, every sine pattern uses whole-number wave vectors, and every stroke is
drawn again at +-size offsets so it wraps across the edges.

Usage:  python3 textures.py [out_dir]
Writes ten textures plus _preview-tiled.png (each texture tiled 2x2).
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
    os.path.dirname(os.path.abspath(__file__)), '..', 'textures')

# ---------------------------------------------------------------- palette
def hexc(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)])

PAPER = hexc('#E9DFC7'); PAPER_D = hexc('#CDBF9F'); INK = hexc('#2B2A26')
FGREY = hexc('#6E7366'); OLIVE = hexc('#5F6B3A'); STEEL = hexc('#3E4650')
SEA = hexc('#2F4250'); BRASS = hexc('#B8913A'); RUST = hexc('#8A4B2F')

# ---------------------------------------------------------------- periodic noise
def freq_grid(n):
    f = np.fft.fftfreq(n) * n
    fx, fy = np.meshgrid(f, f)
    return fx, fy, np.sqrt(fx * fx + fy * fy)

def fft_noise(n, seed, fmin=1.0, fmax=None, beta=1.0, aniso=None):
    """Band-limited 1/f^beta noise, zero mean, unit std. Tiles perfectly.
    aniso=(angle, ratio) stretches the spectrum to make streaky noise."""
    rng = np.random.default_rng(seed)
    w = rng.standard_normal((n, n))
    fx, fy, r = freq_grid(n)
    if aniso is not None:
        a, k = aniso
        u = fx * np.cos(a) + fy * np.sin(a)
        v = -fx * np.sin(a) + fy * np.cos(a)
        r = np.sqrt(u * u + (v * k) ** 2)
    fmax = fmax or n / 2
    amp = np.where(r > 0, np.maximum(r, 1e-6) ** -beta, 0.0)
    # soft band edges
    lo = np.clip((r - fmin * 0.7) / (fmin * 0.3 + 1e-6), 0, 1)
    hi = np.clip((fmax * 1.3 - r) / (fmax * 0.3 + 1e-6), 0, 1)
    amp *= lo * hi
    out = np.real(np.fft.ifft2(np.fft.fft2(w) * amp))
    out -= out.mean()
    return out / (out.std() + 1e-9)

def fbm(n, seed, base=2, octaves=6, gain=0.5, beta=0.0):
    tot = np.zeros((n, n)); a = 1.0; s = 0.0
    for o in range(octaves):
        f = base * 2 ** o
        if f > n / 2: break
        tot += a * fft_noise(n, seed + o * 101, f, f * 2, beta)
        s += a; a *= gain
    return tot / s

def norm01(a):
    a = a - a.min()
    return a / (a.max() + 1e-9)

def blur(a, r):
    """Periodic gaussian blur via FFT (sigma r px)."""
    n = a.shape[0]
    fx, fy, rr = freq_grid(n)
    g = np.exp(-2 * (np.pi * r * rr / n) ** 2)
    if a.ndim == 2:
        return np.real(np.fft.ifft2(np.fft.fft2(a) * g))
    return np.stack([blur(a[..., c], r) for c in range(a.shape[2])], -1)

def sample(f, x, y):
    """Bilinear sample with wrap-around."""
    n = f.shape[0]
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int)
    tx = x - x0; ty = y - y0
    x0 %= n; y0 %= n; x1 = (x0 + 1) % n; y1 = (y0 + 1) % n
    if f.ndim == 3:
        tx = tx[..., None]; ty = ty[..., None]
    a = f[y0, x0] * (1 - tx) + f[y0, x1] * tx
    b = f[y1, x0] * (1 - tx) + f[y1, x1] * tx
    return a * (1 - ty) + b * ty

def warp(f, dx, dy):
    n = f.shape[0]
    yy, xx = np.mgrid[0:n, 0:n].astype(float)
    return sample(f, xx + dx, yy + dy)

def grad(h):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    return gx, gy

def hillshade(h, z=1.0, alt=0.55):
    """Lambert shade, light from the top left (image coords, y down)."""
    gx, gy = grad(h * z)
    nx, ny, nz = -gx, -gy, np.ones_like(h)
    l = np.array([-1.0, -1.0, alt * 2.2]); l /= np.linalg.norm(l)
    d = (nx * l[0] + ny * l[1] + nz * l[2]) / np.sqrt(nx * nx + ny * ny + 1)
    flat = l[2]
    return d / flat  # 1.0 on flat ground, >1 lit, <1 shaded

def ramp(t, stops):
    t = np.clip(t, 0, 1)
    xs = [s[0] for s in stops]
    return np.stack([np.interp(t, xs, [s[1][c] for s in stops]) for c in range(3)], -1)

def mix(a, b, m):
    if np.ndim(m) == 2: m = m[..., None]
    return a * (1 - m) + b * m

def contrast(img, k, centre=None):
    c = img.reshape(-1, 3).mean(0) if centre is None else centre
    return c + (img - c) * k

def grain(n, seed, amt):
    return fft_noise(n, seed, n / 6, n / 2, 0.0) * amt

def voronoi(n, pts, x=None, y=None):
    """Wrapped Voronoi: nearest id, d1, d2 for every pixel."""
    if x is None:
        y, x = np.mgrid[0:n, 0:n].astype(float)
    d1 = np.full(x.shape, 1e9); d2 = np.full(x.shape, 1e9); idx = np.zeros(x.shape, int)
    for i, (px, py) in enumerate(pts):
        dx = np.abs(x - px); dx = np.minimum(dx, n - dx)
        dy = np.abs(y - py); dy = np.minimum(dy, n - dy)
        d = np.sqrt(dx * dx + dy * dy)
        closer = d < d1
        d2 = np.where(closer, d1, np.minimum(d2, d))
        idx = np.where(closer, i, idx)
        d1 = np.where(closer, d, d1)
    return idx, d1, d2


def fft_upsample(a, f=2):
    """Band-limited (periodic) upsampling by zero-padding the spectrum."""
    n = a.shape[0]; m = n * f
    F = np.fft.fftshift(np.fft.fft2(a))
    G = np.zeros((m, m), complex)
    o = (m - n) // 2
    G[o:o + n, o:o + n] = F
    return np.real(np.fft.ifft2(np.fft.ifftshift(G))) * f * f

def erode(h, iters=120, k=0.04, m=0.5, diff=0.012, outlets=8, tree_every=2):
    """Stream-power erosion on a torus. Drainage comes from a priority flood
    (from a few low outlets), so water crosses basins instead of pooling and
    every valley joins a branching network. All neighbour lookups wrap, so the
    result stays seamless."""
    import heapq
    import random
    rnd = random.Random(7)
    n = h.shape[0]; N2 = n * n
    offs = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    nb = []
    for y in range(n):
        for x in range(n):
            nb.append([((y + a) % n) * n + (x + b) % n for a, b in offs])
    dl = [np.hypot(a, b) for a, b in offs]
    # outlets: lowest points of the broad shape, kept apart
    hb = blur(h, n / 24).ravel()
    cand = np.argsort(hb).tolist(); outs = []
    for c in cand:
        cy, cx = divmod(c, n)
        ok = True
        for o in outs:
            oy, ox = divmod(o, n)
            dy = min(abs(cy - oy), n - abs(cy - oy)); dx = min(abs(cx - ox), n - abs(cx - ox))
            if dy * dy + dx * dx < (n / 4) ** 2: ok = False; break
        if ok: outs.append(c)
        if len(outs) >= outlets: break
    rec = None
    for it in range(iters):
        hf = h.ravel().tolist()
        if it % tree_every == 0:
            rec = [-1] * N2; rd = [1.0] * N2; done = [False] * N2; order = []
            pq = [(hf[o], o) for o in outs]
            for o in outs: rec[o] = o; done[o] = True
            heapq.heapify(pq)
            while pq:
                e, c = heapq.heappop(pq)
                order.append(c)
                for j, q in enumerate(nb[c]):
                    if not done[q]:
                        done[q] = True; rec[q] = c; rd[q] = dl[j]
                        heapq.heappush(pq, (max(hf[q], e + 1e-4 + rnd.random() * 2e-3), q))
        A = [1.0] * N2
        for c in reversed(order):
            r = rec[c]
            if r != c: A[r] += A[c]
        A = np.array(A).reshape(n, n)
        # implicit (Braun-Willett) stream-power step: stable for any step size
        K = (k * A.ravel() ** m / np.array(rd)).tolist()
        hn_ = hf[:]
        for c in order:
            r = rec[c]
            if r != c and hf[c] > hn_[r]:
                hn_[c] = (hf[c] + K[c] * hn_[r]) / (1 + K[c])
        h = np.array(hn_).reshape(n, n)
        h = h + diff * (np.roll(h, 1, 0) + np.roll(h, -1, 0) + np.roll(h, 1, 1) + np.roll(h, -1, 1) - 4 * h)
    return h

# ---------------------------------------------------------------- wrapped strokes
class Strokes:
    """Antialiased stroke layer (supersampled), every shape wraps across edges."""
    def __init__(self, n, ss=3):
        self.n = n; self.ss = ss
        self.im = Image.new('L', (n * ss, n * ss), 0)
        self.d = ImageDraw.Draw(self.im)

    def _offsets(self, xs, ys, pad):
        n = self.n
        ox = [0]; oy = [0]
        if min(xs) - pad < 0: ox.append(n)
        if max(xs) + pad > n: ox.append(-n)
        if min(ys) - pad < 0: oy.append(n)
        if max(ys) + pad > n: oy.append(-n)
        return [(a, b) for a in ox for b in oy]

    def line(self, pts, width=1.0, value=255):
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        s = self.ss
        for ox, oy in self._offsets(xs, ys, width + 2):
            q = [((x + ox) * s, (y + oy) * s) for x, y in pts]
            self.d.line(q, fill=int(value), width=max(1, int(round(width * s))), joint='curve')

    def ellipse(self, cx, cy, rx, ry, value=255):
        s = self.ss
        for ox, oy in self._offsets([cx - rx, cx + rx], [cy - ry, cy + ry], 2):
            self.d.ellipse([(cx - rx + ox) * s, (cy - ry + oy) * s,
                            (cx + rx + ox) * s, (cy + ry + oy) * s], fill=int(value))

    def polygon(self, pts, value=255):
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        s = self.ss
        for ox, oy in self._offsets(xs, ys, 2):
            self.d.polygon([((x + ox) * s, (y + oy) * s) for x, y in pts], fill=int(value))

    def rect(self, x0, y0, x1, y1, value=255):
        self.polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], value)

    def array(self):
        im = self.im.resize((self.n, self.n), Image.LANCZOS)
        return np.asarray(im, float) / 255.0

def ink(img, mask, color, opacity):
    return mix(img, np.broadcast_to(color, img.shape), np.clip(mask * opacity, 0, 1))

# ================================================================= textures
N = 512

def t_plains():
    n = N; rng = np.random.default_rng(11)
    y, x = np.mgrid[0:n, 0:n].astype(float)
    # districts with their own field orientation (warped wrapped Voronoi)
    wx = fft_noise(n, 12, 1, 6, 1.0) * 22; wy = fft_noise(n, 13, 1, 6, 1.0) * 22
    dpts = rng.uniform(0, n, (9, 2))
    did, dd1, dd2 = voronoi(n, dpts, (x + wx) % n, (y + wy) % n)
    tones = np.array([hexc(c) for c in ['#BDB48A', '#B0AE80', '#A6A77A', '#C2B58C', '#A9A27A',
                                         '#B8B188', '#9FA276', '#C6BC95', '#B3A57E', '#ABAE84']])
    P = 13
    img = np.zeros((n, n, 3)); edge = np.zeros((n, n)); stripe = np.zeros((n, n))
    vecs = [(1, 0), (0, 1), (2, 1), (1, 2), (1, -2), (2, -1), (3, 1), (1, 3), (3, -1)]
    jit_u = fft_noise(n, 18, 1, 5, 1.2) * 0.005; jit_v = fft_noise(n, 19, 1, 5, 1.2) * 0.005
    for j in range(len(dpts)):
        m = did == j
        kx, ky = vecs[rng.integers(len(vecs))]
        su = P * int(rng.integers(1, 3)); sv = P * int(rng.integers(1, 3))
        if (kx * kx + ky * ky) > 4: su, sv = P, P
        u = (kx * x + ky * y) / n + jit_u + rng.uniform()
        v = (-ky * x + kx * y) / n + jit_v + rng.uniform()
        iu = np.floor(u * su).astype(int); iv = np.floor(v * sv).astype(int)
        T = rng.integers(0, len(tones), (P, P))
        # merge neighbouring parcels now and then (no hedge between them)
        # merge random neighbouring parcels (union-find on the P x P torus grid)
        par = list(range(P * P))
        def root(i):
            while par[i] != i:
                par[i] = par[par[i]]; i = par[i]
            return i
        mu = rng.uniform(0, 1, (P, P)) < 0.45   # cell (a-1, b) joined to (a, b)
        mv = rng.uniform(0, 1, (P, P)) < 0.0    # cell (a, b-1) joined to (a, b)
        for aa in range(P):
            for bb in range(P):
                if mu[aa, bb]: par[root(((aa - 1) % P) * P + bb)] = root(aa * P + bb)
                if mv[aa, bb]: par[root(aa * P + (bb - 1) % P)] = root(aa * P + bb)
        roots = np.array([root(i) for i in range(P * P)]).reshape(P, P)
        Tr = rng.integers(0, len(tones), P * P)
        cell = Tr[roots[iu % P, iv % P]]
        img[m] = tones[cell[m]]
        L = np.sqrt(kx * kx + ky * ky)
        fu = u * su % 1; fv = v * sv % 1
        du = np.minimum(fu, 1 - fu) * n / (L * su); dv = np.minimum(fv, 1 - fv) * n / (L * sv)
        bu = np.where(fu < 0.5, iu, iu + 1) % P; bv = np.where(fv < 0.5, iv, iv + 1) % P
        e = np.maximum(np.clip(1 - du / 0.9, 0, 1) * ~mu[bu, iv % P],
                       np.clip(1 - dv / 0.9, 0, 1) * ~mv[iu % P, bv])
        edge[m] = e[m]
        # plough furrows along the long side of each field
        fur = np.cos(2 * np.pi * (u * su * 9))
        stripe[m] = (fur * (rng.uniform(0, 1, P * P) < 0.55)[roots[iu % P, iv % P]])[m]
    img *= (1 + 0.03 * stripe)[..., None]
    # district boundaries are roads/hedges too
    dedge = np.clip(1 - (dd2 - dd1) / 1.4, 0, 1)
    edge = np.maximum(edge, dedge)
    img = ink(img, edge, hexc('#7C7D58'), 0.5)
    # small copses along some hedges
    cop = np.clip(fft_noise(n, 20, 30, 120, 0.5) - 1.3, 0, 1) * blur(edge, 1.5) * 3
    img = ink(img, np.clip(cop, 0, 1), hexc('#6B7350'), 0.6)
    img *= (1 + 0.035 * fbm(n, 14, 8, 5))[..., None]
    drift = fft_noise(n, 15, 1, 4, 1.0)
    img = mix(img, img * np.array([0.95, 1.0, 0.93]), np.clip(drift * 0.35 + 0.3, 0, 1))
    h = fft_noise(n, 16, 2, 7, 1.5)
    img *= (1 + (hillshade(h, 2.0) - 1) * 0.5)[..., None]
    img *= (1 + grain(n, 17, 0.018))[..., None]
    return contrast(img, 0.8)

def t_hills():
    n = N; m = n // 2
    # eroded, then strongly diffused: rounded hills cut by soft branching valleys
    h0 = fft_noise(m, 21, 2, 6, 1.4) + fft_noise(m, 22, 6, 16, 1.0) * 0.25
    h = erode(h0 * 12, 50, 0.025, 0.5, 0.08)
    h = fft_upsample(h, 2)
    h = norm01(blur(h, 1.5))
    hs = hillshade(h, 28)
    base = ramp(norm01(h), [(0, hexc('#A3A578')), (0.5, hexc('#B1AD84')),
                            (1, hexc('#BFB590'))])
    img = base * (1 + (np.clip(hs, 0.3, 1.6) - 1) * 0.5)[..., None]
    # faint form lines (contours) every so often, old staff map style
    hn = norm01(h) * 7
    fr = np.abs(hn - np.round(hn))
    gx, gy = grad(hn); g = np.sqrt(gx * gx + gy * gy) + 1e-4
    cl = np.clip(1 - fr / (g * 0.9), 0, 1)
    img = ink(img, cl, hexc('#8B7A55'), 0.22)
    img *= (1 + 0.03 * fbm(n, 25, 10, 5))[..., None]
    img *= (1 + grain(n, 26, 0.015))[..., None]
    return contrast(img, 0.9)

def t_mountain():
    n = N; rng = np.random.default_rng(31)
    # massifs (low frequency) carrying ridged noise: sharp crests, branching spurs
    m = n // 2
    h0 = (fft_noise(m, 30, 1, 5, 1.2) + fft_noise(m, 31, 5, 16, 1.0) * 0.35
          + fft_noise(m, 32, 16, 64, 1) * 0.06)
    h = erode(h0 * 20, 120, 0.05, 0.5, 0.012)
    h = fft_upsample(h, 2)
    h = norm01(h) + 0.004 * fft_noise(n, 33, 40, 200, 0.5)
    h = blur(h, 0.6)
    hn = norm01(h)
    hs = hillshade(hn, 45)
    base = ramp(hn, [(0, hexc('#A29B82')), (0.5, hexc('#B0A88E')),
                     (0.85, hexc('#C2B9A0')), (1, hexc('#D6CDB5'))])
    img = base * (1 + (np.clip(hs, 0.4, 1.5) - 1) * 0.45)[..., None]
    # hachures: short strokes down the fall line, longer and heavier on steep ground,
    # darker on the side turned away from the light (Lehmann-style)
    gx, gy = grad(hn * 60)
    slope = np.sqrt(gx * gx + gy * gy)
    sm = blur(slope, 1.2)
    thr = np.percentile(sm, 12)
    st = Strokes(n, 3)
    step = 3.6
    for gyi in np.arange(0, n, step):
        for gxi in np.arange(0, n, step):
            px = (gxi + rng.uniform(-1.2, 1.2)) % n; py = (gyi + rng.uniform(-1.2, 1.2)) % n
            ix, iy = int(px) % n, int(py) % n
            s = sm[iy, ix]
            if s < thr: continue
            dx, dy = gx[iy, ix], gy[iy, ix]; ln = np.hypot(dx, dy) + 1e-6
            dx /= ln; dy /= ln
            sn = min((s - thr) / (np.percentile(sm, 97) - thr), 1.0)
            L = 2.0 + sn * 3.8
            shade = hs[iy, ix]
            v = np.clip(60 + sn * 90 + (1 - shade) * 200, 30, 255)
            w = 0.4 + sn * 0.5
            st.line([(px + dx * L * 0.5, py + dy * L * 0.5), (px - dx * L * 0.5, py - dy * L * 0.5)],
                    width=w, value=v)
    hach = st.array()
    img = ink(img, hach, hexc('#4E4636'), 0.6)
    # crest lines: light highlight along ridges
    ridge = np.clip((hn - blur(hn, 2.5)) * 25, 0, 1)
    img = ink(img, ridge, hexc('#E6DEC8'), 0.35)
    img *= (1 + grain(n, 42, 0.02))[..., None]
    return contrast(img, 0.9)

def t_desert():
    n = N
    y, x = np.mgrid[0:n, 0:n].astype(float)
    # dune ridges: warped whole-number waves, asymmetric profile (gentle windward, steep lee)
    wx = fft_noise(n, 51, 1, 3, 1.4) * 26 + fft_noise(n, 52, 3, 8, 1.2) * 2
    k = 9
    ph = ((k * y + 2 * x) / n + wx / n * k * 0.8) % 1.0
    prof = np.where(ph < 0.8, ph / 0.8, (1 - ph) / 0.2)
    amp = np.clip(0.5 + 0.6 * fft_noise(n, 53, 1, 5, 1), 0, 1)
    h = prof * amp + 0.25 * fft_noise(n, 54, 3, 10, 1.3)
    h = blur(h, 1.2)
    hs = hillshade(h, 4.5)
    base = ramp(norm01(fft_noise(n, 55, 1, 6, 1.2)),
                [(0, hexc('#C9B78F')), (0.5, hexc('#D1C19B')), (1, hexc('#D8CAA6'))])
    img = base * (1 + (hs - 1) * 0.45)[..., None]
    # faint crest lines
    crest = np.clip(1 - np.abs(ph - 0.8) / 0.02, 0, 1) * amp
    img = ink(img, blur(crest, 0.6), hexc('#9C8358'), 0.18)
    # wind ripples on the sand
    rip = np.cos(2 * np.pi * (60 * y + 14 * x) / n + fft_noise(n, 56, 3, 12, 1) * 3)
    img *= (1 + 0.012 * rip)[..., None]
    # patches of dry stony ground (serir) with speckle
    pat = fft_noise(n, 57, 2, 8, 1.2) + 0.3 * fft_noise(n, 58, 8, 30, 1)
    m = np.clip((pat - 0.6) * 1.5, 0, 1)
    stony = base * np.array([0.94, 0.92, 0.89])
    img = mix(img, stony, m * 0.55)
    gravel = np.clip(fft_noise(n, 59, 80, 256, 0) - 1.6, 0, 1) * m
    img = ink(img, gravel, hexc('#8C7B5E'), 0.6)
    img *= (1 + grain(n, 60, 0.02))[..., None]
    return contrast(img, 0.85)

def t_tundra():
    n = N; rng = np.random.default_rng(61)
    base = ramp(norm01(fbm(n, 62, 2, 4)), [(0, hexc('#8E8D74')), (0.5, hexc('#9D9A80')),
                                           (1, hexc('#AFA88E'))])
    # frost polygons: faint wrapped Voronoi cracks
    pts = rng.uniform(0, n, (260, 2))
    wx = fft_noise(n, 63, 3, 10, 1) * 3; wy = fft_noise(n, 64, 3, 10, 1) * 3
    y, x = np.mgrid[0:n, 0:n].astype(float)
    _, d1, d2 = voronoi(n, pts, (x + wx) % n, (y + wy) % n)
    poly = np.clip(1 - (d2 - d1) / 1.5, 0, 1)
    img = ink(base, poly, hexc('#6C6A58'), 0.25)
    # scrub: dark speckle clusters
    sc = fft_noise(n, 65, 40, 256, 0.3)
    cl = np.clip(fft_noise(n, 66, 3, 12, 1) * 0.8 + 0.2, 0, 1)
    scrub = np.clip((sc - 1.0) * 1.2, 0, 1) * cl
    img = ink(img, scrub, hexc('#5E5F45'), 0.5)
    # rusty lichen tint
    lich = np.clip(fft_noise(n, 67, 4, 16, 1) - 0.5, 0, 1)
    img = mix(img, img * np.array([1.05, 0.97, 0.88]), lich * 0.6)
    # snow lying in hollows: smooth, soft-edged, thinning out at the margins
    h = fft_noise(n, 73, 2, 10, 1.5, aniso=(0.3, 0.6))
    sn = -h + 0.18 * fft_noise(n, 69, 8, 30, 1.0)
    m = np.clip((sn - 0.55) / 0.9, 0, 1)
    m = blur(m * m * (3 - 2 * m), 1.5)                  # smoothstep, then soften
    thin = np.clip(fft_noise(n, 68, 4, 16, 1.0) * 0.15 + 0.9, 0, 1)
    snow = ramp(norm01(fft_noise(n, 72, 4, 20, 1)), [(0, hexc('#CFD2CC')), (1, hexc('#DCDDD5'))])
    img = mix(img, snow, m * thin * 0.55)
    img *= (1 + (hillshade(h, 1.0) - 1) * 0.35)[..., None]
    img *= (1 + grain(n, 74, 0.02))[..., None]
    return contrast(img, 0.85)

def t_marsh():
    n = N; rng = np.random.default_rng(81)
    base = ramp(norm01(fbm(n, 82, 2, 5)), [(0, hexc('#7F8761')), (0.5, hexc('#8E946B')),
                                           (1, hexc('#9EA077'))])
    img = base * (1 + 0.04 * fft_noise(n, 83, 10, 60, 0.5))[..., None]
    # damp darker ground
    damp = np.clip(fft_noise(n, 84, 2, 8, 1.2) * 0.6 + 0.3, 0, 1)
    img = mix(img, img * np.array([0.92, 0.95, 0.95]), damp * 0.5)
    # pools: thresholded warped noise, dark water with pale rim
    p = fft_noise(n, 85, 8, 40, 1.0, aniso=(0.0, 0.45)) + 0.5 * damp
    p = warp(p, fft_noise(n, 86, 3, 8, 1) * 5, fft_noise(n, 87, 3, 8, 1) * 5)
    pool = np.clip((p - 1.6) * 5, 0, 1)
    rim = np.clip((p - 1.4) * 5, 0, 1) - pool
    img = ink(img, rim, hexc('#B3B28E'), 0.45)
    water = ramp(norm01(fft_noise(n, 88, 3, 12, 1)), [(0, hexc('#6A7B74')), (1, hexc('#7A8A80'))])
    img = mix(img, water, pool * 0.8)
    # reed tufts: the old map marsh sign (a short dash with a fan of strokes above it)
    st = Strokes(n, 3)
    cnt = 0
    while cnt < 230:
        px, py = rng.uniform(0, n, 2)
        if pool[int(py), int(px)] > 0.2: continue
        cnt += 1
        sz = rng.uniform(4.5, 6.5)
        st.line([(px - sz * 1.2, py), (px + sz * 1.2, py)], 1.0, 220)
        for a in (-0.55, -0.25, 0.0, 0.25, 0.55):
            a2 = a + rng.uniform(-0.08, 0.08)
            st.line([(px + a * sz * 0.5, py - 0.4),
                     (px + np.sin(a2) * sz * 1.2, py - np.cos(a2) * sz * 1.2)], 0.8, 225)
    for _ in range(420):  # loose water dashes
        px, py = rng.uniform(0, n, 2)
        L = rng.uniform(3, 7)
        st.line([(px - L, py), (px + L, py)], 0.8, 150)
    img = ink(img, st.array(), hexc('#3F4A33'), 0.7)
    img *= (1 + grain(n, 90, 0.015))[..., None]
    return contrast(img, 0.88)

def t_ice():
    n = N; rng = np.random.default_rng(91)
    base = ramp(norm01(fbm(n, 92, 1, 4)), [(0, hexc('#C8CFCF')), (0.5, hexc('#D4D9D6')),
                                           (1, hexc('#E0E2DC'))])
    # sastrugi: wind-streaked snow
    streak = fft_noise(n, 93, 3, 60, 1.0, aniso=(0.35, 4.0))
    img = base * (1 + 0.012 * streak)[..., None]
    h = fft_noise(n, 94, 2, 8, 1.5)
    img *= (1 + (hillshade(h, 1.2) - 1) * 0.5)[..., None]
    # cracks: edges of two warped Voronoi diagrams at different scales
    y, x = np.mgrid[0:n, 0:n].astype(float)
    cracks = np.zeros((n, n))
    for (cnt, wamp, wid, op, seed) in [(22, 3, 1.1, 0.75, 95), (90, 1.5, 0.8, 0.4, 96)]:
        pts = np.random.default_rng(seed).uniform(0, n, (cnt, 2))
        wx = fft_noise(n, seed + 10, 3, 14, 1) * wamp + fft_noise(n, seed + 12, 30, 90, 1) * 0.8
        wy = fft_noise(n, seed + 11, 3, 14, 1) * wamp + fft_noise(n, seed + 13, 30, 90, 1) * 0.8
        _, d1, d2 = voronoi(n, pts, (x + wx) % n, (y + wy) % n)
        e = np.clip(1 - (d2 - d1) / wid, 0, 1)
        frag = np.clip(fft_noise(n, seed + 20, 2, 10, 1) * 1.2 + 0.7, 0, 1)  # broken lines
        cracks = np.maximum(cracks, e * op * frag)
    img = ink(img, cracks, hexc('#6F8790'), 0.9)
    # pale lit lip on one side of each crack (top-left light)
    lip = np.roll(np.roll(cracks, 1, 0), 1, 1) - cracks
    img = ink(img, np.clip(lip, 0, 1), hexc('#F4F5F0'), 0.5)
    # blue tint in hollows
    img = mix(img, img * np.array([0.95, 0.985, 1.02]), np.clip(-h * 0.4 + 0.2, 0, 1))
    img *= (1 + grain(n, 97, 0.012))[..., None]
    return contrast(img, 0.9)

def _urban_plan(n, seed):
    """One block plan (BSP of the whole tile) -> roof, park, yard and tone layers."""
    rng = np.random.default_rng(seed)
    lots = []
    def split(x0, y0, x1, y1, depth):
        w, h = x1 - x0, y1 - y0
        if (w < 15 and h < 15) or depth > 12 or (depth > 7 and rng.uniform() < 0.15):
            lots.append((x0, y0, x1, y1, depth)); return
        street = max(1.1, 2.8 - depth * 0.3)
        if w > h * rng.uniform(0.8, 1.25):
            c = x0 + w * rng.uniform(0.35, 0.65)
            split(x0, y0, c - street / 2, y1, depth + 1); split(c + street / 2, y0, x1, y1, depth + 1)
        else:
            c = y0 + h * rng.uniform(0.35, 0.65)
            split(x0, y0, x1, c - street / 2, depth + 1); split(x0, c + street / 2, x1, y1, depth + 1)
    split(1.4, 1.4, n - 1.4, n - 1.4, 0)
    roof = Strokes(n, 3); park = Strokes(n, 3); yard = Strokes(n, 3); tone = Strokes(n, 3)
    for (x0, y0, x1, y1, d) in lots:
        if x1 - x0 < 2 or y1 - y0 < 2: continue
        if rng.uniform() < 0.06 and (x1 - x0) * (y1 - y0) > 120:
            park.rect(x0, y0, x1, y1); continue
        roof.rect(x0, y0, x1, y1)                      # perimeter block ...
        tone.rect(x0, y0, x1, y1, rng.uniform(60, 255))
        m = min(x1 - x0, y1 - y0)
        if m > 8:                                       # ... with an inner courtyard
            b = rng.uniform(2.2, 3.0)
            yard.rect(x0 + b, y0 + b, x1 - b, y1 - b)
        if m > 5:                                       # house divisions on the frontage
            for xx in np.arange(x0 + rng.uniform(2, 4), x1, rng.uniform(2.5, 4.5)):
                yard.line([(xx, y0), (xx, y0 + 0.9)], 0.5, 120)
                yard.line([(xx, y1), (xx, y1 - 0.9)], 0.5, 120)
    oy, ox = rng.integers(0, n, 2)                      # each plan shifted differently
    return [np.roll(np.roll(L.array(), oy, 0), ox, 1) for L in (roof, park, yard, tone)]

def t_urban():
    n = N; rng = np.random.default_rng(101)
    # quarters (warped, wrapped Voronoi), each with its own block plan, so no street
    # runs right across the tile and nothing lines up from one tile to the next
    y, x = np.mgrid[0:n, 0:n].astype(float)
    wx = fft_noise(n, 108, 1, 4, 1.4) * 8; wy = fft_noise(n, 109, 1, 4, 1.4) * 8
    qpts = rng.uniform(0, n, (7, 2))
    qid, qd1, qd2 = voronoi(n, qpts, (x + wx) % n, (y + wy) % n)
    R = np.zeros((n, n)); P = np.zeros((n, n)); Y = np.zeros((n, n)); T = np.zeros((n, n))
    for j in range(len(qpts)):
        r_, p_, y_, t_ = _urban_plan(n, 1000 + j)
        m = (qid == j)
        R[m] = r_[m]; P[m] = p_[m]; Y[m] = y_[m]; T[m] = t_[m]
    # boulevards between quarters, gently curving
    A = np.clip(1 - (qd2 - qd1 - 1.8) / 1.0, 0, 1)
    R = R * (1 - A); P = P * (1 - A)
    street = hexc('#C9BFA3')
    img = np.broadcast_to(street, (n, n, 3)).copy()
    roofc = mix(np.broadcast_to(hexc('#8E8574'), (n, n, 3)),
                np.broadcast_to(hexc('#9A8C78'), (n, n, 3)), T)
    roofc = mix(roofc, roofc * np.array([1.04, 0.95, 0.9]), np.clip(fft_noise(n, 102, 3, 10, 1) * 0.5, 0, 1))
    img = mix(img, roofc, R)
    img = mix(img, np.broadcast_to(hexc('#B2AA8E'), (n, n, 3)), Y * R * 0.8)
    img = mix(img, np.broadcast_to(hexc('#8D9468'), (n, n, 3)), P)
    # tree speckle in parks and courtyards
    trees = np.clip(fft_noise(n, 103, 60, 256, 0.2) - 0.6, 0, 1)
    img = ink(img, trees * (P + Y * R * 0.5), hexc('#5C6A45'), 0.7)
    # soft relief of the building mass (periodic, so the shadow wraps cleanly)
    hmass = blur(R * (1 - Y * 0.8), 0.9)
    img *= (1 + (hillshade(hmass, 1.6) - 1) * 0.45)[..., None]
    img *= (1 + 0.03 * fbm(n, 104, 4, 5))[..., None]
    img *= (1 + grain(n, 105, 0.015))[..., None]
    out = contrast(img, 0.78)
    return warp(out, fft_noise(n, 106, 1, 5, 1.3) * 3.0, fft_noise(n, 107, 1, 5, 1.3) * 3.0)

def t_sea():
    n = N; rng = np.random.default_rng(111)
    base = ramp(norm01(fbm(n, 112, 1, 4)), [(0, hexc('#293A47')), (0.5, hexc('#2F4250')),
                                            (1, hexc('#364A57'))])
    y, x = np.mgrid[0:n, 0:n].astype(float)
    # engraved swell lines: evenly spaced contours of a gently warped ramp
    lines = 52
    P = fft_noise(n, 113, 1, 4, 1.3) * 0.9 + fft_noise(n, 114, 4, 10, 1) * 0.12
    F = lines * y / n + P
    gx, gy = grad(P); gy = gy + lines / n          # gradient of the periodic part + ramp
    gF = np.sqrt(gx * gx + gy * gy) + 1e-6
    f = F % 1.0
    d = np.minimum(f, 1 - f) / gF                     # true distance to nearest line, px
    width = 0.75 + 0.3 * np.clip(fft_noise(n, 116, 2, 8, 1), -1, 1)
    l = np.clip(1 - d / width, 0, 1)
    # lines fade in and out like a worn plate
    fade = np.clip(fft_noise(n, 117, 3, 14, 1) * 0.9 + 0.35, 0, 1) * np.clip(fft_noise(n, 119, 6, 20, 1) * 1.0 + 1.0, 0, 1)
    img = ink(base, l * fade, hexc('#738999'), 0.75)
    # scattered short wave ticks (curled crests) between lines
    st = Strokes(n, 3)
    for _ in range(170):
        px, py = rng.uniform(0, n, 2)
        L = rng.uniform(3, 7)
        pts = [(px + t * L, py - 1.1 * np.sin(np.pi * (t + 0.5) / 1.0)) for t in np.linspace(-0.5, 0.5, 7)]
        st.line(pts, 0.6, 170)
    img = ink(img, st.array(), hexc('#61788A'), 0.35)
    img *= (1 + grain(n, 118, 0.02))[..., None]
    return contrast(img, 0.95)

def t_paper():
    n = 1024; rng = np.random.default_rng(121)
    img = np.broadcast_to(PAPER, (n, n, 3)).copy()
    # tonal blotches / age
    b = fbm(n, 122, 1, 6, 0.55)
    img = mix(img, np.broadcast_to(PAPER_D, (n, n, 3)), np.clip(b * 0.35 + 0.18, 0, 1))
    # a few soft foxing stains
    st = fft_noise(n, 123, 6, 30, 1.0)
    img = mix(img, img * np.array([0.93, 0.88, 0.8]), np.clip((st - 2.0) * 0.5, 0, 0.5))
    # fibres: short curved strokes, light and dark
    for col, cnt, op, seed in [(hexc('#F6EFDC'), 2600, 0.35, 124), (hexc('#A8977A'), 1500, 0.22, 125)]:
        s = Strokes(n, 2)
        r2 = np.random.default_rng(seed)
        for _ in range(cnt):
            px, py = r2.uniform(0, n, 2); a = r2.uniform(0, np.pi); L = r2.uniform(4, 16)
            c = r2.uniform(-0.4, 0.4)
            pts = [(px + np.cos(a + c * t) * L * t, py + np.sin(a + c * t) * L * t)
                   for t in np.linspace(-0.5, 0.5, 6)]
            s.line(pts, r2.uniform(0.4, 0.8), r2.uniform(120, 255))
        img = ink(img, s.array(), col, op)
    # fine pulp grain
    img *= (1 + fft_noise(n, 126, 100, 512, 0.0) * 0.012 + fft_noise(n, 127, 20, 100, 0.5) * 0.015)[..., None]
    # folds: one across, one down, at the tile middle (a sheet folded in four)
    y, x = np.mgrid[0:n, 0:n].astype(float)
    wear = np.clip(fft_noise(n, 128, 4, 30, 1) * 0.5 + 0.7, 0.2, 1)
    for coord, pos in [(y, n * 0.5 + 0.3), (x, n * 0.5 - 0.2)]:
        d = coord - pos
        crease = np.exp(-(d / 0.9) ** 2)                     # dark valley
        lit = np.exp(-((d + 2.2) / 1.6) ** 2)                # lit flank (towards top-left)
        shade = np.exp(-((d - 2.5) / 2.5) ** 2)              # soft shade side
        broad = np.exp(-(d / 14) ** 2)                       # worn, slightly darker band
        img = ink(img, crease * wear, hexc('#8E7E62'), 0.45)
        img = ink(img, shade * wear, hexc('#B5A584'), 0.25)
        img = ink(img, lit * wear, hexc('#FAF4E4'), 0.45)
        img = ink(img, broad, hexc('#C9B996'), 0.12)
    return contrast(img, 0.9)

def _canopy(n, seed, cmin, cmax, dark, mid, light, clear, clear_amt):
    # tree crowns: fine rounded noise lit from the north-west, with darker gaps between crowns
    crowns = fft_noise(n, seed, cmin, cmax, 0.6) + 0.35 * fft_noise(n, seed + 1, cmin * 2, cmax * 2, 0.4)
    hs = hillshade(crowns * 0.06 * n / 256, 6.0)
    tone = norm01(fft_noise(n, seed + 2, 2, 8, 1.2))
    base = ramp(tone, [(0, hexc(dark)), (0.5, hexc(mid)), (1, hexc(light))])
    img = base * (1 + (np.clip(hs, 0.4, 1.6) - 1) * 0.55)[..., None]
    gaps = np.clip((-crowns - 1.1) * 1.5, 0, 1)
    img = mix(img, img * 0.72, gaps)
    # clearings and meadows
    cl = np.clip((fft_noise(n, seed + 3, 3, 10, 1.0) - clear) * 3, 0, 1)
    img = mix(img, ramp(tone, [(0, hexc('#A7A67A')), (1, hexc('#B4AE84'))]), cl * clear_amt)
    img *= (1 + grain(n, seed + 4, 0.016))[..., None]
    return contrast(img, 0.9)

def t_forest():
    return _canopy(N, 141, 40, 90, '#55663F', '#63744A', '#738256', 1.7, 0.8)

def t_jungle():
    return _canopy(N, 151, 55, 120, '#3F5E3A', '#4C6C40', '#5C7A48', 2.2, 0.6)

TEXTURES = [
    ('terrain-plains', t_plains), ('terrain-hills', t_hills), ('terrain-mountain', t_mountain),
    ('terrain-desert', t_desert), ('terrain-tundra', t_tundra), ('terrain-marsh', t_marsh),
    ('terrain-ice', t_ice), ('terrain-urban', t_urban), ('terrain-forest', t_forest), ('terrain-jungle', t_jungle), ('sea', t_sea), ('paper', t_paper),
]

def seam_score(a):
    """Ratio of the wrap-edge step to the typical neighbour step (about 1 means seamless)."""
    a = a.astype(float)
    inner = np.abs(np.diff(a, axis=1)).mean()
    edge = np.abs(a[:, 0] - a[:, -1]).mean()
    inner_y = np.abs(np.diff(a, axis=0)).mean()
    edge_y = np.abs(a[0] - a[-1]).mean()
    return edge / inner, edge_y / inner_y

def main(only=None):
    os.makedirs(OUT, exist_ok=True)
    tiles = []
    for name, fn in TEXTURES:
        if only and name not in only:
            p = os.path.join(OUT, name + '.png')
            tiles.append((name, np.asarray(Image.open(p).convert('RGB'))))
            continue
        img = np.clip(fn(), 0, 1)
        arr = (img * 255 + 0.5).astype(np.uint8)
        Image.fromarray(arr).save(os.path.join(OUT, name + '.png'), optimize=True)
        sx, sy = seam_score(arr)
        print(f'{name}: {arr.shape[1]}x{arr.shape[0]}  seam x {sx:.2f}  y {sy:.2f}')
        tiles.append((name, arr))
    # 2x2 tiled preview sheet, 5 x 2 cells of 400 px
    cell = 400; gap = 12
    sheet = Image.new('RGB', (5 * cell + 6 * gap, 2 * cell + 3 * gap), (29, 33, 38))
    for i, (name, arr) in enumerate(tiles):
        big = np.tile(arr, (2, 2, 1))
        im = Image.fromarray(big).resize((cell, cell), Image.LANCZOS)
        sheet.paste(im, (gap + (i % 5) * (cell + gap), gap + (i // 5) * (cell + gap)))
    sheet.save(os.path.join(OUT, '_preview-tiled.png'), optimize=True)

if __name__ == '__main__':
    main(sys.argv[2:] or None)
