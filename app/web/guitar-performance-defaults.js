export const GUITAR_PERFORMANCE_DEFAULTS={
 transform_far_note:36,transform_near_note:60,transform_path:'distance',transform_build_s:16,transform_chaos_s:28,transform_memory_s:8,transform_chaos:.8,transform_heavy:1,
 performance_mode:'off',performance_engine:'browser',rhythm_enabled:true,lead_enabled:true,answer_enabled:true,
 rhythm_after:2,lead_after:4,answer_after:7,full_after:10,phrase_density:.55,phrase_variation:.55,phrase_swing:.08,lead_range:12,
 pick_level:.75,rhythm_level:.65,lead_level:.8,answer_level:.5,rhythm_drive:.65,lead_drive:.7,lead_sustain:1.8,
 lead_bend:2,lead_vibrato:.25,lead_legato:.65,rhythm_mute:.65,performance_tone:.6,performance_width:.65,performance_space:.22,
};
export const PERFORMANCE_STYLE_KEYS=['performance_mode','rhythm_enabled','lead_enabled','answer_enabled','rhythm_after','lead_after','answer_after','full_after','phrase_density','phrase_variation','phrase_swing','lead_range','transform_path','transform_build_s','transform_chaos_s','transform_memory_s','transform_far_note','transform_near_note'];
export const PERFORMANCE_SOUND_KEYS=Object.keys(GUITAR_PERFORMANCE_DEFAULTS).filter(k=>!PERFORMANCE_STYLE_KEYS.includes(k));
