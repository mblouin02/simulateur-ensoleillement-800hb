"""Build data/site.json and assets/plan_lot.png from the raw sources in tools/src.

Sources
- osm_area.json   : OpenStreetMap extract (Overpass), buildings / roads / trees.
- uef_site.json   : Ville de Montréal "unités d'évaluation foncière" (lot polygons,
                    storeys above ground, civic addresses), filtered to the area.
- plan_slide21.jpg: "Plan d'implantation phase 2" (Atelier Chaloub), slide 21 of the
                    26 June 2025 public-consultation deck.

Local frame: metres, x = East, y = North, origin at ORIGIN (lat, lon).
Run:  python tools/prep.py
"""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'src')
LAT0, LON0 = 45.5420, -73.6745
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110574


def ll2xy(lon, lat):
    return ((lon - LON0) * KX, (lat - LAT0) * KY)


def r1(v):
    return round(v, 2)


def area(poly):
    a = 0
    for i in range(len(poly)):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % len(poly)]
        a += x1 * y2 - x2 * y1
    return a / 2


def ccw(poly):
    return poly if area(poly) > 0 else poly[::-1]


def centroid(poly):
    return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))


def pip(pt, poly):
    x, y = pt; ins = False; j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            ins = not ins
        j = i
    return ins


def dist_seg(p, a, b):
    ax, ay = a; bx, by = b; px, py = p
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def dist_poly(p, poly):
    if pip(p, poly):
        return 0
    return min(dist_seg(p, poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly)))


def clean_ring(ring):
    pts = [ll2xy(c[0], c[1]) for c in ring]
    if len(pts) > 1 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 1e-6:
        pts = pts[:-1]
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.05:
            out.append(p)
    return out


# ---------------------------------------------------------------- plan georeference
# Control points: plan pixel (slide-21 embedded image, 1381x894) -> local metres.
# Lot corners on the Place-Fleury and Meilleur property lines (unchanged by the project),
# matched to the cadastral polygon of 800 boul. Henri-Bourassa O.  Residual < 0.7 m.
CP = [((133, 813), (-22.7, -220.6)), ((1237, 833), (94.5, 45.3)), ((1244, 206), (-57.1, 112.3))]
A = []; B = []
for (u, v), (x, y) in CP:
    A.append([u, v, 1, 0]); B.append(x)
    A.append([-v, u, 0, 1]); B.append(y)
ga, gc, gtx, gty = np.linalg.lstsq(np.array(A, float), np.array(B, float), rcond=None)[0]


def plan2xy(u, v):
    return (ga * u + gc * v + gtx, gc * u - ga * v + gty)


def xy2plan(x, y):
    # inverse of [[a, c],[c, -a]]
    det = -(ga * ga + gc * gc)
    X, Y = x - gtx, y - gty
    u = (-ga * X - gc * Y) / det
    v = (-gc * X + ga * Y) / det
    return (u, v)


# Building volumes digitised from slide 21 (plan pixels). Heights = "HAUTEUR" labels.
PROJECT = [
    dict(id='B3', storeys=14, social=False, parts=[
        dict(h=42, px=[(230, 339), (365, 342), (365, 410), (240, 408)]),
        dict(h=42, px=[(365, 323), (441, 324), (438, 483), (363, 482)])]),
    dict(id='B5', storeys=12, social=False, parts=[
        dict(h=36, px=[(270, 580), (459, 581), (456, 651), (280, 650)]),
        dict(h=24, px=[(387, 651), (455, 651), (455, 735), (387, 735)])]),
    dict(id='B2', storeys=12, social=False, commercial=True, parts=[
        dict(h=6, kind='commercial', px=[(570, 223), (731, 226), (703, 395), (492, 392), (493, 303)]),
        dict(h=36, px=[(577, 237), (715, 240), (702, 312), (543, 310), (543, 268)]),
        dict(h=36, px=[(612, 312), (695, 313), (683, 383), (612, 382)])]),
    dict(id='B4', storeys=12, social=False, parts=[
        dict(h=36, px=[(521, 486), (610, 486), (610, 561), (521, 561)]),
        dict(h=36, px=[(610, 483), (702, 483), (702, 557), (610, 557)])]),
    dict(id='B1', storeys=6, social=True, parts=[
        dict(h=18, px=[(532, 663), (620, 663), (620, 738), (532, 738)]),
        dict(h=18, px=[(620, 633), (697, 633), (697, 735), (620, 735)])]),
    dict(id='A2', storeys=12, social=False, parts=[
        dict(h=36, px=[(802, 230), (955, 232), (955, 305), (802, 302)]),
        dict(h=36, px=[(955, 242), (1100, 242), (1100, 313), (955, 313)])]),
    dict(id='A3', storeys=12, social=False, parts=[
        dict(h=36, px=[(1021, 393), (1095, 393), (1095, 500), (1021, 500)]),
        dict(h=24, px=[(1018, 500), (1094, 500), (1094, 588), (1018, 588)])]),
    dict(id='A1', storeys=6, social=True, parts=[
        dict(h=18, px=[(807, 650), (882, 650), (882, 737), (807, 737)]),
        dict(h=18, px=[(882, 672), (985, 672), (985, 748), (882, 748)]),
        dict(h=18, px=[(986, 668), (1090, 670), (1090, 740), (986, 738)]),
        dict(h=12, px=[(1090, 672), (1148, 672), (1148, 747), (1090, 747)])]),
]

