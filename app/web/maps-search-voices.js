import {movingSearchVoices} from './maps-search-motion.js';
// Deliberate four-bar phrases. Traffic opens extra parts; it never rolls dice
// on every tick or manufactures a claim about the phone's screen.
export const SEARCH_STYLES={0:'Earlier · low entrance',1:'Broken pressure',2:'Metal weave',3:'Bass & space',4:'Fractured drive'};
const KICKS={
 1:[[0,6,10],[0,7,10],[0,6,11],[0,3,10,14]],
 2:[[0,7,12],[0,6,10],[0,5,12],[0,7,10,15]],
 3:[[0,10],[0,7],[0,11],[0,6,14]],
 4:[[0,6,8,14],[0,7,10],[0,6,11,14],[0,3,8,15]]
};
export function searchVoices({style=1,pos,bar,pressure,landing=false,movement=null}){
 if(movement!==null)return movingSearchVoices({style,pos,bar,pressure:movement,landing});
 const s=KICKS[style]?style:1,b=((bar%4)+4)%4,hot=pressure>.68,mid=pressure>.32;
 const hits=[],add=(sample,velocity,length=.15,pitch=0)=>hits.push({sample,velocity,length,pitch});
 const kicks=landing?[0,6,10]:mid?KICKS[s][b]:s===4?[0,8]:[0];
 if(kicks.includes(pos))hits.push({note:36,velocity:pos===0?112:pos===10?96:88,length:.14});
 const back=s===4?[4,12]:[8];
 if(back.includes(pos))add('searchSnare',landing?88:mid?82:63,.24);
 if(landing)return hits;
 // Bass has its own space and attack. No bass note on every packet.
 if(pos===(s===3?3:2)||mid&&pos===(b%2?11:13))add((b+Math.floor(bar/4))%3===1?'growl':'warm',s===3?94:82,mid?.72:1.25);
 if((mid?[2,6,10,14]:[6,14]).includes(pos))add('searchHat',mid?46:30,.085);
 if(hot&&[3,11].includes(pos)&&s!==3)add('searchHat',29,.055);
 const pattern=s===1?[[5,14],[3,12],[7,15],[2,11]][b]:s===2?[[3,9,14],[2,7,13],[5,11,15],[3,8,14]][b]:s===3?[[12],[5],[14],[7,13]][b]:[[3,11],[5,14],[2,13],[7,14]][b];
 if(mid&&pattern.includes(pos))add(s===2?'searchMetal':s===3?'searchRim':'searchTom',s===2?56:64,.18,[0,-3,2,-2][b]);
 if(hot&&pos===[15,6,14,11][b])add('searchOpen',48,.3);
 // One brief fill/answer near a bar boundary, never a continuous roll.
 if(hot&&b%2===1&&[13,15].includes(pos))add(s===4?'searchSnare':s===2?'searchRim':'searchMetal',pos===13?40:57,.09, b===3?-2:0);
 if(hot&&s===4&&pos===15)add('swan'+(b%4),42,.11);
 return hits;
}
