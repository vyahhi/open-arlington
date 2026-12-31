"""Town-wide navigation directory. Admission here never changes a facade.

The renderer's stricter storefront catalogue remains independent. This module
combines current school records, mapped places and public business locations,
and accounts for every input row in a reproducible coverage report.
"""
from collections import Counter
import difflib
import hashlib
import io
import json
import math
from pathlib import Path
import re
import zipfile

import pyproj
import shapefile
import shapely
from shapely.geometry import Point

from cities import load
from arlington.businesses.assemble import address_agrees, norm
from medford_walk.signs import personal

ROOT=Path(__file__).resolve().parents[2]
CITY=load('arlington')
FORMAL_SCHOOLS={'school','elementary_school','high_school','middle_school','private_school','public_school'}
SOURCE_GROUPS={'education','food_and_drink','shopping','health_care','lifestyle_services',
    'services_and_business','sports_and_recreation','community_and_government',
    'cultural_and_historic','travel_and_transportation','arts_and_entertainment','lodging'}
SCHOOL_WORDS={'school','schools','elementary','middle','high','academy','preschool','nursery','public','private',
    'arlington','the','of','saint','st','john','cyrus','norcross'}



def aliases(name, supplied=()):
    out=set(supplied)
    short=re.sub(r',?\s+Arlington(?:,?\s+MA)?$','',name,flags=re.I).strip()
    out.add(short)
    out.add(short+' Arlington')
    legal=re.sub(r',?\s+(?:llc|inc\.?|corp\.?)$','',short,flags=re.I).strip()
    out.update([legal,legal+' Arlington'])
    for acronym in re.findall(r'\(([A-Z][A-Z0-9]{1,7})\)',name):out.update([acronym,acronym+' Arlington'])
    for value in list(out|{name}):
        if re.search(r'\bmathematics\b',value,re.I):out.add(re.sub(r'\bmathematics\b','Math',value,flags=re.I))
    return sorted(v for v in out if v and v!=name)


def entity_name(name):
    value=norm(re.sub(r'\([^)]*\)','',name))
    return re.sub(r'\s+arlington(?: ma)?$','',value)


def school_tokens(name):
    return {w for w in entity_name(name).split() if len(w)>2 and w not in SCHOOL_WORDS}


def same_school(a,b):
    if entity_name(a)==entity_name(b):return True
    aa,bb=school_tokens(a),school_tokens(b)
    return bool(aa and bb and (aa<=bb or bb<=aa))


def source_key(source):
    id=source.get('id')or source['url']
    if source['provider']=='OpenStreetMap':id=id.split('openstreetmap.org/')[-1]
    return (source['provider'],id)


def source_ids(record):
    return {source_key(s)for s in record.get('sources',[record['source']])}


def source_point(e,project):
    if e['type']=='node':return project(e['lon'],e['lat'])
    if e.get('geometry') and len(e['geometry'])>=4 and e['geometry'][0]==e['geometry'][-1]:
        p=shapely.make_valid(shapely.Polygon([project(v['lon'],v['lat']).coords[0]for v in e['geometry']]))
        return p.representative_point()
    if e.get('center'):return project(e['center']['lon'],e['center']['lat'])
    if e.get('bounds'):
        b=e['bounds'];return project((b['minlon']+b['maxlon'])/2,(b['minlat']+b['maxlat'])/2)
    return None


def overture_source(r,release):
    contributions=sorted({(s['dataset'],s['license'],s.get('update_time')or'')for s in r['sources']if s.get('dataset')and s.get('license')})
    return {'provider':'Overture','id':r['id'],'url':'https://explore.overturemaps.org/?gers='+r['id'],
        'release':release,'version':r['version'],'name':r['names']['primary'],'confidence':r.get('confidence'),
        'operating_status':r.get('operating_status'),'taxonomy':(r.get('taxonomy')or{}).get('primary'),
        'licenses':sorted({v[1]for v in contributions}),
        'contributions':[{'dataset':a,'license':b,'updated':c}for a,b,c in contributions]}


