// Shared home-screen tiles for the guide, canvas and saved Circle labels.
import {appIconURLs} from './app-icon-artwork.js';
export const hasAppIcon=service=>Object.hasOwn(appIconURLs,service);
export const appIconMetrics=(service,size=22)=>hasAppIcon(service)?{width:size,height:size,icon:true}:null;
export const appIconURL=service=>appIconURLs[service]||'';
const images=new Map();
// Resolve the four bundled images before any importing renderer starts. This
// also covers a history page opened directly: its first static paint is ready.
if(typeof Image!=='undefined')await Promise.all(Object.entries(appIconURLs).map(([service,url])=>new Promise(resolve=>{
 const image=new Image();image.onload=()=>{images.set(service,image);resolve();};
 image.onerror=()=>{console.warn('App icon could not load:',service);resolve();};image.src=url;
})));
export function drawAppIcon(ctx,service,x,y,size){
 if(!hasAppIcon(service))return false;
 if(ctx.sceneAppIcon){ctx.sceneAppIcon(service,x,y,size);return true;}
 const image=images.get(service);if(!image)return false;
 ctx.drawImage(image,x,y,size,size);return true;
}
