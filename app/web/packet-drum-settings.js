import {MAPS_DEFAULTS} from './maps-drum-engine.js';
// Independent controls: changing this style never retunes the existing build.
export const PACKET_DRUM_DEFAULTS={...MAPS_DEFAULTS,packet_arrangement:'percussion',packet_foundation:'packets',packet_pulse_hold_s:1.4,packet_pulse_gain:.9,packet_max_level:8,packet_mode:'grid',packet_palette:'percussion',packet_minimum:128,
 packet_reference:16000,packet_up_reference:6000,packet_curve:1,packet_space_ms:75,
 packet_swing:.18,packet_detail:.65,packet_gain:.85,packet_width:.85,
 packet_down_map:['skin','wood','hollow','low'],packet_up_map:['tick','metal','wood','snare']};
export const PACKET_DRUM_MODES={direct:'Direct hits',grid:'Broken grid',fragments:'Burst fragments'};
export const PACKET_GROOVE_PRESET={...PACKET_DRUM_DEFAULTS,packet_arrangement:'groove',packet_palette:'full',packet_minimum:16,packet_reference:12000,packet_up_reference:1600,packet_space_ms:160,packet_swing:.10,packet_gain:.9};
export const packetDrumLabel=p=>p?.packet_mode==='maps'?'Maps phrases · experimental':p?.packet_arrangement==='groove'?({direct:'Direct groove',grid:'Broken groove',fragments:'Burst breaks'}[p.packet_mode||'grid']):PACKET_DRUM_MODES[p?.packet_mode||'grid'];
export const PACKET_DRUM_VOICES={off:'Rest',low:'Low pulse',skin:'Skin knock',wood:'Wood / body',snare:'Dry snare',metal:'Metal',tick:'Upper tick',hollow:'Hollow tom'};
export const PACKET_DRUM_NOTES={low:120,skin:121,wood:122,snare:123,metal:124,tick:125,hollow:126};
export const packetDrumSettings=p=>({...PACKET_DRUM_DEFAULTS,...p});