def location(p,address,snapshot,polygons,tree):
    inside=[int(i)for i in tree.query(p,predicate='intersects')]
    nearby=[int(i)for i in tree.query(p.buffer(60))]
    matches=[i for i in nearby if address and polygons[i].distance(p)<=60 and
        any(address_agrees(address,a)for a in snapshot['parcels'][i].get('addresses',[snapshot['parcels'][i]['address']]))]
    selected=matches if matches else inside
    parcel=snapshot['parcels'][selected[0]]['id']if len(selected)==1 else None
    codes={str(c)for i in selected for c in snapshot['parcels'][i]['use_codes']}
    nonresidential=any(c.startswith(('3','4','9','03','04'))for c in codes)
    residential=bool(codes)and not nonresidential and any(c.startswith('1')for c in codes)
    return {'parcel':parcel,'address_match':bool(matches),'nonresidential':nonresidential,
        'residential':residential,'has_parcel':bool(selected),'inside':bool(inside),
        'contradictory_address':bool(address and inside and not matches)}


def search_admission(confidence,status,loc,corroborated=False):
    if status=='permanently_closed':return 'closed'
    if loc['residential']:return 'residential-location'
    if confidence>=.9 and loc['nonresidential'] and (loc['address_match']or not loc['contradictory_address']):
        return 'high-confidence-public-location'
    if confidence>=.75 and loc['nonresidential']and loc['address_match']and(status=='open'or corroborated):
        return 'address-corroborated'
    return 'insufficient-location-evidence'if confidence>=.9 else 'insufficient-confidence-or-corroboration'


def school_records(cache,snapshot,boundary,tree,polygons,project,osm,existing):
    source=CITY.streetscape.sources['school-directory']
    raw=(cache/'schools.zip').read_bytes()
    if hashlib.sha256(raw).hexdigest()!=source.sha256:raise ValueError('School archive differs from the city source pin')
    archive=zipfile.ZipFile(io.BytesIO(raw));base=next(n[:-4]for n in archive.namelist()if n.endswith('.shp'))
    prj=archive.read(base+'.prj').decode()
    if 'Massachusetts_Mainland'not in prj or 'UNIT["Meter",1.0]'not in prj:raise ValueError('Unexpected school CRS')
    reader=shapefile.Reader(shp=io.BytesIO(archive.read(base+'.shp')),shx=io.BytesIO(archive.read(base+'.shx')),dbf=io.BytesIO(archive.read(base+'.dbf')))
    transform=pyproj.Transformer.from_crs(source.crs,CITY.grid.crs,always_xy=True)
    overrides=json.loads((ROOT/'arlington/search/school-locations.json').read_text())
    by_id={e['type']+'/'+str(e['id']):e for e in osm['elements']}
    corrections={r['school']:r for r in overrides['records']}
    records=[]
    for row,shape in zip(reader.iterRecords(fields=['SCHID','NAME','ADDRESS','TOWN','TYPE']),reader.iterShapes()):
        r=row.as_dict()
        if r['TOWN'].casefold()!=CITY.title.casefold():continue
        x,y=transform.transform(*shape.points[0]);p=Point(x-CITY.grid.origin[0],y-CITY.grid.origin[1])
        original={'name':r['NAME'],'address':r['ADDRESS'],'xy':[round(p.x,2),round(p.y,2)]}
        evidence={'provider':'MassGIS / DESE','id':r['SCHID'],'url':source.metadata,'edition':source.date,
            'license':'public-domain','credit':'MassGIS (Bureau of Geographic Information), Commonwealth of Massachusetts EOTSS',
            'original':original,'school_type':r['TYPE']}
        address=r['ADDRESS']
        if r['SCHID']in corrections:
            correction=corrections[r['SCHID']];e=by_id[correction['point_osm']]
            p=source_point(e,project);address=correction['address']
            evidence['physical_location']={'url':correction['source'],'checked':overrides['checked'],
                'point_osm':correction['point_osm'],'note':correction['note']}
        if not boundary.covers(p):raise ValueError('Arlington school point outside town')
        loc=location(p,address,snapshot,polygons,tree)
        nearby=[v for v in existing if v['category']=='school'and same_school(v['name'],r['NAME'])]
        # Retain the familiar mapped display name; the state's ID and location
        # remain authoritative. Older/wrong-site records never win the point.
        preferred=sorted(nearby,key=lambda v:math.dist(v['xy'],[p.x,p.y]))
        name=preferred[0]['name']if preferred else r['NAME']
        if ';'in name or re.search(r'\bHS$',name):name=r['NAME']
        records.append({'id':'school/'+r['SCHID'],'name':name,'aliases':aliases(name,[r['NAME']]),
            'category':'school','xy':[round(p.x,2),round(p.y,2)],'address':address,'parcel':loc['parcel'],
            'source':evidence,'sources':[evidence],'quality':'authoritative-school','business':None})
    return records


