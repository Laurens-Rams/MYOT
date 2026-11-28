// Restore the existing native low layers during search, without changing
// the user's saved kit or the quiet/panning balances.
export function mapsDrumDepth(params,options,phase){
 if(options.connectedActions&&options.musicalDrop&&['drop','search'].includes(phase))return {...params,close_low_kick:Math.max(params.close_low_kick??.55,options.searchBody),close_low_bass:0};
 if(options.connectedActions&&['drop','search'].includes(phase))return {...params,close_low_kick:Math.max(params.close_low_kick??.55,options.searchBody),close_low_bass:(params.close_low_bass??.7)*(options.searchBass??.25)};
 if(['drop','search'].includes(phase))return {...params,close_low_kick:Math.max(params.close_low_kick??.55,options.searchBody),close_low_bass:Math.max(params.close_low_bass??.7,options.searchBody)};
 return {...params,close_low_bass:(params.close_low_bass??.7)*(['build','search'].includes(phase)?0:options.originalBass)};
}