project = []
for b in PROJECT:
    parts = []
    for p in b['parts']:
        poly = ccw([plan2xy(u, v) for u, v in p['px']])
        parts.append(dict(h=p['h'], kind=p.get('kind', 'res'), p=[[r1(x), r1(y)] for x, y in poly]))
    project.append(dict(id=b['id'], storeys=b['storeys'], social=b['social'],
                        commercial=b.get('commercial', False), parts=parts))

# ---------------------------------------------------------------- cadastral lots (UEF)
uef = json.load(open(os.path.join(SRC, 'uef_site.json'), encoding='utf-8'))
lots = []
for f in uef['features']:
    g = f['geometry']
    rings = [g['coordinates'][0]] if g['type'] == 'Polygon' else [pp[0] for pp in g['coordinates']]
    p = f['properties']
    for ring in rings:
        poly = clean_ring(ring)
        if len(poly) < 3:
            continue
        street = (p.get('NOM_RUE') or '').split('(')[0].strip()
        street = ' '.join(street.split())
        civ = (p.get('CIVIQUE_DEBUT') or '').strip()
        civ2 = (p.get('CIVIQUE_FIN') or '').strip()
        addr = civ + ('-' + civ2 if civ2 and civ2 != civ else '') + ' ' + street if civ else street
        lots.append(dict(poly=poly, storeys=p.get('ETAGE_HORS_SOL'), addr=addr.strip(),
                         street=street, civ=int(civ) if civ.isdigit() else 0,
                         year=p.get('ANNEE_CONSTRUCTION'), units=p.get('NOMBRE_LOGEMENT'),
                         use=p.get('LIBELLE_UTILISATION'), id=p.get('ID_UEV')))

site_lot = next(l for l in lots if l['addr'].startswith('800 boulevard Henri-Bourassa'))
LOT = site_lot['poly']

# ---------------------------------------------------------------- OSM
osm = json.load(open(os.path.join(SRC, 'osm_area.json'), encoding='utf-8'))
proj_polys = [p['p'] for b in project for p in b['parts']]


def storeys_to_h(s, a, btype):
    if btype in ('shed', 'garage', 'garages', 'carport') or a < 28:
        return 3.0
    if s is None:
        if a > 3000: return 12.0
        if a > 800: return 9.0
        return 5.5
    s = float(s)
    # ground floor raised ~1 m + 2.9 m/storey + roof/parapet allowance
    return round(1.0 + 2.9 * s + (1.3 if s <= 2 else 1.0), 1)


