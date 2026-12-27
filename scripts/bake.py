"""Turn raw/<campus>/*.geojson (Overture), osm.json and raw/cobalt.json into data/<campus>.json.
Usage: python scripts/bake.py stg|utm|utsc [raw_dir]. Coordinates are decimetres east/north of ORIGIN."""
import collections, json, math, os, re, sys
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import nearest_points, split, substring, transform, unary_union
from shapely.strtree import STRtree

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ID = sys.argv[1]
CFG = json.load(open(os.path.join(ROOT, 'data/campuses.json')))[ID]
RAW = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'raw', ID)
COBALT = next(p for p in (os.path.join(RAW, 'cobalt.json'), os.path.join(RAW, '../cobalt.json')) if os.path.exists(p))
LON, LAT = CFG['origin']
KX, KY = 111320 * math.cos(math.radians(LAT)), 111132
proj = lambda g: transform(lambda x, y, z=None: ((x - LON) * KX, (y - LAT) * KY), g)  # local equirectangular metres
CORE = box(*CFG['core'])
ALL = CORE.buffer(260, join_style=2)
WALK = CORE.buffer(120, join_style=2)
ov = json.load(open(os.path.join(ROOT, 'data/overrides.json')))[ID]

def load(name):
    out = []
    for f in json.load(open(os.path.join(RAW, name + '.geojson')))['features']:
        g = proj(shape(f['geometry']))
        if g.intersects(ALL): out.append((g if g.geom_type != 'Polygon' or g.is_valid else g.buffer(0), f['properties']))
    return out
name_of = lambda p: (p.get('names') or {}).get('primary')
dm = lambda c: [v for x, y in c for v in (round(x * 10), round(y * 10))]
polys = lambda g: [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area > .5]
def rings(p):
    p = Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area > 2]).simplify(.12)
    if p.geom_type != 'Polygon' or p.is_empty: return None
    return [dm(r.coords[:-1]) for r in [p.exterior, *p.interiors]]

# ---------- buildings ----------
blds, parts = load('building'), collections.defaultdict(list)
for g, p in load('building_part'): parts[p['building_id']].append((g, p))
blds = [(g, p) for g, p in blds if not p['is_underground']]
MATERIAL = dict(brick='#a9604a', stone='#cbb48f', concrete='#b9b3a8', glass='#9dbccb', metal='#a7b0b5', plaster='#ddd3c0', wood='#a98058')
def height(p, area=0):
    h, n = p['height'] or 0, p['num_floors'] or 0
    return max(h, n * 3.6) or (7 if area < 400 else 11)
def colour(p, parent=None):
    for q in (p, parent or {}):
        c = q.get('facade_color')
        if c and re.fullmatch('#[0-9A-Fa-f]{6}', c) and c not in ('#FF0000', '#000000', '#778899'): return c.lower()
        if q.get('facade_material') in MATERIAL: return MATERIAL[q['facade_material']]
    return None
solids = []
def solid(bi, g, lo, hi, col, **kw):
    for poly in polys(g):
        r = rings(poly)
        if r and hi > lo: solids.append(dict(b=bi, r=r, lo=round(lo * 10), hi=round(hi * 10), **({'c': col} if col else {}), **kw))
