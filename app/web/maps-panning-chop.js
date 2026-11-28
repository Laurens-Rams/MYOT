const unit=x=>Math.max(0,Math.min(1,Number(x)||0));
// The accepted Chopped minor pressure motif, earned gradually by Maps strength.
export class PanningChop {
 constructor(){this.active=0;this.quiet=0;this.audible=0;this.gain=0;this.next=null;}
 update({dt,energy,enabled,blocked,hold=false,duck=0,remember=false}){
  const d=Math.min(.1,Math.max(0,dt));this.energy=unit(energy);
  if(!enabled||blocked){this.active=0;this.audible=0;this.quiet=0;this.gain=0;return;}
  if(energy>.02){this.active=Math.min(12,this.active+d*(.55+.45*energy));this.quiet=0;}
  else{this.quiet+=dt;if(this.quiet>=2&&!remember)this.active=0;}
  if(hold)this.audible=0;else if(energy>.02)this.audible+=d;
  this.progress=Math.min(unit(this.active/6),unit(this.audible/3));
  const target=hold||energy<=.02?0:Math.sqrt(energy)*(.18+.82*this.progress)*(1-unit(duck));
  this.gain+=(target-this.gain)*(1-Math.exp(-d/(target>this.gain?.65:.13)));
  if(hold)this.gain=0;
 }
 take(now,timing,o,packetGain,{bass=true,allowed=true}={}){
  const sec=60/timing.bpm,out=[];
  this.next=Math.max(this.next??-Infinity,Math.ceil((timing.beat-.025/sec)*4));
  while(timing.timeFor(this.next/4)<=now+.09){
   const n=this.next++,step=((n%16)+16)%16,bar=Math.floor(n/16),at=timing.timeFor(n/4);
   if(!allowed||!o.panningChop||!(o.panningChopLevel>0)||this.energy<=.02||this.gain<.012||this.active<.3)continue;
   const common={type:'maps-sample',panningChop:true,at,velocity:110*packetGain,amount:o.panningChopLevel,origin:'panning-chop',section:'panning-chop',responsive:false};
   if(bass&&(this.progress>.6?[2,6,7,10,14]:this.progress>.3?[2,6,10,14]:[2,10]).includes(step))out.push({...common,sample:'panChopBass',role:'pan-chop-bass',noteTarget:29,length:.13,level:.34,accent:step===2||step===10?1:.72,brightness:.03+.06*this.progress,kickOffsetBeats:-(step%4)/4});
   const cells=this.progress>.65?[0,3,6,10,14]:this.progress>.3?[0,6,10]:[0,10];
   if(this.active>=.85&&cells.includes(step))out.push({...common,sample:'panChopHook',role:'pan-chop-hook',noteTarget:step===6?56:step===14?(bar%2?60:56):53,length:.34,level:.17,brightness:.8+.4*this.progress,pan:step%2?-.18:.18});
  }
  return out;
 }
 status(){return {panningChopGain:this.gain,panningChopProgress:this.progress||0,panningChopSeconds:this.active};}
}
