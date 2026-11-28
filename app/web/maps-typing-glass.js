import {drumVolume} from './instrument-levels.js';
// One recognizable strike for a new inferred typing pulse, independent of
// the latched musical buildup. Retain cursors across arrangement resets.
export class TypingGlass {
 constructor(){this.streams=new Map();this.tests=new Map();}
 take(cue,test,now,{identity,enabled=true,amount=.7,gain=1}={}){
  let fresh=false;
  if(identity&&cue?.stream&&Number.isFinite(cue.typingStamp)&&cue.typingStamp>=0){
   const key=JSON.stringify([identity,cue.stream]),seen=this.streams.get(key)??-Infinity;
   if(cue.typingStamp>seen){
    this.streams.set(key,cue.typingStamp);
    fresh=enabled&&(cue.typingEvent||cue.available&&cue.typing)&&!(cue.searchEvent||cue.search);
   }
  }
  if(identity&&test&&Number.isFinite(test.id)&&test.id>(this.tests.get(identity)??-Infinity)){
   this.tests.set(identity,test.id);fresh ||= test.kind==='typing';
  }
  if(!fresh||!(amount>0&&gain>0))return [];
  return [{type:'maps-sample',sample:'typingGlass',role:'typing-glass',origin:'typing-cue',
   at:now+.005,velocity:Math.min(127,Math.round(100*gain)),amount,length:.78,
   section:'typing-cue',responsive:false}];
 }
}

export function playTypingGlass(player,{track,amount=0,volume=1,velocity=100,delay=0}){
 const ctx=player.context,buffer=player.buffers.get('typingGlass');
 if(!buffer||ctx.state!=='running'&&typeof ctx.startRendering!=='function'||
  !(amount>0&&volume>0&&velocity>0)||!Number.isInteger(track)||track<1||track>5)return false;
 const at=ctx.currentTime+Math.max(0,delay),source=ctx.createBufferSource(),gain=ctx.createGain();
 source.buffer=buffer;
 gain.gain.value=Math.min(1,amount)*drumVolume(volume)*Math.min(1,velocity/110)*.6;
 source.connect(gain);gain.connect(player.output(track));
 const voice={track,source,gain,at};player.voices.add(voice);
 source.onended=()=>{source.disconnect();gain.disconnect();player.voices.delete(voice);};
 source.start(at);source.stop(at+buffer.duration);return true;
}
