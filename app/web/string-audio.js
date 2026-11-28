export function prepare(buffer){
  const n=buffer.length,mono=new Float32Array(n);let mean=0,peak=0;
  for(let c=0;c<buffer.numberOfChannels;c++){const channel=buffer.getChannelData(c);for(let i=0;i<n;i++)mono[i]+=channel[i]/buffer.numberOfChannels;}
  for(let i=0;i<n;i++)mean+=mono[i];mean/=n;
  for(let i=0;i<n;i++){mono[i]-=mean;peak=Math.max(peak,Math.abs(mono[i]));}
  if(peak<.0015)throw new Error('That recording is almost silent. Try again closer to the microphone.');
  const threshold=Math.max(.003,peak*.018),block=Math.round(buffer.sampleRate*.01);let first=0,last=n;
  const loud=(from,to)=>{let sum=0;for(let i=from;i<to;i++)sum+=mono[i]*mono[i];return Math.sqrt(sum/(to-from))>threshold;};
  while(first+block<n&&!loud(first,first+block))first+=block;
  while(last-block>first&&!loud(last-block,last))last-=block;
  first=Math.max(0,first-Math.round(buffer.sampleRate*.04));last=Math.min(n,last+Math.round(buffer.sampleRate*.06));
  if(last-first<buffer.sampleRate*.12)throw new Error('That sound is too short. Record at least a short word or hum.');
  last=Math.min(last,first+buffer.sampleRate*12);
  const result=mono.slice(first,last),gain=Math.min(4,.78/peak),fade=Math.min(Math.round(buffer.sampleRate*.006),result.length/2);
  for(let i=0;i<result.length;i++)result[i]*=gain*Math.min(1,i/fade,(result.length-1-i)/fade);
  return result;
}

export function encodeWav(pcm){
  const bytes=new ArrayBuffer(44+pcm.length*2),v=new DataView(bytes);const word=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
  word(0,'RIFF');v.setUint32(4,bytes.byteLength-8,true);word(8,'WAVE');word(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,48000,true);v.setUint32(28,48000*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);word(36,'data');v.setUint32(40,pcm.length*2,true);
  pcm.forEach((s,i)=>v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,s))*32767),true));
  return new Uint8Array(bytes);
}
export function fromBase64(value){
  if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(value);
  const binary=atob(value),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}
export function toBase64(bytes){let text="";for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text);}
