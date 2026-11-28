import {el} from '../dom.js';

// Artwork produced by the local Wi-Fi exporter carries the same guest details
// in an ASCII JSON tEXt chunk. Read it just once, alongside the module grid.
export function joinPassword(png,network){
 try{
  const bytes=atob(png),keyword='airfield-wifi\0';
  if(!bytes.startsWith('\x89PNG\r\n\x1a\n'))return null;
  for(let pos=8;pos+12<=bytes.length;){
   const length=((bytes.charCodeAt(pos)*256+bytes.charCodeAt(pos+1))*256+bytes.charCodeAt(pos+2))*256+bytes.charCodeAt(pos+3);
   const start=pos+8,end=start+length;
   if(end+4>bytes.length)return null;
   if(bytes.slice(pos+4,start)==='tEXt'&&bytes.startsWith(keyword,start)){
    const info=JSON.parse(bytes.slice(start+keyword.length,end));
    return info.ssid===network&&typeof info.password==='string'?info.password:null;
   }
   pos=end+4;
  }
 }catch{/* Older artwork can still be scanned. */}
 return null;
}

export class JoinScan{
 constructor(toggle){
  this.image=el('img',{class:'circle-scan-image',alt:'',draggable:'false',hidden:true});
  this.button=el('button',{type:'button',class:'circle-scan-button','aria-label':'Static Wi-Fi scan view',
   'aria-pressed':'false',title:'Switch Wi-Fi QR view',onclick:event=>{event.stopPropagation();toggle();}},this.image);
  this.network=el('span');this.password=el('span');
  this.details=el('div',{class:'circle-scan-details'},this.network,this.password);
 }
 setCode(code){
  if(this.code===code)return;
  this.code=code;
  if(code?.src)this.image.src=code.src;
  else this.image.removeAttribute('src');
  this.network.textContent=code?'Wi-Fi · '+code.network:'';
  this.password.textContent=code?.password!=null?'Password · '+(code.password||'None'):'';
  this.details.hidden=!code;
 }
 setStatic(on){
  this.still=on;
  this.image.hidden=!on;
  this.button.setAttribute('aria-pressed',String(on));
 }
}
