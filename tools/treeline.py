"""Tree line between rue Meilleur and the project lot, from the Esri World Imagery.

The canopy in the strip along the project lot's rue Meilleur side (both sides of the property
line, up to the back of the houses) is segmented from the z19 imagery (dark, green-dominant
pixels), then split into individual crowns by greedy packing on the distance transform.
Each crown gets a radius from the packing, a height from its radius (mature deciduous trees in
this row stand well above the 2-storey houses), and a type: evergreen crowns are darker and
bluer than the deciduous ones around them.

Output: tools/src/treeline.json  [[x, y, height, radius, evergreen 0/1], ...]  (hand-editable;
prep.py copies it into data/site.json as `treeLine`).
Run:  python tools/treeline.py [--cache DIR] [--debug out.png]
"""
import json, math, os, sys
import numpy as np
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
_src = open(os.path.join(ROOT, 'tools', 'align_meilleur.py'), encoding='utf-8').read()
_ns = {'__file__': os.path.join(ROOT, 'tools', 'align_meilleur.py'), '__name__': 'treeline'}
exec(_src[:_src.index('houses = {}')], _ns)          # reuse the tile cache / sampler
sample, site = _ns['sample'], _ns['site']

RES = 0.25                                            # m per raster pixel
lot = Polygon(site['lot']).buffer(0)
L = site['lot']
edge = LineString(L[3:14])                            # rue Meilleur side of the lot, both corners included
houses = unary_union([Polygon(b['p']).buffer(0.6) for b in site['buildings']])
streets = unary_union([LineString(r['p']).buffer(r['w'] / 2 + 2) for r in site['roads'] if r.get('n') and len(r['p']) > 1])
# inside the lot up to 16 m from the property line; outside it up to the backs of the houses (~14 m)
region = (lot.intersection(edge.buffer(16)).union(edge.buffer(14).difference(lot))).difference(houses).difference(streets)

x0, y0, x1, y1 = region.bounds
W, H = int((x1 - x0) / RES) + 1, int((y1 - y0) / RES) + 1
img = np.zeros((H, W, 3), np.float32)
inreg = np.zeros((H, W), bool)
from shapely.prepared import prep
pr = prep(region)
from shapely import contains_xy
gx, gy = np.meshgrid(x0 + np.arange(W) * RES, y1 - np.arange(H) * RES)
inreg = contains_xy(region, gx, gy)
for j, i in zip(*np.nonzero(inreg)):
    img[j, i] = sample(gx[j, i], gy[j, i])

R, G, B = img[..., 0], img[..., 1], img[..., 2]
lum = 0.3 * R + 0.59 * G + 0.11 * B
veg = inreg & (G > R * 1.04) & (G >= B * 0.98) & (lum < 118)
# clean the mask, then a Euclidean distance transform for crown packing
from scipy import ndimage
veg = ndimage.binary_opening(ndimage.binary_closing(veg, iterations=2), iterations=2) & inreg
dist = lambda m: ndimage.distance_transform_edt(m)

trees = []
mask = veg.copy()
yy, xx = np.mgrid[0:H, 0:W]
for _ in range(400):
    d = dist(mask)
    j, i = np.unravel_index(np.argmax(d), d.shape)
    r = d[j, i] * RES
    if r < 1.6:
        break
    rc = min(r * 1.15, 6.5)                            # crowns overlap a little; cap very wide blobs
    disk = (xx - i) ** 2 + (yy - j) ** 2 <= (rc / RES) ** 2
    px = disk & veg
    c = img[px].mean(0) if px.any() else img[j, i]
    tex = img[px].std(0).mean() if px.any() else 0
    trees.append(dict(x=x0 + i * RES, y=y1 - j * RES, r=rc, rgb=c.tolist(), tex=float(tex)))
    mask &= ~((xx - i) ** 2 + (yy - j) ** 2 <= ((rc * 0.85) / RES) ** 2)

# evergreen: darker and bluer than the median crown, with fine texture
blu = np.array([t['rgb'][2] / max(1, t['rgb'][1]) for t in trees]); lu = np.array([0.3 * t['rgb'][0] + 0.59 * t['rgb'][1] + 0.11 * t['rgb'][2] for t in trees])
bmed, lmed = np.median(blu), np.median(lu)
out = []
for t, b, l in zip(trees, blu, lu):
    ever = int(b > bmed + 0.06 and l < lmed + 4 and t['r'] < 4.5)
    h = (3.0 * t["r"] + 3.0) if ever else (2.1 * t["r"] + 5.5)
    h = max(8.0, min(18.0, h))
    out.append([round(t['x'], 2), round(t['y'], 2), round(h, 1), round(t['r'], 2), ever])
json.dump(out, open(os.path.join(ROOT, 'tools', 'src', 'treeline.json'), 'w'), indent=0)
print('crowns', len(out), 'evergreen', sum(o[4] for o in out), 'canopy m2', round(veg.sum() * RES * RES))

if '--debug' in sys.argv:
    from PIL import Image, ImageDraw
    f = sys.argv[sys.argv.index('--debug') + 1]
    S = 2
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).resize((W * S, H * S)); dr = ImageDraw.Draw(im)
    P = lambda x, y: ((x - x0) / RES * S, (y1 - y) / RES * S)
    ov = np.zeros((H, W, 4), np.uint8); ov[veg] = (255, 0, 255, 60)
    im = Image.alpha_composite(im.convert('RGBA'), Image.fromarray(ov).resize((W * S, H * S))); dr = ImageDraw.Draw(im)
    dr.line([P(*p) for p in L + [L[0]]], fill=(255, 0, 0, 255), width=2)
    for x, y, h, r, e in out:
        a, b = P(x, y); rr = r / RES * S
        dr.ellipse((a - rr, b - rr, a + rr, b + rr), outline=(0, 200, 255, 255) if e else (255, 255, 0, 255), width=2)
        dr.text((a - 6, b - 6), f'{h:.0f}', fill=(255, 255, 255, 255))
    im.save(f)
