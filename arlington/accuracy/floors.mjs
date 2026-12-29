// Facade floor lines are an inference, never a correction to raw assessor attributes.
// Apply only after an accepted roof changes the usable wall/eave height.
export function fittedStoreys(wallHeight,info,previous){
  const raw=Number(info?.stories)||0;
  const condo=String(info?.use)==='102'||/condo/i.test(info?.style||'');
  const assessor=info?.main&&!condo?Math.floor(raw+.01):0;
  const fits=n=>n>=1&&wallHeight/n>=7.2&&wallHeight/n<=15;
  let levels,method;
  if(fits(assessor)){levels=assessor;method='assessor-count-compatible-with-fitted-eaves';}
  else{
    levels=Math.max(1,Math.round(wallHeight/10.5));
    while(levels>1&&wallHeight/levels<7.2)levels--;
    while(wallHeight/levels>15)levels++;
    method='estimated-from-fitted-wall-height';
  }
  return {levels,method,previous,assessor_storeys:raw,unit_field_ignored:condo,
    wall_height_ft:Math.round(wallHeight*100)/100,
    conflict:condo&&raw>0?'condominium-storeys-may-describe-one-unit':assessor&&!fits(assessor)?'assessor-count-incompatible-with-fitted-eaves':null};
}