def shaped(bi, g, p, parent=None):
    hi, lo, col, kind = height(p, g.area), p['min_height'] or 0, colour(p, parent), p['roof_shape']
    if p['min_floor'] and not lo: lo = p['min_floor'] * 3.6
    for poly in polys(g):
        mr = list(poly.minimum_rotated_rectangle.exterior.coords)
        e = sorted(((math.dist(mr[i], mr[i + 1]), i) for i in (0, 1)))
        short, long_i = e[0][0], e[1][1]
        rh = min(p['roof_height'] or min(short * .4, 5), hi - lo)
        ux, uy = [(mr[long_i + 1][k] - mr[long_i][k]) / (e[1][0] or 1) for k in (0, 1)]
        eave = hi - rh
        def slope(q, dx, dy):  # rises along (dx, dy)
            t = [x * dx + y * dy for x, y in q.exterior.coords]; a, b = min(t), max(t)
            k = rh / max(b - a, .1)
            solid(bi, q, lo, hi, col, pl=[round(dx * k, 4), round(dy * k, 4), round((eave - a * k) * 10, 1)])
        if kind == 'skillion' and p['roof_direction'] is not None:
            a = math.radians(p['roof_direction']); slope(poly, -math.sin(a), -math.cos(a))
        elif kind in ('gabled', 'hipped', 'half_hipped', 'round') and not poly.interiors and poly.area / poly.minimum_rotated_rectangle.area > .8:
            c = poly.minimum_rotated_rectangle.centroid
            for half in polys(split(poly, LineString([(c.x - ux * 999, c.y - uy * 999), (c.x + ux * 999, c.y + uy * 999)]))):
                hc = half.centroid; sx, sy = -uy, ux
                if (c.x - hc.x) * sx + (c.y - hc.y) * sy < 0: sx, sy = -sx, -sy
                slope(half, sx, sy)
        elif kind in ('pyramidal', 'dome', 'mansard') and not poly.interiors:
            prof = {'pyramidal': [(0, 1)], 'mansard': [(.8, 1)], 'dome': [(math.cos(t * math.pi / 12), math.sin(t * math.pi / 12)) for t in range(1, 7)]}[kind]
            solid(bi, poly, lo, hi, col, pr=[[round(1000, 0), round(eave * 10)]] + [[round(s * 1000), round((eave + z * rh) * 10)] for s, z in prof])
        else: solid(bi, poly, lo, hi, col)
buildings = []
for bi, (g, p) in enumerate(blds):
    ps = parts.get(p['id'], []) if p['has_parts'] else []
    top = height(p, g.area)
    if ps:
        cover = unary_union([q for q, _ in ps]).intersection(g).area / g.area
        top = max(height(q, a.area) for a, q in ps)
        if cover < .9: solid(bi, g, 0, min(5 if cover > .5 else height(p, g.area), min([height(q, a.area) for a, q in ps if a.area > g.area * .05] or [99])), colour(p))
        for a, q in ps: shaped(bi, a, q, p)
    else: shaped(bi, g, p)
    buildings.append(dict(n=name_of(p), top=round(top * 10), core=0))

# ---------- places ----------
btree = STRtree([g for g, _ in blds]); places = []; bcode = {}; nice_names = {}
def slug(s): return re.sub('[^a-z0-9]+', '-', s.lower()).strip('-')
for x in json.load(open(COBALT)) if open(COBALT).read(1) == '[' else map(json.loads, open(COBALT)):
    code = (x['code'] or '').strip()
    if x['campus'] != CFG['cobalt']: continue
    res = re.match(r'(.+) Res - (Block|House) (\w)', x['name'])
    if res and len(x['polygon']) > 3:  # "Block A" on its own says little: name the residence too
        P = proj(Polygon([(b, a) for a, b in x['polygon']]).buffer(0)); i = max(btree.query(P), key=lambda i: blds[i][0].intersection(P).area, default=None)
        if i is not None: nice_names[int(i)] = f'{res[1]} Residence, {res[2]} {res[3]}'
    if code in ov['skip'] or not re.fullmatch('[A-Z0-9]{2}', code) or any(q['key'] == code for q in places) or len(x['polygon']) < 4: continue
    P = proj(Polygon([(b, a) for a, b in x['polygon']]).buffer(0))
    if not P.intersects(CORE): continue
    hit = max(((blds[i][0].intersection(P).area / P.area, i) for i in btree.query(P)), default=(0, None))
    if hit[0] < .3: print('no footprint:', code, x['name']); continue
    nm, osm = ov['names'].get(code), name_of(blds[hit[1]][1])
    if not nm: nm = osm if osm and re.search(r'\d|Street|Construction', x['name']) else x['name'].replace(' Bldg', ' Building')
    c = P.intersection(blds[hit[1]][0]).representative_point() if hit[1] in bcode else blds[hit[1]][0].representative_point()
    q = dict(key=code, code=ov['recode'].get(code, code), n=nm, a=x['address']['street'].title().replace("'S ", "'s "), b=int(hit[1]), p=dm([(c.x, c.y)]), al=ov['aliases'].get(code, []) + ([osm] if osm and osm != nm else []))
    places.append(q); bcode.setdefault(hit[1], code); buildings[hit[1]]['core'] = 1