buildings = []
for e in osm['elements']:
    t = e.get('tags', {})
    if 'building' not in t or e['type'] != 'way' or not e.get('geometry'):
        continue
    poly = clean_ring([(q['lon'], q['lat']) for q in e['geometry']])
    if len(poly) < 3:
        continue
    poly = ccw(poly)
    a = area(poly)
    c = centroid(poly)
    if pip(c, LOT):
        continue  # existing building on the project lot (to be demolished)
    # join with cadastral lots
    hits = [l for l in lots if pip(c, l['poly'])]
    if not hits:
        hits = [l for l in lots if any(pip(v, l['poly']) for v in poly)]
    st = [h['storeys'] for h in hits if h['storeys']]
    s = max(st) if st else None
    if a < 28 or t.get('building') in ('shed', 'garage'):
        s = None
    addrs = sorted({h['addr'] for h in hits if h['addr'] and a >= 28})
    year = next((h['year'] for h in hits if h['year'] and h['year'] < 3000), None)
    h = storeys_to_h(s, a, t.get('building'))
    if 'height' in t:
        try: h = float(t['height'])
        except ValueError: pass
    elif 'building:levels' in t and s is None:
        try: h = storeys_to_h(float(t['building:levels']), a, t.get('building'))
        except ValueError: pass
    b = dict(p=[[r1(x), r1(y)] for x, y in poly], h=h)
    if s: b['s'] = int(s)
    if addrs: b['a'] = addrs
    if year: b['y'] = int(year)
    buildings.append(b)

# south side of rue Meilleur: OSM footprints sit ~0.5-2 m south of the roofs on the imagery.
# Per-house translation measured by tools/align_meilleur.py (rear-façade edge on Esri imagery).
_alp = os.path.join(SRC, 'meilleur_align.json')
if os.path.exists(_alp):
    _al = json.load(open(_alp, encoding='utf-8'))['houses']
    n_al = 0
    for b in buildings:
        h = _al.get((b.get('a') or [''])[0])
        if h and (h['dx'] or h['dy']):
            b['p'] = [[r1(x + h['dx']), r1(y + h['dy'])] for x, y in b['p']]
            b['sh'] = [h['dx'], h['dy']]; n_al += 1
    print('rue Meilleur south side: footprints aligned to imagery', n_al)
    # Same house model from 10510 to 10640 (south side): rotate each to 10610's orientation and put
    # its rear and street façades exactly on 10610's façade lines (lateral position unchanged).
    _ref = next((b for b in buildings if (b.get('a') or [''])[0] == '10610 rue Meilleur'), None)
    _same = {k for k, h in _al.items() if h.get('same_model_as') == '10610 rue Meilleur'}
    if _ref:
        P = _ref['p']
        i = max(range(len(P)), key=lambda i: math.dist(P[i], P[(i + 1) % len(P)]))
        q, r = P[i], P[(i + 1) % len(P)]; L = math.dist(q, r)
        dv = ((r[0] - q[0]) / L, (r[1] - q[1]) / L); nv = (dv[1], -dv[0])
        if nv[1] > 0: nv = (-nv[0], -nv[1])                       # n points to the rear (south)
        ref_ang = math.atan2(dv[1], dv[0])
        ref_n = [x * nv[0] + y * nv[1] for x, y in P]; rn0, rn1 = min(ref_n), max(ref_n)
        n_snap = 0
        for b in buildings:
            if (b.get('a') or [''])[0] not in _same: continue
            p = b['p']; j = max(range(len(p)), key=lambda j: math.dist(p[j], p[(j + 1) % len(p)]))
            q2, r2 = p[j], p[(j + 1) % len(p)]
            ang = math.atan2(r2[1] - q2[1], r2[0] - q2[0])
            da = (ref_ang - ang + math.pi / 2) % math.pi - math.pi / 2   # edge direction is mod 180 deg
            cx, cy = sum(v[0] for v in p) / len(p), sum(v[1] for v in p) / len(p)
            ca, sa = math.cos(da), math.sin(da)
            p = [(cx + (x - cx) * ca - (y - cy) * sa, cy + (x - cx) * sa + (y - cy) * ca) for x, y in p]
            ds = [x * dv[0] + y * dv[1] for x, y in p]; ns = [x * nv[0] + y * nv[1] for x, y in p]
            n0, n1 = min(ns), max(ns)
            ns = [rn0 + (v - n0) * (rn1 - rn0) / (n1 - n0) for v in ns]
            b['p'] = [[r1(dd * dv[0] + nn * nv[0]), r1(dd * dv[1] + nn * nv[1])] for dd, nn in zip(ds, ns)]
            b['sm'] = '10610'; n_snap += 1
        print('same model as 10610: snapped to its façade lines', n_snap)

