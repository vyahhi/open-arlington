"""Acquire pinned, openly licensed business/place snapshots, never during build.

Public output is separately allowlisted by assemble.py. Do not use Google/Yelp
scrapes or assessor-only use codes as a current business directory.
"""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import urllib.parse
import urllib.request

CACHE = Path.home() / 'Library/Caches/open-arlington/businesses'
RELEASE = '2026-12-16.0'
BBOX = (-71.207, 42.394, -71.127, 42.442)


def save(path, raw, source):
    path.write_bytes(raw)
    source.update(retrieved=datetime.datetime.now(datetime.timezone.utc).isoformat(), sha256=hashlib.sha256(raw).hexdigest())
    path.with_suffix('.source.json').write_text(json.dumps(source, indent=2)+'\n')


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--cache', type=Path, default=CACHE)
    args = p.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    osm = args.cache / 'osm-places.json'
    if not osm.exists():
        query = '[out:json][timeout:90];nwr["name"][~"^(shop|amenity|office|craft|tourism|leisure)$"~"."](42.394,-71.207,42.442,-71.127);out center tags geom;'
        url = 'https://overpass-api.de/api/interpreter?' + urllib.parse.urlencode({'data': query})
        req = urllib.request.Request(url, headers={'User-Agent': 'OpenArlington/1.0 public POI import (github.com/vyahhi/open-arlington)'})
        raw = urllib.request.urlopen(req, timeout=110).read()
        doc = json.loads(raw)
        if 'remark' in doc or not doc.get('elements'):
            raise ValueError('Incomplete OSM extract')
        save(osm, raw, {'url': url, 'timestamp': doc['osm3s']['timestamp_osm_base']})
    overture = args.cache / 'overture-places.json'
    if not overture.exists():
        from overturemaps.core import record_batch_reader
        reader = record_batch_reader('place', bbox=BBOX, release=RELEASE, connect_timeout=20, request_timeout=60)
        if reader is None:
            raise ValueError('No Overture reader')
        fields = ['id', 'geometry', 'names', 'taxonomy', 'basic_category', 'confidence', 'operating_status', 'addresses', 'websites', 'sources', 'version']
        rows = []
        for batch in reader:
            rows.extend(batch.select([k for k in fields if k in batch.schema.names]).to_pylist())
        for row in rows:
            row['geometry'] = row['geometry'].hex()
        save(overture, json.dumps(rows, separators=(',', ':')).encode(), {
            'url': f's3://overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/', 'release': RELEASE, 'fields': fields})
    print('Cached public OSM and Overture place snapshots; no live request during normal build.')


if __name__ == '__main__':
    main()
