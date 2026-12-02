"""Measure how far the OSM footprints of the houses on the south side of rue Meilleur are from
the roof edges visible on the Esri World Imagery, and write per-house corrections for prep.py.

For each house, the rear (south) façade edge is the footprint edge whose outward normal points
away from rue Meilleur. Brightness profiles are sampled across that edge (perpendicular to it,
from -5 m to +5 m) at many points along its middle 70 %, averaged, smoothed, and the strongest
roof/yard transition near the current edge gives the measured edge position. The street (north)
façade is measured the same way as a check.

Output: tools/src/meilleur_align.json  {"tile_zoom": z, "houses": {address: {"dx":..,"dy":..,
"south_off": m, "north_off": m, "conf": ..}}, "row_median_south_off": m}
Run:  python tools/align_meilleur.py [--cache DIR]   then   python tools/prep.py
"""
import io, json, math, os, sys, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
site = json.load(open(os.path.join(ROOT, 'data', 'site.json'), encoding='utf-8'))
LAT0, LON0 = site['origin']['lat'], site['origin']['lon']
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
Z = 19  # finest level Esri serves here (z20 returns 'no data' placeholders); same level the app shows
CACHE = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else os.path.join(ROOT, 'tools', '.tilecache')
os.makedirs(CACHE, exist_ok=True)


def xy2ll(x, y):
    return LON0 + x / KX, LAT0 + y / KY