for code, osm in ov.get('add', {}).items():
    i = next(i for i, (g, p) in enumerate(blds) if name_of(p) == osm and g.area > 200)
    c = blds[i][0].representative_point(); places.append(dict(key=code, code=code, n=osm, a='', b=i, p=dm([(c.x, c.y)]), al=ov['aliases'].get(code, []))); bcode[i] = code; buildings[i]['core'] = 1
seen = {q['n'].lower() for q in places}
for i, (g, p) in enumerate(blds):
    n = nice_names.get(i) or re.sub(r'^(P\d+)$', r'Parking \1', name_of(p) or '')
    if n and i not in bcode and g.within(CORE) and n.lower() not in seen and p['class'] not in ('train_station',):
        seen.add(n.lower()); c = g.representative_point(); places.append(dict(key=slug(n), code='', n=n, a='', b=i, p=dm([(c.x, c.y)]), al=[]))
infra = load('infrastructure'); stations = []
for g, p in infra:
    if p['class'] == 'subway_station' and g.intersects(CORE):
        c = g.centroid; stations.append(c); places.append(dict(key=slug(name_of(p)) + '-station', code='', n=name_of(p) + ' Station', a='TTC subway', b=-1, p=dm([(c.x, c.y)]), al=['ttc', 'subway'], ttc=1))
used = set()
for q in places:
    while q['key'] in used: q['key'] += '-2'
    used.add(q['key'])

# ---------- walking graph ----------
segs = load('segment'); conn = {p['id']: g for g, p in load('connector')}
nodes, nid, edges = [], {}, []
def node(key, pt):
    if key not in nid: nid[key] = len(nodes); nodes.append((pt.x, pt.y))
    return nid[key]
def flags_at(p, t):
    f = {v for r in p.get('road_flags') or [] if not r['between'] or r['between'][0] <= t <= r['between'][1] for v in r['values']}
    lv = sum(r['value'] for r in p.get('level_rules') or [] if not r['between'] or r['between'][0] <= t <= r['between'][1])
    return f, lv
def allowed(p):
    ok = True
    for r in p.get('access_restrictions') or []:
        w = r['when'] or {}; m = w.get('mode')
        if m and 'foot' not in m: continue
        if w.get('heading') or w.get('vehicle'): continue
        ok = r['access_type'] != 'denied'
    return ok
named = [(g, name_of(p), p['class']) for g, p in segs if p['subtype'] == 'road' and name_of(p) and p['class'] in ('primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street')]
ntree = STRtree([g for g, *_ in named])
def road_name(g, crossing):
    best = (99, None); m = g.interpolate(.5, normalized=True); (x0, y0), (x1, y1) = g.coords[0], g.coords[-1]
    for i in ntree.query(m.buffer(30)):
        r, n, _ = named[i]; d = r.distance(g if crossing else m); s = r.project(m)
        a, b = r.interpolate(max(s - 3, 0)), r.interpolate(s + 3); L = math.dist((a.x, a.y), (b.x, b.y)) * (math.dist((x0, y0), (x1, y1)) or 1)
        par = abs((b.x - a.x) * (x1 - x0) + (b.y - a.y) * (y1 - y0)) / (L or 1)
        if (par < .6) if crossing else (par > .8): best = min(best, (d, n))
    return best[1] if best[0] < (4 if crossing else 22) else None
KIND = dict(path=0, sidewalk=1, crossing=2, steps=3, street=4, service=5, access=6, link=7)
for g, p in segs:
    c, sc = p['class'], p['subclass']
    if c == 'cycleway' and any('foot' in ((r['when'] or {}).get('mode') or []) and r['access_type'] != 'denied' for r in p.get('access_restrictions') or []): c = 'path'  # shared trails
    if p['subtype'] != 'road' or c not in ('footway', 'steps', 'path', 'pedestrian', 'living_street', 'residential', 'unclassified', 'service') or not allowed(p) or not g.intersects(WALK): continue
    cs = sorted((k['at'], k['connector_id']) for k in p['connectors'])
    for (t0, a), (t1, b) in zip(cs, cs[1:]):
        if a not in conn or b not in conn or t1 - t0 <= 0: continue
        f, lv = flags_at(p, (t0 + t1) / 2)
        if 'is_under_construction' in f: continue
        e = substring(g, t0, t1, normalized=True)
        if e.geom_type != 'LineString' or not e.length: continue
        mid = e.interpolate(.5, normalized=True)
        below = lv < 0 or ('is_tunnel' in f and c == 'footway')
        if ID == 'stg' and below and (mid.x > 400 or any(mid.distance(s) < 170 for s in stations) and not mid.within(box(60, 330, 330, 520))): continue  # paid/private concourses
        if c == 'service' and (lv < 0 or 'is_tunnel' in f): continue
        k = 'steps' if c == 'steps' else 'crossing' if sc == 'crosswalk' else 'sidewalk' if sc == 'sidewalk' else 'service' if c == 'service' else 'path' if c in ('footway', 'path', 'pedestrian') else 'street'
        n = name_of(p) or (road_name(e, k == 'crossing') if k in ('sidewalk', 'crossing') else None)
        co = [(conn[a].x, conn[a].y), *e.coords[1:-1], (conn[b].x, conn[b].y)]
        fl = 1 * bool(f & {'is_covered', 'is_indoor'} or 'is_tunnel' in f) + 2 * bool(below or lv < 0) + 4 * ('is_bridge' in f or lv > 0)
        edges.append([node(a, conn[a]), node(b, conn[b]), KIND[k], fl, n, co])
