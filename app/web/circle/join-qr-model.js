// Read the already verified Wi-Fi artwork; never reconstruct its payload.
export function qrModules({data,width,height}){
 const dark=(x,y)=>x>=0&&y>=0&&x<width&&y<height&&data[(y*width+x)*4+3]>128&&data[(y*width+x)*4]<128;
 if(width!==height)throw Error('Join code must be square.');
 let first=null;
 for(let y=0;y<height&&!first;y++)for(let x=0;x<width;x++)if(dark(x,y)){first={x,y};break;}
 if(!first)throw Error('Join code is empty.');
 let run=0;while(dark(first.x+run,first.y))run++;
 const unit=run/7,total=width/unit,quiet=first.x/unit,n=total-quiet*2;
 if(!Number.isInteger(unit)||unit<1||quiet<4||!Number.isInteger(n)||n<21||(n-21)%4||first.y!==first.x)throw Error('Join code grid is not supported.');
 const cells=[];
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(dark(Math.floor((x+quiet+.5)*unit),Math.floor((y+quiet+.5)*unit))){
  // Finder/separator, timing, format and lower-right alignment region stay fixed.
  const fixed=(x<9&&y<9)||(x>=n-8&&y<9)||(x<9&&y>=n-8)||x===6||y===6||(x>=n-10&&y>=n-10);
  cells.push({x,y,fixed,seed:((x*197+y*927+13)%997)/997});
 }
 return {cells,n,quiet,total};
}
export function qrGrain(cell,seconds,{qrGrainMotion=1,qrGrainSpeed=1,qrModuleSize=.94,...options}={},rows=29){
 if(['wander','wanderHybrid'].includes(options.qrStyle))return qrWanderingGrain(cell,seconds,{qrModuleSize,qrGrainMotion,qrGrainSpeed,...options},rows);
 const motion=cell.fixed?0:Math.max(0,Math.min(2,qrGrainMotion))*.12;
 seconds*=Math.max(0,Math.min(3,qrGrainSpeed))*1.7;
 return {x:cell.x+.5+Math.sin(seconds*.72+cell.seed*29)*motion,y:cell.y+.5+Math.cos(seconds*.57+cell.seed*43)*motion,size:cell.fixed?1:Math.max(.85,Math.min(1,qrModuleSize))};
}
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const noise=n=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v);};
// Texture only: code centres, structural modules and the quiet border remain intact.
// No falling marks are ever added to the empty cells of the QR.
export function qrTexture(cell,seconds,visuals={},rows=29){
 const combined=visuals.qrStyle==='wanderHybrid',mix=combined?clamp(visuals.qrOverlayMix??.35,0,1):1;
 const {qrStyle='hybrid',qrGlitchStrength=.7,qrGlitchRate=1.5,qrGlitchDensity=.55,qrMatrixStrength=.55,qrMatrixSpeed=.6,qrMatrixTrail=5}=visuals;
 if(cell.fixed||qrStyle==='grains')return {light:1,slice:0,shift:0};
 let light=1,slice=0,shift=0;
 if(qrStyle==='matrix'||qrStyle==='hybrid'||combined){
  const strength=clamp(qrMatrixStrength,0,1),trail=clamp(qrMatrixTrail,1,12),cycle=rows+trail;
  const phase=(seconds*5*clamp(qrMatrixSpeed,0,3)*(.65+noise(cell.x)*.5)+noise(cell.x+44)*cycle)%cycle;
  const distance=(phase-cell.y+cycle)%cycle,flow=distance<trail?Math.pow(1-distance/trail,.7):0;
  light=1-strength*.23*(1-flow);
 }
 if((qrStyle==='glitch'||qrStyle==='hybrid'||combined)&&qrGlitchRate>0){
  // Each pixel owns a different clock and a changing burst length.
  const tick=seconds*clamp(qrGlitchRate,0,3)*(.65+noise(cell.seed*83)*.8)+noise(cell.seed*127)*17,step=Math.floor(tick),phase=tick-step;
  if(phase<.18+noise(cell.seed*57+step*3)*.24&&noise(cell.seed*271+step*13)<clamp(qrGlitchDensity,0,1)){
   slice=clamp(qrGlitchStrength,0,1)*.85;
   shift=(noise(cell.seed*39+step*7)<.5?-1:1)*slice;
  }
 }
 return combined?{light:1-(1-light)*mix,slice:slice*mix,shift:shift*mix,mix}:{light,slice,shift};
}
export const joinEase=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};

