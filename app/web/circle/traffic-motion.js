const ease=t=>1-(1-Math.max(0,Math.min(1,t)))**3;
const blend=(state,now,duration)=>state.target.map((v,i)=>state.from[i]+(v-state.from[i])*ease((now-state.start)/duration));

// Animate presentation only. Source times and the half-beat reveal stay fixed.
// Radius, width and arrival transitions settle into their measured targets.
export class TrafficMotion {
  constructor(duration=180){this.duration=duration;this.marks=new Map();this.until=0;}
  sample(key,target,now,initial=null){
    let state=this.marks.get(key);
    if(!state){
      state={from:initial?.slice()||target.map(v=>v*.85),target:target.slice(),start:now,born:now};
      this.marks.set(key,state);this.until=Math.max(this.until,now+this.duration);
    }else if(target.some((v,i)=>v!==state.target[i])){
      state.from=blend(state,now,this.duration);state.target=target.slice();state.start=now;
      this.until=Math.max(this.until,now+this.duration);
    }
    return {values:blend(state,now,this.duration),alpha:ease((now-state.born)/this.duration)};
  }
  active(now){return now<this.until;}
}
