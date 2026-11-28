import {rimSpans} from './rim.js';
import {SERVICE_STYLES} from './flow-lines.js';
export const backgroundGrainCount=(phones=1,budget=1)=>Math.round(3200/Math.max(1,phones*.8)*Math.max(.2,Math.min(1,budget)));
export function backgroundPalette(options,size=256){
 const data=new Float32Array(size*4);if(!options?.period)return data;
 const {time,period,estimateSpans}=options,turn=Math.floor(time/period)*period,spans=rimSpans(time,period,estimateSpans);let cursor=0;
 for(let i=0;i<size;i++){
  const at=turn+(i+.5)/size*period;
  while(cursor<spans.length&&spans[cursor].end<=at)cursor++;
  const span=spans[cursor];if(!span||span.start>at||span.end<=at)continue;
  const hex=(SERVICE_STYLES[span.service]||SERVICE_STYLES.unknown).colour;
  for(let k=0;k<3;k++)data[i*4+k]=parseInt(hex.slice(1+k*2,3+k*2),16)/255;
  data[i*4+3]=span.service==='unknown'?.035:.34;
 }
 return data;
}
