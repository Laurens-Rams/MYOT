"""Additional guitar performance controls; old presets remain in direct mode."""
STYLE = {'performance_mode','rhythm_enabled','lead_enabled','answer_enabled','rhythm_after','lead_after','answer_after','full_after','phrase_density','phrase_variation','phrase_swing','lead_range','transform_path','transform_build_s','transform_chaos_s','transform_memory_s','transform_far_note','transform_near_note'}
def fields(number):
    enum=lambda default,options:{'type':'enum','default':default,'options':options}
    seconds=lambda default,lo,hi:{**number(default,lo,hi),'unit':' s'}
    result={
        'performance_mode':enum('off',['off','solo','heavy','layered','transform']),
        'transform_far_note':{**number(36,24,60),'type':'integer'},'transform_near_note':{**number(60,36,72),'type':'integer'},
        'transform_path':enum('distance',['distance','ambient_techno','ambient_heavy','heavy_techno']),
        'transform_build_s':seconds(16,2,40),'transform_chaos_s':seconds(28,4,90),'transform_memory_s':seconds(8,0,60),
        'transform_chaos':number(.8,0,1),'transform_heavy':number(1,0,2),
        'performance_engine':enum('browser',['browser','tension']),
        **{k:{'type':'boolean','default':True} for k in ('rhythm_enabled','lead_enabled','answer_enabled')},
        'rhythm_after':seconds(2,0,20),'lead_after':seconds(4,0,30),'answer_after':seconds(7,0,40),'full_after':seconds(10,.5,40),
        'phrase_density':number(.55,0,1),'phrase_variation':number(.55,0,1),'phrase_swing':number(.08,0,.5),
        'lead_range':{**number(12,0,36),'type':'integer','unit':' st'},
        'pick_level':number(.75,0,2),'rhythm_level':number(.65,0,2),'lead_level':number(.8,0,2),'answer_level':number(.5,0,2),
        'rhythm_drive':number(.65,0,2),'lead_drive':number(.7,0,2),'lead_sustain':seconds(1.8,.1,8),
        'lead_bend':{**number(2,0,12),'unit':' st'},'lead_vibrato':{**number(.25,0,2),'unit':' st'},'lead_legato':number(.65,0,1),
        'rhythm_mute':number(.65,0,1),'performance_tone':number(.6,0,1),'performance_width':number(.65,0,1),'performance_space':number(.22,0,1),
    }
    return result