# trees
rnd = random.Random(42)
trees = []
for e in osm['elements']:
    if e['type'] == 'node' and e.get('tags', {}).get('natural') == 'tree':
        x, y = ll2xy(e['lon'], e['lat'])
        if any(dist_poly((x, y), pp) < 3.5 for pp in proj_polys):
            continue
        if any(dist_poly((x, y), b['p']) < 0.8 for b in buildings):
            continue
        h = float(e['tags'].get('height', 0) or 0) or rnd.uniform(8, 14)
        r = rnd.uniform(2.4, 4.0)
        trees.append([r1(x), r1(y), round(h, 1), round(r, 1)])

# roads / areas / rail
WID = dict(primary=11, secondary=10, tertiary=9, residential=8, unclassified=7, service=4.5,
           footway=1.8, cycleway=2.2, path=1.6, steps=1.6, pedestrian=3, track=3)
roads, areas, rail = [], [], []
for e in osm['elements']:
    t = e.get('tags', {})
    g = e.get('geometry')
    if e['type'] != 'way' or not g:
        continue
    pts = [[r1(x), r1(y)] for x, y in (ll2xy(q['lon'], q['lat']) for q in g)]
    if 'highway' in t:
        hw = t['highway']
        if t.get('area') == 'yes':
            continue
        w = WID.get(hw, 3)
        if t.get('footway') == 'sidewalk':
            hw = 'sidewalk'
        r = dict(t=hw, w=w, p=pts)
        if 'name' in t and hw in ('primary', 'secondary', 'tertiary', 'residential'):
            r['n'] = t['name']
        roads.append(r)
    elif 'railway' in t:
        if t['railway'] == 'rail':
            rail.append(pts)
        elif t['railway'] == 'platform':
            areas.append(dict(t='platform', p=pts))
    elif 'building' not in t:
        kind = None
        if t.get('amenity') == 'parking' or t.get('parking'):
            kind = 'parking'
        elif t.get('landuse') in ('grass', 'recreation_ground', 'flowerbed', 'meadow', 'village_green') or \
                t.get('leisure') in ('park', 'garden', 'playground', 'pitch') or t.get('natural') in ('wood', 'scrub', 'wetland', 'grassland'):
            kind = 'grass'
        elif t.get('landuse') == 'allotments':
            kind = 'garden'
        if kind and pip(centroid(pts), LOT):
            continue  # current lot surface will be redeveloped
        if kind and len(pts) > 2:
            areas.append(dict(t=kind, p=pts))

# ---------------------------------------------------------------- houses missing from OSM
# Residential lots of the assessment roll (with storeys) that have no OSM footprint inside the
# OSM extract. Footprint estimated: a strip parallel to the street, set back 1.2 m from the side
# lines, starting 4 m behind the front lot line and deep enough to cover ~45 % of the lot.
from shapely.geometry import Polygon as _Poly, LineString as _Line
from shapely.ops import unary_union as _union
from shapely.strtree import STRtree
_streets = _union([_Line(r['p']) for r in roads if r.get('n') and len(r['p']) > 1])
_bp = [_Poly(b['p']).buffer(0) for b in buildings]
_tree = STRtree(_bp)
_bx = [p[0] for b in buildings for p in b['p']]; _by = [p[1] for b in buildings for p in b['p']]
_ext = (min(_bx) + 25, max(_bx) - 25, min(_by) + 25, max(_by) - 25)
n_est = 0
for l in lots:
    if l is site_lot or not l['storeys'] or not str(l['use'] or '').startswith('Logement'):
        continue
    P = _Poly(l['poly']).buffer(0); c = P.centroid
    if not (_ext[0] < c.x < _ext[1] and _ext[2] < c.y < _ext[3]):
        continue
    if [i for i in _tree.query(P) if _bp[i].intersection(P).area > 15]:
        continue
    core = P.buffer(-1.2, join_style=2)
    if core.is_empty:
        continue
    d0 = P.distance(_streets) + 4.0
    lo, hi, fp = 4.0, 60.0, None
    for _ in range(25):  # depth giving ~45 % lot coverage
        mid = (lo + hi) / 2
        g = core.intersection(_streets.buffer(d0 + mid, cap_style=2, join_style=2)).difference(_streets.buffer(d0))
        if g.area < 0.45 * P.area: lo = mid
        else: hi = mid; fp = g
    if fp is None or fp.is_empty:
        continue
    if fp.geom_type != 'Polygon':
        fp = max(fp.geoms, key=lambda q: q.area)
    fp = fp.simplify(0.3)
    poly = ccw([(x, y) for x, y in list(fp.exterior.coords)[:-1]])
    if len(poly) < 3 or area(poly) < 30:
        continue
    b = dict(p=[[r1(x), r1(y)] for x, y in poly], h=storeys_to_h(l['storeys'], area(poly), None), s=int(l['storeys']), a=[l['addr']], e=1)
    if l['year'] and l['year'] < 3000: b['y'] = int(l['year'])
    buildings.append(b); n_est += 1
