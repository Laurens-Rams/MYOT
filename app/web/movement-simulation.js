export function simulatedTracks(state,instrument){
 return new Set((state?.simulations||(state?.simulation?[state.simulation]:[])).filter(s=>(Array.isArray(instrument)?instrument.includes(s.instrument):s.instrument===instrument)).map(s=>s.track));
}