def ll2px(lon, lat, z=Z):
    n = 256 * 2 ** z
    return (lon + 180) / 360 * n, (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n


_tiles = {}


def tile(tx, ty, z=Z):
    k = (z, tx, ty)
    if k in _tiles: return _tiles[k]
    fn = os.path.join(CACHE, f'{z}_{tx}_{ty}.jpg')
    if not os.path.exists(fn):
        url = f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{ty}/{tx}'
        req = urllib.request.Request(url, headers={'User-Agent': 'sunlight-sim-prep/1.0'})
        data = urllib.request.urlopen(req, timeout=30).read()
        open(fn, 'wb').write(data)
    im = np.asarray(Image.open(fn).convert('RGB'), dtype=np.float32)
    if im.std() < 8: raise SystemExit(f'tile {k} looks like a no-data placeholder')
    _tiles[k] = im
    return im


def sample(x, y):
    """bilinear RGB at local metres (x, y)"""
    px, py = ll2px(*xy2ll(x, y))
    x0, y0 = math.floor(px - 0.5), math.floor(py - 0.5)
    fx, fy = px - 0.5 - x0, py - 0.5 - y0
    acc = np.zeros(3)
    for dx, dy, w in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        X, Y = x0 + dx, y0 + dy
        im = tile(X // 256, Y // 256)
        acc += w * im[Y % 256, X % 256]
    return acc


# rue Meilleur centreline
mei = [r['p'] for r in site['roads'] if r.get('n') == 'Rue Meilleur']


def street_side(c):
    """signed side of point c w.r.t. the nearest rue Meilleur segment (+ = left of segment direction)"""
    best = None
    for pl in mei:
        for a, b in zip(pl, pl[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dy * dy
            if L2 < 1e-6: continue
            k = max(0, min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / L2))
            qx, qy = a[0] + k * dx, a[1] + k * dy; d = math.hypot(c[0] - qx, c[1] - qy)
            if best is None or d < best[0]:
                best = (d, dx * (c[1] - a[1]) - dy * (c[0] - a[0]), (qx, qy))
    return best


def edge_offset(a, b, nrm, half=5.0, step=0.1):
    """mean brightness profile across edge a-b (along outward normal nrm), strongest transition."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    ts = np.linspace(0.15, 0.85, max(8, int(L / 0.4)))
    ss = np.arange(-half, half + 1e-9, step)
    prof = np.zeros((len(ts), len(ss)))
    for i, t in enumerate(ts):
        px, py = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        for j, s in enumerate(ss):
            rgb = sample(px + nrm[0] * s, py + nrm[1] * s)
            prof[i, j] = rgb.mean()
    mean = prof.mean(0)
    k = np.ones(5) / 5; sm = np.convolve(mean, k, mode='same')
    grad = np.gradient(sm, step)
    # roof (inside, s<0) to outside: take the strongest |gradient| within +-3.5 m, prefer near 0
    win = np.abs(ss) <= 3.5
    score = np.abs(grad) * win * (1 - 0.08 * np.abs(ss))
    j = int(np.argmax(score))
    conf = float(np.abs(grad[j]) / (np.median(np.abs(grad[win])) + 1e-6))
    return float(ss[j]), conf, mean


houses = {}
profiles = {}  # address -> (south mean profile, north mean profile)
for b in site['buildings']:
    if not b.get('a') or not any('rue Meilleur' in a for a in b['a']) or b.get('e'):
        continue
    sh = b.get('sh', [0, 0])  # measure against the original OSM footprint, not a previous correction
    poly = [[x - sh[0], y - sh[1]] for x, y in b['p']]; c = [sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly)]
    d, side, q = street_side(c)
    if d > 40: continue
    away = [c[0] - q[0], c[1] - q[1]]; al = math.hypot(*away); away = [away[0] / al, away[1] / al]
    if away[1] > 0:  # north of the street: not the south side
        continue
    # footprint is CCW: outward normal of edge a->b is (dy, -dx)
    best_s, best_n = None, None
    for i in range(len(poly)):
        a, bb = poly[i], poly[(i + 1) % len(poly)]
        dx, dy = bb[0] - a[0], bb[1] - a[1]; L = math.hypot(dx, dy)
        if L < 3: continue
        nrm = (dy / L, -dx / L); dot = nrm[0] * away[0] + nrm[1] * away[1]
        if best_s is None or dot * L > best_s[0]: best_s = (dot * L, a, bb, nrm)
        if best_n is None or -dot * L > best_n[0]: best_n = (-dot * L, a, bb, nrm)
    so, sc, sp = edge_offset(best_s[1], best_s[2], best_s[3])
    no, nc, np_ = edge_offset(best_n[1], best_n[2], best_n[3])
    profiles[b['a'][0]] = (sp, np_)
    houses[b['a'][0]] = dict(south_off=round(so, 2), south_conf=round(sc, 1), north_off=round(no, 2), north_conf=round(nc, 1),
                             nx=round(best_s[3][0], 4), ny=round(best_s[3][1], 4))
    print(f"{b['a'][0]:24s} south {so:+5.2f} m (conf {sc:4.1f})   north {no:+5.2f} m (conf {nc:4.1f})")



def avg_edge(profs, step=0.1, half=5.0):
    """edge of the AVERAGE profile (each house's profile normalised first)"""
    ss = np.arange(-half, half + 1e-9, step)
    P = np.array([(p - p.mean()) / (p.std() + 1e-6) for p in profs]).mean(0)
    sm = np.convolve(P, np.ones(5) / 5, mode='same'); g = np.gradient(sm, step)
    win = np.abs(ss) <= 3.5; j = int(np.argmax(np.abs(g) * win))
    return round(float(ss[j]), 2)


def civ(a):
    n = a.split(' ')[0].split('-')[0]
    return int(n) if n.isdigit() else 0


groups = {'all': lambda c: True, '10170-10270': lambda c: c < 10300, '10330-10480': lambda c: 10300 <= c < 10500,
          '10510-10690': lambda c: c >= 10500}
avg = {}
for gname, f in groups.items():
    keys = [a for a in profiles if f(civ(a))]
    avg[gname] = dict(n=len(keys), south=avg_edge([profiles[a][0] for a in keys]), north=avg_edge([profiles[a][1] for a in keys]))
    print(f"average-profile edges {gname:12s} n={len(keys):2d}  south {avg[gname]['south']:+.2f} m  north {avg[gname]['north']:+.2f} m")


def fit_shift(keys, step=0.1, half=5.0, lim=2.5):
    """Translation t along the rear normal that best puts BOTH façades on strong image edges:
    the rear edge moves to s=+t on its profile, the street edge to s=-t on its own profile.
    Each house's |gradient| profile is normalised so every house weighs the same."""
    ss = np.arange(-half, half + 1e-9, step)
    def g(p):
        sm = np.convolve((p - p.mean()) / (p.std() + 1e-6), np.ones(5) / 5, mode='same')
        a = np.abs(np.gradient(sm, step)); return a / (a[np.abs(ss) <= 3.5].max() + 1e-6)
    S = sum(g(profiles[a][0]) for a in keys); N = sum(g(profiles[a][1]) for a in keys)
    ts = np.arange(-lim, lim + 1e-9, step)
    score = [S[np.argmin(np.abs(ss - t))] + N[np.argmin(np.abs(ss + t))] for t in ts]
    j = int(np.argmax(score))
    return round(float(ts[j]), 2), [round(float(x), 2) for x in score]


fits = {}
for gname, f in groups.items():
    keys = [a for a in profiles if f(civ(a))]
    t, sc = fit_shift(keys)
    fits[gname] = t
    print(f"best translation along rear normal  {gname:12s} n={len(keys):2d}  t = {t:+.2f} m")
# Per house: the rear-façade edge = strongest roof/yard transition of that house's own profile
# within -2.5..+0.3 m (the street façades show the roofs ~1.2 m north of the footprints, so a
# rear edge found further south is a deck, shed or pool, not the house). Houses whose edge
# is not clear (pools, decks, trees: peak < 3x the median gradient) take their block's median.
def south_edge(p, step=0.1, half=5.0, lo=-2.5, hi=0.3):
    ss = np.arange(-half, half + 1e-9, step)
    sm = np.convolve(p, np.ones(5) / 5, mode='same'); a = np.abs(np.gradient(sm, step))
    win = (ss >= lo) & (ss <= hi); j = int(np.argmax(a * win))
    return float(ss[j]), float(a[j] / (np.median(a[np.abs(ss) <= 3.5]) + 1e-6))


for a, h in houses.items():
    t, conf = south_edge(profiles[a][0]); h['south_edge'] = round(t, 2); h['south_edge_conf'] = round(conf, 1)
for gname in ('10170-10270', '10330-10480', '10510-10690'):
    ok = sorted(h['south_edge'] for a, h in houses.items() if groups[gname](civ(a)) and h['south_edge_conf'] >= 3)
    fits[gname + ' median'] = ok[len(ok) // 2] if ok else 0.0
    print(f"rear-edge median {gname}: {fits[gname + ' median']:+.2f} m from {len(ok)} clear houses")
for a, h in houses.items():
    gname = next(gn for gn in ('10170-10270', '10330-10480', '10510-10690') if groups[gn](civ(a)))
    t = h['south_edge'] if h['south_edge_conf'] >= 3 else fits[gname + ' median']
    h['shift'] = round(t, 2); h['dx'] = round(h['nx'] * t, 3); h['dy'] = round(h['ny'] * t, 3)
    print(f"  {a:24s} rear edge {h['south_edge']:+.2f} (conf {h['south_edge_conf']:4.1f}) -> shift {t:+.2f} m")

# 10510 to 10640 rue Meilleur are the same house model (owner's information): align them all like
# 10610, whose rear edge is clearly visible on the imagery, instead of their individual estimates.
SAME_MODEL, REF = (10510, 10640), '10610 rue Meilleur'
if REF in houses:
    t = houses[REF]['shift']
    for a, h in houses.items():
        if SAME_MODEL[0] <= civ(a) <= SAME_MODEL[1] and a != REF:
            h['shift'] = t; h['dx'] = round(h['nx'] * t, 3); h['dy'] = round(h['ny'] * t, 3); h['same_model_as'] = REF
            print(f"  {a:24s} same model as {REF} -> shift {t:+.2f} m")
so = sorted(h['south_off'] for h in houses.values())
no = sorted(h['north_off'] for h in houses.values())
med = lambda v: v[len(v) // 2] if v else 0
print('houses', len(houses), 'median south offset', med(so), 'median north offset', med(no))
json.dump(dict(tile_zoom=Z, block_shift=fits, average_edges=avg, houses=houses, row_median_south_off=med(so), row_median_north_off=med(no)),
          open(os.path.join(ROOT, 'tools', 'src', 'meilleur_align.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
