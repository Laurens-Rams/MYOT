import {renderGuitarNote} from './guitar-bank-render.js';

self.onmessage=({data:{channels,sourceRate,rate,entries}})=>{
 for(const [note,body] of entries){
  const rendered=renderGuitarNote(channels,sourceRate,rate,note,body);
  self.postMessage({note,body,channels:rendered},rendered.map(channel=>channel.buffer));
 }
 self.postMessage({done:true});
};