adj = collections.defaultdict(set)
for a, b, *_ in edges: adj[a].add(b); adj[b].add(a)
comp, seen_n = set(), set()
for s in list(adj):
    if s in seen_n: continue
    q, c = [s], {s}
    while q:
        for m in adj[q.pop()]:
            if m not in c: c.add(m); q.append(m)
    seen_n |= c; comp = max(comp, c, key=len)
print('largest component', len(comp), 'of', len(adj), 'nodes'); edges = [e for e in edges if e[0] in comp]
osm = json.load(open(os.path.join(RAW, 'osm.json')))
odoors = [(proj(Point(a, b)), kind, w) for a, b, kind, w in osm['doors']]; otree = STRtree([d[0] for d in odoors]); door_w = {}
# doors: OpenStreetMap entrances, else path nodes on the wall, else a stub to the nearest path
walls_nodes = STRtree([Point(p) for p in nodes])
def doors(g):
    out = []
    for i in walls_nodes.query(g.buffer(1.2)):
        if i in comp and g.exterior.distance(Point(nodes[i])) < 1.2 and all(math.dist(nodes[i], nodes[j]) > 6 for j in out): out.append(int(i))
    return out
def attach(g, kind='access', reach=1e9):
    et = [(LineString(e[5]).distance(g), k) for k, e in enumerate(edges) if e[2] not in (3, 6, 7) and not e[3]]
    d, k = min(et)
    if d > reach: return None
    a, b, kk, fl, n, co = edges[k]; ln = LineString(co); on, wall = nearest_points(ln, g)
    t = ln.project(on)
    if t < 1: v = a
    elif t > ln.length - 1: v = b
    else:
        v = node(('s', len(nodes)), on); edges[k] = [a, v, kk, fl, n, list(substring(ln, 0, t).coords)]; edges.append([v, b, kk, fl, n, list(substring(ln, t, ln.length).coords)])
    if d < 1: return v
    w = node(('w', len(nodes)), wall); edges.append([v, w, KIND[kind], 0, None, [nodes[v], nodes[w]]]); return w
cache = {}
for q in places:
    if q['b'] < 0: q['d'], q['near'] = [attach(Point(q['p'][0] / 10, q['p'][1] / 10))], 1; continue
    if q['b'] not in cache:
        g = max(polys(blds[q['b']][0]), key=lambda p: p.area); d = []
        for i in otree.query(blds[q['b']][0].buffer(1)):
            pt, kind, w = odoors[i]
            if blds[q['b']][0].boundary.distance(pt) > 1: continue
            v = attach(pt, reach=45)
            if v is None: continue
            if v not in d: d.append(v)
            if w in ('yes', 'no'): door_w[v] = 1 if w == 'yes' or door_w.get(v) == 1 else 2
        d = d or doors(g)
        cache[q['b']] = (d, 0) if d else ([attach(g)], 1)
    q['d'], q['near'] = cache[q['b']]
    if q['near'] == 0: q.pop('near')
by = {q['key']: q for q in places}; links = []
hub = {}
def hub_node(k):
    q = by[k]
    if q['b'] not in hub:
        pt = Point(q['p'][0] / 10, q['p'][1] / 10); hub[q['b']] = h = node(('h', q['b']), pt)
        for d in q['d']: edges.append([h, d, KIND['link'], 1 + 8, 'in:' + k,  # 8: assumed line, not a surveyed corridor
            [nodes[h], nodes[d]]])
        q['h'] = h
    return hub[q['b']]
