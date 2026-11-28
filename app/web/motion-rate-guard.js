const valid = values => Array.isArray(values) && values.length === 4 && values.every(Number.isFinite);
const near = (a,b) => a.every((v,i)=>Math.abs(v-b[i])<=6);
const agreement = (a,b,dt) => {
  const d=b.map((v,i)=>v-a[i]), pairs=[];
  for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)pairs.push(Math.abs(d[i]-d[j])/(2*dt));
  return pairs.sort((a,b)=>a-b)[2];
};

// A whole-link fade is different evidence from a changing antenna pattern.
// Reject its first discontinuity immediately, then reconcile the return from
// the pre-fade sample. Ordinary pattern changes have no look-ahead or averaging.
export class MotionRateGuard {
  constructor(){this.reset();}
  reset(){this.previous=null;this.pending=null;}
  observe(rate,chains,at){
    const result=(value,guarded=false)=>({rate:value,guarded});
    if(!valid(chains)||!Number.isFinite(at)){this.reset();return result(rate);}
    const current={chains:[...chains],at}, previous=this.previous;
    const dt=previous ? at-previous.at : Infinity;
    if(dt<=0)return result(rate);
    if(dt>.6){this.previous=current;this.pending=null;return result(rate);}
    if(this.pending){
      const pending=this.pending;this.pending=null;this.previous=current;
      // Returning to the old reception level must not create a second burst.
      if(near(chains,previous.chains))return result(agreement(previous.chains,chains,dt),true);
      if(near(chains,pending.chains))return result(rate);
      return result(0,true); // one ambiguous recovery; resume from here
    }
    const changes=chains.map((v,i)=>v-previous.chains[i]);
    if(dt<=.25 && (changes.every(v=>v>=12)||changes.every(v=>v<=-12))){
      this.pending=current;return result(0,true);
    }
    this.previous=current;return result(rate);
  }
}
