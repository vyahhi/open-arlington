"""Explicit, single-request acquisition of the city-pinned public MHC archive."""
import datetime
import hashlib
import json
from pathlib import Path
import sys
import urllib.error
import urllib.request
from urllib.parse import urlparse

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from cities import load
from arlington.historic.assemble import CACHE


def main():
    source=load('arlington').historic
    path=CACHE/Path(urlparse(source.download).path).name
    if path.exists():
        if hashlib.sha256(path.read_bytes()).hexdigest()!=source.sha256:
            raise ValueError('Cached archive differs from the pinned source; stopped')
        if not (CACHE/'source.json').is_file():
            raise ValueError('Cached source has no retrieval receipt; stopped')
        print('Using verified cached MHC archive; no network request')
        return
    req=urllib.request.Request(source.download,headers={'User-Agent':'OpenArlington public-data importer (github.com/vyahhi/open-arlington)'})
    try:
        with urllib.request.urlopen(req,timeout=60) as response:
            raw=response.read(64*1024*1024+1)
    except urllib.error.HTTPError as error:
        raise ValueError(f'MHC archive HTTP {error.code}; stopped without retry') from None
    if len(raw)>64*1024*1024 or hashlib.sha256(raw).hexdigest()!=source.sha256:
        raise ValueError('Downloaded archive size or checksum differs from city pin; stopped')
    CACHE.mkdir(parents=True,exist_ok=True)
    temporary=path.with_suffix('.zip.part');temporary.write_bytes(raw);temporary.replace(path)
    (CACHE/'source.json').write_text(json.dumps({'url':source.download,'sha256':source.sha256,
        'retrieved':datetime.datetime.now(datetime.timezone.utc).isoformat()},indent=2)+'\n')
    print('Saved verified public MHC archive outside Git')


if __name__=='__main__':
    try:main()
    except (ValueError,OSError) as error:raise SystemExit(str(error)) from None