for l in ov['links']:
    a, b = hub_node(l['a']), hub_node(l['b'])
    ga, gb = blds[by[l['a']]['b']][0], blds[by[l['b']]['b']][0]; pa, pb = nearest_points(ga, gb)
    fl = 1 + 2 * (l['kind'] == 'tunnel') + 4 * (l['kind'] == 'bridge') + 8 * (l['source'] != 'osm')
    edges.append([a, b, KIND['link'], fl, f"{l['kind']}:{l['a']}:{l['b']}", [nodes[a], (pa.x, pa.y), (pb.x, pb.y), nodes[b]]])
# mapped indoor corridors: joined where they meet the path network or each other, loose ones dropped
grid = {(round(x, 0), round(y, 0)): i for i, (x, y) in enumerate(nodes)}
def near_node(pt, r=1.0):
    c = [(math.dist((pt.x, pt.y), nodes[i]), i) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if (i := grid.get((round(pt.x) + dx, round(pt.y) + dy))) is not None]
    return min(c)[1] if c and min(c)[0] < r else None
hall = []
for co in osm['halls']:
    ps = [proj(Point(p)) for p in co]; ids = []
    for pt in ps:
        i = near_node(pt)
        if i is None: i = node(('c', len(nodes)), pt); grid[round(pt.x, 0), round(pt.y, 0)] = i
        ids.append(i)
    mid = LineString(ps).interpolate(.5, normalized=True)
    inb = [k for k, q in by.items() if q['code'] and q['b'] >= 0 and blds[q['b']][0].buffer(1).contains(mid)]
    for (i, a), (j, b) in zip(zip(ids, ps), zip(ids[1:], ps[1:])):
        if i != j: hall.append([i, j, KIND['link'], 1, 'in:' + inb[0] if inb else 'hall:', [nodes[i], nodes[j]]])
live = {n for e in edges for n in e[:2]}
while True:
    add = [e for e in hall if (e[0] in live) != (e[1] in live)]
    if not add: break
    for e in add: live |= {e[0], e[1]}
hall = [e for e in hall if e[0] in live]; edges += hall
print('corridor pieces joined', len(hall), collections.Counter(e[4] for e in hall))
keep = sorted({n for e in edges for n in e[:2]}); re_i = {n: i for i, n in enumerate(keep)}
for q in places:
    q['d'] = [re_i[d] for d in q['d']]
    if 'h' in q: q['h'] = re_i[q['h']]
    w = {re_i[d]: door_w[d] for d in (cache[q['b']][0] if q['b'] in cache else []) if d in door_w}
    if w: q['w'] = w
names = sorted({e[4] for e in edges if e[4]}); ni = {n: i for i, n in enumerate(names)}
out_edges = [[re_i[a], re_i[b], k, fl, ni[n] if n else -1, dm(LineString(co).simplify(.15).coords)[2:-2]] for a, b, k, fl, n, co in edges]

# ---------- ground ----------
lu, land, water = load('land_use'), load('land'), load('water')
allb = unary_union([g.buffer(0) for g, _ in blds])
def layer(gs, simp=.25, clip=ALL):
    u = unary_union([g if g.is_valid else g.buffer(0) for g in gs]).intersection(clip).simplify(simp)
    return [r for r in map(rings, polys(u)) if r]
A = lambda g: g.geom_type in ('Polygon', 'MultiPolygon')
W = dict(primary=8.5, secondary=8, tertiary=5.5, residential=4, unclassified=4, living_street=4, service=2.2)
roads, foot, cross, tram = [], [], [], []
for g, p in segs:
    f, lv = flags_at(p, .5); c = p['class']
    if p['subtype'] == 'rail':
        if c == 'tram': tram.append(g.buffer(.75).difference(g.buffer(.5)))
        continue
    if lv < 0 or f & {'is_tunnel', 'is_indoor'} : continue
    if c in W: roads.append(g.buffer(W[c] * (.8 if (p['subclass'] == 'link') else 1), cap_style=1, quad_segs=3))
    elif p['subclass'] == 'crosswalk': cross.append(g.buffer(1.5, cap_style=2))
    elif c in ('footway', 'path', 'cycleway', 'pedestrian'): foot.append(g.buffer({'pedestrian': 3, 'path': .8}.get(c, 1.3), quad_segs=2))
    elif c == 'steps': foot.append(g.buffer(1.2, cap_style=2))
