import {el} from '../dom.js';

// Stable buttons retain keyboard focus while the signal updates.
export class WaitingPhones{
 constructor(onJoin){
  this.onJoin=onJoin;this.rows=new Map();
  this.root=el('div',{class:'circle-waiting-phones',hidden:true,'aria-label':'Phones outside the field'},
   el('p',{class:'circle-waiting-heading'},'Outside the field'),
   this.list=el('div'),this.message=el('p',{role:'status','aria-live':'polite'}));
 }
 sync(phones,full,active){
  this.active=active;this.full=full;
  this.root.hidden=!phones.length;
  const keys=new Set(phones.map(p=>`${p.id}/${p.epoch}`));
  for(const [key,row]of this.rows)if(!keys.has(key)){row.root.remove();this.rows.delete(key);}
  for(const phone of phones){
   const key=`${phone.id}/${phone.epoch}`;let row=this.rows.get(key);
   if(!row){
    const name=el('span',{class:'circle-waiting-name'}),detail=el('span',{class:'circle-waiting-detail'});
    const button=el('button',{type:'button',class:'circle-waiting-join'},'Join');
    row={root:el('div',{class:'circle-waiting-row'},el('span',{class:'circle-waiting-dot','aria-hidden':'true'}),el('div',{},name,detail),button),name,detail,button,pending:false};
    button.addEventListener('click',()=>this.join(key));this.list.append(row.root);this.rows.set(key,row);
   }
   row.phone=phone;row.name.textContent=phone.name;row.button.setAttribute('aria-label',`Join ${phone.name} to the field`);
   row.detail.textContent=!active?'Waiting for receiver':full?'Field full · waiting for a place':phone.manualJoin?'Wi-Fi connected · ready to join':Number.isFinite(phone.countdown)?`Stay close · joining in ${Math.max(1,Math.ceil(phone.countdown))}s`:phone.canJoin?'Come to 90–100 for 5s, or click Join':phone.outside?'Wi-Fi connected · move closer':'Wi-Fi connected · waiting for signal';
   row.button.disabled=row.pending||!active||full||!phone.canJoin||!this.onJoin;
   row.root.dataset.ready=String(!!phone.canJoin&&active&&!full);
  }
 }
 async join(key){
  const row=this.rows.get(key);
  if(!row||row.button.disabled||row.pending)return;
  const visit={id:row.phone.id,epoch:row.phone.epoch};
  row.pending=true;row.button.disabled=true;row.button.textContent='Joining…';this.message.textContent='';
  try{await this.onJoin(visit);this.message.textContent=`${row.phone.name} invited to the field.`;}
  catch(error){this.message.textContent=error.message||'Could not join. Try again.';}
  finally{row.pending=false;row.button.textContent='Join';row.button.disabled=!this.active||this.full||!row.phone.canJoin;}
 }
}
