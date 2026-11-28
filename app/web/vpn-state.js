// Positive tunnel evidence only. Silence, HTTPS, IP ownership and a VPN website
// never establish that a phone has a tunnel running.
export function vpnObservation(data){
 const evidence=data?.router_evidence,vpn=evidence?.vpn,now=data?.now_ms;
 return evidence?.state==='available'&&vpn?.schema==='vpn-evidence-v1'&&vpn.state==='detected'&&
  ['WireGuard','IPsec'].includes(vpn.protocol)&&Number.isFinite(now)&&Number.isFinite(vpn.last_seen_ms)&&
  now>=vpn.last_seen_ms&&now-vpn.last_seen_ms<=3000?vpn:null;
}
export function vpnTracks(state){
 return new Set((state?.graph?.tracks||[]).filter(row=>{
  const d=state.devices?.find(d=>d.track===row.track-1&&d.admitted);
  const p=state.wifi?.phones?.find(p=>p.id===d?.id);
  return state.graph?.graph?.studio?.assignments?.[row.track-1]==='piano'&&p?.associated&&vpnObservation(p.phone_activity);
 }).map(r=>r.track));
}
// Ordinary Piano styles stop on VPN tracks; the separate burst player owns them.
export function withoutVpnPiano(state){
 const tracks=vpnTracks(state);
 if(!tracks.size)return state;
 return {...state,graph:{...state.graph,tracks:state.graph.tracks.map(r=>tracks.has(r.track)?{...r,piano_active:false,blues_active:false}:r),
  graph:{...state.graph.graph,studio:{...state.graph.graph.studio,
   assignments:state.graph.graph.studio.assignments.map((a,i)=>tracks.has(i+1)?'none':a)}}}};
}