R = unary_union(roads)
ground = dict(
    grass=layer([g for g, p in lu if A(g) and p['class'] in ('grass', 'park', 'garden', 'recreation_ground', 'playground', 'dog_park')] + [g for g, p in land if A(g) and p['subtype'] in ('grass', 'forest')]),
    bed=layer([g for g, p in lu if A(g) and p['class'] == 'flowerbed'] + [g for g, p in land if A(g) and p['subtype'] == 'shrub']),
    parking=layer([g for g, p in infra if A(g) and p['class'] == 'parking' and not (p.get('level') or 0) < 0]),
    pitch=layer([g for g, p in lu if A(g) and p['class'] in ('pitch', 'track', 'stadium')]),
    plaza=layer([g for g, p in lu if A(g) and p['class'] in ('pedestrian', 'plaza')]),
    road=layer([R]), tram=layer(tram, .1), foot=layer(foot), cross=layer([unary_union(cross).intersection(R)]),
    water=layer([g for g, p in water if A(g)] + [g.buffer({'river': 6, 'stream': 1.5}.get(p['class'], 1)) for g, p in water if 'Line' in g.geom_type and p['class'] in ('river', 'stream')]))
trees = []
lu_uni = unary_union([g.buffer(0) for g, p in lu if A(g) and p['class'] == 'university'])
if ID != 'stg':  # these campuses have residences and services without codes: colour them as campus too
    for i, (g, p) in enumerate(blds):
        if g.within(CORE) and lu_uni.contains(g.centroid): buildings[i]['core'] = 1
    # Woods are mapped as areas, not trees. Fill them with a scatter that keeps off paths and buildings.
    wood = unary_union([g.buffer(0) for g, p in land if A(g) and p['class'] in ('wood', 'forest')]).intersection(CORE.buffer(120))
    wood = wood.difference(unary_union([R.buffer(3), unary_union(foot).buffer(2.5), allb.buffer(4), unary_union([g for g, p in water if A(g)] or [Point(0, 0)]).buffer(2)]))
    import random; from shapely.prepared import prep
    rnd, pw, (x0, y0, x1, y1) = random.Random(7), prep(wood), wood.bounds; STEP = max(9, math.sqrt(wood.area / 5200))
    y = y0
    while y < y1:
        x = x0
        while x < x1:
            q = Point(x + rnd.uniform(-.42, .42) * STEP, y + rnd.uniform(-.42, .42) * STEP)
            if pw.contains(q): trees += dm([(q.x, q.y)])
            x += STEP
        y += STEP
    print('woodland trees', len(trees) // 2, 'spacing', round(STEP, 1))
bt = STRtree([g for g, _ in blds])
for g, p in land:
    if p['class'] == 'tree' and g.geom_type == 'Point' and not any(blds[i][0].contains(g) for i in bt.query(g)): trees += dm([(g.x, g.y)])
streets = []
for n in sorted({n for _, n, _ in named}):
    u = unary_union([g for g, m, _ in named if m == n]).intersection(CORE)
    L = max(getattr(u, 'geoms', [u]), key=lambda x: x.length) if not u.is_empty else None
    if L is not None and L.length > 40: c = L.interpolate(.5, normalized=True); streets.append([n, *dm([(c.x, c.y)])])
for q in places:
    if q['key'] in ov['colours']:
        for s in solids:
            if s['b'] == q['b']: s['c'] = ov['colours'][q['key']]
out = dict(id=ID, core=CFG['core'], origin=[LON, LAT], kx=KX, ky=KY, buildings=buildings, solids=solids, places=places, nodes=dm([nodes[k] for k in keep]), names=names, edges=out_edges, ground=ground, trees=trees, streets=streets, release='2026-12-16')
# Food and coffee. OpenStreetMap first (best positions and floors), then the places in overrides.json, then Overture's business
# directory where it is recent and confident and the place is not on the map yet. b is the building one is inside, or -1.
import re, unicodedata
spots = []; more = ov.get('food', {}); by_code = {**{p['n']: p for p in places}, **{p['code']: p for p in places if p['code']}}
PLAIN = set('the and of cafe coffee restaurant bar grill pub kitchen house food pizza sushi tea noodle noodles ramen chicken shawarma bbq bakery deli express co company inc toronto college bloor yorkville downtown canada uoft utsc utm university hall dining court'.split())
def words(n):
    n = re.sub(r"['’`.]", '', unicodedata.normalize('NFKD', n)); w = set(re.findall(r'\w+', ''.join(c for c in n if not unicodedata.combining(c)).lower())); return (w - PLAIN) or w
def known(n, p, far):
    w = words(n); return next((q for q in spots if math.dist(q['p'], p) < far * 10 and (w & words(q['n']) or ''.join(sorted(w)) == ''.join(sorted(words(q['n']))))), None)
def inside(g):
    b = next((int(i) for i in btree.query(g) if blds[i][0].contains(g)), -1)
    return b if b >= 0 else next((int(i) for i in btree.query(g.buffer(3)) if blds[i][0].distance(g) < 1.5), -1)
for s in sorted(osm['spots'], key=lambda s: s['id']):
    g = proj(Point(*s['at']))
    if not g.within(CORE) or s['n'] in more.get('drop', []): continue
    p = dm([(g.x, g.y)]); twin = next((q for q in spots if q['k'] == s['k'] and q['l'] == s['l'] and q['n'] == s['n'] and math.dist(q['p'], p) < (400 if s['n'] else 60)), None)
    if twin: twin['w'] = twin['w'] or s['w']; twin['o'] = twin['o'] or s['o']; continue  # one place mapped twice
    spots.append({**{k: v for k, v in s.items() if k != 'at'}, 'p': p, 'b': inside(g)})
count = [len(spots)]
for n, k, code, *level in more.get('add', []):  # [name, food|coffee, building code or name or [lon, lat], floor, what to call the spot]
    if isinstance(code, list): g = proj(Point(*code)); home = dict(p=dm([(g.x, g.y)]), b=inside(g))
    else: home = by_code[code]
    same = [q for q in spots if (q['b'] == home['b'] >= 0 or q['b'] < 0 and math.dist(q['p'], home['p']) < 600) and words(n) & words(q['n'])]
    twin = max(same, key=lambda q: len(words(n) & words(q['n'])) - (q.get('ok') or 0) * 9, default=None)
    if twin and not twin.get('ok'): twin['ok'] = 1; twin['n'] = n; twin['l'] = twin['l'] or (level or [''])[0]; continue
    spots.append(dict(id='u' + re.sub(r'[^a-z0-9]', '', (str(code) + n).lower()), k=k, n=n, l=level[0] if level else '', ad=level[1] if len(level) > 1 else '', p=home['p'], b=home['b'], ok=1))
count.append(len(spots))
GOOD = {'meta', 'Uberall', 'DAC', 'RenderSEO', 'AllThePlaces'}
for f in sorted(json.load(open(os.path.join(RAW, 'place.geojson')))['features'], key=lambda f: (-f['properties']['confidence'], f['properties']['id'])):
    q = f['properties']; t = q.get('taxonomy') or {}; h = t.get('hierarchy') or []; g = proj(shape(f['geometry'])); n = (q.get('names') or {}).get('primary') or ''
    if 'food_and_drink' not in h or not g.within(CORE) or q['confidence'] < 0.85 or q.get('operating_status') not in (None, 'open') or not GOOD & {s['dataset'] for s in q['sources']}: continue
    p = dm([(g.x, g.y)]); ad = ((q.get('addresses') or [{}])[0].get('freeform') or '').strip()
    if {n, n + '|' + ad} & set(more.get('drop', [])) or 'No Public Access' in ad or known(n, p, 110): continue
    kind = 'coffee' if t['primary'] in ('cafe', 'coffee_shop', 'tea_room', 'bubble_tea_shop') else 'food'
    spots.append(dict(id='v' + re.sub('[^0-9a-z]', '', q['id'])[:12], k=kind, n=n, ad=ad, c=t['primary'].replace('_', ' '), v=1, p=p, b=inside(g)))
print('spots from osm, overrides, overture:', count[0], count[1] - count[0], len(spots) - count[1])
# Opening hours: OpenStreetMap's, unless data/hours.json has them for that place.
hrs = json.load(open(os.path.join(ROOT, 'data/hours.json')))[ID]; done = set(); coded = {p['b'] for p in places if p['code'] and p['b'] >= 0}
for n, where, o, src, *x in hrs['places']:
    home = by_code.get(where); hit = [i for i, q in enumerate(spots) if q['n'] == n and (not where or (q['b'] == home['b'] if home else q.get('ad') == where))]
    assert len(hit) == 1, (ID, n, where, len(hit)); q = spots[hit[0]]; done.add(hit[0])
    if src != 'osm': q['o'] = o; q['hs'] = src
    x = x[0] if x else [hrs['rest']]
    if x: q['x'] = x
for i, q in enumerate(spots):
    if i in done: continue
    if q.get('ok'): q['x'] = [hrs['rest']]
    elif q['b'] in coded: q['x'] = [hrs['rest'][:2] + ['?']]  # in a campus building, but on no official list
# Emergency places: points from OpenStreetMap, plus the official lists in data/safety.json.
sf = json.load(open(os.path.join(ROOT, 'data/safety.json')))[ID]; safe = []
def building_at(g, far=12):  # the building a point is in, or the closest one when the point is just outside
    b = inside(g); return b if b >= 0 else min(((blds[i][0].distance(g), int(i)) for i in btree.query(g.buffer(far)) if blds[i][0].distance(g) < far), default=(0, -1))[1]
def beside(g):  # the closest named building, to say where something outdoors is
    d, n = min(((blds[p['b']][0].distance(g), p['n']) for p in places if p['b'] >= 0), default=(999, '')); return 'By ' + n if d < 70 else ''
station = lambda g: next((p['n'] for p in sorted(places, key=lambda p: math.dist(p['p'], dm([(g.x, g.y)]))) if p.get('ttc') and math.dist(p['p'], dm([(g.x, g.y)])) < 1300), '')
for s in sorted(osm['safety'], key=lambda s: s['id']):
    g = proj(Point(*s['lo']))
    if not g.within(CORE): continue
    d = dict(id=s['id'], k=s['k'], n='', at='', p=dm([(g.x, g.y)]), b=-1, src=s['src'])
    if s['k'] == 'er': d['n'], d['at'] = sf['er'][s['id']]
    elif s['k'] == 'phone': d['ad'] = beside(g)
    else:
        say = sf.get('say', {}).get(s['id'], [s['at']]); d['at'] = say[0]; d['lock'] = len(say) > 1
        if s['src'] == 'osm' and 'fare' in d['at'] or 'station' in d['at'].lower(): d['ad'] = station(g)
        else: d['b'] = building_at(g)
    safe.append(d)
for k, rows in (('aed', sf.get('aed', [])), ('shelter', sf['shelter']), ('office', [sf['office']])):
    for i, (code, at, *more_) in enumerate(rows):
        pos, n, lock = (more_ + [None, '', 0][len(more_):]); g = proj(Point(*pos)) if pos else None
        home = dict(b=-1, p=None) if code == '-' else by_code[code] if code else dict(b=building_at(g), p=None)
        safe.append(dict(id=f'{k}{i + 1}', k=k, n=n if k == 'aed' else code and k == 'shelter' and at in ('Athletic Centre',) and at or '', at='' if at == 'Athletic Centre' else at, p=dm([(g.x, g.y)]) if g else home['p'], b=home['b'], src='list' if k == 'aed' else 'uoft', lock=bool(lock)))
out['spots'] = [{k: v for k, v in s.items() if v not in ('', False) or k == 'n'} for s in spots] + [{k: v for k, v in s.items() if v not in ('', False) or k == 'n'} for s in safe]
out['until'] = hrs['until']
out['safety'] = {k: sf[k] for k in ('line', 'note', 'source') if k in sf}
from collections import Counter
print('spots', Counter(s['k'] for s in out['spots']), 'inside', sum(s['b'] >= 0 for s in out['spots']))
json.dump(out, open(os.path.join(ROOT, f'data/{ID}.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
print({k: len(v) for k, v in out.items() if hasattr(v, '__len__')}, os.path.getsize(os.path.join(ROOT, f'data/{ID}.json')) // 1024, 'KB')
print('coded', sum(1 for q in places if q['code']), 'with mapped doors', sum(1 for q in places if q['code'] and not q.get('near')))
print('no mapped door:', [q['key'] for q in places if q['code'] and q.get('near')])
