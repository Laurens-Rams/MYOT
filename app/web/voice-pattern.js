// A second, optional String voice arrangement. Earlier searching is unchanged.
export const VOICE_PATTERN_DEFAULTS={
 intro_voice_style:'search',intro_voice_phrases:1,intro_voice_build_bars:2,
 intro_voice_end_bars:4,intro_voice_slice_s:.55,intro_voice_build_rate:.25,
 intro_voice_steps:[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0],
 intro_pitch_auto:false,intro_pitch_take:[],
};
export function arrangeVoice(plan,clearEnd){
 plan.clearEnd=clearEnd;
 plan.rhythmAt=plan.beatOrigin+Math.ceil((clearEnd-plan.beatOrigin)/plan.beat-1e-9)*plan.beat;
 plan.loopAt=plan.rhythmAt+plan.buildBeats*plan.beat;
 plan.end=plan.loopAt+plan.endBeats*plan.beat;plan.hits=[];
 // Quarter notes become eighths, then the chosen fastest rate. The source
 // position and fragment duration move continuously across those repeats.
 for(let beat=0;beat<plan.buildBeats-1e-8;){
  const u=beat/plan.buildBeats,spacing=u<.34?1:u<.67?Math.max(.5,plan.fastest):plan.fastest;
  plan.hits.push({at:plan.rhythmAt+beat*plan.beat,position:plan.fragment*u,
   seconds:plan.slice+(Math.max(plan.slice,Math.min(1.2,plan.speechSeconds)) -plan.slice)*(1-u),gain:.9});
  beat+=spacing;
 }
 for(let step=0;step<plan.endBeats*4;step++)if(plan.steps[step%16]){
  plan.hits.push({at:plan.loopAt+step*plan.beat/4,position:plan.fragment,seconds:plan.slice,gain:step%4?.82:.95});
 }
}
export function voicePatternPlan(seconds,bpm,beatOrigin,p){
 const beat=60/Math.max(40,Math.min(240,bpm||125)),rate=2**((p.intro_reveal_pitch??0)/12);
 const plan={style:'dj',beat,rate,beatOrigin,clearAt:.06,uncertainty:0,
  repeats:p.intro_voice_phrases??1,buildBeats:4*(p.intro_voice_build_bars??2),
  endBeats:4*(p.intro_voice_end_bars??4),slice:p.intro_voice_slice_s??.55,
  fragment:p.intro_reveal_fragment??.58,fastest:p.intro_voice_build_rate??.25,
  steps:[...(p.intro_voice_steps??VOICE_PATTERN_DEFAULTS.intro_voice_steps)],speechSeconds:seconds/rate};
 arrangeVoice(plan,plan.clearAt+seconds*plan.repeats/rate);return plan;
}
