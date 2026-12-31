"""Fetch the pinned public school directory; normal search builds stay offline."""
import datetime
import hashlib
import json
from pathlib import Path
import urllib.request

from cities import load

CACHE=Path.home()/'Library/Caches/open-arlington/businesses'


def main():
    source=load('arlington').streetscape.sources['school-directory']
    CACHE.mkdir(parents=True,exist_ok=True)
    path=CACHE/'schools.zip'
    if path.exists():
        raw=path.read_bytes()
    else:
        request=urllib.request.Request(source.download,headers={'User-Agent':'OpenArlington public school directory importer'})
        with urllib.request.urlopen(request,timeout=60) as response:raw=response.read(8*1024*1024+1)
    if len(raw)>8*1024*1024 or hashlib.sha256(raw).hexdigest()!=source.sha256:
        raise ValueError('School archive differs from the city source pin; stopped')
    if not path.exists():path.write_bytes(raw)
    receipt=CACHE/'schools.source.json'
    if not receipt.exists():receipt.write_text(json.dumps({'url':source.download,'sha256':source.sha256,
        'retrieved':datetime.datetime.now(datetime.timezone.utc).isoformat(),'edition':source.date},indent=2)+'\n')
    print('Verified cached public school directory; raw archive stays outside Git')


if __name__=='__main__':main()
