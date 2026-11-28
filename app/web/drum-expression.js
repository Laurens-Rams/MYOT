import {clamp,closeDrive} from './drum-patterns.js';
import {styleWeights,styleTonePosition} from './drum-style.js';
import {distanceDrumEnergy} from './drum-distance.js';
const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};

// Measured in the native Live 12 mixer: CC-to-amplitude is nonlinear.
// These curves correspond to chain range 0..1 and track range 0...728.
const gainCurves={bank:[[0,0],[16,.004247901],[32,.02318212],[48,.07459395],[64,.1434684],[112,.6298393],[127,1]],track:[[0,0],[16,.003613024],[32,.01824303],[48,.05893005],[64,.1219109],[98,.3202447],[112,.4760334],[127,.728]]};
export function gainCC(gain,kind='bank'){
 const points=gainCurves[kind];gain=clamp(gain,0,points.at(-1)[1]);
 if(gain<=.0003163)return 0;
 for(let i=1;i<points.length;i++)if(gain<=points[i][1]){
  const [a,x]=points[i-1],[b,y]=points[i];
  const mix=x>0?Math.log(gain/x)/Math.log(y/x):gain/y;
  return Math.round(a+(b-a)*clamp(mix));
 }
 return 127;
}

// Mid-distance has a small lift; forward movement adds attack and strength. Neither horizontal
// movement nor genre selection reduces that strength multiplier.
export function drumExpression({near=.5,style=.5,volume=.65,length=.45,amount=1,colour=.7,palette='warm',motion=0,distanceMode=false,twoEndpoint=false,closeGenres=false,closeSound='punch',blendStart=0,blendCurve=1,beatGain=1,outputGain=1}={}){
 const distance=.5+(clamp(near)-.5)*clamp(amount),delta=2*distance-1;
 const strength=(delta<0?1.08+.23*delta:1.08+.22*delta)*(distanceMode?distanceDrumEnergy(distance).gain:1);
 // Legacy movement keeps the message palette at the back. Distance playing
 // crossfades techno at the far end into the selected Instagram bank nearby.
 // The native bank addresses stay unchanged, so old Ableton sets still work.
 // Keep the selected genre kits alone through the first 60% of closeness. Introduce
 // the message palette gradually over the near 40%, reaching it fully at 100%.
 const far=closeGenres?0:distanceMode?smooth((distance-.6)/.4):1-smooth(distance/.45),air=distanceMode?0:palette==='air'?1:palette==='blend'?.35:0;
 const blend=styleWeights(style),funkSoft=closeGenres?1:smooth(.65),nearGain=1-far;
 // Keep the earlier funk's two-bank timbre. The retired fifth bank stays silent.
 let weights=[nearGain*(blend.techno+blend.funk*(1-funkSoft)),nearGain*blend.funk*funkSoft,far*(1-air),far*air,0,nearGain*blend.jazz].map(Math.sqrt);
 // Three additional native banks leave every previous palette available.
 // Two-endpoint mode continuously blends only techno and one selected close kit.
 const closeWeights=[0,0,0,0];
 if(distanceMode&&twoEndpoint&&!closeGenres){
  const start=Number.isFinite(blendStart)?clamp(blendStart,0,.8):0;
  const curve=Number.isFinite(blendCurve)?clamp(blendCurve,.5,3):1;
  // Shift the shared power crossfade, keeping techno present while the close
  // bank enters later. Both endpoints and total bank power remain constant.
  const mix=smooth((distance-start)/(1-start))**curve,selected=({punch:0,dry:1,deep:2,perkons:3})[closeSound]??0;
  weights=[Math.sqrt(1-mix),0,0,0,0,0];closeWeights[selected]=Math.sqrt(mix);
 }
 // Give close kits their established endpoint colour across the whole region.
 // Keep the far palette's existing filter/effect response exactly intact.
 // In Distance, let the liked notification endpoint retain its techno-era
 // tone even when the approaching groove now blends toward funk.
 const tonePosition=distanceMode&&twoEndpoint?0:(distanceMode?0:styleTonePosition(style))*(1-nearGain)+(.65*blend.funk+blend.jazz)*nearGain;
 const x=.5+(tonePosition-.5)*colour;
 const drive=closeDrive(near,amount),hit=clamp(motion);
 const farOpen=distanceMode?6*(1-clamp(distance/.5)):0;
 const cc=[[74,68+32*x+delta*18+drive*14+hit*18+farOpen],[71,18+22*(1-x)+delta*5+drive*8+hit*5],
  [75,20+20*(1-x)-delta*9+drive*7+hit*7],[76,127*clamp(length+delta*.1+drive*.14)],
  [7,gainCC(.56*clamp(volume,0,1.2)*strength*clamp(outputGain,0,2),'track')],...weights.map((w,i)=>[[80,81,82,83,77,78][i],gainCC(w*clamp(beatGain))]),...closeWeights.map((w,i)=>[[89,90,91,79][i],gainCC(w*clamp(beatGain))])];
 return {distance,strength,weights,closeWeights,cc:cc.map(([n,v])=>[n,Math.round(clamp(v,0,127))])};
}

