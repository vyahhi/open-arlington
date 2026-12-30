"""Offline finer ground for the Medford fork; source raster never leaves the cache."""
import gzip
import hashlib
import json
import math
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import numpy as np

from cities import load
from arlington.pipeline.scripts.check_snapshot import ground

ROOT = Path(__file__).resolve().parents[2]
CITY = load('arlington')
OUT = ROOT / CITY.town.out
FEET_PER_M = 3937 / 1200


def read(path):
    raw = path.read_bytes()
    return json.loads(gzip.decompress(raw) if path.suffix == '.gz' else raw)


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, separators=(',', ':'), allow_nan=False) + '\n')
    return ref(path)


def ref(path, **extra):
    raw = path.read_bytes()
    return {'path': str(path.relative_to(ROOT)), 'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw), **extra}


def cached_raster():
    r = CITY.terrain.raster
    path = ROOT / r['path']
    raw = path.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == r['sha256'], 'Cached raster digest changed'
    source = read(path.with_suffix(path.suffix + '.source.json'))
    query = parse_qs(urlparse(source['url']).query)
    assert query.get('adjustAspectRatio') == ['false'], 'Only the corrected georeferenced export is accepted'
    assert query['bbox'] == [','.join(map(str, r['bbox']))]
    assert query['size'] == [f"{r['cols']},{r['rows']}"]
    assert query['bboxSR'] == query['imageSR'] == ['2249']
    assert json.loads(query['mosaicRule'][0])['where'] == f"Name = '{CITY.terrain.project}'"
    assert source['sha256'] == r['sha256']
    n = r['cols'] * r['rows']
    assert len(raw) == 4 * n + math.ceil(n / 8)
    mask = np.unpackbits(np.frombuffer(raw[4*n:], dtype=np.uint8))[:n]
    assert mask.all(), 'No interpolation across missing elevation pixels'
    values = np.frombuffer(raw[:4*n], dtype='<f4').reshape(r['rows'], r['cols']).astype(float) * FEET_PER_M
    assert np.isfinite(values).all() and values.min() > -100 and values.max() < 1000
    return values, source


def raster_sample(values, x, y):
    """Bilinear interpolation in exact pixel-center coordinates; local US survey feet."""
    r = CITY.terrain.raster
    west, south, east, north = r['bbox']
    dx, dy = (east-west) / r['cols'], (north-south) / r['rows']
    c = np.clip((np.asarray(x) + CITY.grid.origin[0] - west) / dx - .5, 0, r['cols']-1)
    row = np.clip((north - np.asarray(y) - CITY.grid.origin[1]) / dy - .5, 0, r['rows']-1)
    i, j = np.floor(c).astype(int), np.floor(row).astype(int)
    u, v = c-i, row-j
    i1, j1 = np.minimum(i+1, r['cols']-1), np.minimum(j+1, r['rows']-1)
    return values[j, i]*(1-u)*(1-v) + values[j, i1]*u*(1-v) + values[j1, i]*(1-u)*v + values[j1, i1]*u*v


def surface(data, x, y):
    """The renderer's NW-SE triangles, not bilinear interpolation between posts."""
    g = data['grid']
    c = np.clip((np.asarray(x)-g['west'])/g['step'], 0, g['cols']-1.0000001)
    r = np.clip((g['north']-np.asarray(y))/g['step'], 0, g['rows']-1.0000001)
    i, j = np.floor(c).astype(int), np.floor(r).astype(int)
    u, v = c-i, r-j
    a = data.get('_samples')
    if a is None:
        a = np.asarray(data['values']) / 10
    nw, ne, sw, se = a[j,i], a[j,i+1], a[j+1,i], a[j+1,i+1]
    return np.where(u >= v, nw + u*(ne-nw) + v*(se-ne), nw + v*(sw-nw) + u*(se-sw))


def legacy_grid(t):
    # Reproduce the former display file exactly in value/coordinates. Its
    # surface anchors building bodies and is also the before-comparison grid.
    step = 50
    cols, rows = math.ceil((t['east']-t['west'])/step)+1, math.ceil((t['north']-t['south'])/step)+1
    return {'grid': {'west': t['west'], 'north': t['north'], 'step': step, 'cols': cols, 'rows': rows},
            'values': [[round(ground(t,t['west']+c*step,t['north']-r*step)*10) for c in range(cols)] for r in range(rows)],
            'min_ft': min(t['values']), 'max_ft': max(t['values']),
            'source': 'USGS 3DEP 2021; interpolated from georeferenced Arlington snapshot'}


def assemble():
    snapshot = read(ROOT / CITY.streetscape.snapshot)
    raster, source = cached_raster()
    g = dict(CITY.terrain.grid, diagonal='nw-se')
    assert 1000 % g['step'] == 0 and g['west'] % g['step'] == g['north'] % g['step'] == 0
    x = g['west'] + np.arange(g['cols']) * g['step']
    y = g['north'] - np.arange(g['rows']) * g['step']
    values = np.round(raster_sample(raster, x[None,:], y[:,None]) * 10).astype(int)
    fine = {'grid': g, 'values': values.tolist(), 'min_ft': float(values.min()/10), 'max_ft': float(values.max()/10),
            'source': 'USGS 3DEP 2021 full cached georeferenced export; 25-ft posts, NW-SE triangles',
            'basis': {'project': CITY.terrain.project, 'acquired': CITY.terrain.acquired,
                      'raster_sha256': source['sha256'], 'vertical_unit': 'US survey foot', 'pixel_reference': 'center',
                      'resampling': 'bilinear from full 1025 x 1025 raster, then quantized to 0.1 ft',
                      'limitations': 'Bare-earth terrain; not a survey of curbs, steps, door thresholds or retaining walls.'}}
    anchor = write(OUT / 'layers/terrain-anchor.json', legacy_grid(snapshot['terrain']))
    terrain = write(OUT / 'layers/terrain.json', fine)
    fine['_samples'] = values / 10
    refs = read(ROOT / 'arlington/pipeline/tests/fixtures/terrain-reference.json')['points']
    errors = np.array([abs(float(surface(fine,x,y))-z) for x,y,z in refs])
    # A local street with a substantial grade, excluding tiny/bridge/service paths.
    candidates = []
    for road in snapshot['osm']['roads']:
        pts = np.array(road['xy']).reshape(-1,2)
        if len(pts)<2 or road['kind'] != 'residential' or not road['name']: continue
        for a,b in zip(pts[:-1],pts[1:]):
            length = float(np.linalg.norm(b-a))
            if not 80 <= length <= 500: continue
            grade = abs(float(surface(fine,*b)-surface(fine,*a))) / length
            if .06 <= grade <= .18:
                candidates.append((grade,road['name'],a,b))
    grade, name, a, b = sorted(candidates,key=lambda c:c[0],reverse=True)[0]
    manifest_path = OUT / 'walk/manifest.json'
    manifest = read(manifest_path)
    examples = [{'name':'Arlington Center','point':[2874.7,-96.8],'heading':100},
                {'name':name,'point':np.round((a+b)/2,1).tolist(),
                 'heading':round(math.degrees(math.atan2(*(b-a))),1),'grade':round(grade,4)}]
    report = {'schema':1,'project':CITY.terrain.project,'source_url':source['url'],'source_sha256':source['sha256'],
              'source_retrieved':source['retrieved'],'source_pixel_ft':[
                  (CITY.terrain.raster['bbox'][2]-CITY.terrain.raster['bbox'][0])/CITY.terrain.raster['cols'],
                  (CITY.terrain.raster['bbox'][3]-CITY.terrain.raster['bbox'][1])/CITY.terrain.raster['rows']],
              'old_grid':anchor,'new_grid':terrain,'posts':int(values.size),'step_ft':g['step'],
              'reference_check':{'kind':'cross-endpoint registration, not independent field survey', 'count':len(refs),
                                 'median_abs_ft':float(np.median(errors)),'max_abs_ft':float(errors.max())},
              'building_policy':'Existing body/floor/eave/roof anchors retained; foundation bottoms may extend down. Entrance steps fit the terrain.',
              'examples':examples}
    audit = write(OUT / 'terrain/report.json',report)
    manifest['layers'] = [dict(terrain,key='terrain') if r['key']=='terrain' else r for r in manifest['layers']]
    manifest['groundContact'] = {'anchor':anchor,'report':audit,'step_ft':g['step'],'source_sha256':source['sha256'],
                                 'notice':'USGS 2021 finer bare-earth ground; foundations and steps remain illustrative, not surveyed thresholds.'}
    write(manifest_path,manifest)
    (OUT/'terrain/NOTICE.txt').write_text('USGS 3DEP bare-earth elevation, MA_CentralEastern_2021_B21 (2021).\n'
        'Cached georeferenced export, pixel-center registered, metres converted to US survey feet.\n'
        'Finer sampling does not establish surveyed curbs, entrance heights, stairs or retaining walls.\n'
        'Building bodies and main roofs retain their previous elevation anchors.\n')
    print(json.dumps({k:report[k] for k in ['posts','step_ft','reference_check','examples']},indent=2))


if __name__ == '__main__':
    assemble()
