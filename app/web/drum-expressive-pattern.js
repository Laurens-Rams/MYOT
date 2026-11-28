// Authored eight-bar foundation, used only by Expressive bursts.
// Anchor: the kick / hat / snare answer heard at 12.48–13.20 in candidate.wav.
const pads = {kick:36, snare:37, hat:38, openhat:39, rim:43};
const kicks = [
  [[0,116],[1.5,88],[2.5,108],[3.75,74]],
  [[0,116],[1.5,86],[2,103],[3.5,92]],
  [[0,116],[1.5,86],[2,112],[2.5,106],[3.25,84]],
  [[0,116],[1.5,88],[2.5,106]],
];
const hats = [
  [[0,43],[.5,94],[.75,55],[1,40],[1.5,78],[1.75,46],[2,48],[2.5,101],[2.75,60],[3,38],[3.5,87]],
  [[0,44],[.25,50],[.5,91],[1,39],[1.5,81],[1.75,57],[2,46],[2.5,97],[3,40],[3.5,91],[3.75,52]],
  [[0,46],[.5,94],[.75,52],[1,41],[1.5,78],[2,51],[2.5,103],[2.75,66],[3,39],[3.5,86]],
  [[0,45],[.5,92],[1,40],[1.5,80],[1.75,55],[2,48],[2.5,99],[2.75,64],[3.25,55],[3.5,87],[3.75,65]],
];

export function fullGrooveBar(bar, bpm=125) {
  const phase=((bar%4)+4)%4, phrase=((bar%8)+8)%8, beatSeconds=60/bpm;
  const events=[];
  const add=(voice,beat,velocity)=>{
    // A fixed 10 ms delay on intervening sixteenths, not random timing.
    // Kick/backbeat stay on their anchor grid; hat answers lean slightly late.
    const lean=(voice==='hat'||voice==='openhat') && Math.round(beat*4)%2 ? .010 : 0;
    events.push({type:'note',note:pads[voice],kitVoice:voice,velocity,
      at:(bar*4+beat)*beatSeconds+lean,
      length:voice==='hat'?.065:voice==='openhat'?.16:voice==='kick'?(beat===3.75?.10:.14):.10,
      bar,beat});
  };
  for (const [beat,v] of kicks[phase]) add('kick',beat,v);
  add('snare',1,98);add('snare',3,110);
  // Ghost notes lead into the backbeat; they are not another foreground fill.
  if(phase===1)add('snare',2.75,49);
  if(phase===2)add('snare',.75,45);
  for (const [beat,v] of hats[phase]) {
    const open=phase===1&&beat===3.5 || phase===3&&beat===.5;
    add(open?'openhat':'hat',beat,open?v-8:v);
  }
  if(phase===3) {
    // Answer the anchor with a short ending, then repeat the identifiable motif.
    add('rim',3.75,76);
    if(phrase===7) {
      // Once every eight bars: leave a quarter-beat opening before the return.
      const i=events.findIndex(e=>e.kitVoice==='hat'&&e.beat===3.75);
      events.splice(i,1);
      add('kick',3.5,88);
    }
  }
  // One composed metal reply per eight bars, for this audition only. This is
  // not a claim of packet timing or the final burst-to-bell mapping.
  if(phrase===5)events.push({type:'bell',note:67,kitVoice:'bell',velocity:52,
    at:(bar*4+2.75)*beatSeconds+.010,length:.18,bar,beat:2.75});
  return events.sort((a,b)=>a.at-b.at||a.note-b.note);
}
