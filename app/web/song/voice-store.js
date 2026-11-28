// Audio stays in this browser. It is never posted to the receiver or uploaded.
const database=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('airfield-song-voice-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('clips');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
export async function clipStore(action,key,value){
 const db=await database();try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction('clips',action==='get'?'readonly':'readwrite');const store=tx.objectStore('clips');
  const request=action==='get'?store.get(key):action==='delete'?store.delete(key):store.put(value,key);
  tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });}finally{db.close();}
}
