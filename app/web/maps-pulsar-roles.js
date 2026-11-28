const clamp=x=>Math.max(0,Math.min(1,x));
export function searchChapter(bar,bars=8,ending=true){
 if(ending&&bar>=bars-1)return 'ending';
 return ['high','wobble','three','repeat'][Math.min(3,Math.floor(bar/Math.max(1,(bars-1)/4)))];
}
// New composed motifs interpreting the user's timestamp descriptions. No
// extracted reference recording, exact transcription or preset match claimed.
export function pulsarRoleHits({pos,bar,bars=8,movement=0,tension=0,options,chapter=null}){
 if(!options.pulsarRoles||options.roleLevel<=0)return [];
 const part=chapter||searchChapter(bar,bars,options.roleEnding),m=clamp(movement),t=clamp(tension),hits=[];
 const add=(sample,role,note,velocity,length,extra={})=>{
  const level=options['role'+({high:'High',wobble:'Wobble',three:'Three',glass:'Glass',repeat:'Repeat',ending:'Repeat'}[role])];
  if(!(level>0))return;hits.push({sample,roleVoice:true,role:'pulsar-'+role,noteTarget:note,velocity,amount:options.roleLevel*level,length,section:'search',responsive:part!=='ending',movement:m,tension:t,...extra});
 };
 // One pitched foreground at a time. Traffic opens repeats between anchors.
 if(part==='high'){
  const cells=m>.45?[0,3,6,10,12,15]:[0,6,12],notes=[74,81,77,74,79,77];
  if(cells.includes(pos))add('roleHigh','high',notes[[0,3,6,10,12,15].indexOf(pos)],pos===0?85:68,.32,{pan:bar%2?.2:-.2});
 }
 if(part==='wobble'){
  if([0,8].includes(pos)&&m>.18)add('roleWobble','wobble',pos===0?41:43,74,.9,{wobble:1+Math.round(3*t)});
  if((m>.45?[3,6,11,14]:[6,14]).includes(pos))add('rolePerc','wobble',[62,65,60,67][Math.floor(pos/4)],63,.28,{wobble:2,pan:pos%3?.25:-.25});
 }
 if(part==='three'){
  if([0,5,10].includes(pos))add('roleThree','three',[74,77,81][[0,5,10].indexOf(pos)],78,.65,{pan:pos===5?.18:-.12});
  if(m>.75&&pos===14)add('roleThree','three',77,52,.32);
 }
 if(part==='repeat'||part==='ending'){
  const cells=part==='ending'?[0,4,8,12]:m>.45?[0,2,6,8,10,14]:[0,6,8,14];
  if(cells.includes(pos))add('roleHigh',part==='ending'?'ending':'repeat',[74,79,77,79][Math.floor(pos/4)],part==='ending'?Math.round(76*(1-pos/24)):74,.42,{pan:.1});
 }
 if(part==='glass'||(part!=='ending'&&m>.48&&bar%2===1)){
  if(pos%2===0&&!(bar%4===3&&pos===14))add('roleGlass','glass',pos%8===6?98:96,48+(pos%4===0?8:0),.13,{pan:pos%4===0?-.25:.25});
 }
 return hits;
}
