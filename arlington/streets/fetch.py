"""Fetch allowlisted public street facts, never ownership or editor fields."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]))
from cities import load
CITY=load("arlington")
from urllib.parse import urlencode
from urllib.request import urlopen

CACHE = Path.home()/'Library/Caches/open-arlington/streets'
FIELDS = {
    'Arlington_Roads': 'OBJECTID,Name_Full,Name_Abbr,Class,Facility,Num_Lanes,Surface_Wd,ROW_Width,LT_Sidewalk,RT_Sidewalk,Med_Width,Operation,Muni_ID'.split(','),
    'Arlington_Street_Poles': 'OBJECTID,pole_id,pole_use,street,town,height,material,lt_type,lt_bulb,ped_signal,traffic_lt,is_utility'.split(','),
}


def get(url):
    with urlopen(url, timeout=120) as r:
        d = json.load(r)
    if 'error' in d:
        raise RuntimeError(d['error'])
    return d


def fetch(cache):
    cache.mkdir(parents=True, exist_ok=True)
    for name, fields in FIELDS.items():
        url = next(r.download for r in CITY.streetscape.sources.values() if r.name==name)
        meta = get(url+'?f=json')
        ids = sorted(get(url+'/query?'+urlencode({'f':'json','where':'1=1','returnIdsOnly':'true'}))['objectIds'])
        features = []
        for offset in range(0, len(ids), 500):
            page = get(url+'/query?'+urlencode({'f':'json','objectIds':','.join(map(str, ids[offset:offset+500])),
                'outFields':','.join(fields),'outSR':2249,'returnGeometry':'true'}))
            if page.get('exceededTransferLimit'):
                raise RuntimeError('Incomplete ArcGIS page')
            for r in page['features']:
                r['attributes'] = {k:r['attributes'].get(k) for k in fields}
                features.append(r)
        features.sort(key=lambda r:r['attributes']['OBJECTID'])
        if [r['attributes']['OBJECTID'] for r in features] != ids:
            raise RuntimeError('Missing or duplicate source IDs')
        raw = json.dumps({'spatialReference':{'wkid':102686,'latestWkid':2249},'features':features},separators=(',',':')).encode()
        (cache/(name+'.json')).write_bytes(raw)
        (cache/(name+'.source.json')).write_text(json.dumps({'url':url,'fields':fields,'out_sr':2249,
            'retrieved':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sha256':hashlib.sha256(raw).hexdigest(),
            'last_edit':meta.get('editingInfo'),'copyright':meta.get('copyrightText','')},indent=2)+'\n')
        print(name,len(features))


if __name__ == '__main__':
    p=argparse.ArgumentParser();p.add_argument('--cache',type=Path,default=CACHE)
    fetch(p.parse_args().cache)
