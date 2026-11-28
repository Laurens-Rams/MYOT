const dmKinds=new Set(['typing','send','receive']);
export const isInstagramMessage=action=>action?.service==='instagram'&&dmKinds.has(action.kind);
export const isMessagePoint=point=>point.service==='instagram'&&point.emphasis?.basis==='packet'&&isInstagramMessage(point.emphasis.action);
// Painting order is independent of byte strength. Never promote context-only
// feed/call estimates, another app, or unsupported packet references.
export const curvePaintOrder=(a,b)=>Number(isMessagePoint(a))-Number(isMessagePoint(b))||b.layer-a.layer;
export const cuePlacementOrder=(a,b)=>Number(isMessagePoint(b))-Number(isMessagePoint(a))||a.layer-b.layer;
export function messageFocusOpacity(point,points,time){
  if(point.service!=='instagram'||isMessagePoint(point))return 1;
  let focus=0;
  for(const message of points){
    if(!isMessagePoint(message))continue;
    const age=time-message.emphasis.action.time;
    if(age<0||age>=1000||Math.abs(point.exchange.entry[0]-message.exchange.entry[0])>1800)continue;
    // A soft one-second breath around the supported message, not a change to
    // the packet scale or an assertion that all other Instagram data is feed.
    const envelope=Math.min(1,age/120)*(.5+.5*Math.cos(Math.PI*Math.max(0,age-120)/880));
    focus=Math.max(focus,envelope);
  }
  return 1-.62*focus;
}
