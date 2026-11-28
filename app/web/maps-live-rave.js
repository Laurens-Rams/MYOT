import {decodePhrase} from './maps-journey-kit.js';

export function raveFailureText(error){
 if(error?.status===400&&error.message==='Unknown drum action.')return 'Live phrases need the AirField processing update';
 if(error?.status===403)return 'Refresh this AirField tab to reconnect live RAVE';
 return error?.message?.includes('timed out')?'Live RAVE timed out':'Live RAVE unavailable';
}

// One background decode for the room. A pan can use its prepared phrase
// immediately. A late response from a previous phone or position is discarded.
export class LiveRavePhrases {
 constructor(request,now=()=>performance.now()/1000){
  this.request=request;this.now=now;this.tracks=new Map();this.takes=new WeakMap();this.next=0;
 }
 get(ctx,track,region,identity,bpm,playing){
  let state=this.tracks.get(track);
  if(!state||state.region!==region||state.ctx!==ctx||state.identity!==identity){
   state={ctx,region,identity,next:0};this.tracks.set(track,state);
  }
  const now=this.now();
  if(!this.job&&now>=this.next&&now>=state.next&&(!state.buffer||playing?.buffer===state.buffer)){
   this.next=now+.65;state.next=now+Math.max(2.6,480/bpm-.7);
   const previous=playing?.identity===identity?playing:null;
   void this.render(track,state,previous?.region,this.takes.get(previous?.buffer)?.tail);
  }
  return state.buffer??null;
 }
 async render(track,state,origin,tail){
  const token=new AbortController();this.job=token;
  try{
   const data=await this.request({action:'rave_phrase',region:state.region,origin,tail},token.signal);
   if(token.signal.aborted||this.tracks.get(track)!==state)return;
   if(data.busy){state.next=this.now()+.7;return;}
   if(data.region!==state.region||data.rate!==22050)throw Error('Unexpected RAVE phrase');
   state.buffer=decodePhrase(state.ctx,data.pcm);this.failure=null;
   state.count=(state.count??0)+1;
   this.takes.set(state.buffer,{number:state.count,tail:data.tail});
  }catch(error){
   if(!token.signal.aborted&&this.tracks.get(track)===state){this.failure=raveFailureText(error);this.next=this.now()+20;}
  }finally{if(this.job===token)this.job=null;}
 }
 status(track,playing){
  const current=this.takes.get(playing);
  if(current)return 'Playing live RAVE · take '+current.number+(this.failure?' · '+this.failure:'');
  if(this.failure)return this.failure+(this.tracks.get(track)?.buffer?' · last live phrase':' · playing prepared phrases');
  return this.tracks.get(track)?.buffer?'Next live phrase ready':this.job?'Rendering next phrase':'Prepared RAVE phrase';
 }
 stop(){this.job?.abort();this.job=null;this.tracks.clear();this.failure=null;this.next=0;}
}