def merge(records,candidate):
    for current in records:
        same_id=bool(source_ids(current)&source_ids(candidate))
        distance=math.dist(current['xy'],candidate['xy'])
        nearby=distance<120 or(current['parcel']and current['parcel']==candidate['parcel'])
        school=current['quality']=='authoritative-school'and candidate['category']in {'school','elementary_school','high_school','middle_school','private_school','public_school','preschool','education'}and same_school(current['name'],candidate['name'])
        if not same_id and not nearby and not school:continue
        a,b=entity_name(current['name']),entity_name(candidate['name'])
        named=a==b or(min(len(a),len(b))>8 and difflib.SequenceMatcher(None,a,b).ratio()>=.9)
        address_ok=not(current['address']and candidate['address'])or address_agrees(current['address'],candidate['address'])
        if school and (not nearby or not address_ok) and not same_id:
            return current,'school-location-conflict'
        if same_id or(school and nearby)or(named and nearby and address_ok):
            current['aliases']=aliases(current['name'],[*current['aliases'],candidate['name'],*candidate['aliases']])
            known=source_ids(current)
            for source in candidate['sources']:
                if source_key(source)not in known:current['sources'].append(source);known.add(source_key(source))
            if not current['parcel']:current['parcel']=candidate['parcel']
            if not current['address']:current['address']=candidate['address']
            if candidate['business']:current['business']=candidate['business']
            return current,'merged'
    records.append(candidate)
    return candidate,'added'


