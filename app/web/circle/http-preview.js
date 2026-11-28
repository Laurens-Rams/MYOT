// Prioritise visible request values without claiming what they identify.
const visible=value=>String(value).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const meaningful=/^(q|query|search|search_query|term|keyword|email|e-mail|mail|name|user|username|account|uid|user_?id|device_?id|lat|latitude|lon|lng|longitude|location|address|token|session_?id|session|auth|key)$/i;
function clientSummary(details,agent=''){
 const platform=details.find(s=>/^(iPhone|iPad|Android|Windows NT|Mac OS X).* · reported$/.test(s));
 let browser='';
 for(const [pattern,name]of [[/\bEdg(?:iOS|A)?\/(\d+)/,'Edge'],[/\b(?:CriOS|Chrome)\/(\d+)/,'Chrome'],[/\b(?:FxiOS|Firefox)\/(\d+)/,'Firefox'],[/\b(?:OPiOS|OPR)\/(\d+)/,'Opera']]){
  const match=agent.match(pattern);if(match){browser=name+' '+match[1];break;}
 }
 if(!browser&&/\bSafari\//.test(agent)){const match=agent.match(/\bVersion\/(\d+(?:\.\d+)?)/);if(match)browser='Safari '+match[1];}
 const parts=[platform?.replace(/ · reported$/,''),browser].filter(Boolean);
 return parts.length?parts.join(' · ')+' · reported':'';
}
export function httpPreviewDetails(event){
 const details=(event.details||[]).filter(v=>typeof v==='string').map(visible);
 const headers=event.headers;
 if(!headers||typeof event.request_target!=='string'){
  const rank=s=>s.startsWith('Authorization ·')||s.startsWith('Proxy-Authorization ·')?0:s.startsWith('Cookie ·')?1:s.startsWith('Referer ·')?2:/^(GET|POST|HEAD|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE) /.test(s)?3:s.includes(' · reported')?4:5;
  return details.sort((a,b)=>rank(a)-rank(b));
 }
 const preferred=[],ordinary=[],target=event.request_target;
 const queryAt=target.indexOf('?');
 if(queryAt>=0){
  // URLSearchParams decodes percent escapes and + for a readable display only.
  // Preserve literal field names: a parameter called q is not proof of a search.
  const params=new URLSearchParams(target.slice(queryAt+1));
  for(const [name,value]of params){
   const row='URL · '+visible(name)+' = '+visible(value);
   (meaningful.test(name)?preferred:ordinary).push(row);
  }
 }
 const rows=[...preferred];
 for(const name of ['Authorization','Proxy-Authorization','Cookie','Referer'])if(headers[name])rows.push(name+' · '+visible(headers[name]));
 rows.push(...ordinary,visible(event.method)+' '+visible(target));
 const client=clientSummary(details,headers['User-Agent']);if(client)rows.push(client);
 if(headers['Accept-Language'])rows.push('Language · '+visible(headers['Accept-Language'].split(',')[0].split(';')[0].trim()));
 for(const name of ['Content-Type','Content-Length'])if(headers[name])rows.push(name+' · '+visible(headers[name]));
 return [...new Set(rows)];
}
