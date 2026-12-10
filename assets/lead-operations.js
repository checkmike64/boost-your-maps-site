// First-party, pseudonymous operation state: UUID + SHA-256 of the exact form
// payload + typed receipt. No raw contacts. This is not anonymous storage.
// Feature stays off until the owning CRM migration + isolated preview pass.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH=/^[0-9a-f]{64}$/;
const capabilities=new Map();
const hold=()=>new Error('Registration state needs review. Restore the earlier details or contact us before submitting again.');
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
function read(scope){let raw;try{raw=localStorage.getItem(scope);}catch{throw hold();}if(raw===null)return null;if(raw.length>1024)throw hold();let r;try{r=JSON.parse(raw);}catch{throw hold();}if(!r||Array.isArray(r)||r.version!==1||r.scope!==scope||typeof r.key!=='string'||!UUID.test(r.key)||typeof r.fingerprint!=='string'||!HASH.test(r.fingerprint)||!['unknown','confirmed'].includes(r.state)||(r.state==='confirmed'&&(typeof r.eventId!=='string'||!UUID.test(r.eventId))))throw hold();return r;}
function write(scope,r){try{localStorage.setItem(scope,JSON.stringify(r));if(localStorage.getItem(scope)!==JSON.stringify(r))throw hold();}catch{throw hold();}}
async function enabled(endpoint){if(!capabilities.has(endpoint))capabilities.set(endpoint,(async()=>{let res,data;try{res=await fetch(endpoint,{method:'OPTIONS',credentials:'same-origin',cache:'no-store'});data=await res.json();}catch{throw hold();}if(!res.ok||!data||Array.isArray(data)||data.protocol!=='form-operation-v1'||typeof data.operationKeys!=='boolean')throw hold();return data.operationKeys;})());return capabilities.get(endpoint);}
export async function prepare(endpoint,formId,payload){
 const url=new URL(endpoint,location.origin);if(url.origin!==location.origin||url.search||url.hash||typeof formId!=='string'||!formId)throw hold();
 const scope='lead-operation:v1:'+location.origin+':'+url.pathname+':'+formId;
 const active=await enabled(url.pathname);if(!active){if(read(scope)!==null)throw hold();return null;}
 if(!navigator.locks||!crypto.subtle||typeof crypto.randomUUID!=='function')throw hold();
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(payload))));
 const fingerprint=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
 return navigator.locks.request(scope,()=>{
  let prior=read(scope);
  if(prior&&prior.fingerprint!==fingerprint){
   if(prior.state!=='confirmed')throw hold();
   // A different, already-confirmed request needs an explicit human action.
   if(!window.confirm('A request is already confirmed for this form. Start a different request?'))throw hold();
   prior=null;
  }
  if(prior)return {...prior,alreadyConfirmed:prior.state==='confirmed'};
  const next={version:1,scope,key:crypto.randomUUID(),fingerprint,state:'unknown'};
  write(scope,next);return {...next,alreadyConfirmed:false};
 });
}
export async function confirm(operation,eventId){
 if(!operation)return;
 if(typeof eventId!=='string'||!UUID.test(eventId)||!navigator.locks)throw hold();
 return navigator.locks.request(operation.scope,()=>{
  const current=read(operation.scope);if(!current||current.key!==operation.key||current.fingerprint!==operation.fingerprint||(current.state==='confirmed'&&current.eventId!==eventId))throw hold();
  if(current.state==='confirmed')return false;
  write(operation.scope,{...current,state:'confirmed',eventId});
  return true;
 });
}
