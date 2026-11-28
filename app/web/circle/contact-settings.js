// Presentation only; independent of recognition and sound.
export const contactDefaults=Object.freeze({contactLimit:24,contactTechnicalLimit:3,showConnectionDetails:true,showHttpDisclosures:true,httpDetailLimit:5,contactHttp:'#ffc078',contactFontSize:9,contactGap:5,contactOpacity:.9,contactGrey:'#b6becb',contactRed:'#ff6577',contactAnalytics:'#e6b86b',contactLocal:'#bca4ed'});
export const contactRanges=[['contactLimit',0,250,1,'Domain label limit'],['httpDetailLimit',0,12,1,'HTTP details per contact'],['contactTechnicalLimit',0,50,1,'Connection detail limit'],['contactFontSize',4,24,.5,'Domain text size'],['contactGap',0,30,1,'Space between domain labels'],['contactOpacity',.1,1,.05,'Domain brightness']];
export const contactColours=[['contactGrey','Ordinary / related domains'],['contactRed','Likely background domains'],['contactAnalytics','Listed analytics domains'],['contactHttp','Unencrypted HTTP'],['contactLocal','Local device values']];
export const contactControls=[{id:'showHttpDisclosures',title:'Unencrypted HTTP highlights',type:'checkbox',detail:'Observed request targets and header values, including URL parameters, cookies and authorization when present.'},{id:'showConnectionDetails',title:'Readable connection protocols',type:'checkbox',detail:'Observed TLS and HTTP protocol names. Raw fingerprints and numeric option lists are hidden.'},...contactRanges.map(([id,min,max,step,title])=>({id,min,max,step,title,type:'range'})),...contactColours.map(([id,title])=>({id,title,type:'color'}))];
export function contactSettings(value={}){
 const out={...contactDefaults};
 for(const [id,min,max]of contactRanges)if(Number.isFinite(value[id]))out[id]=Math.max(min,Math.min(max,value[id]));
 out.contactLimit=Math.round(out.contactLimit);
 out.contactTechnicalLimit=Math.round(out.contactTechnicalLimit);
 out.httpDetailLimit=Math.round(out.httpDetailLimit);
 if(typeof value.showHttpDisclosures==='boolean')out.showHttpDisclosures=value.showHttpDisclosures;
 if(typeof value.showConnectionDetails==='boolean')out.showConnectionDetails=value.showConnectionDetails;
 for(const [id]of contactColours)if(/^#[\da-f]{6}$/i.test(value[id]))out[id]=value[id];
 return out;
}

// Original outer-edge placement, shared with the legacy domain renderer.
export const domainLabelRadius=(range,reach=1)=>Math.min(433,(range?.outer??340+40*reach)+37);
