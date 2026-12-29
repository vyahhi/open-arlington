// The upstream phone toolbar wraps to a variable number of rows. Keep the
// existing inspector below its measured bottom so its title/close stay usable.
let observer;
export function installInspectorLayout(){
 const bar=document.querySelector('.bar');if(!bar)return;
 const update=()=>document.documentElement.style.setProperty('--arlington-bar-bottom',Math.ceil(bar.getBoundingClientRect().bottom)+'px');
 observer?.disconnect();observer=new ResizeObserver(update);observer.observe(bar);update();
}
