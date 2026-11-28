// Viewer-only duration preference and bounded history for its longest turn.
export const CIRCLE_PERIODS=Object.freeze([5000,10000,20000,30000,45000,60000,90000,120000]);
export const CIRCLE_MAX_PERIOD_MS=CIRCLE_PERIODS.at(-1);
export const CIRCLE_HISTORY_MS=CIRCLE_MAX_PERIOD_MS+2000; // Longest turn plus display/polling margin.
// Allow a full turn of activity at 20 readings/s without unbounded history.
export const CIRCLE_TRACE_LIMIT=Math.ceil(CIRCLE_HISTORY_MS/50)+1;
const key='circle-revolution-ms.v1';
export function normalizePeriod(value){
  const period=Number(value);
  return CIRCLE_PERIODS.includes(period)?period:20000;
}
export function loadPeriod(){
  try{return normalizePeriod(localStorage.getItem(key));}catch{return 20000;}
}
export function savePeriod(value){
  const period=normalizePeriod(value);
  try{localStorage.setItem(key,String(period));}catch{}
  return period;
}
