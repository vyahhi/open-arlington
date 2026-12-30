"""Explicit, checksum-pinned public imagery acquisition. No runtime API or key.

The published source receipt includes only the 14 index tiles intersecting the
native town boundary. Images/archives stay in the user's cache, outside Git.
"""
import hashlib,json,sys,urllib.request,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT))
from cities import load
CITY=load('arlington');CACHE=Path.home()/'Library/Caches/open-arlington/aerial2025'

def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    CACHE.mkdir(parents=True,exist_ok=True)
    receipt=json.loads((ROOT/'arlington/aerial/sources.json').read_text())
    assert receipt['index_sha256']==CITY.aerial.sha256 and receipt['index_url']==CITY.aerial.download
    for row in receipt['tiles']:
        target=CACHE/row['image']
        if target.exists() and digest(target)==row['image_sha256']:continue
        archive=CACHE/row['url'].rsplit('/',1)[-1]
        if not archive.exists():
            with urllib.request.urlopen(row['url'],timeout=120)as response:
                data=response.read(64*1024*1024+1)
            if len(data)>64*1024*1024:raise ValueError('Unexpected tile size')
            if hashlib.sha256(data).hexdigest()!=row['archive_sha256']:raise ValueError('Changed public tile')
            archive.write_bytes(data)
        if digest(archive)!=row['archive_sha256']:raise ValueError('Archive checksum mismatch')
        with zipfile.ZipFile(archive)as z:
            name=next(n for n in z.namelist()if Path(n).name==target.name)
            data=z.read(name)
        if hashlib.sha256(data).hexdigest()!=row['image_sha256']:raise ValueError('Image checksum mismatch')
        target.write_bytes(data)
        print(row['name'],flush=True)
    print('All pinned RGB-IR tiles available locally; no request for cached tiles.')

if __name__=='__main__':main()
