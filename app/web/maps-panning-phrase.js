// One small percussion vocabulary. Traffic develops its rhythm; upload and
// download are not interpreted as finger directions. All hits share a packet.
export function panningPhrase(progress,strength,amount,gain,index=0){
 const stage=progress>=.66?2:progress>=.4?1:0;
 // Warm, short percussion only. No struck glass, ringing rim or metal voice.
 // Interest comes from accents and spaces, rather than high melodic pitches.
 const cells=[
  [0,'typeTap',.13,.78,-2,-.08],
  [.5,'searchTom',.28,.92,-2,.08],
  [1.5,'typeTap',.12,.50,-2,.10]
 ];
 if(stage>=1&&index%2)cells[2]=[1.5,'searchTom',.24,.65,-5,-.08];
 return {stage,beats:2,hits:cells.map(([beat,sample,length,weight,pitch,pan])=>({beat,
  type:'maps-sample',sample,length,amount:amount*weight,pitch,pan,
  velocity:Math.round((78+28*strength)*gain),brightness:.45+.4*strength,
  movement:.2,maxCutoff:2600,role:'packet-panning-phrase'
 }))};
}
