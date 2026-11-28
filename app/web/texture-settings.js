export const TEXTURE_INSTRUMENTS={narrator:'Singing narrator',piano:'Piano',synth:'Synth field',orbits:'Currents + Orbits',direct:'Radio acid',string:'String',stringbass:'String + Talking bass',bass:'Talking bass',bows:'Bowed strings',reeds:'Breath + reeds',neutral:'Neutral',guitar:'Scroll guitar',drums:'Groove drums · added layers'};
export const TEXTURES={
 off:['Off','Original sound; stereo space can still be used.'],
 wide_bloom:['Widening bloom','A soft stereo double opens the sound into a short room. Pitch and the playing pattern stay intact.'],
 rhythm_echo:['Rhythmic echo','Filtered repeats follow the shared tempo. Ducking keeps new attacks clear between the echoes.'],
 room_swell:['Room swell','The sound opens into a larger, diffuse room with a clear onset and a smooth tail.'],
 tunnel:['Tunnel','A captured sound becomes a cycling drone, with breathing length and resonant sweeps.'],
 strum:['Strum','Recent attacks repeat and cascade into a tremolo-like stream.'],
 haze:['Haze','Overlapping sound grains form a wide, sustained cloud.'],
 mosaic:['Mosaic','Layered fragments at octave-related speeds.'],
 seq:['Sequence','Recent fragments shuffled into a rhythmic sequence.'],
 glide:['Glide','Overlapping loops continuously slide in pitch.'],
 blocks:['Blocks','Incoming attacks trigger clusters of rearranged fragments.'],
 interrupt:['Interrupt','Short bursts replace parts of the original sound.'],
 arp:['Arpeggio','Recent attacks return in ordered, changing-speed chains.'],
 pattern:['Pattern','Tempo-related taps in four different rhythms.'],
 warp:['Warp','Echo fragments with sweeping filters and changing playback speed.'],
};
export const TEXTURE_DEFAULTS={enabled:false,mode:'haze',variation:0,mix:.5,activity:.5,repeats:.5,division:.5,shape:.5,reverse:false,hold:false,filter:1,resonance:.2,modulation:.15,modRate:.3,space:.5,size:.5,reverb:3,width:1,level:1,control:'manual',rise:8};
export const TEXTURE_VARIANTS={
 wide_bloom:['Soft double','Wide double','Slow ensemble','Tight spread'],
 rhythm_echo:['Dotted repeats','Straight repeats','Long dotted repeats','Fast repeats'],
 room_swell:['Bright room','Dark room','Large hall','Diffuse wash'],
 tunnel:['Breathing loop','Sub-octave sweep','Resonant tunnel','Attack-led breathing'],
 strum:['Latest attack','Overlapping shimmer','Cascading attacks','Octave cascade'],
 haze:['Short diffuse grains','Dense drifting cloud','Upper octave cloud','Lower octave cloud'],
 mosaic:['Original + octave up','Original + octave down','Octave up','Four registers'],
 seq:['Shuffled filter','Alternating low octave','Overlapping filter','Crushed fragments'],
 glide:['Low to original','High to low','Original to high','Both directions'],
 blocks:['Attack clusters','Pitch clusters','Soft filtered clusters','Crushed pitch clusters'],
 interrupt:['Rhythmic interruptions','Pitch interruptions','Filtered interruptions','Crushed interruptions'],
 arp:['Ordered attacks','Octave chain','Filter steps','Crushed chain'],
 pattern:['Even taps','Swinging taps','Staggered taps','Rushing taps'],
 warp:['Envelope low-pass','Envelope band-pass','Pitch echoes','Octave overlap'],
};
export function textureSettings(value={}){
 const p={...TEXTURE_DEFAULTS};for(const k of Object.keys(p)){
  if(['enabled','reverse','hold'].includes(k))p[k]=value[k]===true;
  else if(k==='mode')p[k]=Object.hasOwn(TEXTURES,value[k])?value[k]:p[k];
  else if(k==='control')p[k]=value[k]==='maps'?'maps':'manual';
  else if(k==='rise')p[k]=Math.max(1,Math.min(20,Number.isFinite(value[k])?value[k]:8));
  else if(k==='variation'||k==='reverb')p[k]=Math.round(Math.max(0,Math.min(3,Number.isFinite(value[k])?value[k]:p[k])));
  else if(k==='division')p[k]=[.125,.25,.5,1,2,4].includes(value[k])?value[k]:p[k];
  else p[k]=Math.max(0,Math.min(k==='level'?2:k==='width'?1.5:1,Number.isFinite(value[k])?value[k]:p[k]));
 }return p;
}
export const textureLibrary=input=>Object.fromEntries(Object.keys(TEXTURE_INSTRUMENTS).map(id=>[id,textureSettings({...id==='drums'?{control:'maps',mode:'tunnel'}:{},...input?.[id],hold:false})]));
export const TEXTURE_STARTS={
 wide_bloom:{mode:'wide_bloom',variation:1,mix:.4,activity:.4,space:.22,size:.3,reverb:0,width:1.3,filter:.82,modRate:.25},
 rhythm_echo:{mode:'rhythm_echo',variation:0,mix:.38,activity:.6,repeats:.6,division:1,space:.08,size:.3,reverb:1,filter:.75,width:1.2},
 room_swell:{mode:'room_swell',variation:1,mix:.45,activity:.42,space:.35,size:.4,reverb:1,filter:.72,width:1.25},
 tunnel:{mode:'tunnel',variation:2,mix:.65,activity:.6,repeats:.7,space:.55,size:.65,reverb:3},
 strum:{mode:'strum',variation:2,mix:.55,activity:.6,repeats:.55,space:.35,size:.45,reverb:2},
 haze:{mode:'haze',variation:1,mix:.65,activity:.65,repeats:.65,space:.7,size:.7,reverb:3},
 space:{mode:'off',mix:0,space:.85,size:.85,reverb:3},
};
