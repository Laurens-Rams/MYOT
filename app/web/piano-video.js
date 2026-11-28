const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

// A musical hypothesis over an already qualified media-send cue. Bytes cannot
// identify media type: a large photo can pass, and a short video can fall below.
export function videoCandidate(event,o={}){
 const threshold=clamp(o.videoThresholdMB??8,1,64)*1e6;
 return !!(o.videoSend&&(event.kind==='photo_like_send'||event.kind==='media_upload'&&event.association_source==='observed_whatsapp_media_connection'&&event.media_type_verified===false)&&Number.isFinite(event.upload_bytes)&&event.upload_bytes>=threshold);
}
export function videoSize(bytes,o={}){
 const threshold=clamp(o.videoThresholdMB??8,1,64)*1e6;
 return Number.isFinite(bytes)&&bytes>=threshold?clamp(Math.log2(bytes/threshold)/3,0,1):0;
}
export function videoTiming(size,o={}){
 const waves=3+Math.round(3*size),gap=(.44-.12*size)*clamp(o.photoSpread??1,.7,1.3);
 const count=6+Math.round(4*size),spacing=.055-.01*size;
 const end=(waves-1)*gap+.035+(count-1)*spacing+.18;
 return {waves,gap,count,spacing,end,tail:2.2+2.8*size};
}
export function pianoVideoHits(context,cue,o){
 const size=videoSize(cue.bytes,o),t=videoTiming(size,o),hits=[];
 const base={cue:cue.id,kind:'video',group:'video',note:context.anchor,photoChord:true,videoCandidate:true,videoSize:size,
  registerReach:3,preserveArticulation:true,pedal:true,photoWeight:2.3+.3*size,accent:.95,
  velocity:clamp((o.foreground??1)*1.05,.08,1),chordVoices:15};
 for(let i=0;i<t.waves;i++){
  const at=cue.at+i*t.gap,position=i/Math.max(1,t.waves-1);
  hits.push({...base,at,photoRole:'chord',photoPosition:position,duration:.8+.7*size,release:t.tail});
  // The roll begins alongside the ringing chord. Larger transfers add rises
  // faster than they finish, while finite tails and the voice budget bound blur.
  for(let j=0;j<t.count;j++)hits.push({...base,at:at+.035+j*t.spacing,photoRole:'roll',photoPosition:position,
   chordVoices:t.count,voiceIndex:j,duration:.5+.8*size,release:t.tail,
   velocity:base.velocity*(1.15+.15*j/(t.count-1))/Math.sqrt(t.count)});
 }
 hits.push({...base,at:cue.at+t.end,photoRole:'resolve',photoPosition:1,duration:1.1+size,release:t.tail});
 return hits.sort((a,b)=>a.at-b.at);
}
