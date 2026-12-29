"""Explicit, opt-in public OSM opening acquisition; builds never access the network."""
import datetime
import hashlib
import json
from pathlib import Path
import urllib.parse
import urllib.request

CACHE=Path.home()/'Library/Caches/open-arlington/openings'
QUERIES={
    'osm-openings':'[out:json][timeout:90];nwr["entrance"](42.391,-71.207,42.443,-71.126);out body geom;',
    'osm-components':'[out:json][timeout:90];(nwr["window"](42.391,-71.207,42.443,-71.126);nwr["building:part"](42.391,-71.207,42.443,-71.126);nwr["building"="porch"](42.391,-71.207,42.443,-71.126);nwr["man_made"="porch"](42.391,-71.207,42.443,-71.126););out body geom;',
}


def fetch(cache=CACHE):
    cache.mkdir(parents=True,exist_ok=True)
    for name,query in QUERIES.items():
        url='https://overpass-api.de/api/interpreter?'+urllib.parse.urlencode({'data':query})
        request=urllib.request.Request(url,headers={'User-Agent':'OpenArlington/1.0 public exterior facts (github.com/vyahhi/open-arlington)'})
        with urllib.request.urlopen(request,timeout=110) as r:raw=r.read()
        d=json.loads(raw)
        if 'remark' in d:raise RuntimeError('Incomplete Overpass extract: '+d['remark'])
        (cache/(name+'.json')).write_bytes(raw)
        (cache/(name+'.source.json')).write_text(json.dumps({'url':url,'query':query,
            'retrieved':datetime.datetime.now(datetime.timezone.utc).isoformat(),'timestamp':d['osm3s']['timestamp_osm_base'],
            'sha256':hashlib.sha256(raw).hexdigest()},indent=2)+'\n')
        print(name,len(d['elements']))


if __name__=='__main__':fetch()
