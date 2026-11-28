// In-memory payload totals for each accepted app/instrument interval. A rolling
// packet window is evidence for additions, never a reason to erase old totals.
// Only IDs are retained for deduplication; everything clears with this turn.
export class AppAmountMemory {
  constructor(){this.scope=null;this.rows=new Map();}
  apply(labels,groups,time,period,epoch,{visible=true}={}){
    const scope=JSON.stringify([epoch,period,Math.floor(time/period)]);
    if(scope!==this.scope){this.scope=scope;this.rows.clear();}
    const byService=new Map();
    for(const label of labels){
      if(label.kind!=='app_instrument')continue;
      let row=this.rows.get(label.key);
      if(!row){row={up:0,down:0,seen:new Set(),frozen:false};this.rows.set(label.key,row);}
      if(row.frozen&&label.end==null)row.frozen=false;
      if(!row.frozen){
        if(!byService.has(label.service))byService.set(label.service,[]);
        byService.get(label.service).push({label,row});
      }
    }
    for(const burst of groups?.bursts||[]){
      const intervals=byService.get(burst.service);if(!intervals)continue;
      for(const packet of burst.packets){
        const [at,id,,direction,,,payload]=packet;
        if(at>time||!['up','down'].includes(direction)||!Number.isFinite(payload)||payload<=0)continue;
        const match=intervals.find(({label})=>at>=label.time&&(label.end==null||at<label.end));
        if(!match||match.row.seen.has(id))continue;
        match.row.seen.add(id);match.row[direction]+=payload;
      }
    }
    return labels.map(label=>{
      if(label.kind!=='app_instrument')return label;
      const row=this.rows.get(label.key);
      if(label.end!=null&&label.end<=time)row.frozen=true;
      if(!visible)return {...label,traffic:undefined,amounts:[]};
      const traffic={up:row.up,down:row.down,frozen:row.frozen};
      return {...label,traffic,amounts:[['Received during this app selection',row.down],['Sent during this app selection',row.up]],
        detail:label.detail+' Service-attributed payload observed during this app selection in this revolution, possibly including retransmissions; totals freeze when it ends. Missing packets are not estimated, and these are not file sizes.'};
    });
  }
}