trees = [t for t in trees if not any(dist_poly((t[0], t[1]), b['p']) < 0.8 for b in buildings[-n_est:])] if n_est else trees

# cadastral outlines for drawing (thin lines) + addresses
lot_lines = [[[r1(x), r1(y)] for x, y in l['poly']] for l in lots if l is not site_lot]

# ---------------------------------------------------------------- intro viewpoint
# Street-level spot on rue Meilleur facing the project: the point of the street nearest to the
# middle of the lot's Meilleur-side property line.
lot_mid = ((94.5 - 57.1) / 2, (45.3 + 112.3) / 2)
best_pt, best_d = None, 1e9
for r in roads:
    if r.get('n') == 'Rue Meilleur':
        for i in range(1, len(r['p'])):
            a, b = r['p'][i - 1], r['p'][i]
            for k in range(21):
                q = (a[0] + (b[0] - a[0]) * k / 20, a[1] + (b[1] - a[1]) * k / 20)
                d = math.hypot(q[0] - lot_mid[0], q[1] - lot_mid[1])
                if d < best_d:
                    best_d, best_pt = d, q
intro = dict(street=[r1(best_pt[0]), r1(best_pt[1])])

# ---------------------------------------------------------------- tree preservation zone
# Conditions of the authorisation (slide 17): vegetated bands of 10 m and 17 m are preserved.
# On the plan (slide 21) they run along the Place-Fleury lot line (~17 m), the rue Meilleur lot
# line (~10 m) and the rail-side lot line (~10 m).
from shapely.geometry import Polygon, LineString
from shapely.ops import unary_union

lot_poly = Polygon(LOT).buffer(0)


def nearest_idx(pt):
    return min(range(len(LOT)), key=lambda i: math.hypot(LOT[i][0] - pt[0], LOT[i][1] - pt[1]))


def lot_path(a, b):
    i0, i1 = nearest_idx(a), nearest_idx(b)
    out = [LOT[i0]]
    i = i0
    while i != i1:
        i = (i + 1) % len(LOT)
        out.append(LOT[i])
    return out


C_E, C_N, C_S, C_SW = (94.5, 45.3), (-57.1, 112.3), (-22.7, -220.6), (-157.4, -164.2)
# the ring may run either way round: pick the shorter of the two paths between corners
def edge(a, b):
    p1, p2 = lot_path(a, b), lot_path(b, a)
    return p1 if len(p1) <= len(p2) else p2[::-1]


BANDS = [(edge(C_S, C_E), 17.0, 2), (edge(C_E, C_N), 10.0, 1), (edge(C_SW, C_S), 10.0, 1)]
zone = unary_union([lot_poly.intersection(LineString(e).buffer(w, cap_style=2, join_style=2)) for e, w, _ in BANDS])
zone = zone.intersection(lot_poly)
zone_polys = [zone] if zone.geom_type == 'Polygon' else [g for g in zone.geoms if g.area > 5]
lcx, lcy = lot_poly.centroid.x, lot_poly.centroid.y
zone_labels = []
for e, w, n in BANDS:
    a, b = e[0], e[-1]
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    nx, ny = -uy, ux
    if (lcx - a[0]) * nx + (lcy - a[1]) * ny < 0:
        nx, ny = -nx, -ny
    for k in range(n):
        f = (k + 1) / (n + 1)
        zone_labels.append(dict(x=r1(a[0] + (b[0] - a[0]) * f + nx * w / 2), y=r1(a[1] + (b[1] - a[1]) * f + ny * w / 2),
                                ang=round(math.atan2(uy, ux), 4), w=w, len=round(L / n * 0.6, 1)))
