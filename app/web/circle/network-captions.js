import {flowKey} from './flow-lines.js';
import {lowerBound} from './model.js';

export const CONNECTION_WORDS={SYN:'Connecting',FIN:'Connection ending',RST:'Connection reset'};
export const CONNECTION_ICONS={SYN:'+',FIN:'−',RST:'×'};
// Draw simple geometry, so icon shapes never depend on the user's chosen font.
export function drawConnectionIcon(ctx,box,flag){
  const x=box.x+box.width/2,y=box.y+box.height/2,r=Math.min(box.width,box.height)/2-1,s=r*.48;
  ctx.beginSceneLabel?.(box);
  ctx.save();ctx.setLineDash([]);ctx.lineWidth=.65;
  ctx.fillStyle='#06090f';ctx.strokeStyle='#b6becb';
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.strokeStyle='#f0f2f5';ctx.lineWidth=.85;ctx.lineCap='round';ctx.beginPath();
  if(flag==='RST'){ctx.moveTo(x-s,y-s);ctx.lineTo(x+s,y+s);ctx.moveTo(x+s,y-s);ctx.lineTo(x-s,y+s);}
  else{ctx.moveTo(x-s,y);ctx.lineTo(x+s,y);if(flag==='SYN'){ctx.moveTo(x,y-s);ctx.lineTo(x,y+s);}}
  ctx.stroke();ctx.restore();ctx.endSceneLabel?.();
}
const plurals={SYN:'connections starting',FIN:'connections ending',RST:'connections reset'};
export const connectionTitle=caption=>caption.count===1?CONNECTION_WORDS[caption.flag]:
  `${caption.count>999?'999+':caption.count} ${plurals[caption.flag]}`;

// Walk retained connection history, including before this revolution, so a
// retransmission or the other half of a handshake does not acquire a new title.
// Flow generations are supplied by the feed. No app-open/closed claim is made.
export function connectionCaptions(events,time,period){
  const states=new Map(),observed=[];
  const start=Math.floor(time/period)*period,end=lowerBound(events,time+.00001);
  for(let i=0;i<end;i++){
    const p=events[i];if(p[4]!=='tcp'||p[15]==='bin')continue;
    const flags=p[8]||[],opening=flags.includes('SYN')&&!flags.includes('ACK');
    const key=flowKey(p)??'packet/'+p[1];
    let state=states.get(key);
    if(!state||(opening&&(state.closed||state.payload))){state={seen:new Set(),payload:false,closed:false};states.set(key,state);}
    for(const flag of ['SYN','FIN','RST']){
      if(!flags.includes(flag)||state.seen.has(flag))continue;
      state.seen.add(flag);
      if(p[0]>=start)observed.push({flag,packet:p,time:p[0],key:'connection/'+p[1]+'/'+flag,count:1});
    }
    if(p[6]>0&&!flags.includes('SYN'))state.payload=true;
    if(flags.includes('FIN')||flags.includes('RST'))state.closed=true;
  }
  const captions=[],recent=new Map();
  for(const event of observed){
    const previous=recent.get(event.flag);
    if(previous&&event.time-previous.time<=700&&
        Math.floor(event.time/period*8)===Math.floor(previous.time/period*8))previous.count++;
    else{captions.push(event);recent.set(event.flag,event);}
  }
  return captions;
}
