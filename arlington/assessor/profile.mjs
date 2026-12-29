// Recorded exterior facts steer the existing Medford shell and detail renderer.
import catalogue from '../../data/arlington/assessor/catalogue.json' with {type:'json'};
const rich=new Map(catalogue.exteriors.map(r=>[r.row,r]));
const rows=new Map(catalogue.buildings.map(b=>[b[0],b]));
const enabled=typeof location==='undefined'||new URLSearchParams(location.search).get('assessor')!=='off';
export const assessorCounts=catalogue.counts;
export function assessorForRow(row){
 const b=enabled&&rows.get(row);if(!b)return null;
 return {row:b[0],structure:b[1],loc_id:b[2],parcel_id:b[3],account:b[4],
  form:catalogue.forms[b[5]],story_code:catalogue.stories[b[6]],condominium:!!b[7],exterior:rich.get(row)||null};
}
const PALETTE={WHITE:'#eeeade',GRAY:'#a3a6a4',GREY:'#a3a6a4',BLUE:'#8197a7',BEIGE:'#c8bca0',GREEN:'#8b9d84',YELLOW:'#dfcf8e',TAN:'#baaa8b',BROWN:'#8b7159',RED:'#a76051',CREAM:'#e3d8b7',GOLD:'#c5a452',MUSTARD:'#b9a04d',NATURAL:'#9b856b',MAUVE:'#af929d',TAUPE:'#a29889',AQUA:'#8ab6b0',OLIVE:'#8a9068',BLACK:'#4a4c4b',PINK:'#c49a98',ORANGE:'#bf8753',PURPLE:'#97829e'};
export function recordedColor(value){
 let s=String(value||'').trim().toUpperCase().replace(/\./g,'');let lighten=false,darken=false;
 if(/^(LT|LIGHT) /.test(s)){lighten=true;s=s.replace(/^(LT|LIGHT) /,'');}
 if(/^(DK|DARK) /.test(s)){darken=true;s=s.replace(/^(DK|DARK) /,'');}
 const hex=PALETTE[s];if(!hex)return null; // Mixed labels are not one paint color.
 if(!lighten&&!darken)return hex;
 const n=parseInt(hex.slice(1),16),channels=[n>>16,(n>>8)&255,n&255].map(v=>Math.round(lighten?v+(255-v)*.25:v*.75));
 return '#'+channels.map(v=>v.toString(16).padStart(2,'0')).join('');
}
export function recordedFinish(value){
 const s=String(value||'').trim().toLowerCase();
 if(['vinyl','clapboard','aluminum','copm. clap','comp. clap'].includes(s))return 'boards';
 if(['wood shingle','shakes','asbestos'].includes(s))return 'shingle';
 if(['brick','brick veneer'].includes(s))return 'brick';
 if(s==='stucco')return 'stucco';
 if(['conc. block','concrete block'].includes(s))return 'block';
 return null;
}
export function fullStoreys(code){
 // H=half, T=three-quarter, A=attic; principal full floors only.
 const m=/^(\d{1,2})(?:[AHT]|\.\d+)?$/i.exec(String(code||'').trim());
 return m&&+m[1]>0&&+m[1]<=30?+m[1]:null;
}
export function formStyle(form){
 const s=String(form||'');
 if(/^Tudor$/i.test(s))return 'TUDOR';
 if(/^Colonial|^Garrison/i.test(s))return 'COLONIAL';
 if(/^Cape/i.test(s))return 'CAPE';
 if(/^Ranch|^Raised Ranch|^Split Level|^Contemporary/i.test(s))return 'MODERN';
 if(/^Multi-|^Row House/i.test(s))return 'TWO-FAMILY';
 if(/^Apt|^Apts/i.test(s))return 'APARTMENT';
 return s.toUpperCase();
}
export function decorateAssessor(p,b,photo=null){
 if(!p)return p;
 const a=assessorForRow(b[0]);if(!a)return p;
 if(a.structure!==b[1]||!p.info?.main||p.info.loc!==a.loc_id)throw Error('Assessor main-building identity mismatch');
 if(p.assessor)return p;
 const facts=a.exterior?.facts||{},style=formStyle(a.form),finish=recordedFinish(facts.siding),color=recordedColor(facts.color);
 const applied={photo_precedence:!!photo,finish:false,color:false,form:false,floors:false};
 if(!photo){
  if(style){p.look.style=style;p.look.bayStyle=style;applied.form=true;
   p.look.shape=/COLONIAL|CAPE|TWO-FAMILY|APARTMENT/.test(style)?'paired':style==='MODERN'?'modern':'single';}
  if(finish){p.look.finish=finish;p.look.kind=['boards','shingle'].includes(finish)?'wood':finish==='brick'?'brick':'stucco';applied.finish=true;
   if(finish==='brick')p.look.wall='#ffffff';} // Brick textures contain their color.
  if(color&&p.look.kind!=='brick'){p.look.wall=color;applied.color=true;}
  // Arbitrary painted brick cannot be reproduced by the baked brick texture.
  // Unit floors never stand in for the whole condominium building.
  const levels=a.condominium?Math.max(1,Math.round(p.wallH/10.5)):fullStoreys(a.story_code);
  if(!p.drawnFrom&&!p.trade&&!p.shed&&levels&&p.wallH/levels>=7.6&&p.wallH/levels<=14.5){
   Object.assign(p,{levels,storey:p.wallH/levels,ground:p.wallH/levels});applied.floors=true;
  }
 }
 p.assessor={...a,applied};return p;
}
export function assessorPorch(p){
 const a=p.assessor;if(!a||a.applied.photo_precedence)return null;
 const sqft=a.exterior?.open_porch_sqft;if(sqft==null)return null;
 if(sqft<30)return 0; // Tiny recorded stoops do not justify a full porch drawing.
 const w=p.walls[p.front];
 return w&&p.look.kind==='wood'&&['house','threedecker'].includes(p.cls)&&w.len>=15&&w.streetD>=25?1:0;
}
export function assessorRecord(p){return p?.assessor?{assessor:p.assessor}:{};}
export function assessorWallTone(row,look,photo=null){
 const a=assessorForRow(row),f=!photo&&a?.exterior?.facts;
 const finish=f?recordedFinish(f.siding)||look.finish:look.finish;
 if(finish==='brick')return '#93503d';
 if(finish==='tan')return '#b89a74';
 return (f&&recordedColor(f.color))||look.wall;
}
export function assessorEvidence(rec,esc){
 const a=rec.assessor;if(!a)return '';
 const f=a.exterior?.facts||{},applied=a.applied;
 const detail=[f.color&&f.color!=='N/A'?`Color: ${f.color}`:'',f.siding&&f.siding!=='N/A'?`Siding: ${f.siding}`:'',f.secondary_siding&&f.secondary_siding!=='N/A'?`Secondary siding: ${f.secondary_siding}`:'',f.frame&&f.frame!=='N/A'?`Structural frame: ${f.frame}`:''].filter(Boolean).join(' · ');
 const porch=a.exterior?.open_porch_sqft;
 return `<details class="fold assessor-reference"><summary>Assessor building details · FY2026</summary><p class="small">${esc(a.form||'Whole-building form unavailable')}${a.story_code?' · story code '+esc(a.story_code):''}. ${a.condominium?'Condominium unit floors excluded from whole-building modeling. ':''}${esc(detail)}</p>${a.exterior?`<p class="small">${porch==null?'':porch>0?`Recorded open-porch area: ${porch} sq ft across the card. One illustrative front tier may be drawn where space allows; location, dimensions and tiers are unverified. `:'No OFP open-porch code on this card; generic open porches suppressed. This does not establish absence of enclosed porches or decks. '}${applied.photo_precedence?'The existing dated photo observation takes precedence in the drawing. ':'Named colors are approximate; unsupported mixed colors, painted masonry and secondary material placement remain illustrative. '}FY2026 is the assessment year, not the date paint was observed.</p>`:'<p class="small">Color, siding and porch records have not been acquired for this building; those details remain illustrative.</p>'}<p class="small"><a href="https://arlington.patriotproperties.com/Summary.asp?AccountNumber=${a.account}&amp;Card=1" target="_blank" rel="noopener">Town assessor record ↗</a> · <a href="../accuracy/#assessor">Coverage and limitations</a>. Data © Town of Arlington; portal © Catalis Tax &amp; CAMA. No assessor photos or card graphics are republished.</p></details>`;
}
