// Keep the new grain treatment independent from all retained previous looks.
export const NUMBER_LOOK_KEY = 'airfield.number-look.v1';
export const DEFAULT_NUMBER_LOOK = Object.freeze({font:'geometric',weight:1.35,inside:1.25,contour:1.5,border:1.25,motion:1});
export function normalizeNumberLook(value = {}) {
  const result = {...DEFAULT_NUMBER_LOOK};
  if (!value || typeof value !== 'object') return result;
  if (['geometric','arcade','digital'].includes(value.font)) result.font = value.font;
  for (const [key,min,max] of [['weight',.8,1.8],['inside',0,2],['contour',0,2],['border',0,2],['motion',0,2]])
    if (typeof value[key] === 'number' && Number.isFinite(value[key])) result[key] = Math.max(min,Math.min(max,value[key]));
  return result;
}
export function loadNumberLook() {
  try { return normalizeNumberLook(JSON.parse(localStorage.getItem(NUMBER_LOOK_KEY))); }
  catch { return normalizeNumberLook(); }
}
