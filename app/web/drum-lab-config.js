// The panel and engine share one vocabulary. New methods start disabled.
import {DRUM_STYLES} from './drum-style.js';
const range=(key,label,def,min=0,max=1,step=.01,unit='%')=>({key,label,def,min,max,step,unit,type:'range'});
const choice=(key,label,def,options)=>({key,label,def,options,type:'select'});
export const METHODS=[
 {id:'sampling',name:'AI alternatives',badge:'AI + selection',hint:'Choose fresh combinations from GrooveTransformer suggestions, within the style and level.',fields:[range('sampling_amount','Fresh suggestions',.45),range('sampling_temperature','Explore less likely hits',1,.3,2,.05,'×')]},
 {id:'evolution',name:'Evolving loops',badge:'Memory + probability',hint:'Remember a percussion phrase, repeat it, then change a few details.',fields:[range('evolution_amount','How much changes',.35),choice('evolution_every','Change every',4,[[2,'2 bars'],[4,'4 bars'],[8,'8 bars']]),choice('evolution_length','Loop memory',2,[[1,'1 bar'],[2,'2 bars'],[4,'4 bars']])]},
 {id:'phrases',name:'Phrase choices',badge:'Weighted transitions',hint:'Choose between groove, answer and rolling fills. The pulse continues; no breakdowns.',fields:[range('phrases_amount','Adventure',.4),choice('phrases_every','Choose every',4,[[2,'2 bars'],[4,'4 bars'],[8,'8 bars']])]},
 {id:'euclidean',name:'Rotating rhythms',badge:'Euclidean cycles',hint:'Distribute percussion accents across a cycle and rotate them against the main beat.',fields:[range('euclidean_pulses','Accents',5,1,11,1,''),choice('euclidean_steps','Cycle length',16,[[12,'12 steps'],[16,'16 steps']]),range('euclidean_rotation','Rotation per loop',1,0,7,1,''),range('euclidean_amount','Accent strength',.45)]},
 {id:'tone',name:'Sound movement',badge:'Rhythm + tone',hint:'Link filters, length and effect tails to the actual hits and chops, or keep the earlier slow drift.',fields:[choice('tone_mode','Sound behaviour','drift',[['drift','Earlier slow drift'],['linked','Rhythm-linked sound']]),range('tone_amount','Linked sound depth',.7),range('tone_filter','Filter movement',.3),range('tone_resonance','Resonance movement',.15),range('tone_length','Drum length movement',.15),range('tone_echo','BattleFX mix movement',.12),range('tone_drive','Warmth / saturation',.15),choice('tone_every','Contour changes every',4,[[2,'2 bars'],[4,'4 bars'],[8,'8 bars']])]},
 {id:'chop',name:'Chops & rolls',badge:'Notes + audio',hint:'Add short rhythmic bursts. Audio chops repeat the live Ableton sound over the original beat.',fields:[choice('chop_mode','Chop method','notes',[['notes','Drum rolls'],['audio','Audio slices'],['both','Both']]),range('chop_amount','How often',.35),choice('chop_grid','Slice size',8,[[4,'1/16 note'],[8,'1/32 note'],[6,'1/16 triplet']]),range('chop_wet','Audio slice level',.25),choice('chop_length','Burst length',.5,[[.25,'¼ beat'],[.5,'½ beat'],[1,'1 beat']])]},
 {id:'bass',name:'Under-bass',badge:'Pitched companion',hint:'A quiet separate bass voice follows the selected key, or recent piano bass notes.',fields:[range('bass_amount','Bass level',.2),choice('bass_pattern','Bass rhythm','kick',[['kick','With selected kicks'],['offbeat','Between kicks'],['answer','Short answers']]),choice('bass_harmony','Pitch follows','key',[['key','Selected musical key'],['piano','Recent piano low note']]),range('bass_length','Note length',.3,.08,.8,.01,'s')]},
];
export const GENERAL=[
 choice('piano_mode','Piano relationship','answer',[['off','Independent groove'],['answer','Answer piano'],['shadow','Follow piano rhythm'],['model','Earlier model-only following']]),
 range('snare_amount','Snare presence',.35),range('cue_amount','Level-up sound volume',.6),
 choice('style','Style','movement',[['movement','Left funk · centre techno · right jazz'],...DRUM_STYLES]),
 choice('distance_sound','Distance blend','legacy',[['two','Far techno ↔ selected close sound'],['legacy','Earlier · techno → funk → message']]),
 choice('close_sound','Close sound','punch',[['punch','A · Reference punch + message'],['dry','B · Short dry message'],['deep','C · Deep message body'],['perkons','Perkons · 12-second preview']]),
 choice('close_kick_pattern','Close kick original accents',false,[[false,'Off · previous level'],[true,'On · alternating accents']]),
 range('close_kick_quiet_db','Quiet original level',-36,-36,12,1,' dB'),
 range('close_kick_accent_db','Accent original level',12,-36,12,1,' dB'),
 range('close_low_kick','Low kick level',.55,0,1,.01,'%'),
 range('close_low_bass','Bass underneath',.70,0,1,.01,'%'),
 range('distance_blend_start','Close sound starts at',0,0,.8,.01,'%'),
 range('distance_blend_curve','Later close fade',1,.5,3,.05,'×'),
 range('distance_release_s','Moving away · blend time',0,0,6,.1,'s'),
 choice('level_mode','Level control','movement',[['movement','Follow movement'],['fixed','Hold a test level']]),range('manual_level','Test level',3,0,6,1,''),
 range('volume','Drum volume',.65),range('shakes_per_level','Shakes to level up',2,1,8,1,''),range('shake_window_s','Movement window',1.5,.5,8,.1,'s'),range('shake_threshold','Light shake threshold',7,7,30,1,''),range('shake_accent','Gesture response',.6),
 choice('backbone','Rhythm foundation','genre',[['genre','Current genre groove'],['steady','Steady pulse'],['broken','Broken syncopation'],['halftime','Half-time pocket']]),
 choice('shake_mode','Level-up rule','strong_or_three',[['strong_or_three','One strong / several light shakes'],['build','Earlier sustained build']]),
 choice('shake_sound','Level-up sound','message',[['message','Message flutter'],['rattle','Message rattle'],['off','Off'],['style','Follow the genre'],['kick','Double kick'],['tom','Low tom → kick'],['snare','Snare → kick']]),
 range('strong_shake_threshold','Strong shake threshold',14,8,45,1,''),range('light_shakes','Light shakes to level up',3,2,6,1,''),
 range('piano_follow','Piano influence',.7),range('model_amount','Model influence',.65),range('model_threshold','Suggestion threshold',.5,.1,.9),range('humanize','Model timing',.55),range('variation','Pattern variation',.65),range('piano_space','Leave room for piano',.75),range('cymbal_level','Cymbal strength',.5),range('fill_amount','Phrase fills',.45),
 range('filter_amount','Style colour',.7),range('length','Drum length',.45),range('distance_amount','Distance influence',1),choice('far_palette','Far sound','warm',[['warm','Warm message'],['air','Air Ticks'],['blend','Blend']]),
 range('method_start','New methods start at level',3,0,6,1,''),range('lab_seed','Variation seed',1741,1,999999,1,''),
];
export const LAB_DEFAULTS=Object.fromEntries([...METHODS.flatMap(m=>[[m.id+'_enabled',false],...m.fields.map(f=>[f.key,f.def])]),...GENERAL.filter(f=>['piano_mode','snare_amount','cue_amount','level_mode','manual_level','method_start','lab_seed','backbone','shake_mode','shake_sound','strong_shake_threshold','light_shakes'].includes(f.key)).map(f=>[f.key,f.def]),['clean_mix',true],['lab_bypass',false],['evolution_hold',false],['tone_static',false]]);
export const methodOn=(p,id)=>!p.lab_bypass&&p[id+'_enabled']===true;
export const allMethodsOff=()=>Object.fromEntries(METHODS.map(m=>[m.id+'_enabled',false]));
export const linkedSoundSetup=()=>({...allMethodsOff(),tone_enabled:true,tone_mode:'linked',tone_static:false,tone_amount:.85,tone_filter:.9,tone_resonance:.6,tone_length:.6,tone_echo:.5,tone_drive:.4,tone_every:4,chop_enabled:true,chop_mode:'audio',chop_amount:.6,chop_grid:4,chop_wet:.4,chop_length:.5,method_start:0,lab_bypass:false,auto_sound:true});
