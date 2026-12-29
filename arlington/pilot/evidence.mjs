// Keep photo provenance in Walk's existing building card, without a separate Freeman page.
export function pilotEvidence(rec,esc){
  const h=rec.pilot;if(!h)return '';
  const freeman=h.pilot_key==='freeman',photo=h.photo_reference;
  const source=freeman?'../../data/arlington/pilot/freeman/':null;
  const more=freeman?'':`<a href="../pilot/center/#${encodeURIComponent(rec.struct)}">Photo, roof evidence and comparison ↗</a>. `;
  const tower=h.tower_component?`Separate front tower: about ${h.tower_component.height_ft.toFixed(1)} ft, estimated from ${h.tower_component.points} sampled 2021 LiDAR roof returns and the OSM projection. Native nave height is retained above. `:'';
  const note=`<p class="small"><strong>${esc(h.pilot_title)}</strong> · Photo dates: ${esc(h.photo_dates.join(', '))}. Principal body: ${h.observations.full_storeys} observed full storeys, attic excluded. ${tower}${rec.publicAddress?'Public address: '+esc(rec.publicAddress)+'. ':''}${more}${h.measured_roof?'Accepted 2021 LiDAR main-roof fit; not a field survey.':'No accepted measured gable; roof slopes and landmark proportions remain illustrative.'}</p>`;
  if(!freeman||!photo)return note;
  return note+`<details class="fold photo-reference"><summary>Photo reference</summary><a href="${source+esc(photo.file)}" target="_blank" rel="noopener"><img loading="lazy" src="${source+esc(photo.file)}" alt="Freeman Street reference by ${esc(photo.author)}, ${esc(photo.captured)}" style="display:block;width:100%;height:auto;margin:12px 0"></a><p class="small"><a href="${esc(photo.url)}" target="_blank" rel="noopener">Mapillary photograph</a> · <a href="${esc(photo.author_url)}">${esc(photo.author)}</a> · ${esc(photo.captured)} · <a href="${esc(photo.license_url)}">CC BY-SA 4.0</a> · original, unchanged.</p><p class="small">${esc(h.observations.note)}</p><p class="small"><a href="${source}pilot.json">Source evidence</a> · <a href="${source}LICENSE.txt">Photo and appearance-data licence</a></p></details>`;
}
