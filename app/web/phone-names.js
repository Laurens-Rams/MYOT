// Format only a phone's own announced hostname for the exhibition. Raw network
// evidence, operator-entered aliases and Spotify receiver names keep their text.
const products = new Map(['iPhone','iPad','iPod','MacBook','OnePlus','AirPods'].map(word => [word.toLowerCase(),word]));
const productPattern = new RegExp([...products.keys()].join('|'),'gi');
const shortWords = new Set(['de','del','der','van','von','of']);
const maxLength = 24;

function looksGenerated(part) {
  if (/^[a-f\d]{12,}$/i.test(part)) return true;
  if (/^[a-f\d]{4,}$/i.test(part) && /\d/.test(part) && /[a-f]/i.test(part) && !/^[a-f]+\d+$/i.test(part)) return true;
  return part.length >= 7 && /\d.*\d/.test(part) && /[a-z]/i.test(part) && !/[a-z]{3}/i.test(part);
}

export function formatPhoneHostname(hostname) {
  const label = String(hostname || '').replace(/\.local\.?$/i,'');
  if (/^(?:[a-f\d]{2}[-:]){5}[a-f\d]{2}$/i.test(label)) return '';
  const words = label
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi,'').split(/[-_\s]+/)
    .filter(part => !looksGenerated(part))
    .join(' ')
    .replace(productPattern, match => ' '+match.toLowerCase()+' ')
    .replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2')
    .replace(/([a-z])([A-Z])/g,'$1 $2')
    .match(/[A-Za-z]+/g) || [];
  const parts = words.map((word,i) => {
    const lower = word.toLowerCase();
    return products.get(lower) || (i && shortWords.has(lower) ? lower : lower[0].toUpperCase()+lower.slice(1));
  });
  const full = parts.join(' ');
  if (/^(?:unknown|unnamed|localhost|none|null|device|phone|unknown device)$/i.test(full)) return '';
  if (full.length <= maxLength) return full;
  while (parts.length > 1 && parts.join(' ').length > maxLength-1) parts.pop();
  return parts.join(' ').slice(0,maxLength-1)+'…';
}

export function withDisplayPhoneNames(state) {
  const rows = state.wifi?.phones;
  if (!rows?.some(p => p.name_inferred && p.reported_hostname === undefined)) return state;
  const labels = new Map();
  const phones = rows.map(phone => {
    if (!phone.name_inferred) return phone;
    const raw = phone.reported_hostname ?? phone.name;
    const formatted = formatPhoneHostname(raw);
    const fallback = phone.numbered_name || (Number.isInteger(phone.track) ? 'Phone '+(phone.track+1) : 'Phone');
    const row = {...phone, reported_hostname:raw, name:formatted || fallback, name_inferred:!!formatted};
    labels.set(row.id,row);
    return row;
  });
  const devices = state.devices?.map(device => {
    const row = labels.get(device.id);
    if (!row) return device;
    return device.wifi ? {...device,name:row.name,wifi:{...device.wifi,name:row.name,
      reported_hostname:row.reported_hostname,name_inferred:row.name_inferred}} : {...device,name:row.name};
  });
  return {...state,wifi:{...state.wifi,phones},devices};
}
