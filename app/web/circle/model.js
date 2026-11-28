export function lowerBound(events,t){let a=0,b=events.length;while(a<b){const m=(a+b)>>1;if(events[m][0]<t)a=m+1;else b=m}return a}
export function windowEvents(events,time,period){return events.slice(lowerBound(events,Math.floor(time/period)*period),lowerBound(events,time+0.00001))}
export function angle(t,period){return(t%period)/period*Math.PI*2-Math.PI/2}
export function strength(e,metric){if(metric==='count')return .45;const v=e[Number(metric)];return v===null?0:Math.min(1,Math.max(0,v)/1500)}
export function formatTime(ms,precise=false){const s=Math.max(0,ms)/1000;return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}${precise?'.'+String(Math.floor(ms%1000)).padStart(3,'0'):''}`}
