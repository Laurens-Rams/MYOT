// Phone position: funk at the left, techno in the centre, jazz at the right.
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
export const DRUM_STYLES=[['funk','Funk'],['techno','Dark techno'],['jazz','Soft jazz']];
export const stylePosition=(style,balance=.5)=>({funk:0,techno:.5,jazz:1})[style]??clamp(balance);
export const styleFamily=x=>x<.25?'funk':x<.75?'techno':'jazz';
export const styleName=x=>({funk:'Funk',techno:'Techno',jazz:'Jazz'})[styleFamily(x)];
// Retain each chosen style's earlier filter colour and swing at its new position.
export const styleTonePosition=x=>x<=.5?.65*(1-clamp(x)*2):(clamp(x)-.5)*2;
export function styleWeights(x){
 // Broad, continuous blends: the in-between positions are playable sounds.
 const funk=1-smooth(x*2),jazz=smooth((x-.5)*2);
 return {funk,techno:Math.max(0,1-funk-jazz),jazz};
}