def expand_directory(cache,snapshot,existing,osm,polygons,boundary,tree,project):
    raw=(cache/'overture-places.json').read_bytes()
    meta=json.loads((cache/'overture-places.source.json').read_text())
    if hashlib.sha256(raw).hexdigest()!=meta['sha256']:raise ValueError('Overture source hash mismatch')
    overture=json.loads(raw)
    businesses=json.loads((ROOT/'data/arlington/businesses/catalogue.json').read_text())['businesses']
    baseline=json.loads((ROOT/'arlington/search/baseline.json').read_text())
    before=baseline['records']
    records=school_records(cache,snapshot,boundary,tree,polygons,project,osm,existing)
    unlisted_school_names={entity_name(r['name'])for r in existing if r['category']in FORMAL_SCHOOLS and not any(same_school(s['name'],r['name'])for s in records if s['quality']=='authoritative-school')}
    decisions=[]
    verified_config=json.loads((ROOT/'arlington/search/verified.json').read_text())
    superseded={id for r in verified_config['records']for id in r.get('supersedes',[])}
    def record_decision(provider,id,reason,entity=None):
        hidden=reason in {'personal-or-non-place','residential-location','private-access'}
        decisions.append({'provider':provider,'id':None if hidden else str(id),'reason':reason,'place':entity['id']if entity else None})
    def add(r,provider,id):
        entity,reason=merge(records,r);record_decision(provider,id,reason,entity);return entity
    for r in existing:
        if (r['category']in FORMAL_SCHOOLS or(r['category']=='kindergarten'and entity_name(r['name'])in unlisted_school_names))and not any(same_school(s['name'],r['name'])for s in records if s['quality']=='authoritative-school'):
            record_decision('Existing landmark',r['id'],'formal-school-unmatched-current-directory');continue
        r={**r,'aliases':aliases(r['name'],r['aliases']),'sources':[r['source']],
            'quality':'operator-verified'if r['source'].get('verification')else'mapped-place','business':None}
        if r['quality']=='operator-verified':records.insert(0,r)
        else:add(r,'Existing landmark',r['id'])
    for b in businesses:
        sources=[]
        for s in b['sources']:
            s=dict(s)
            if s['provider']=='OpenStreetMap':s.setdefault('id',s['url'].split('openstreetmap.org/')[-1])
            sources.append(s)
        first=sources[0]
        r={'id':('overture/'if first['provider']=='Overture'else'')+first['id'],'name':b['name'],
            'aliases':aliases(b['name']),'category':b['category'],'xy':b['xy'],'address':b['address'],
            'parcel':b['loc_id'],'source':first,'sources':sources,'quality':'matched-facade-listing','business':b['id']}
        add(r,'Render catalogue',b['id'])
    indexed_osm={s.get('id')or s['url'].split('openstreetmap.org/')[-1]for r in records for s in r['sources']if s['provider']=='OpenStreetMap'}
    for e in osm['elements']:
        id=e['type']+'/'+str(e['id']);t=e.get('tags',{});name=t.get('name','')
        if id in superseded:record_decision('OpenStreetMap',id,'operator-address-superseded');continue
        if id in indexed_osm:record_decision('OpenStreetMap',id,'existing-source');continue
        if not name or personal(name)or re.search(r'\b(?:realty trust|nominee trust|holdings)\b',name,re.I):
            record_decision('OpenStreetMap',id,'personal-or-non-place');continue
        if any(t.get(k)in{'yes','true','1'}for k in ['disused','abandoned'])or any(k.startswith(('disused:','abandoned:','was:'))for k in t):
            record_decision('OpenStreetMap',id,'closed');continue
        if t.get('access')=='private':record_decision('OpenStreetMap',id,'private-access');continue
        category=next((t[k]for k in ['shop','amenity','office','craft','tourism','leisure']if t.get(k)),None)
        if not category or category in {'bench','toilets','waste_basket','parking','parking_entrance','vending_machine','drinking_water'}:
            record_decision('OpenStreetMap',id,'outside-directory-scope');continue
        if category=='kindergarten'and entity_name(name)in unlisted_school_names:
            record_decision('OpenStreetMap',id,'formal-school-unmatched-current-directory');continue
        if category in FORMAL_SCHOOLS and not any(same_school(s['name'],name)for s in records if s['quality']=='authoritative-school'):
            record_decision('OpenStreetMap',id,'formal-school-unmatched-current-directory');continue
        p=source_point(e,project)
        if p is None or not boundary.covers(p):record_decision('OpenStreetMap',id,'outside-town-or-no-point');continue
        address=' '.join(t.get(k,'')for k in ['addr:housenumber','addr:street']).strip()
        loc=location(p,address,snapshot,polygons,tree)
        if loc['residential']and not t.get('amenity')in{'school','library','place_of_worship'}:
            record_decision('OpenStreetMap',id,'residential-location');continue
        supplied=[v.strip()for k in ['alt_name','short_name','official_name','name:en']for v in t.get(k,'').split(';')if v.strip()]
        source={'provider':'OpenStreetMap','id':id,'url':'https://www.openstreetmap.org/'+id,'license':'ODbL-1.0','snapshot':osm['osm3s']['timestamp_osm_base']}
        add({'id':id,'name':name,'aliases':aliases(name,supplied),'category':category,'xy':[round(p.x,2),round(p.y,2)],
             'address':address,'parcel':loc['parcel'],'source':source,'sources':[source],'quality':'mapped-place','business':None},'OpenStreetMap',id)
    closed=[]
    for row in overture:
        if row.get('operating_status')=='permanently_closed'and(row.get('confidence')or 0)>=.9:
            geom=shapely.from_wkb(bytes.fromhex(row['geometry']));p=project(geom.x,geom.y)
            closed.append((entity_name((row.get('names')or{}).get('primary','')),p))
    # Preserve established rendered bindings; do not rewrite facades from a
    # directory pass. New unverified source entries with a closure conflict stay out.
    retained=[]
    for r in records:
        if r['quality']in{'authoritative-school','operator-verified','matched-facade-listing'}or r['business']:
            retained.append(r);continue
        if any(entity_name(r['name'])==n and p.distance(Point(*r['xy']))<120 for n,p in closed):
            record_decision('Directory',r['id'],'closure-conflict');continue
        retained.append(r)
    records=retained
    for row in overture:
        id=row['id'];name=(row.get('names')or{}).get('primary','')
        if not name or personal(name)or re.search(r'\b(?:realty trust|nominee trust|holdings)\b',name,re.I):
            record_decision('Overture',id,'personal-or-non-place');continue
        geom=shapely.from_wkb(bytes.fromhex(row['geometry']))
        if geom.geom_type!='Point':record_decision('Overture',id,'no-point');continue
        p=project(geom.x,geom.y)
        if not boundary.covers(p):record_decision('Overture',id,'outside-town');continue
        if row.get('operating_status')=='permanently_closed':record_decision('Overture',id,'closed');continue
        taxonomy=row.get('taxonomy')or{};category=taxonomy.get('primary')or row.get('basic_category')
        hierarchy=taxonomy.get('hierarchy')or[]
        if not category or not hierarchy or hierarchy[0]not in SOURCE_GROUPS:
            record_decision('Overture',id,'outside-directory-scope');continue
        if category in FORMAL_SCHOOLS and not any(same_school(s['name'],name)for s in records if s['quality']=='authoritative-school'):
            record_decision('Overture',id,'formal-school-unmatched-current-directory');continue
        addresses=[a for a in row.get('addresses')or[]if a.get('country')=='US']
        if any(a.get('locality')and a['locality'].casefold()!=CITY.title.casefold()for a in addresses):
            record_decision('Overture',id,'address-town-conflict');continue
        address=next((a.get('freeform','')for a in addresses),'')or''
        source=overture_source(row,meta['release'])
        loc=location(p,address,snapshot,polygons,tree)
        candidate={'id':'overture/'+id,'name':name,'aliases':aliases(name),'category':category,
            'xy':[round(p.x,2),round(p.y,2)],'address':address,'parcel':loc['parcel'],
            'source':source,'sources':[source],'quality':'candidate','business':None}
        # Existing source IDs are already admitted by their established record.
        known=next((r for r in records if source_key(source)in source_ids(r)),None)
        if known:record_decision('Overture',id,'existing-source',known);continue
        # Check genuine multi-provider/name matches before rejecting a lower
        # confidence duplicate. Merging contributes provenance, not a new venue.
        trial=[dict(r,aliases=list(r['aliases']),sources=list(r['sources']))for r in records]
        matched,why=merge(trial,candidate)
        if why=='school-location-conflict':record_decision('Overture',id,why,matched);continue
        corroborated=why=='merged'and any(s['provider']!='Overture'for s in matched['sources'])
        admission=search_admission(row.get('confidence')or 0,row.get('operating_status'),loc,corroborated)
        if corroborated and(row.get('confidence')or 0)>=.75:admission='cross-provider-match'
        if admission not in {'high-confidence-public-location','address-corroborated','cross-provider-match'}:
            record_decision('Overture',id,admission);continue
        candidate['quality']=admission
        add(candidate,'Overture',id)
    records.sort(key=lambda r:(r['name'].casefold(),r['id']))
    for r in records:r['aliases']=aliases(r['name'],r['aliases'])
    before_names={entity_name(r['name'])for r in before}
    counts=Counter(d['reason']for d in decisions)
    by_category=Counter(r['category']for r in records)
    schools=[r for r in records if r['quality']=='authoritative-school']
    accounting=Counter(d['provider']for d in decisions)
    assert accounting['OpenStreetMap']==len(osm['elements'])
    assert accounting['Overture']==len(overture)
    report={'schema':1,'policy_edition':'2026-12-31','accounting':dict(accounting),'source_counts':{'osm':len(osm['elements']),'overture':len(overture),'state_schools':len(schools)},
        'before':baseline['counts'],'baseline_commit':baseline['source_commit'],
        'after':{'places':len(records),'parcel_links':sum(bool(r['parcel'])for r in records),
            'new_names':sum(entity_name(r['name'])not in before_names for r in records),
            'new_destinations':sum(not any(entity_name(b['name'])in{entity_name(v)for v in [r['name'],*r['aliases']]}and math.dist(b['xy'],r['xy'])<200 for b in before)for r in records),
            'state_schools':len(schools),'district_schools':sum(r['source'].get('school_type')in {'ELE','MID','SEC'}for r in schools),
            'render_bindings':sum(bool(r['business'])for r in records)},
        'quality_counts':dict(sorted(Counter(r['quality']for r in records).items())),
        'category_counts':dict(sorted(by_category.items())),'decisions':dict(sorted(counts.items())),
        'schools':[{'id':r['id'],'name':r['name'],'address':r['address'],'parcel':r['parcel']}for r in schools],
        'new_examples':[{'id':r['id'],'name':r['name'],'category':r['category'],'address':r['address']}for r in records if entity_name(r['name'])not in before_names][:40],
        'limits':['Search destinations are not observed entrances, public-access permission, current opening status or whole-building use.',
            'Search-only additions never change a roof, facade, sign or navigation graph.',
            'High confidence alone does not admit residential or contradictory locations; medium confidence requires nonresidential address evidence and open status or cross-provider corroboration.',
            'Coverage measures pinned source records, not every operating organization in town.'],
        'input_accounting':decisions}
    return records,report
