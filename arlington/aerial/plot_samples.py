"""Deterministic geospatial contact sheet for sampling the automatic result.

This does not edit source imagery or feed pictures to a remote model. It plots
RGB and vector outlines locally. No hand-picked per-property geometry fixes.
"""
import hashlib,sys
from pathlib import Path
import numpy as np
import rasterio
from PIL import Image,ImageDraw
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT))
from arlington.aerial.assemble import CACHE,STEP,Affine,read,polygon,bounded_window,CITY,OUT

def main():
    snap=read(ROOT/CITY.streetscape.snapshot);parcels={p['id']:p for p in snap['parcels']}
    surfaces=[(kind,f)for kind in ['driveways','paths']for f in read(OUT/(kind+'.json.gz'))['features']]
    ids=sorted({f['p']['parcel']for kind,f in surfaces},key=lambda s:hashlib.sha256(('arlington-aerial-validation-v1:'+s).encode()).hexdigest())[:24]
    panels=[];samples=[]
    with rasterio.open(next(CACHE.glob('mosaic-*.tif')))as src:
        t=Affine(STEP,0,src.transform.c-CITY.grid.origin[0],0,-STEP,src.transform.f-CITY.grid.origin[1])
        for identity in ids:
            p=parcels[identity];pg=polygon(p['rings']);win=bounded_window(pg.buffer(8).bounds,t,src.width,src.height);data=src.read([1,2,3],window=win)
            a=Image.fromarray(np.moveaxis(data,0,2));scale=min(350/a.width,280/a.height);a=a.resize((round(a.width*scale),round(a.height*scale)),Image.Resampling.NEAREST);panel=Image.new('RGB',(360,340),'white');panel.paste(a,((360-a.width)//2,30));d=ImageDraw.Draw(panel)
            def project(ring):
                return [((x/10-t.c)/STEP-win.col_off)*a.width/win.width+(360-a.width)//2 if i%2==0 else ((t.f-x/10)/STEP-win.row_off)*a.height/win.height+30 for i,x in enumerate(ring)]
            d.text((7,4),p['address'][:48],fill='black')
            for ring,*holes in p['rings']:d.line(project(ring)+project(ring)[:2],fill='#ffee00',width=1)
            for b in snap['buildings']:
                if polygon(b['rings']).intersects(pg):
                    for ring,*holes in b['rings']:d.line(project(ring)+project(ring)[:2],fill='#ff4444',width=1)
            counts={}
            for kind,f in surfaces:
                if f['p']['parcel']!=identity:continue
                counts[kind]=counts.get(kind,0)+1
                for ring in f['g']:d.line(project(ring)+project(ring)[:2],fill='#00ffff'if kind=='driveways'else'#ff55ff',width=2)
            d.text((7,320),'cyan driveway / pink path '+str(counts),fill='black');panels.append(panel);samples.append({'parcel':identity,'address':p['address'],'counts':counts})
    for group in range(3):
        sheet=Image.new('RGB',(1440,680),'white')
        for i,p in enumerate(panels[group*8:(group+1)*8]):sheet.paste(p,((i%4)*360,(i//4)*340))
        output=CACHE/f'validation-{group+1}.png';sheet.save(output);print(output)
    import json
    (CACHE/'validation-sample.json').write_text(json.dumps(samples,indent=2))

if __name__=='__main__':main()
