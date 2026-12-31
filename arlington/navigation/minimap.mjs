import {nearbyJunction} from '../../viewer/walk-map-location.mjs';

// Match the road lines actually drawn on the minimap. This is a label query,
// never a replacement for the independent pedestrian navigation graph.
export function mapLocation(nav, {x,y}, reach = 150/.49) {
  if (!nav) return null;
  const pos = nav.nearest(x,y);
  if (!pos || pos.dist > 75) return null;
  const street = nav.sample(pos).name;
  if (!street) return null;
  const junction = nearbyJunction(nav,pos,street,reach);
  return {street,junction:junction && Math.hypot(junction.x-x,junction.y-y)<=reach ? junction : null};
}

export function mapLabels(ctx,canvas) {
  const caption = document.createElement('div');
  caption.id = 'mapLocation';
  caption.hidden = true;
  const street = document.createElement('strong'), junction = document.createElement('span');
  street.id = 'mapStreet'; junction.id = 'mapJunction';
  caption.append(street,junction);
  canvas.parentElement.append(caption);
  const baseLabel = canvas.getAttribute('aria-label');
  let last = '';
  return (g,s) => {
    const place = mapLocation(ctx.data.nav,s);
    const text = place ? `${place.street}${place.junction ? ' · Near '+place.junction.name : ''}` : '';
    if(text!==last) {
      last=text; caption.hidden=!text;
      street.textContent=place?.street||'';
      junction.textContent=place?.junction ? 'Near '+place.junction.name : '';
      junction.hidden=!place?.junction;
      canvas.setAttribute('aria-label',text ? `${baseLabel}. ${text}` : baseLabel);
    }
    if(!place?.junction)return;
    const j=place.junction, x=172+.49*(j.x-s.x), y=172-.49*(j.y-s.y);
    // Keep the heading arrow, north label and named-place dots legible.
    if(Math.hypot(x-172,y-172)<=40 || Math.hypot(x-172,y-30)<27 ||
       ctx.data.manifest.places.some(p=>Math.hypot(.49*(p.point[0]/10-j.x),.49*(p.point[1]/10-j.y))<24))return;
    g.beginPath();g.arc(x,y,8,0,2*Math.PI);
    g.fillStyle='#fffef7';g.strokeStyle='#263752';g.lineWidth=4;
    g.fill();g.stroke();
  };
}
