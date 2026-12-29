// Build the actual OpenMedford application for Arlington. The upstream renderer
// modules stay unchanged on disk; this narrow build adapter supplies city values.
import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {centerPage} from './pilot/center/page.mjs';
import {accuracyPage} from './accuracy/page.mjs';
const root=resolve(import.meta.dirname,'..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const venueViews=JSON.parse(read('data/arlington/businesses/catalogue.json')).businesses.filter(r=>r.verified);
const views=JSON.stringify({...JSON.parse(read('arlington/views.json')),...Object.fromEntries(venueViews.map(r=>[r.category==='cinema'?'capitol-theatre':'regent-theatre',{x:r.view[0],y:r.view[1],heading:r.view[2]}]))});
const transforms=[];
const plugin={name:'arlington-city-profile',setup(api){
  // Upstream installs Three inside viewer/. Resolve its explicit file imports
  // against this fork's single lockfile, including on a fresh checkout.
  api.onResolve({filter:/viewer\/node_modules\//},args=>({path:resolve(root,'node_modules',args.path.split('viewer/node_modules/')[1])}));
  api.onResolve({filter:/walk\/(paving-covers|river-basin|bridge-profiles)\.json$/},args=>({path:args.path,namespace:'arlington-empty-city-records'}));
  api.onLoad({filter:/.*/,namespace:'arlington-empty-city-records'},args=>({contents:JSON.stringify(args.path.includes('river-basin')?{path:{from:1e9,y:[0,0,0,0]}}:args.path.includes('bridge-profiles')?{start:0,step:50}:[]),loader:'json'}));
  api.onLoad({filter:/medford[\/]walk[\/]src[\/].*\.mjs$/},args=>{
    let code=readFileSync(args.path,'utf8');const file=args.path.split('/').at(-1);
    if(file==='sound.mjs')throw Error('Audio is not part of the Arlington build');
    const patch=(from,to)=>{if(!code.includes(from))throw Error('Upstream pilot hook changed: '+file+' '+from.slice(0,65));code=code.replace(from,to);};
    if(file==='fronts.mjs'){
      code='import {businessInfo,businessClass} from "../../../arlington/businesses/profile.mjs";\nimport {assessorPorch} from "../../../arlington/assessor/profile.mjs";\nimport {pilotForRow,pilotLook,pilotSegments} from "../../../arlington/pilot/profile.mjs";\n'+code;
      patch('return {loc, use, address:', 'return businessInfo(row,{pilot:pilotForRow(row), loc, use, address:');
      patch('useDesc: json.uses[useDesc], main: !!s[1], share: s[2]};', 'useDesc: json.uses[useDesc], main: !!s[1], share: s[2]});');
      patch('export function classOf(info, area) {','export function classOf(info, area) {\n  const mapped=businessClass(info,null);if(mapped)return mapped;');
      patch('export function lookOf(row, cls, info) {','export function lookOf(row, cls, info) {\n  if(info?.business?.preserve_body)cls=info.assessor_front;');
      patch('flatTint: 0.62 + ((seed >>> 20) % 10) * 0.025,','flatTint: 0.62 + ((seed >>> 20) % 10) * 0.025, ...pilotLook(row),');
      patch('  return out;\n}\n\n/** Upper-storey window bays', '  return pilotSegments(p,out);\n}\n\n/** Upper-storey window bays');
      patch('export function roofOf(cls, info, box, seed) {','export function roofOf(cls, info, box, seed) {\n  if(info?.pilot?.observations.roof_form) return {form:info.pilot.observations.roof_form,pitch:info.pilot.observations.roof_form === "hip" ? 0.28 : 0.72};');
      patch('  const style = info?.style || "";', '  if(info?.business?.preserve_body)cls=info.assessor_front;\n  const style = info?.style || "";');
      patch('let levels = info && info.main && info.stories >= 1 ? Math.floor(info.stories + 0.01) : 0;', 'let levels = info?.pilot?.observations.full_storeys || (info && info.main && info.stories >= 1 ? Math.floor(info.stories + 0.01) : 0);');
      patch('export function porchLevels(p) {','export function porchLevels(p) {\n  const observed=p.info?.pilot?.observations.porch_tiers;\n  if(observed != null){const w=p.walls[p.front];return w && p.look.kind === "wood" && w.len >= 15 && w.streetD >= 25 && bays(w).n >= 2 ? Math.min(observed,p.levels) : 0;}');
      patch('  if (p.front < 0 || p.look.kind', '  const recorded=assessorPorch(p);if(recorded!==null)return recorded;\n  if (p.front < 0 || p.look.kind');
      patch('    for (const g of segs) {','    for (const g of segs) {\n      if(s[5]!=null&&g.p.row!==s[5])continue;');
    }
    if(file==='buildings.mjs'){
      code='import {decorateBusiness,businessRecord,businessForRow} from "../../../arlington/businesses/profile.mjs";\nimport {assessorWallTone} from "../../../arlington/assessor/profile.mjs";\nimport {decoratePilot,pilotRecord,pilotForRow} from "../../../arlington/pilot/profile.mjs";\n'+code;
      patch('        p.front = frontWall(p, index);','        decoratePilot(p,b);decorateBusiness(p,b);\n        p.front = p.landmark?.front ?? frontWall(p, index);');
      patch('        // The storefront kind drawn from the assessor Style', '        Object.assign(p.record,pilotRecord(p),businessRecord(p));\n        // The storefront kind drawn from the assessor Style');
      patch('if (fronts) for (const r of b.records) r.address = fronts.get(r.row)?.address || "";', 'if (fronts) for (const r of b.records) {r.address = fronts.get(r.row)?.address || ""; r.pilot=pilotForRow(r.row);r.business=businessForRow(r.row); }');
      patch('return look.finish === "brick" ? "#93503d" : look.finish === "tan" ? "#b89a74" : look.wall;', 'return assessorWallTone(row,look,pilotForRow(row));');
      code=code.replace('"OpenStreetMap (Map data (c) OpenStreetMap contributors, ODbL) on the shop front nearest each "','"OSM / Overture public place records (see per-listing provenance) on a frontage of the matched structure nearest each "');
    }
    if(file==='relief.mjs'){
      code='import {businessDisplay} from "../../../arlington/businesses/profile.mjs";\n'+code;
      patch('  const tag = sign ? sign.tag : "";', '  const tag = sign ? sign.tag : "";\n  const display=businessDisplay(sign);if(display!==null)return [SHOP,display];');
    }
    if(file==='search.mjs'){
      code='import {businessSearchRows} from "../../../arlington/businesses/profile.mjs";\n'+code;
      patch('export function createSearch(ctx) {','export function createSearch(ctx) {\n  const businesses=businessSearchRows(norm);');
      patch('return [...head, ...rank(addresses || [], q, limit - head.length)].slice(0, limit);','const biz=numbered?[]:rank(businesses,q,limit);\n    return [...biz,...head.filter(it=>!biz.some(b=>b.key===it.key)), ...rank(addresses || [], q, limit)].slice(0, limit);');
    }
    if(file==='shell.mjs'){
      code='import {landmarkOrnament} from "../../../arlington/pilot/center/landmarks.mjs";\nimport {roofZ} from "../../../arlington/pilot/geometry.mjs";\n'+code;
      patch('if (R.form === "gable" || R.form === "hip") {','if (R.curated) {\n      for(const facet of R.curated) tri(get("roof"),facet,facet.map(P=>[P[0]/10,P[1]/10]));\n      cur.col=paint;\n    } else if (R.measured) {\n      for(const pts of R.facets) poly2(get("roof"),pts,P=>roofZ(P,R.measured,p.top),P=>[P[0]/10,P[1]/10]);\n      cur.col=paint;\n    } else if (R.form === "gable" || R.form === "hip") {');
      patch('    // ---- roofs ----', `    landmarkOrnament(p,{
      prism:(w,u0,u1,z0,z1,d,color)=>{cur.col=q.set(color);prism(get("trim"),w,u0,u1,z0,z1,d);cur.col=paint;},
      face:(pts,color)=>{cur.col=q.set(color);for(let i=1;i<pts.length-1;i++)tri(get("trim"),[pts[0],pts[i],pts[i+1]],[[0,0],[1,0],[1,1]]);cur.col=paint;}
    });
    // ---- roofs ----`);
    }
    if(file==='app.mjs'){
      code=code.replace(/^import .*\b(createSound|createReports|medfordLocal)\b.*\n/gm,'');
      code=code.replace(/^  modules\.sound = W\.sound = createSound\(ctx\);\n/gm,'');
      code=code.replace(/^  modules\.sound\.wire\(\);\n/gm,'');
      code=code.replace(/  W\.budget = createBudget\(\);[\s\S]*?  modules\.ui\.liveSwitch\(\);/,'  W.board = null; W.live = null;');
      code=code.replace(/  W\.reports = createReports\([\s\S]*?  \$\("#departures"\)\.addEventListener\("click", \(\) => W\.reports\.close\(\)\);/,'');
      code=code.replace('window.medfordWalk = W;','window.arlingtonWalk = W;');
      code=code.replace('if (!program || program.isReady())','if (!program || !program.program || program.isReady())');
    }
    if(file==='views.mjs')code=code.replace(/export const VIEWS = \{[\s\S]*?\n\};/,'export const VIEWS = '+views+';');
    if(file==='ui.mjs'){
      code='import {installInspectorLayout} from "../../../arlington/inspector-layout.mjs";\nimport {businessEvidence,businessCard} from "../../../arlington/businesses/profile.mjs";\nimport {assessorEvidence} from "../../../arlington/assessor/profile.mjs";\nimport {pilotEvidence} from "../../../arlington/pilot/evidence.mjs";\n'+code;
      patch('  function wire() {','  function wire() {\n    installInspectorLayout();');
      patch('<span class="illus">Illustrated where no record</span><button type="button" id="allSources">Sources</button>', '<span class="illus">Illustrated where no record</span><a href="../pilot/center/">Center photos · Commons / Mapillary</a> · <a href="../../data/arlington/pilot/freeman/LICENSE.txt">Photos © martinlaird / Mapillary · CC BY-SA</a><button type="button" id="allSources">Sources</button>');
      patch('const illustrated = rec.illustration ?', 'const roofNote=rec.roofEvidence ? `<p class="small"><strong>LiDAR-fitted main roof</strong> · ${rec.roofEvidence.source_year}, ${rec.roofEvidence.points} sampled roof returns. ${rec.roofEvidence.floor_model ? rec.roofEvidence.floor_model.levels + " full-storey lines inferred / assessor-compatible; not photo-observed. " : ""}<a href="../accuracy/">Town-wide coverage and review flags ↗</a>. Original footprint and source height retained; exact roof details remain approximate.</p>` : "";\n    const pilotNote=pilotEvidence(rec,esc);\n    const illustrated = rec.illustration ?');
      patch('const title = rec.address ?', 'const title = rec.landmark ? esc(rec.landmark) : rec.address ?');
      patch('`</dl><dl class="height"><dt>Height</dt><dd>${h}</dd></dl>', '`</dl><dl class="height"><dt>Height</dt><dd>${h}</dd></dl>${pilotNote}${roofNote}');
      patch('${pilotNote}${roofNote}', '${pilotNote}${roofNote}${assessorEvidence(rec,esc)}');
      patch('${assessorEvidence(rec,esc)}','${assessorEvidence(rec,esc)}${businessEvidence(rec,esc)}');
      patch('      if (it.kind === "Address") {','      if(it.kind==="Business"){state.place=null;mv().goTo(it.x,it.y,it.heading||0);showInfo(businessCard(it.business,esc));}\n      else if (it.kind === "Address") {');
      patch('${it.kind}</small>', '${it.kind}${it.detail?" · "+esc(it.detail):""}</small>');
      patch('key === m.start.place ? m.start.heading_deg || 0 : 0','key === m.start.place ? m.start.heading_deg || 0 : p.heading_deg || 0');
      code=code.replace('No Medford street, place or address matches.','No Medford street, place, business or address matches.');
      code=code.replace('const MAP = "../map/";','const MAP = "../atlas.html";');
      code=code.replace(/    \$\("#sources"\)\.insertAdjacentHTML\("beforeend", " · Sound effects:[\s\S]*?sound sources and licence<\/a>`\);/,'');
      code=code.replace('${esc(m.city.heights.basis)}. Unit not stated by the City; read as feet.','${esc(m.height_basis[m.height_basis_by_row[rec.row]])}.');
      code=code.replace('Structure · MassGIS records','Structure · Arlington / MassGIS records');
      code=code.replace('"Transit: MBTA, approximate",','"Transit is not loaded in this Arlington snapshot",');
      patch('$("#sources").textContent = "Sources: " + all.join(" · ");','$("#sources").textContent = "Sources: " + all.join(" · ");\n    $("#sources").insertAdjacentHTML("beforeend",` · <a href="../../data/arlington/businesses/LICENSE.txt">Business data: OSM / Overture · sources and licences</a>`);');
      code=code.replace('"Structures, parcels and addresses: MassGIS"','"Structures: MassGIS and Arlington GIS; parcels and addresses: MassGIS"');
      code=code.replace('Outline: MassGIS Building Structures.','Outline: MassGIS or Town of Arlington GIS, identified in the source catalogue.');
    }
    if(file==='geo.mjs'){
      patch('heading: 0, place: named.key','heading: named.heading_deg || 0, place: named.key');
      patch('return {mode, city, ...view};','return {mode, city, ...view, assessor:q.get("assessor")==="off"?"off":null, pilot: ["off","freeman","center"].includes(q.get("pilot")) ? q.get("pilot") : null};');
      patch('export function writeState(s) {\n  const q = new URLSearchParams();','export function writeState(s) {\n  const q = new URLSearchParams();\n  if (["off","freeman","center"].includes(s.pilot)) q.set("pilot",s.pilot);');
      patch('  if (["off","freeman","center"].includes(s.pilot)) q.set("pilot",s.pilot);', '  if (["off","freeman","center"].includes(s.pilot)) q.set("pilot",s.pilot);\n  if(s.assessor==="off")q.set("assessor","off");');
      code=code.replace('name, kind, dbh: dbh >= 0','name, kind, height: Number(t[col("Height")]) || null, dbh: dbh >= 0');
    }
    if(file==='green-plan.mjs'){
      code=code.replace('id: t.id, name: t.name, i: out.length','id: t.id, name: t.name, h: t.height || undefined, w: t.height ? Math.min(44,Math.max(5,t.height*.42)) : undefined, i: out.length');
      code=code.replace('const sized = t.lidar != null ? {height: Math.round(t.h), crown: Math.round(t.w)} : {};','const sized = t.lidar != null ? {height: Math.round(t.h), crown: Math.round(t.w)} : t.h ? {height: Math.round(t.h),crown: Math.round(t.w),recordedHeight:true} : {};');
    }
    if(file==='green.mjs'){
      code=code.replace('const sized = t.height ?', 'const sized = t.recordedHeight ? `<p>Town inventory recorded height: ${esc(t.height)} ft. Crown width and shape are illustrative.</p>` : t.height ?');
      code=code.replace('crown about ${esc(t.crown)} ft across, as detected.','crown width about ${esc(t.crown)} ft across is illustrative.');
    }
    // Shared modules see local feet. These are the only geographic origin constants.
    code=code.replaceAll('763000','746000').replaceAll('2978000','2977000');
    code=code.replaceAll('data/medford/','data/arlington/').replaceAll('medfordWalk','arlingtonWalk').replaceAll('medford-square','arlington-center')
      .replaceAll('City of Medford','Town of Arlington').replaceAll('Medford Square','Arlington Center').replaceAll('Medford','Arlington').replaceAll('Arlington maps none','no street-light inventory is included');
    transforms.push(relative(root,args.path));
    return{contents:code,loader:'js'};
  });
}};
const output=resolve(root,'dist');rmSync(output,{recursive:true,force:true});mkdirSync(resolve(output,'arlington/walk'),{recursive:true});
const license=[['OpenMedford / Open Cambridge','LICENSE'],['Three.js','viewer/THREE-LICENSE'],['Earcut','viewer/EARCUT-LICENSE'],['Boston Drive cloud shaders','viewer/BOSTON-DRIVE-LICENSE']].map(([n,p])=>n+'\n'+read(p)).join('\n\n');
const result=await build({absWorkingDir:root,entryPoints:['medford/walk/src/app.mjs'],bundle:true,write:false,minify:true,format:'iife',platform:'browser',target:'es2022',metafile:true,plugins:[plugin],banner:{js:'/*! '+license.replaceAll('*/','* /')+' */'}});
const js=result.outputFiles[0].text;const hash=createHash('sha256').update(js).digest('hex').slice(0,12);
writeFileSync(resolve(output,'arlington/walk/app.js'),js);
let html=read('medford/walk/index.html').replaceAll('Medford','Arlington').replaceAll('medford','arlington').replaceAll('City of Arlington','Town of Arlington')
  .replaceAll('Search a street, place or address','Search a business, street, place or address')
  .replace(/https:\/\/openarlington\.org\/arlington\/walk\//g,'https://vyahhi.github.io/open-arlington/arlington/walk/')
  .replace(/^<meta[^>]*(?:og:image|twitter:image)[^>]*>\n/gm,'')
  .replace('../home/mark.svg','../mark.svg').replaceAll('href="../index.html"','href="../atlas.html"')
  .replace(/\s*<button id="sfx"[\s\S]*?<\/button>/,'')
  .replace(/app\.js\?v=[^"]+/,'app.js?v='+hash)
  .replace('<h3>Transit</h3>','').replace('<h3>Civic reports</h3>','')
  .replace('A height comes from the Town of Arlington GIS <code>HEIGHT</code> field and is shown only where the City set is on.','Heights use the retained USGS LiDAR estimates and normalized Arlington TopHeight minus BaseElev. The per-record basis appears in its card.')
  .replace('City of Arlington layers','Arlington heights & trees')
  .replace('<p id="sources" class="small"></p>','<p><a href="../accuracy/">Town-wide roof improvements ↗</a> · <a href="../pilot/center/">Arlington Center · photo evidence ↗</a></p><p id="sources" class="small"></p>')
  .replace('</head>','<style>#departures,#live-label,#live-note,#reportsButton,#reportsButton+p{display:none!important}#searchbox:focus-within{z-index:4}@media(max-width:790px){#info{top:calc(var(--arlington-bar-bottom,158px) + 8px);max-height:calc(100dvh - var(--arlington-bar-bottom,158px) - 210px)}}</style></head>');
writeFileSync(resolve(output,'arlington/walk/index.html'),html);
cpSync(resolve(root,'medford/walk/walk.css'),resolve(output,'arlington/walk/walk.css'));
cpSync(resolve(root,'data/arlington'),resolve(output,'data/arlington'),{recursive:true});
const center=JSON.parse(read('data/arlington/pilot/center/catalogue.json'));
mkdirSync(resolve(output,'arlington/pilot/center'),{recursive:true});
writeFileSync(resolve(output,'arlington/pilot/center/index.html'),centerPage(center));
for(const [source,name] of [['center-before.png','comparison-before.png'],['center-after.png','comparison-after.png'],['center-church.png','church-view.png'],['center-town-hall.png','town-hall-view.png']])
  cpSync(resolve(root,'docs/arlington',source),resolve(output,'arlington/pilot/center',name));
mkdirSync(resolve(output,'arlington/accuracy'),{recursive:true});
writeFileSync(resolve(output,'arlington/accuracy/index.html'),accuracyPage(JSON.parse(read('data/arlington/accuracy/report.json')),JSON.parse(read('data/arlington/assessor/catalogue.json')),JSON.parse(read('data/arlington/assessor/coverage.json'))));
const walkManifest=JSON.parse(read('data/arlington/walk/manifest.json'));
const pilotView=JSON.parse(views)['freeman-pilot'];
walkManifest.places.push({key:'freeman-pilot',name:'Freeman Street',point:[Math.round(pilotView.x*10),Math.round(pilotView.y*10)]});
const businesses=JSON.parse(read('data/arlington/businesses/catalogue.json'));
for(const r of businesses.businesses.filter(r=>r.verified))walkManifest.places.push({key:r.category==='cinema'?'capitol-theatre':'regent-theatre',name:r.name+' · '+r.category,point:[Math.round(r.view[0]*10),Math.round(r.view[1]*10)],heading_deg:r.view[2]});
writeFileSync(resolve(output,'data/arlington/walk/manifest.json'),JSON.stringify(walkManifest));
cpSync(resolve(root,'arlington/pipeline/public/data/manifest.json'),resolve(output,'data/arlington/source-manifest.json'));
writeFileSync(resolve(output,'THIRD_PARTY_LICENSES.txt'),license);
cpSync(resolve(root,'arlington/mark.svg'),resolve(output,'arlington/mark.svg'));
mkdirSync(resolve(output,'tour/traffic'),{recursive:true});
for(const asset of ['evsedan24.glb','suv90.glb','fastback24.glb','README.md'])cpSync(resolve(root,'tour/traffic',asset),resolve(output,'tour/traffic',asset));
const atlasCode=await build({absWorkingDir:root,entryPoints:['viewer/city-atlas.js'],bundle:true,write:false,minify:true,format:'iife',plugins:[{name:'arlington-atlas-labels',setup(api){
  api.onLoad({filter:/viewer\/city-atlas\.js$/},args=>({loader:'js',contents:readFileSync(args.path,'utf8')
    .replace('Its unit, method and date are not stated and its reuse terms are unconfirmed.','Source dates and methods are retained in the Arlington data notes; heights are approximate.')
    .replaceAll('structures from MassGIS','structures from MassGIS and Arlington GIS')
    .replaceAll('Structure · MassGIS Building Structures','Structure · public GIS catalogue')
    .replace('`City of ${M.title} GIS: reuse terms unconfirmed`','`USGS · ${M.title} GIS heights`')}));
}}]});
const atlasHtml=read('viewer/city-atlas.html').replaceAll('@@TITLE@@','Arlington')
  .replace('<a href="./">Arlington home</a> · <a href="map/">Parcel map</a>','<a href="walk/">Arlington Walk</a>')
  .replace('@@LICENSE@@',read('node_modules/earcut-atlas/LICENSE'))
  .replace('@@B64@@',readFileSync(resolve(root,'data/arlington/atlas.json.gz')).toString('base64'))
  .replace('@@JS@@',atlasCode.outputFiles[0].text.replaceAll('</script','<\\/script'));
writeFileSync(resolve(output,'arlington/atlas.html'),atlasHtml);
writeFileSync(resolve(output,'index.html'),`<!doctype html><html lang="en"><meta charset="utf-8"><title>Open Arlington</title><a href="arlington/walk/">Open Arlington Walk</a><script>
const p=new URLSearchParams(location.hash.slice(1));let target='arlington/walk/';
if(p.get('building'))target='arlington/atlas.html#struct='+encodeURIComponent(p.get('building'));
else if(p.get('parcel'))target='arlington/atlas.html#lot='+encodeURIComponent(p.get('parcel'));
else if(p.has('x')&&p.has('n'))target+='#'+Number(p.get('x')).toFixed(1)+','+Number(p.get('n')).toFixed(1)+','+Math.round(Number(p.get('yaw')||0)*180/Math.PI);
location.replace(target);
</script></html>`);
writeFileSync(resolve(output,'arlington/README.md'),read('docs/arlington/data-and-methods.md'));
writeFileSync(resolve(output,'arlington/walk/README.md'),read('docs/arlington/data-and-methods.md'));
writeFileSync(resolve(output,'build-provenance.json'),JSON.stringify({upstream:'https://github.com/natea/OpenMedford',commit:'ea11a70fa5941bbb8d761645ad777114b2d0620e',entry:'medford/walk/src/app.mjs',inputs:Object.keys(result.metafile.inputs).sort(),cityAdapters:transforms.sort(),sha256:hash},null,2));
console.log('Built OpenMedford renderer for Arlington: '+js.length+' bytes, '+Object.keys(result.metafile.inputs).length+' bundled modules');
