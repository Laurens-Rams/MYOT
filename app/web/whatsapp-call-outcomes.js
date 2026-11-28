import {contextualWhatsAppSend} from './whatsapp-handover.js';

const RING_MS=25000, CORROBORATE_MS=10000, MEDIA_GAP_MS=4000;
export const WHATSAPP_PICKUP_RULE='whatsapp-call-pickup-v1';

function exchangeType(event){
  if(!contextualWhatsAppSend(event)||!event.message_flow)return null;
  const [up,a,b]=event.evidence?.sizes??[event.exchange_bytes,...(event.reply_bytes??[])];
  if(up>=223&&up<=424&&a===52&&(b===51||b===52))return 'pickup';
  if(up>=874&&up<=876&&a===60&&(b===47||b===54))return 'end';
  return null;
}

// Each instance follows one phone and decoder epoch. A receiver timestamp on
// a reply is distinct from the first time independent call media corroborates it.
export class WhatsAppCallOutcomes {
  constructor(){this.reset();}
  reset(){
    this.clock=-Infinity;this.floor=-Infinity;this.start=null;this.lastHint=-Infinity;
    this.lastMedia=-Infinity;this.pending=null;this.answered=false;this.video=false;
    this.withheld=new Set();this.events=[];this.protocolEpoch=undefined;
  }
  clearCall(){
    this.start=null;this.lastHint=this.lastMedia=-Infinity;
    this.pending=null;this.answered=false;this.video=false;
  }
  snapshot(){return {withheld:[...this.withheld],events:[...this.events]};}
  update(data,openingWindows=[]){
    const now=data.now_ms,protocol=data.protocol_evidence,clues=data.chat_clues,bin=data.bins?.at(-1);
    const healthy=clues?.usable&&protocol?.usable&&!protocol.error&&['active','held','waiting'].includes(data.state)&&
      data.reader_recovery?.state!=='recovering'&&data.capture_health?.capture_ready!==false&&bin&&
      bin.state!=='unavailable'&&Number.isFinite(bin.t)&&now>=bin.t&&now-bin.t<=1500;
    const source=clues?.events??[];
    const ids=new Set(source.map(e=>e.id));
    for(const id of this.withheld)if(!ids.has(id))this.withheld.delete(id);
    this.events=this.events.filter(e=>now-e.emitted_ms<=90000);
    if(!healthy||now-this.clock>1500||protocol?.epoch!==this.protocolEpoch){
      if(Number.isFinite(this.clock))this.floor=now;
      this.clearCall();
    }
    this.clock=now;this.protocolEpoch=protocol?.epoch;
    if(!healthy)return this.snapshot();
    const expires=this.answered?Math.max(Math.max(this.lastMedia,this.lastHint)+MEDIA_GAP_MS,
      (this.pending?.emitted_ms??-Infinity)+CORROBORATE_MS):this.lastHint+RING_MS;
    if(this.start!==null&&now>expires)this.clearCall();
    const afterOpening=t=>!openingWindows.some(w=>t>=w.from&&t<w.until);
    for(const e of protocol.recent??[]){
      if(e.hint!=='call_related'||typeof e.protocol!=='string'||e.protocol.split('.').at(-1)!=='WhatsAppCall'||
          ![e.up,e.down,e.t].every(Number.isFinite)||e.up<0||e.down<0||e.up+e.down<=0||
          e.t<this.floor||e.t>now||now-e.t>2000||!afterOpening(e.t))continue;
      this.start=Math.min(this.start??e.t,e.t);this.lastHint=Math.max(this.lastHint,e.t);
    }
    for(const e of source){
      if(!Number.isSafeInteger(e.id)||this.withheld.has(e.id)||this.start===null||
          !Number.isFinite(e.start_ms)||!Number.isFinite(e.emitted_ms)||e.start_ms<this.start||
          e.start_ms>e.emitted_ms||e.emitted_ms>now||now-e.emitted_ms>1500||
          !afterOpening(e.start_ms)||!afterOpening(e.emitted_ms))continue;
      const kind=exchangeType(e);
      if(kind==='pickup'){
        this.withheld.add(e.id);
        if(!this.answered&&!this.pending&&e.start_ms-this.lastMedia>MEDIA_GAP_MS)this.pending=e;
      }else if(kind==='end'&&this.answered)this.withheld.add(e.id);
    }
    if(this.pending&&now-this.pending.emitted_ms>CORROBORATE_MS)this.pending=null;
    if(this.start!==null&&bin.t>=this.start&&afterOpening(bin.t)){
      const medium=['video','audio'].find(k=>bin[k]?.valid===true&&Number.isFinite(bin[k].mbps)&&bin[k].mbps>0);
      if(medium){
        this.lastMedia=Math.max(this.lastMedia,bin.t);
        const e=this.pending;
        if(e&&bin.t>=e.start_ms&&(!this.answered||medium==='video'&&!this.video)){
          this.events.push({...e,kind:medium==='video'?'video_call_answered':'call_answered',emitted_ms:now,
            evidence:{...e.evidence,rule:WHATSAPP_PICKUP_RULE,relationship:'Call setup, chat acknowledgement and call media',
              exchange_ms:e.emitted_ms,media_ms:bin.t,media_kind:medium,setup_ms:this.start}});
          this.answered=true;this.video=medium==='video';
          if(this.video)this.pending=null;
        }
      }
    }
    return this.snapshot();
  }
}
