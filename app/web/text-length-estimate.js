// Frozen primary rule from 2026-11-04-message-length-calibration/outputs/frozen-length-model.json.
// Shared estimate: whole outgoing V2 message_A exchange bytes, never individual
// packets. The display and Piano Send mapping use the same calibrated value.
export const TEXT_LENGTH_MODEL=Object.freeze({
 slope:0.4794631580931557,intercept:-236.06742568471853,
 minBytes:487,maxBytes:909,minCharacters:1,maxCharacters:200,
 sourceSha256:'d36d65a7c42f5e24922f9d04ca3d44219fd00f2bd6b02d74396e932af6037b3e',
});
export function estimateTextCharacters(bytes){
 if(!Number.isSafeInteger(bytes)||bytes<=0)return {characters:null,rawCharacters:null,status:'missing'};
 const m=TEXT_LENGTH_MODEL;
 if(bytes<m.minBytes||bytes>m.maxBytes)return {characters:null,rawCharacters:null,status:'outside_range'};
 const rawCharacters=Math.round(Math.max(0,m.slope*bytes+m.intercept));
 // A nonempty text clue displays at least one. Keep the original prediction for provenance.
 return {characters:Math.max(m.minCharacters,rawCharacters),rawCharacters,status:'estimate'};
}
