export function stringRoom(ctx){
 const impulse=ctx.createBuffer(2,Math.round(ctx.sampleRate*1.35),ctx.sampleRate);
 let seed=739;
 for(let c=0;c<2;c++){const data=impulse.getChannelData(c);let filtered=0;for(let i=0;i<data.length;i++){
  seed=(1664525*seed+1013904223)>>>0;filtered=.65*filtered+.35*(seed/2147483648-1);
  data[i]=i<ctx.sampleRate*.025?0:filtered*Math.exp(-6*i/data.length)*.7;
 }}return impulse;
}