// Every module reaches a visible numeral grain before handing over to it.
export function qrJoinGrain(from,dest,age,duration,seed=0){
 const t=joinEase(age/duration),bow=Math.sin(Math.PI*t)*(seed-.5)*24;
 return {x:from.x+(dest.x-from.x)*t+bow,y:from.y+(dest.y-from.y)*t-bow*.35,
  size:from.size+(Math.min(from.size,dest.size??2.2)-from.size)*t,
  alpha:age<=duration?1:1-joinEase((age-duration)/.18)};
}

export function qrReturnGrain(from,dest,age,duration,seed=0){
 const t=joinEase(age/duration),bow=Math.sin(Math.PI*t)*(seed-.5)*30;
 return {x:from.x+(dest.x-from.x)*t+bow,y:from.y+(dest.y-from.y)*t-bow*.4,
  size:from.size+(dest.size-from.size)*t,alpha:1};
}

// Independent moving paths. Most dots stay near their cells while a changing
// minority makes wider excursions; no global phase, stop or exact-grid hold.
export function qrWanderingGrain(cell,seconds,v={},rows=29){
 const home={x:cell.x+.5,y:cell.y+.5,size:1};
 if(cell.fixed)return home;
 const seed=cell.seed*997,speed=clamp(v.qrGrainSpeed??1,0,3),time=seconds*speed;
 const period=clamp(v.qrWanderTime??3,1,8)*(.8+noise(seed+19)*.4);
 const phase=time/period+noise(seed+81),q=phase-Math.floor(phase)-.5;
 const activity=clamp(v.qrWanderActivity??.012,.005,.2);
 const moving=noise(cell.seed*771)<clamp(v.qrWanderAmount??.75,0,1)*activity*5;
 const reach=clamp(v.qrWanderReach??3,0,8);
 const excursion=moving?Math.exp(-Math.pow(q/.12,4))*reach:0;
 const drift=.1*clamp(v.qrGrainMotion??1,0,2);
 const direction=seed*2.39996+Math.sin(time*.37+seed)*1.1;
 const dx=Math.sin(time*.83+seed)*drift+Math.cos(direction)*excursion;
 const dy=Math.cos(time*.67+seed*1.7)*drift+Math.sin(direction)*excursion;
 return {x:clamp(home.x+dx,.5,rows-.5),y:clamp(home.y+dy,.5,rows-.5),size:clamp(v.qrModuleSize??.94,.85,1)};
}

// Compact packet-like strokes, always inside the original module footprint.
// Unequal split locations keep a filled centre even for the two-dash version.
export function qrDashRects(cell,seconds,{qrDashGap=.065,qrDashGlitch=.3}={}){
 const gap=clamp(qrDashGap,0,.14),cuts=cell.seed<.5?[.38]:[.30,.68];
 const tick=seconds*(.8+noise(cell.seed*73))+.0+cell.seed*19,step=Math.floor(tick),active=tick-step<.16;
 const shift=active?(noise(cell.seed*41+step*13)*2-1)*clamp(qrDashGlitch,0,1)*.10:0;
 const ends=[0,...cuts.flatMap(c=>[c-gap/2,c+gap/2]),1],rects=[];
 for(let i=0;i<ends.length;i+=2){const dx=i===2?shift:-shift*.45;rects.push({x:Math.max(0,dx),y:ends[i],width:1-Math.abs(dx),height:ends[i+1]-ends[i]});}
 return rects;
}
