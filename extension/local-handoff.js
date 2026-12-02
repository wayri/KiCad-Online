/* Short-lived local IndexedDB handoff so Dashboard opens selected files/folders directly without an intermediate welcome screen. */
((root)=>{
 'use strict';
 const DB_NAME='kiview-local-handoff-v1',STORE='handoffs',TTL_MS=120000;
 function openDB(){
  return new Promise((resolve,reject)=>{
   if(!root.indexedDB)return reject(Error('IndexedDB unavailable.'));
   const req=root.indexedDB.open(DB_NAME,1);
   req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:'token'});};
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error||Error('Could not open local handoff store.'));
  });
 }
 async function save(payload){
  const token=(root.crypto?.randomUUID?.()||('h-'+Date.now()+'-'+Math.random().toString(36).slice(2))).replace(/[^a-zA-Z0-9_-]/g,'');
  const db=await openDB();
  try{
   await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),st=tx.objectStore(STORE),now=Date.now();
    const cursorReq=st.openCursor();
    cursorReq.onsuccess=()=>{const c=cursorReq.result;if(c){if(!c.value?.expiresAt||c.value.expiresAt<now)c.delete();c.continue();}};
    st.put({token,expiresAt:now+TTL_MS,payload});
    tx.oncomplete=()=>resolve();
    tx.onerror=()=>reject(tx.error||Error('Could not stage local project handoff.'));
   });
  }finally{db.close();}
  return token;
 }
 async function take(token){
  if(typeof token!=='string'||!/^[a-zA-Z0-9_-]{8,80}$/.test(token))return null;
  const db=await openDB();
  try{
   return await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),st=tx.objectStore(STORE),getReq=st.get(token);
    let out=null;
    getReq.onsuccess=()=>{const rec=getReq.result;if(rec){st.delete(token);if(rec.expiresAt>=Date.now())out=rec.payload;}};
    tx.oncomplete=()=>resolve(out);
    tx.onerror=()=>reject(tx.error||Error('Could not read local project handoff.'));
   });
  }finally{db.close();}
 }
 const api={save,take};root.KiCadLocalHandoff=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
