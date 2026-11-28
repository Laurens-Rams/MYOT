const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
// Sonification, not a message detector. Uses the receiver's accepted payload;
// no hostname, phone model, reply pattern or character estimate is required.
export class OutgoingBurstNotes {
 constructor(){this.reset();}
 reset(){this.identity=null;this.cursor=0;this.last=-Infinity;this.seen=-Infinity;this.bytes=0;this.lastHit=null;}
 take(sample,now,{enabled=true,suppressed=false,level=.65}={}){
  if(!enabled||!sample?.identity||sample.fresh===false||sample.signalHeld||sample.signalExpired||sample.simulation){this.reset();return [];}
  const rows=sample.deliveredEvents||[];
  if(sample.identity!==this.identity){
   this.reset();this.identity=sample.identity;
   this.cursor=rows.reduce((n,e)=>Math.max(n,Number.isFinite(e.id)?e.id:0),0);return [];
  }
  if(now-this.seen>.35)this.bytes=0;
  let fresh=0,newest=null;
  for(const e of rows){
   if(!Number.isFinite(e.id)||e.id<=this.cursor)continue;this.cursor=e.id;
   if(e.direction!=='up'||!Number.isFinite(e.at)||now-e.at>.25||e.at>now+.02||!Number.isFinite(e.bytes)||e.bytes<=0)continue;
   fresh+=e.bytes;newest=e;
  }
  if(suppressed){this.bytes=0;this.lastHit=null;return [];}
  if(!fresh)return []; // A spacing timer cannot manufacture a note on silence.
  this.seen=now;this.bytes=Math.min(4e6,this.bytes+fresh);
  if(this.bytes<128||now-this.last<.25)return [];
  const bytes=this.bytes,strength=clamp(Math.log1p(bytes/128)/Math.log1p(65536/128));
  this.bytes=0;this.last=now;
  const hit={id:newest.id,at:now,sourceAt:newest.at,bytes,strength,direction:'up',kind:'outgoingTraffic',group:'traffic',
   trafficFallback:true,chordNote:true,pitchFraction:.18+.65*strength,registerReach:1,
   velocity:(.28+.32*strength)*clamp(level,0,1.5),duration:.10+.17*strength,release:.18+.16*strength,
   chordVoices:1,preserveArticulation:true,synthResonant:true,synthSize:strength};
  this.lastHit={at:now,bytes,strength,id:newest.id};return hit.velocity>0?[hit]:[];
 }
 status(now){return this.lastHit&&now-this.lastHit.at<1.2?{...this.lastHit,message:`Outgoing traffic · ${Math.round(this.lastHit.bytes)} B · ${Math.round(this.lastHit.strength*100)}% · type unknown`}:null;}
}
