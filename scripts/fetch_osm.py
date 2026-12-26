"""Fetch building doors and indoor corridors straight from OpenStreetMap into raw/<campus>/osm.json.
Usage: python scripts/fetch_osm.py utm raw/utm [cached_tile.json ...]"""
import json, os, sys, urllib.request
TILES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../data/campuses.json')))[sys.argv[1]]['osm']
def get(b):
    r = urllib.request.Request('https://api.openstreetmap.org/api/0.6/map.json?bbox=' + b, headers={'User-Agent': 'campus-map-build/1.0'})
    return json.load(urllib.request.urlopen(r, timeout=90))
els = {}
for t in ([json.load(open(f)) for f in sys.argv[3:]] or map(get, TILES)):
    for x in t['elements']: els[x['type'], x['id']] = x
at = lambda i: [els['node', i]['lon'], els['node', i]['lat']]
doors, halls = [], []
ways = [x for x in els.values() if x['type'] == 'way']
in_hall = {n for x in ways if x.get('tags', {}).get('highway') == 'corridor' for n in x['nodes']}
for x in els.values():
    t = x.get('tags', {})
    if x['type'] == 'node' and t.get('entrance') in ('yes', 'main', 'secondary', 'entrance') and t.get('access') not in ('private', 'no'):
        doors.append([x['lon'], x['lat'], t['entrance'], t.get('wheelchair', '')])
    if x['type'] == 'way' and (t.get('highway') == 'corridor' or t.get('highway') == 'footway' and (t.get('tunnel') == 'yes' or t.get('bridge') == 'yes') and in_hall & {x['nodes'][0], x['nodes'][-1]}) and t.get('access') not in ('private', 'no') and all(('node', n) in els for n in x['nodes']):
        halls.append([at(n) for n in x['nodes']])
json.dump(dict(doors=doors, halls=halls), open(os.path.join(sys.argv[2], 'osm.json'), 'w'))
print(len(doors), 'doors,', len(halls), 'corridors')