// Palette routing must keep working while the plugin's tone knobs are manual.
// In particular, do not leave a previously selected kit or distant layer latched.
export const drumRoutingCC=cc=>[7,80,81,82,83,77,78,89,90,91,79].includes(cc);

// Real network bursts only open the filter slightly. They cannot choose the
// instrument, stage, pitch, or palette, and zero leaves the sound unchanged.
export function drumTrafficTone(tone,burst=0){
 const amount=Number.isFinite(burst)?clamp(burst):0;
 return {...tone,cc:tone.cc.map(([cc,value])=>[cc,cc===74?Math.round(clamp(value+12*amount,0,127)):value])};
}

// A reversible tension gesture on the current kit. Leave banks, level and
// gain alone; move cutoff, resonance and the existing BattleFX wet control.
export function drumMovementTone(tone,energy=0){
 const amount=Number.isFinite(energy)?clamp(energy):0;
 return {...tone,cc:tone.cc.map(([cc,value])=>[cc,Math.round(clamp(
  cc===74?value+(112-value)*amount*.8:cc===71?value+28*amount:cc===75?value+30*amount:value,0,127))])};
}

export const drumLevelProgress=(level,instrument='drums')=>instrument==='beat'?clamp((level-1)/3):clamp(level/6);

// Applied after other tone shaping. Distance protects the familiar distant
// effects; the close kit starts drier and earns more BattleFX as the level grows.
export function closeBattleTone(tone,{level=0,instrument='drums',style=.5,distance=.5,colour=.7}={}){
 const close=smooth((distance-.25)/.25),progress=drumLevelProgress(level,instrument),blend=styleWeights(style);
 const lift=20*blend.techno+12*blend.funk+8*blend.jazz;
 const delta=close*clamp(colour)*(-14*(1-progress)+lift*progress**1.6);
 const cc=tone.cc.map(([n,v])=>[n,n===75?Math.round(clamp(v+delta,0,127)):v]);
 return {...tone,cc};
}

// The established kits are the starting sound. Only techno gains this level
// contour; funk/jazz and the distant message palette retain their old tone.
// Shake's four audible stages use the same full contour as Groove's 0–6 levels.
export function technoLevelTone(tone,{level=0,instrument='drums',style=.5,distance=.5,colour=.7,attack=0}={}){
 const progress=drumLevelProgress(level,instrument);
 // Taper inside the techno region; once the rhythm is funk or jazz, none of
 // this level processing should remain, even during a kit crossfade.
 const techno=smooth(1-Math.abs(clamp(style)-.5)/.25);
 const depth=progress**1.15*techno*smooth(distance/.45)*clamp(colour);
 if(depth===0)return {...tone,techno:0};
 const cc=tone.cc.map(x=>[...x]),hit=clamp(attack);
 // Open briefly on the actual kick, then return to a darker body. No pitch
 // drop or master-gain boost: retain the attack and the original tuning.
 for(const [control,span] of [[74,-18+30*hit],[71,10],[76,42],[75,36]]){
  const item=cc.find(x=>x[0]===control);if(item)item[1]=Math.round(clamp(item[1]+depth*span,0,127));
 }
 return {...tone,cc,drive:Math.max(tone.drive||0,Math.round(92*depth)),techno:depth,
  gesture:`Techno body ${Math.round(depth*100)}% · kick-shaped filter, longer drums, warmer effects${tone.gesture?' · '+tone.gesture:''}`};
}

export function nextDrumGrid(timing,now){
 // Reserve a small delivery margin, then align all added notes to the same
 // sixteenth grid as the groove. Colour still acknowledges motion immediately.
 const beat=Math.ceil((timing.beat+(now+.03-timing.timeFor(timing.beat))*timing.bpm/60)*4-1e-9)/4;
 return timing.timeFor(beat);
}
export function shakeKick(movement,timing,now,amount=.6){
 if(amount<=0)return null;
 return {note:36,at:nextDrumGrid(timing,now),velocity:Math.round(96+24*clamp(amount))};
}

export function levelCue(level,timing,now,amount=.6){
 if(amount<=0)return [];
 const start=nextDrumGrid(timing,now),step=60/timing.bpm/4,notes=level===1?[40,36]:[40,41,36];
 return notes.map((note,i)=>({note,at:start+(i+1)*step,velocity:Math.round(83+level*3+clamp(amount)*14),cue:true}));
}

export function drumVelocity(velocity,drive){return Math.round(clamp(velocity+(122-velocity)*.92*clamp(drive),1,122));}

export function scaleGainCC(value,amount,kind='track'){
 const points=gainCurves[kind];
 if(amount>=1)return value;if(amount<=0||value<=0)return 0;
 for(let i=1;i<points.length;i++)if(value<=points[i][0]){
  const [a,x]=points[i-1],[b,y]=points[i],mix=(value-a)/(b-a);
  return gainCC((x>0?x*(y/x)**mix:y*mix)*amount,kind);
 }
 return gainCC(points.at(-1)[1]*amount,kind);
}
