// Display only the backend's final seconds; never run a second departure timer.
export function departureName(name,remaining,active=true){
 const label=name||'Phone';
 return active&&Number.isFinite(remaining)&&remaining>0&&remaining<=5
  ?`${label} · leaving in ${Math.ceil(remaining)}s`:label;
}