print('tree zone area m2', round(zone.area), 'labels', len(zone_labels))

# ---------------------------------------------------------------- plan overlay image
im = Image.open(os.path.join(SRC, 'plan_slide21.jpg')).convert('RGB')
W, H = im.size
SC = 2  # supersample the mask edge
mask = Image.new('L', (W * SC, H * SC), 0)
dr = ImageDraw.Draw(mask)
dr.polygon([(u * SC, v * SC) for u, v in (xy2plan(x, y) for x, y in LOT)], fill=255)
for zp in zone_polys:  # cut the preserved-tree band out of the plan: satellite shows through
    dr.polygon([(u * SC, v * SC) for u, v in (xy2plan(x, y) for x, y in zp.exterior.coords)], fill=0)
mask = mask.resize((W, H), Image.LANCZOS)
rgba = im.copy(); rgba.putalpha(mask)
# crop to the mask bbox to save bytes
bb = mask.getbbox()
rgba = rgba.crop(bb)
rgba.save(os.path.join(ROOT, 'assets', 'plan_lot.webp'), quality=88, method=6)
u0, v0, u1, v1 = bb
corners = [plan2xy(u0, v0), plan2xy(u1, v0), plan2xy(u1, v1), plan2xy(u0, v1)]

# ---------------------------------------------------------------- backyard fences (5 ft)
# Only residential lots that share a property line with the project lot. The fence follows the
# lot boundary inside the backyard: the rear line (shared with the project) plus the side lines
# up to the back of the house. Parts in front of the house's street façade are dropped, and the
# side fence shared by two neighbours is drawn once.
from shapely.ops import linemerge
from shapely.geometry import MultiLineString
FENCE_H = 1.52  # 5 ft
streets = unary_union([LineString(r['p']) for r in roads if r.get('n') and len(r['p']) > 1])
fence_parts, fence_lots = [], []
for l in lots:
    if l is site_lot or not str(l['use'] or '').startswith('Logement'):
        continue
    P = Polygon(l['poly']).buffer(0)
    # 'touching' includes lots separated from the project lot only by the ~3 m strip behind rue Meilleur
    if P.distance(lot_poly) > 4.5 or P.boundary.intersection(lot_poly.buffer(4.5)).length < 4:
        continue
    hs = [Polygon(b['p']).buffer(0) for b in buildings if b.get('a')]
    hs = [h for h in hs if h.intersection(P).area > 0.5 * h.area]
    if not hs:
        continue
    house = unary_union(hs)
    d_rear, d_front = house.distance(lot_poly), house.distance(streets)
    keep = lot_poly.buffer(max(d_rear - 0.3, P.distance(lot_poly) + 1.0)).difference(streets.buffer(d_front + 0.5))
    fl = P.boundary.intersection(keep).difference(house.buffer(0.4))
    if fl.length > 1:
        fence_parts.append(fl); fence_lots.append(l['addr'])
fence_geom = linemerge(unary_union(fence_parts))
fence_geom = [fence_geom] if fence_geom.geom_type == 'LineString' else list(getattr(fence_geom, 'geoms', []))
fences = []
for g in fence_geom:
    if g.geom_type != 'LineString' or g.length < 1.0:
        continue
    g = g.simplify(0.15)
    fences.append([[r1(x), r1(y)] for x, y in g.coords])

