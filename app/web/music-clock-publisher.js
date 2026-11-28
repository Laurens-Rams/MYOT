// Read-only visual/native tempo relay. It never edits the saved music settings.
export class MusicClockPublisher{
 constructor(api){this.api=api;this.owner=crypto.randomUUID();this.last=-Infinity;this.active=false;this.wanted=false;this.blocked=false;
  this.channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('airfield-music-clock');
  if(this.channel)this.channel.onmessage=({data})=>{if(data?.type==='claim'&&data.owner!==this.owner){this.blocked=true;this.stop();}};
 }
 update(clock,playing){
  if(!playing){this.wanted=false;this.blocked=false;if(this.active)this.stop();return;}
  if(!this.wanted){this.wanted=true;this.blocked=false;this.channel?.postMessage({type:'claim',owner:this.owner});}
  if(this.blocked)return;
  this.active=true;
  const now=performance.now();if(this.pending||now-this.last<150)return;
  this.last=now;
  this.pending=this.api.request('/api/music-clock',{owner:this.owner,clock},{timeoutMs:1500})
   .then(r=>{this.error=null;this.native=r.native;}).catch(e=>{this.error=e.message;})
   .finally(()=>{this.pending=null;});
 }
 stop(){if(!this.active)return;this.active=false;const owner=this.owner;
  Promise.resolve(this.pending).finally(()=>{if(!this.active)return this.api.request('/api/music-clock',{owner,clock:null},{timeoutMs:1500});}).catch(()=>{});
 }
}
