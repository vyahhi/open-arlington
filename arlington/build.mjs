// Build the actual OpenMedford application for Arlington. The upstream renderer
// modules retain the fork, with selected source backports in upstream-updates.json;
// this narrow build adapter supplies city values.
import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {centerPage} from './pilot/center/page.mjs';
import {accuracyPage} from './accuracy/page.mjs';
const root=resolve(import.meta.dirname,'..');
const city=JSON.parse(execFileSync('python3',['-m','cities._export','--city','arlington'],{cwd:root,encoding:'utf8'}));
const upstreamUpdates=JSON.parse(readFileSync(resolve(root,'arlington/upstream-updates.json'),'utf8'));
if(!city.streetscape||city.grid.crs!=='EPSG:2249')throw Error('Arlington street profile missing or unsupported grid');
const read=p=>readFileSync(resolve(root,p),'utf8');
const dataVersion=createHash('sha256').update(read('data/arlington/walk/manifest.json')).update(readFileSync(resolve(root,'data/arlington/environment/canopy.json.gz'))).digest('hex').slice(0,12);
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
    const patch=(from,to)=>{if(!from||!code.includes(from))throw Error('Upstream pilot hook changed: '+file+' '+from.slice(0,65));code=code.replace(from,to);};
    if(file==='minimap.mjs'){
      code='import {mapLabels} from "../../../arlington/navigation/minimap.mjs";\n'+code;
      patch('  const g = canvas.getContext("2d");','  const g = canvas.getContext("2d");\n  const labelMap=mapLabels(ctx,canvas);');
      patch('    g.fillText("N", C, 36);','    g.fillText("N", C, 36);\n    labelMap(g,s);');
    }
    if(file==='fronts.mjs'){
      code='import {mappedDoorReplacesInferred} from "../../../arlington/openings/profile.mjs";\n'+code;
      code='import {streetSegments,segmentProfile} from "../../../arlington/streets/profile.mjs";\nimport {businessInfo,businessClass} from "../../../arlington/businesses/profile.mjs";\nimport {assessorPorch} from "../../../arlington/assessor/profile.mjs";\nimport {pilotForRow,pilotLook,pilotSegments} from "../../../arlington/pilot/profile.mjs";\n'+code;
      patch('return {loc, use, address:', 'return businessInfo(row,{pilot:pilotForRow(row), loc, use, address:');
      patch('useDesc: json.uses[useDesc], main: !!s[1], share: s[2]};', 'useDesc: json.uses[useDesc], main: !!s[1], share: s[2]});');
      patch('export function classOf(info, area) {','export function classOf(info, area) {\n  const mapped=businessClass(info,null);if(mapped)return mapped;');
      patch('export function lookOf(row, cls, info) {','export function lookOf(row, cls, info) {\n  if(info?.business?.preserve_body)cls=info.assessor_front;');
      patch('flatTint: 0.62 + ((seed >>> 20) % 10) * 0.025,','flatTint: 0.62 + ((seed >>> 20) % 10) * 0.025, ...pilotLook(row),');
      patch('  return out;\n}\n\n/** Upper-storey window bays', '  return streetSegments(p,pilotSegments(p,out));\n}\n\n/** Upper-storey window bays');
      patch('      const i0 = Math.floor(Math.min(s.x0, s.x1) / cell)', '      Object.assign(s,segmentProfile(s));\n      const i0 = Math.floor(Math.min(s.x0, s.x1) / cell)');
      patch('name: s.name, major: s.major, square: 1 - along}', 'name: s.name, major: s.major, square: 1 - along, surface_ft:s.surface_ft, sidewalk_ft:ex*(my-s.y0)-ey*(mx-s.x0)>0?s.left_ft:s.right_ft}');
      patch('export function roofOf(cls, info, box, seed) {','export function roofOf(cls, info, box, seed) {\n  if(info?.pilot?.observations.roof_form) return {form:info.pilot.observations.roof_form,pitch:info.pilot.observations.roof_form === "hip" ? 0.28 : 0.72};');
      patch('  const style = info?.style || "";', '  if(info?.business?.preserve_body)cls=info.assessor_front;\n  const style = info?.style || "";');
      patch('let levels = info && info.main && info.stories >= 1 ? Math.floor(info.stories + 0.01) : 0;', 'let levels = info?.pilot?.observations.full_storeys || (info && info.main && info.stories >= 1 ? Math.floor(info.stories + 0.01) : 0);');
      patch('export function porchLevels(p) {','export function porchLevels(p) {\n  if(p.walls[p.front]?.frontClearance<6)return 0;\n  const observed=p.info?.pilot?.observations.porch_tiers;\n  if(observed != null){const w=p.walls[p.front];return w && p.look.kind === "wood" && w.len >= 15 && w.streetD >= 25 && bays(w).n >= 2 ? Math.min(observed,p.levels) : 0;}');
      patch('return Math.max(4.5, Math.min(6.5, (w.streetD || 30) - 19));','return Math.min(w.frontClearance==null?Infinity:Math.max(0,w.frontClearance-1),Math.max(4.5, Math.min(6.5, (w.streetD || 30) - 19)));');
      patch('  if (p.front < 0 || p.look.kind', '  const recorded=assessorPorch(p);if(recorded!==null)return recorded;\n  if (p.front < 0 || p.look.kind');
      patch('export function porchLevels(p) {','export function porchLevels(p) {\n  if(p.openings?.porch?.disabled)return 0;');
      patch('export function porchDepth(p) {','export function porchDepth(p) {\n  if(p.openings?.porch?.depth)return p.openings.porch.depth;');
      patch('export function doorBay(p, w) {','export function doorBay(p, w) {\n  if(mappedDoorReplacesInferred(w))return -1;');
      patch('    for (const g of segs) {','    for (const g of segs) {\n      if(s[5]!=null&&g.p.row!==s[5])continue;');
    }
    if(file==='buildings.mjs'){
      code='import {fitFoundation,foundationBase} from "../../../arlington/terrain/contact.mjs";\n'+code;
      patch('    const ground = data.terrain.surface;', '    const ground = (data.buildingTerrain||data.terrain).surface;');
      patch('const b = buildingMeshes(THREE, {...t.data, b: rest}, data.heights, ground, style, materials);', 'const b = buildingMeshes(THREE, {...t.data, b: rest}, data.heights, ground, style, {...materials,foundationBase:(b,base)=>foundationBase(b,base,data.terrain.surface)});');
      code='import {decorateOpenings,openingsRecord} from "../../../arlington/openings/profile.mjs";\n'+code;
      code='import {addressFront} from "../../../arlington/streets/profile.mjs";\nimport {facing} from "./fronts.mjs";\nimport {decorateBusiness,businessRecord,businessForRow} from "../../../arlington/businesses/profile.mjs";\nimport {assessorWallTone} from "../../../arlington/assessor/profile.mjs";\nimport {decoratePilot,pilotRecord,pilotForRow} from "../../../arlington/pilot/profile.mjs";\n'+code;
      patch('        p.front = frontWall(p, index);','        decoratePilot(p,b);decorateBusiness(p,b);\n        p.front = addressFront(p,index,frontWall,facing);');
      patch('        // The storefront kind drawn from the assessor Style', '        Object.assign(p.record,pilotRecord(p),businessRecord(p));\n        // The storefront kind drawn from the assessor Style');
      patch('Object.assign(p.record,pilotRecord(p),businessRecord(p));','Object.assign(p.record,pilotRecord(p),businessRecord(p),{streetEvidence:p.streetEvidence});');
      patch('        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;','        decorateOpenings(p,b,ground);\n        if(data.terrain!==data.buildingTerrain)fitFoundation(p,b,data.terrain.surface);\n        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;');
      patch('{streetEvidence:p.streetEvidence});','{streetEvidence:p.streetEvidence,groundContact:p.groundContact},openingsRecord(p));');
      patch('if (fronts) for (const r of b.records) r.address = fronts.get(r.row)?.address || "";', 'if (fronts) for (const r of b.records) {r.address = fronts.get(r.row)?.address || ""; r.pilot=pilotForRow(r.row);r.business=businessForRow(r.row); }');
      patch('return look.finish === "brick" ? "#93503d" : look.finish === "tan" ? "#b89a74" : look.wall;', 'return assessorWallTone(row,look,pilotForRow(row));');
      code=code.replace('"OpenStreetMap (Map data (c) OpenStreetMap contributors, ODbL) on the shop front nearest each "','"OSM / Overture public place records (see per-listing provenance) on a frontage of the matched structure nearest each "');
    }
    if(file==='relief.mjs'){
      code='import {weatheringBatch} from "../../../arlington/weathering/profile.mjs";\n'+code;
      patch('  const blocks = [], glass = [], labels = [];','  const blocks = [], glass = [], labels = [];\n  const weather=weatheringBatch(plans,new URLSearchParams(location.search).get("weathering")!=="off");');
      patch('room, arr === glass ? [room ? x : 0, y, bw, bh] : null, shear]);','room, arr === glass ? [room ? x : 0, y, bw, bh] : null, shear]);\n        if(arr===glass)weather.glaze(p,arr.at(-1));');
      patch('drop + 0.35 + 0.8, 0.2, fc);','drop + 0.35 + 0.8, 0.2, fc);\n          weather.footing(p,blocks.at(-1));');
      patch('  group.userData.names = labels.map(l => l.text);','  group.userData.names = labels.map(l => l.text);\n  weather.finish(group);');
      code='import {entryFlight,groundedBox} from "../../../arlington/terrain/contact.mjs";\n'+code;
      patch('const drop = Math.max(0, p.floor - ground(gx, gy));\n        const steps = Math.min(8, Math.max(1, Math.round(drop / 0.62)));\n        const riser = drop / steps;', 'const {drop,steps,riser} = entryFlight(ground,w,cu,p.floor);');
      patch('box(0, -drop / 2, 1.6, dw + 2.2, drop, 3.2, stone);', 'groundedBox(box,ground,w,cu,p.floor,0,0,1.6,dw+2.2,3.2,stone);');
      patch('box(0, -drop + (steps - j) * riser / 2, 3.2 + j * 1.0 - 0.5, dw + 2.2 + j * 0.02, (steps - j) * riser, 1.0, stone);', 'groundedBox(box,ground,w,cu,p.floor,0,-j*riser,3.2+j-.5,dw+2.2+j*.02,1,stone);');
      patch('const drop = Math.max(0.6, p.floor - ground(gx, gy));', 'const stepsAt = doorU==null?doorSide*(pw/4):Math.max(-pw/2+2.3,Math.min(pw/2-2.3,doorU-cu));\n        const flight=entryFlight(ground,w,cu,p.floor,D,.95,stepsAt),drop=flight.drop;');
      patch('box(0, -drop / 2 - 0.4, D / 2, pw - 0.3, drop - 0.8, D - 0.3, "#6f685f");', 'groundedBox(box,ground,w,cu,p.floor,0,-.8,D/2,pw-.3,D-.3,"#6f685f");');
      patch('const steps = Math.min(8, Math.max(1, Math.round(drop / 0.62))), riser = drop / steps;', 'const {steps,riser}=flight;');
      patch('box(stepsAt, (-drop - j * riser) / 2, D + (j - 0.5) * 0.95, 4.0, drop - j * riser, 0.95, "#9c958a");', 'groundedBox(box,ground,w,cu,p.floor,stepsAt,-j*riser,D+(j-.5)*.95,4,.95,"#9c958a");');
      code='import {openingDetail,entrySidelights,entryTransom,entryPortico,openingPorchWidth,porchCenter} from "../../../arlington/openings/profile.mjs";\n'+code;
      patch('import {detailBay, belt}', 'import {detailBay as upstreamDetailBay, belt}');
      code+='\nconst detailBay=(q,box,pane)=>openingDetail(q,box,pane,upstreamDetailBay);\n';
      patch('&& L.seed % 5 < 3)', '&& !p.openings?.suppress_seeded_side_entry && L.seed % 5 < 3)');
      patch('trim: L.trim, accent: L.accent, front, levels: p.levels}', 'trim: L.trim, accent: L.accent, front, levels: p.levels, arlingtonOpening:p.openings?.family}');
      patch('const bayAt = front && wood', 'const bayAt = !p.openings && front && wood');
      patch('      for (let level = 0; level < p.levels; level++) {', `      if(w.mappedEntrances?.length&&!shopWalls.has(wi)){
        bz=p.floor;
        for(const e of w.mappedEntrances){cu=e.u;entry(p,w,box,pane,Math.min(8,2*Math.min(e.u,w.len-e.u)),near,porch);}
        room=null;
      }
      for (let level = 0; level < p.levels; level++) {`);
      patch('          const db = doorBay(p, w), other = db === 0 ? 1 : db - 1;', '          const db = Math.max(0,doorBay(p, w)), other = db === 0 ? 1 : db - 1;');
      patch('          porchFront(Math.min(2 * slot - 0.4, 17), porch, db < other ? -1 : 1, near);', '          const pw=openingPorchWidth(p,w,Math.min(2*slot-.4,17)),du=w.mappedEntrances?.[0]?.u??(inset+slot*(db+.5));\n          cu=porchCenter(p,w,du,pw);\n          porchFront(pw, porch, db < other ? -1 : 1, near,p.openings?du:null);');
      patch('function porchFront(pw, levels, doorSide, near) {','function porchFront(pw, levels, doorSide, near,doorU=null) {');
      patch('const stepsAt = doorSide * (pw / 4);','');
      patch('          if (width < 3.2) continue;', '          if (width < 3.2) continue;\n          if(level===0&&w.mappedEntrances?.some(e=>Math.abs(e.u-cu)<4.7))continue;');
      patch('        pane(0, dh + 0.25, 0.05, dw - 0.3, 0.42, "#2a3640");','        if(entryTransom(p))pane(0, dh + 0.25, 0.05, dw - 0.3, 0.42, "#2a3640");');
      patch('if (near && width >= 7.4 && L.seed % 3 !== 2)', 'if (near && entrySidelights(p,width,width >= 7.4 && L.seed % 3 !== 2))');
      patch('(width >= 7.4 && L.seed % 3 !== 2 ? 2.05 : 0.95)', '(entrySidelights(p,width,width >= 7.4 && L.seed % 3 !== 2) ? 2.05 : 0.95)');
      patch('const portico = wood && L.seed % 2 === 0;', 'const portico = wood && entryPortico(p,L.seed % 2 === 0);');
      code='import {businessDisplay} from "../../../arlington/businesses/profile.mjs";\n'+code;
      patch('  const tag = sign ? sign.tag : "";', '  const tag = sign ? sign.tag : "";\n  const display=businessDisplay(sign);if(display!==null)return [SHOP,display];');
    }
    if(file==='walls.mjs'){
      code='import {openingMask,openingDetail} from "../../../arlington/openings/profile.mjs";\n'+code;
      patch('import {detailBay}', 'import {detailBay as upstreamDetailBay}');
      code+='\nconst detailBay=(q,box,pane)=>openingDetail(q,box,pane,upstreamDetailBay);\n';
      patch('detailBay({width, height, kind: wood ? "wood" : "brick", style, quality: 0, trim: "#ffffff", accent: "#ffffff"}', 'detailBay({width, height, kind: wood ? "wood" : "brick", style, quality: 0, trim: "#ffffff", accent: "#ffffff",...openingMask(shape)}');
    }
    if(file==='data.mjs'){
      patch('    data.terrain = terrain(await getJSON(layers.terrain.path));', `    const anchor=data.manifest.groundContact?.anchor;
    const coarse=anchor&&new URLSearchParams(location.search).get("terrain")==="coarse";
    data.terrain=terrain(await getJSON(coarse?anchor.path:layers.terrain.path));
    data.buildingTerrain=anchor?(coarse?data.terrain:terrain(await getJSON(anchor.path))):data.terrain;`);
      patch('m.city.layers.map(async ref => {','m.city.layers.filter(ref=>ctx.state.aerial!=="off"||!ref.key.startsWith("aerial-")).map(async ref => {');
      patch('    await Promise.all(tasks);','    data.aerialSupport=null;\n    if(city&&ctx.state.aerial!=="off"&&m.aerial?.support)tasks.push(getJSON(m.aerial.support.path).then(d=>data.aerialSupport=d));\n    await Promise.all(tasks);');
      code='import {pedestrianPaths,pedestrianNavigator} from "../../../arlington/environment/profile.mjs";\n'+code;
      code='import {configureStreets} from "../../../arlington/streets/profile.mjs";\n'+code;
      patch('    await Promise.all(tasks);','    await Promise.all(tasks);\n    if(raw["city:street-profile"])raw["osm:streets"]=raw["city:street-profile"];\n    configureStreets(raw);');
      patch('    data.nav = data.streets.paths.length ? createNavigator(data.streets.paths) : null;','    data.nav = data.streets.paths.length ? createNavigator(data.streets.paths) : null;\n    data.pedPaths=pedestrianPaths(raw["city:walking"]);\n    data.pedNav=pedestrianNavigator(raw["city:walking"],createNavigator);');
      for(let i=0;i<2;i++)patch('fetch(ROOT + path)',`fetch(ROOT + path + "?v=${dataVersion}")`);
    }
    if(file==='movement.mjs'){
      code='import {movementNav,barrierFootprints} from "../../../arlington/environment/profile.mjs";\n'+code;
      patch('const nav = () => ctx.data.nav;', 'const nav = () => movementNav(ctx.data,riding);');
      patch('walls = createWalls(near);','walls = createWalls([...near,...barrierFootprints(ctx.data.layers["city:barriers"]||[],x,y,r)]);');
      patch('    pos = road;\n    foot = null;\n    onLine();\n    turnToPath();\n    shownYaw', '    pos = road;\n    if(ctx.data.pedNav){foot=[x,y];line=null;shownYaw=yaw;shownTilt=tilt;ease=0;place();return;}\n    foot = null;\n    onLine();\n    turnToPath();\n    shownYaw');
      patch('    riding = on;\n    ctx.emit("riding", on);','    const before=at();\n    riding = on;\n    clearTurn();pos=rail(before.x,before.y);foot=[before.x,before.y];line=null;\n    ctx.emit("riding", on);');
      patch('        riding = false;\n        ctx.emit("riding", false);', '        setRiding(false);');
      patch('if (!smooth) line = null;','if (!smooth || (!riding&&ctx.data.pedNav)) line = null;');
      patch('const want = kept && major && (s.dx || s.dy) ? KEEP : 0;', 'const want = (riding||!ctx.data.pedNav) && kept && major && (s.dx || s.dy) ? KEEP : 0;');
      code=code.replace('End of this street. Turn round, or tap the map to choose another street.','End of this path. Turn round, or tap the map to choose another route.').replace('A building is in the way.','A building or mapped barrier is in the way.');
    }
    if(file==='style.mjs'){
      patch('{layer: "city:driveways", kind: "fill", color: "#9c9890", source: "City", illustration: "paving colour"},','{layer: "city:driveways", kind: "fill", color: "#9c9890", source: "City", illustration: "paving colour"},\n    {layer:"city:aerial-driveways",kind:"fill",color:"#5b5d61",source:"MassGIS",illustration:"2025 aerial-derived paving candidate; use, material and edges unverified"},\n    {layer:"city:aerial-paths",kind:"fill",color:"#b7b1a4",source:"MassGIS",illustration:"2025 aerial-derived narrow paving candidate; no public-access claim"},');
      patch('export function roadWidth(tags) {','export function roadWidth(tags) {\n  const reconciled=Number(tags["arlington:draw_surface_ft"]);if(reconciled>=10&&reconciled<=120)return reconciled;\n  const town=Number(tags["arlington:surface_ft"]);if(town>=10&&town<=90)return town;');
    }
    if(file==='streets.mjs'){
      // The aerial catalogue already groups holes with their polygon. Preserve
      // that topology: the upstream even-odd first-vertex heuristic can mistake
      // a hole touching the outer boundary for another solid paved polygon.
      patch('polygonsOf(lines(f.g))','f.p?.basis==="aerial-rgbir-2025-v1"?[f.g]:polygonsOf(lines(f.g))');
      patch('drives: areas(["city:driveways"]','drives: areas(["city:driveways","city:aerial-driveways"]');
      patch('    footpaths,\n    pathKinds,','    footpaths:[...footpaths,...areas(["city:aerial-paths"])],\n    pathKinds:[...pathKinds,...areas(["city:aerial-paths"]).map(()=>1)],');
      patch('  const illustration = {roads:', '  const illustration = {aerial:layers["city:aerial-driveways"]?"2025 MassGIS RGB-IR: automated paving/vegetation interpretation; approximate edges, unverified use/material/access":null,roads:');
      patch('({line, w: roadWidth(f.tags)})','({line, w: roadWidth(f.tags), recorded:!!f.tags["arlington:surface_ft"]})');
      patch('fitRoad(rl.line, rl.w, walkGrid(), treesNear)','layers["city:walking"]||rl.recorded?widen(rl.line,rl.w):fitRoad(rl.line, rl.w, walkGrid(), treesNear)');
      patch('if (f.kind !== "line" || f.tags.highway === "steps") continue;', 'if (f.kind !== "line" || f.tags.highway === "steps" || f.tags.footway === "crossing" || f.tags.bridge === "yes" || f.tags.tunnel === "yes") continue;');
      code=code.replace('road surface widened from OpenStreetMap centerlines to the City sidewalk edges','road surface derived from OSM centerlines, matched Town pavement widths or illustrative fallback; exact edges are not surveyed');
    }
    if(file==='life.mjs'){
      code='import {inventoryPoles} from "../../../arlington/streets/profile.mjs";\n'+code;
      patch('const lamper = lampPlanner(g,','const lamper = layers["city:street-poles"] ? inventoryPoles(layers["city:street-poles"]) : lampPlanner(g,');
    }
    if(file==='life-props.mjs'){
      patch('  if (kind === "davit") {',`  if(kind==="decorative"){
    parts.push(rod(THREE,[0,0,0],[0,12,0],.25,.16,0x353f38,s));
    parts.push(rod(THREE,[0,0,0],[0,1,0],.52,.45,0x353f38,s));
    parts.push(blob(THREE,[0,12.7,0],[1.1,1.35,1.1],0xfff0ce,s));
    parts.push(blob(THREE,[0,14.1,0],[1.2,.22,1.2],0x353f38,s));
    return {geometry:mergeGeometries(THREE,parts),head:[0,12.7,0],wire:null};
  }
  if (kind === "davit") {`);
      patch('  // Cobra-head lamp on a short upswept arm, facing the street.','  if(kind==="utility-bare")return {geometry:mergeGeometries(THREE,parts),head:null,wire:null};\n  // Cobra-head lamp on a short upswept arm, facing the street.');
      patch('const kindOf = l => (l.kind === "utility"','const kindOf = l => (l.recorded?l.kind:l.kind === "utility"');
      patch('for (const kind of ["davit", "utility"])','for (const kind of ["davit", "utility", "utility-bare", "decorative"])');
      patch('      heads.push([l.x + l.u * model.head[0]', '      if(model.head)heads.push([l.x + l.u * model.head[0]');
      patch('    mesh.castShadow = true;','    mesh.userData.inventory=list.filter(l=>l.recorded).map(l=>({id:l.source,x:l.x,y:l.y,kind:l.kind}));\n    mesh.castShadow = true;');
      patch('    for (const a of list) {','    for (const a of list.filter(l=>!l.recorded)) {');
      patch('  // Lit at dusk: a glow on the lens', '  if(!heads.length)return label(group,LIFE_ILLUSTRATIONS.lamps);\n  // Lit at dusk: a glow on the lens');
    }
    if(file==='search.mjs'){
      code='import {normalize,rank} from "../../../arlington/search/matching.mjs";\nimport {placeSearchRows} from "../../../arlington/search/places.mjs";\n'+code;
      patch(code.slice(code.indexOf('const ABBR ='),code.indexOf('async function getJSON')), 'export const norm=normalize;\n\n');
      patch(code.slice(code.indexOf('export function rank('),code.indexOf('export function createSearch(')), 'export {rank};\n\n');
      patch('export function createSearch(ctx) {','export function createSearch(ctx) {\n  const landmarks=placeSearchRows();');
      patch('const head = numbered ? [] : [...rank(places(), q, 3), ...rank(streets, q, 5)];\n    return [...head, ...rank(addresses || [], q, limit - head.length)].slice(0, limit);',
        'return rank(numbered?addresses||[]:[...landmarks,...places(),...streets,...(addresses||[])],q,limit);');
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
      code='import {createEnvironment} from "../../../arlington/environment/profile.mjs";\n'+code;
      patch('  modules.life = createLife(ctx);','  modules.life = createLife(ctx);\n  modules.environment=createEnvironment(ctx);');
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
      code='import {historicEvidence} from "../../../arlington/historic/profile.mjs";\n'+code;
      code='import {openingsEvidence} from "../../../arlington/openings/profile.mjs";\n'+code;
      code='import {installInspectorLayout} from "../../../arlington/inspector-layout.mjs";\nimport {businessEvidence,businessCard} from "../../../arlington/businesses/profile.mjs";\nimport {assessorEvidence} from "../../../arlington/assessor/profile.mjs";\nimport {pilotEvidence} from "../../../arlington/pilot/evidence.mjs";\n'+code;
      patch('  function wire() {','  function wire() {\n    installInspectorLayout();');
      // Arlington has no sound control; keep the upstream sheet's remaining
      // controls as the same DOM nodes on phones and wide screens.
      patch('["#camView", "#style", "#lightBar", "#sfx"]','["#camView", "#style", "#lightBar"]');
      patch('<span class="illus">Illustrated where no record</span><button type="button" id="allSources">Sources</button>', '<span class="illus">Illustrated where no record</span><a href="../pilot/center/">Center photos · Commons / Mapillary</a> · <a href="../../data/arlington/pilot/freeman/LICENSE.txt">Photos © martinlaird / Mapillary · CC BY-SA</a><button type="button" id="allSources">Sources</button>');
      patch('const illustrated = rec.illustration ?', 'const roofNote=rec.roofEvidence ? `<p class="small"><strong>LiDAR-fitted main roof</strong> · ${rec.roofEvidence.source_year}, ${rec.roofEvidence.points} sampled roof returns. ${rec.roofEvidence.floor_model ? rec.roofEvidence.floor_model.levels + " full-storey lines inferred / assessor-compatible; not photo-observed. " : ""}<a href="../accuracy/">Town-wide coverage and review flags ↗</a>. Original footprint and source height retained; exact roof details remain approximate.</p>` : "";\n    const pilotNote=pilotEvidence(rec,esc);\n    const illustrated = rec.illustration ?');
      patch('const title = rec.address ?', 'const title = rec.landmark ? esc(rec.landmark) : rec.address ?');
      patch('`</dl><dl class="height"><dt>Height</dt><dd>${h}</dd></dl>', '`</dl><dl class="height"><dt>Height</dt><dd>${h}</dd></dl>${pilotNote}${roofNote}');
      patch('${pilotNote}${roofNote}', '${pilotNote}${roofNote}${assessorEvidence(rec,esc)}');
      patch('${assessorEvidence(rec,esc)}','${assessorEvidence(rec,esc)}${businessEvidence(rec,esc)}');
      patch('${businessEvidence(rec,esc)}','${businessEvidence(rec,esc)}${rec.streetEvidence?`<p class="small">Entrance side inferred from the assessor address street: ${esc(rec.streetEvidence.matched_street)}. Door and porch positions remain illustrative.</p>`:""}');
      patch('${businessEvidence(rec,esc)}','${businessEvidence(rec,esc)}${openingsEvidence(rec,esc)}');
      patch('${openingsEvidence(rec,esc)}','${openingsEvidence(rec,esc)}${historicEvidence(rec,esc)}');
      patch('      if (it.kind === "Address") {','      if(it.kind==="Business"){state.place=null;mv().goTo(it.x,it.y,it.heading||0);showInfo(businessCard(it.business,esc));}\n      else if (it.kind === "Address") {');
      patch('        mv().goPlace(it.x, it.y, 0);','        if(it.landmark){state.place=null;mv().goAddress(it.x,it.y);}else mv().goPlace(it.x, it.y, 0);');
      patch('${it.kind}</small>', '${it.kind}${it.detail?" · "+esc(it.detail):""}</small>');
      patch('key === m.start.place ? m.start.heading_deg || 0 : 0','key === m.start.place ? m.start.heading_deg || 0 : p.heading_deg || 0');
      code=code.replace('No Medford street, place or address matches.','No Medford street, place, business or address matches.');
      code=code.replace('const MAP = "../map/";','const MAP = "../atlas.html";');
      code=code.replace(/    \$\("#sources"\)\.insertAdjacentHTML\("beforeend", " · Sound effects:[\s\S]*?sound sources and licence<\/a>`\);/,'');
      code=code.replace('${esc(m.city.heights.basis)}. Unit not stated by the City; read as feet.','${esc(m.height_basis[m.height_basis_by_row[rec.row]])}.');
      code=code.replace('Structure · MassGIS records','Structure · Arlington / MassGIS records');
      code=code.replace('"Transit: MBTA, approximate",','"Transit is not loaded in this Arlington snapshot",');
      patch('$("#sources").textContent = "Sources: " + all.join(" · ");','$("#sources").textContent = "Sources: " + all.join(" · ");\n    $("#sources").insertAdjacentHTML("beforeend",` · <a href="../../data/arlington/businesses/LICENSE.txt">Business data: OSM / Overture · sources and licences</a>`);');
      patch('Business data: OSM / Overture · sources and licences</a>','Business data: OSM / Overture · sources and licences</a> · <a href="../../data/arlington/search/NOTICE.txt">Public places: OSM / Overture / MassGIS</a> · <a href="../../data/arlington/streets/NOTICE.txt">Town streets / poles · methods and terms</a>');
      patch('Public places: OSM / Overture / MassGIS</a>','Public places: OSM / Overture / MassGIS</a> · <a href="../../data/arlington/historic/NOTICE.txt">Historic styles: MHC / MassGIS</a>');
      patch('Town streets / poles · methods and terms</a>', 'Town streets / poles · methods and terms</a> · <a href="../../data/arlington/environment/NOTICE.txt">Sidewalks, crossings, fences & trees · methods</a>');
      patch('Historic styles: MHC / MassGIS</a>','Historic styles: MHC / MassGIS</a> · <a href="../../data/arlington/aerial/NOTICE.txt">2025 aerial ground / vegetation · MassGIS</a> · <a href="../../data/arlington/terrain/NOTICE.txt">Ground elevation · USGS 2021</a>');
      code=code.replace('"Structures, parcels and addresses: MassGIS"','"Structures: MassGIS and Arlington GIS; parcels and addresses: MassGIS"');
      code=code.replace('Outline: MassGIS Building Structures.','Outline: MassGIS or Town of Arlington GIS, identified in the source catalogue.');
    }
    if(file==='geo.mjs'){
      patch('heading: 0, place: named.key','heading: named.heading_deg || 0, place: named.key');
      patch('return {mode, city, ...view};','return {mode, city, ...view, assessor:q.get("assessor")==="off"?"off":null, pilot: ["off","freeman","center"].includes(q.get("pilot")) ? q.get("pilot") : null};');
      patch('return {mode, city, ...view, assessor:', 'return {mode, city, ...view, openings:q.get("openings")==="off"?"off":null, assessor:');
      patch('return {mode, city, ...view, openings:', 'return {mode, city, ...view, historic:q.get("historic")==="off"?"off":null, openings:');
      patch('return {mode, city, ...view, historic:', 'return {mode, city, ...view, terrainMode:q.get("terrain")==="coarse"?"coarse":null,aerial:q.get("aerial")==="off"?"off":null, historic:');
      patch('return {mode, city, ...view, terrainMode:', 'return {mode, city, ...view, weathering:q.get("weathering")==="off"?"off":null, terrainMode:');
      patch('export function writeState(s) {\n  const q = new URLSearchParams();','export function writeState(s) {\n  const q = new URLSearchParams();\n  if (["off","freeman","center"].includes(s.pilot)) q.set("pilot",s.pilot);');
      patch('  if (["off","freeman","center"].includes(s.pilot)) q.set("pilot",s.pilot);', '  if (["off","freeman","center"].includes(s.pilot)) q.set("pilot",s.pilot);\n  if(s.assessor==="off")q.set("assessor","off");');
      patch('  if(s.assessor==="off")q.set("assessor","off");','  if(s.assessor==="off")q.set("assessor","off");\n  if(s.openings==="off")q.set("openings","off");\n  if(s.historic==="off")q.set("historic","off");');
      patch('  if(s.historic==="off")q.set("historic","off");','  if(s.historic==="off")q.set("historic","off");\n  if(s.aerial==="off")q.set("aerial","off");\n  if(s.terrainMode==="coarse")q.set("terrain","coarse");');
      patch('  if(s.terrainMode==="coarse")q.set("terrain","coarse");','  if(s.terrainMode==="coarse")q.set("terrain","coarse");\n  if(s.weathering==="off")q.set("weathering","off");');
      code=code.replace('name, kind, dbh: dbh >= 0','name, kind, height: Number(t[col("Height")]) || null, dbh: dbh >= 0');
    }
    if(file==='green-plan.mjs'){
      code=code.replace('id: t.id, name: t.name, i: out.length','id: t.id, name: t.name, h: t.height || undefined, w: t.height ? Math.min(44,Math.max(5,t.height*.42)) : undefined, i: out.length');
      code=code.replace('const sized = t.lidar != null ? {height: Math.round(t.h), crown: Math.round(t.w)} : {};','const sized = t.lidar != null ? {height: Math.round(t.h), crown: Math.round(t.w)} : t.h ? {height: Math.round(t.h),crown: Math.round(t.w),recordedHeight:true} : {};');
      patch('  return {lidar: false, id: t.id,', '  return {crownDerived:!!t.crownDerived,lidar: false, id: t.id,');
    }
    if(file==='green.mjs'){
      code='import {aerialShrubSupported} from "../../../arlington/aerial/profile.mjs";\n'+code;
      patch('.filter(s => clearOf([road, onWalk, pathAt, driveAt], s[1], -s[2], s[3] / 2))','.filter(s => aerialShrubSupported(data.aerialSupport,s[1],-s[2],s[3]/2)&&clearOf([road, onWalk, pathAt, driveAt], s[1], -s[2], s[3] / 2))');
      patch('g.name = "trees and greenery";','g.name = "trees and greenery";\n    g.userData.aerialShrubs=data.aerialSupport?shrubs.map(s=>({x:s[1],y:-s[2],radius:s[3]/2})):null;');
      patch('shrubs: "shrubs along park edges and the street side of houses, illustrated (no record maps them)"','shrubs: "illustrative shrubs constrained by visible 2025 MassGIS near-infrared vegetation; height, shape and species unmeasured"');
      code='import {applyTreeProfiles} from "../../../arlington/environment/profile.mjs";\n'+code;
      patch('table = treeTable(data.trees || []);','table = treeTable(data.trees || []);\n    applyTreeProfiles(table,canopyDoc);');
      code=code.replace('../../data/medford/walk/green/canopy.json.gz',`../../data/arlington/environment/canopy.json.gz?v=${dataVersion}`);
      code=code.replace('const sized = t.height ?', 'const sized = t.recordedHeight ? `<p>Town inventory recorded height: ${esc(t.height)} ft. ${t.crownDerived?"Crown envelope about "+esc(t.crown)+" ft across, estimated from nearby 2021 LiDAR foliage; overlapping crowns unresolved.":"Crown width is illustrative."} Crown shape remains illustrative.</p>` : t.height ?');
      code=code.replace('crown about ${esc(t.crown)} ft across, as detected.','local foliage envelope about ${esc(t.crown)} ft across, derived from sampled vegetation; not an individual-tree survey.');
      code=code.replaceAll('height and width as recorded','height and derived foliage envelope; crown width approximate');
    }
    if(file==='ground.mjs'){
      patch('data.terrain.step, tex, st);','data.terrain.step, tex, st, data.terrain.diagonal);');
      patch('"Roads and driveways": "asphalt texture; " + s.illustration.roads','"Roads and driveways": (s.illustration.aerial?s.illustration.aerial+"; ":"")+"asphalt texture; " + s.illustration.roads');
      patch('"Sidewalks and paths": "paving texture"','"Sidewalks and paths": (s.illustration.aerial?s.illustration.aerial+"; ":"")+"paving texture"');
    }
    // Shared modules see local feet. These are the only geographic origin constants.
    code=code.replaceAll('763000',String(city.grid.origin[0])).replaceAll('2978000',String(city.grid.origin[1]));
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
const cssHash=createHash('sha256').update(read('medford/walk/walk.css')).digest('hex').slice(0,12);
writeFileSync(resolve(output,'arlington/walk/app.js'),js);
let html=read('medford/walk/index.html').replaceAll('Medford','Arlington').replaceAll('medford','arlington').replaceAll('City of Arlington','Town of Arlington')
  .replace('href="walk.css"','href="walk.css?v='+cssHash+'"')
  .replaceAll('Search a street, place or address','Search a business, street, place or address')
  .replace(/https:\/\/openarlington\.org\/arlington\/walk\//g,'https://vyahhi.github.io/open-arlington/arlington/walk/')
  .replace(/^<meta[^>]*(?:og:image|twitter:image)[^>]*>\n/gm,'')
  .replace('../home/mark.svg','../mark.svg').replaceAll('href="../index.html"','href="../atlas.html"')
  .replace(/\s*<button id="sfx"[\s\S]*?<\/button>/,'')
  .replace(/app\.js\?v=[^"]+/,'app.js?v='+hash)
  .replace('<h3>Transit</h3>','').replace('<h3>Civic reports</h3>','')
  .replace('A height comes from the Town of Arlington GIS <code>HEIGHT</code> field and is shown only where the City set is on.','Heights use the retained USGS LiDAR estimates and normalized Arlington TopHeight minus BaseElev. The per-record basis appears in its card.')
  .replace('Town of Arlington layers','Arlington heights, trees & streets')
  .replace('Illustrated: the sky, light, surfaces, street widths, kerbs, wall colours, windows, posts and trees are illustration, not records. Choose Geometry to see the records alone.','Street layout uses Town widths and pole locations where available. Building fronts, sidewalk edges and remaining details are approximate. Choose Geometry to see source building masses.')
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
  api.onLoad({filter:/viewer\/city-atlas\.js$/},args=>{
    let contents=readFileSync(args.path,'utf8');
    const patch=(from,to)=>{if(!from||!contents.includes(from))throw Error('Upstream atlas search hook changed');contents=contents.replace(from,to);};
    contents='import {atlasPlaceEntries,atlasPlace,atlasPlaceIndex,atlasPlaceCard} from "../arlington/search/places.mjs";\nimport {normalize,rank} from "../arlington/search/matching.mjs";\n'+contents;
    patch('function select(sel, fly = false) {', `function select(sel, fly = false) {
  if(sel?.[0]==="l"){
    const p=atlasPlace(sel[1]);if(!p)return;
    selected=null;$("details").innerHTML=atlasPlaceCard(sel[1],esc);
    if(fly){x=p.xy[0];y=p.xy[1];k=Math.max(k,1.2);}
    history.replaceState(null,"","#place="+encodeURIComponent(p.id));schedule();return;
  }`);
    patch('  const h = new URLSearchParams(location.hash.slice(1));','  const h = new URLSearchParams(location.hash.slice(1));\n  if(h.has("place")){const i=atlasPlaceIndex(h.get("place"));if(i!=null)select(["l",i],true);return;}');
    patch('let entries = [];','let entries = [], searchable = [];');
    const end='  B.forEach((b, i) => entries.push([b[1].toUpperCase(), "STRUCT_ID " + b[1], "Structure, row " + b[0], ["b", i]]));';
    patch(end,end+'\n  entries.push(...atlasPlaceEntries(P));\n  searchable=entries.map(e=>({name:e[1],key:normalize(e[0]),aliases:e[4]||[],entry:e}));');
    patch(contents.slice(contents.indexOf('  const hits = [];'),contents.indexOf('  for (const [, e] of hits.slice(0, 12))')),
      '  const hits=rank(searchable,normalize(q),12).map(it=>[0,it.entry]);\n');
    return {loader:'js',contents:contents
    .replace('Its unit, method and date are not stated and its reuse terms are unconfirmed.','Source dates and methods are retained in the Arlington data notes; heights are approximate.')
    .replaceAll('structures from MassGIS','structures from MassGIS and Arlington GIS')
    .replaceAll('Structure · MassGIS Building Structures','Structure · public GIS catalogue')
    .replace('`City of ${M.title} GIS: reuse terms unconfirmed`','`USGS · ${M.title} GIS heights`')};
  });
}}]});
const atlasHtml=read('viewer/city-atlas.html').replaceAll('@@TITLE@@','Arlington')
  .replace('<a href="./">Arlington home</a> · <a href="map/">Parcel map</a>','<a href="walk/">Arlington Walk</a>')
  .replace('Find an address, LOC_ID or STRUCT_ID','Find a place, address, LOC_ID or STRUCT_ID')
  .replace('Search address, LOC_ID or STRUCT_ID','Search place, address, LOC_ID or STRUCT_ID')
  .replace('<div class="note" id="sources"></div>','<div class="note" id="sources"></div><p class="note">Public-place data: © OpenStreetMap contributors, ODbL; Overture / Foursquare, CDLA Permissive 2.0 / Apache 2.0; schools: MassGIS / DESE, public domain. <a href="../data/arlington/search/NOTICE.txt">Attribution</a> · <a href="../data/arlington/search/places.json">Place records</a></p>')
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
writeFileSync(resolve(output,'build-provenance.json'),JSON.stringify({upstream:'https://github.com/natea/OpenMedford',commit:'ea11a70fa5941bbb8d761645ad777114b2d0620e',upstreamUpdates,entry:'medford/walk/src/app.mjs',profile:{registry:'cities/arlington.py',name:city.name,grid:city.grid},dataVersion,inputs:Object.keys(result.metafile.inputs).sort(),cityAdapters:transforms.sort(),sha256:hash},null,2));
console.log('Built OpenMedford renderer for Arlington: '+js.length+' bytes, '+Object.keys(result.metafile.inputs).length+' bundled modules');