# ---------------------------------------------------------------- backyard centres (backyard view mode)
# For each addressed house: the part of its lot behind the house (away from the nearest named street);
# its centroid is where the backyard view stands, looking away from the house. b['yd'] = [x, y, bearing deg].
_streets_y = unary_union([LineString(r['p']) for r in roads if r.get('n') and len(r['p']) > 1])
_lotp = [Polygon(l['poly']).buffer(0) for l in lots]
from shapely.strtree import STRtree as _STR
_lt = _STR(_lotp)
from shapely.geometry import Point as _Pt
from shapely.ops import nearest_points as _np
n_yd = 0
for b in buildings:
    if not b.get('a'):
        continue
    hp = Polygon(b['p']).buffer(0); c = hp.centroid
    cand = [i for i in _lt.query(c) if _lotp[i].contains(c)]
    if not cand:
        continue
    lotp = _lotp[cand[0]]
    q = _np(c, _streets_y)[1]
    dx, dy = c.x - q.x, c.y - q.y; L = math.hypot(dx, dy)
    if L < 1e-6:
        continue
    dx, dy = dx / L, dy / L                                   # from the street toward the back of the lot
    back = max((x - c.x) * dx + (y - c.y) * dy for x, y in b['p'])
    far = max((x - c.x) * dx + (y - c.y) * dy for x, y in lotp.exterior.coords)
    if far - back < 2.5:
        continue
    # half-plane beyond the back wall (+0.8 m), clipped to the lot
    big = 500; ox, oy = c.x + dx * (back + 0.8), c.y + dy * (back + 0.8)
    hpl = Polygon([(ox - dy * big, oy + dx * big), (ox + dy * big, oy - dx * big),
                   (ox + dy * big + dx * big, oy - dx * big + dy * big), (ox - dy * big + dx * big, oy + dx * big + dy * big)])
    yard = lotp.intersection(hpl).difference(unary_union([Polygon(o['p']).buffer(0.5) for o in buildings if o is not b and Polygon(o['p']).buffer(0).intersects(lotp)]))
    if yard.is_empty or yard.area < 10:
        continue
    if yard.geom_type != 'Polygon':
        yard = max(yard.geoms, key=lambda g: g.area)
    pt = yard.representative_point() if not yard.contains(yard.centroid) else yard.centroid
    b['yd'] = [r1(pt.x), r1(pt.y), round(math.degrees(math.atan2(dx, dy)) % 360, 1)]
    n_yd += 1
print('backyard centres', n_yd)

# ---------------------------------------------------------------- detailed trees (hand-placed from photos)
_dtp = os.path.join(SRC, 'detailed_trees.json')
detail_trees = json.load(open(_dtp, encoding='utf-8')) if os.path.exists(_dtp) else []

site = dict(
    origin=dict(lat=LAT0, lon=LON0),
    lot=[[r1(x), r1(y)] for x, y in LOT],
    project=project,
    buildings=buildings,
    trees=trees,
    roads=roads,
    areas=areas,
    rail=rail,
    lots=lot_lines,
    plan=dict(img='assets/plan_lot.webp', corners=[[r1(x), r1(y)] for x, y in corners]),
    intro=intro,
    fences=dict(h=FENCE_H, lines=fences),
    detailTrees=detail_trees,
    treeZone=dict(polys=[[[r1(x), r1(y)] for x, y in list(zp.exterior.coords)[:-1]] for zp in zone_polys], labels=zone_labels),
    sources=dict(
        plan="Plan d'implantation phase 2, Atelier Chaloub — présentation consultation publique 2025-06-26, diapo 21",
        footprints='© OpenStreetMap contributors (ODbL)',
        storeys="Ville de Montréal — Unités d'évaluation foncière (CC BY 4.0)"),
)
with open(os.path.join(ROOT, 'data', 'site.json'), 'w', encoding='utf-8') as f:
    json.dump(site, f, ensure_ascii=False, separators=(',', ':'))

print('buildings', len(buildings), 'with storeys', sum('s' in b for b in buildings),
      'with address', sum('a' in b for b in buildings))
print('trees', len(trees), 'roads', len(roads), 'areas', len(areas), 'lots', len(lot_lines))
print('estimated footprints (missing from OSM)', n_est)
print('intro street point', intro)
print('fences', len(fences), 'lines,', round(sum(LineString(f).length for f in fences)), 'm, lots', len(fence_lots))
print('fence lots:', ', '.join(sorted(fence_lots)))
print('plan px/m', 1 / math.hypot(ga, gc), 'rot', math.degrees(math.atan2(gc, ga)))
print('size KB', os.path.getsize(os.path.join(ROOT, 'data', 'site.json')) // 1024,
      'plan KB', os.path.getsize(os.path.join(ROOT, 'assets', 'plan_lot.webp')) // 1024)
