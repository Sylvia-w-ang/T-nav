"""Fetch building doors and indoor corridors straight from OpenStreetMap into raw/osm.json.
Usage: python scripts/fetch_osm.py raw [cached_tile.json ...]"""
import json, os, sys, urllib.request
TILES = ['-79.4042,43.6562,-79.3950,43.6632', '-79.3950,43.6562,-79.3858,43.6632', '-79.4042,43.6632,-79.3950,43.6702', '-79.3950,43.6632,-79.3858,43.6702']
def get(b):
    r = urllib.request.Request('https://api.openstreetmap.org/api/0.6/map.json?bbox=' + b, headers={'User-Agent': 'campus-map-build/1.0'})
    return json.load(urllib.request.urlopen(r, timeout=90))
els = {}
for t in ([json.load(open(f)) for f in sys.argv[2:]] or map(get, TILES)):
    for x in t['elements']: els[x['type'], x['id']] = x
at = lambda i: [els['node', i]['lon'], els['node', i]['lat']]
doors, halls = [], []
for x in els.values():
    t = x.get('tags', {})
    if x['type'] == 'node' and t.get('entrance') in ('yes', 'main', 'secondary', 'entrance') and t.get('access') not in ('private', 'no'):
        doors.append([x['lon'], x['lat'], t['entrance'], t.get('wheelchair', '')])
    if x['type'] == 'way' and t.get('highway') == 'corridor' and t.get('access') not in ('private', 'no') and all(('node', n) in els for n in x['nodes']):
        halls.append([at(n) for n in x['nodes']])
json.dump(dict(doors=doors, halls=halls), open(os.path.join(sys.argv[1], 'osm.json'), 'w'))
print(len(doors), 'doors,', len(halls), 'corridors')
