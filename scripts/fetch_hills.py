"""Bake a coarse height grid per campus into data/<campus>-hills.json, for the realistic view only.
Source: AWS Terrain Tiles (terrarium). Usage: python scripts/fetch_hills.py [stg utm utsc] (needs pillow)"""
import io, json, math, os, sys, urllib.request
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); Z, STEP, PAD, seen = 14, 25, 450, {}
def tile(x, y):
    if (x, y) not in seen:
        r = urllib.request.Request(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png', headers={'User-Agent': 'campus-map-build/1.0'})
        seen[x, y] = Image.open(io.BytesIO(urllib.request.urlopen(r, timeout=30).read())).convert('RGB')
    return seen[x, y]
def height(lon, lat):
    n = 2 ** Z * 256; x = (lon + 180) / 360 * n; y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    def px(i, j): r, g, b = tile(i // 256, j // 256).getpixel((i % 256, j % 256)); return r * 256 + g + b / 256 - 32768
    x -= .5; y -= .5; i, j = int(x), int(y); u, v = x - i, y - j
    return (px(i, j) * (1 - u) + px(i + 1, j) * u) * (1 - v) + (px(i, j + 1) * (1 - u) + px(i + 1, j + 1) * u) * v
campuses = json.load(open(os.path.join(ROOT, 'data/campuses.json')))
for c in sys.argv[1:] or campuses:
    k = campuses[c]; lon, lat = k['origin']; kx, ky = 111320 * math.cos(math.radians(lat)), 111132
    x0, y0, x1, y1 = k['core'][0] - PAD, k['core'][1] - PAD, k['core'][2] + PAD, k['core'][3] + PAD; w, h = (x1 - x0) // STEP + 1, (y1 - y0) // STEP + 1
    z = [round(height(lon + (x0 + i * STEP) / kx, lat + (y0 + j * STEP) / ky) * 10) for j in range(h) for i in range(w)]
    json.dump(dict(x0=x0, y0=y0, step=STEP, w=w, h=h, base=round(height(lon, lat) * 10), z=z), open(os.path.join(ROOT, f'data/{c}-hills.json'), 'w'), separators=(',', ':'))
    print(c, w, h, min(z) / 10, max(z) / 10)
