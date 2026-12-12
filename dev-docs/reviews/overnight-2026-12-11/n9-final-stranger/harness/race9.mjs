const API='http://127.0.0.1:8578';
async function post(p,b,t){const r=await fetch(API+p,{method:'POST',headers:{'content-type':'application/json',...(t?{'X-Parse-Session-Token':t}:{})},body:JSON.stringify(b)});return {s:r.status,j:await r.json().catch(()=>null)};}
const stamp=Date.now().toString(36);
const toks=[];
for (const n of ['ra','rb']){const r=await post('/users',{username:`${n}-${stamp}@x.test`,email:`${n}-${stamp}@x.test`,password:'pw-123456789'});toks.push(r.j.sessionToken);}
const d=new Date();d.setDate(d.getDate()+4);d.setHours(11,0,0,0);
const res=await Promise.all(Array.from({length:10},(_,i)=>post('/functions/book-court',{court:3,startsAt:d.toISOString()},toks[i%2])));
const c={};for(const r of res){const k=r.s+' '+JSON.stringify(r.j).slice(0,160);c[k]=(c[k]||0)+1;}
console.log(c);
const mine=await Promise.all(toks.map(t=>fetch(API+'/classes/Booking',{headers:{'X-Parse-Session-Token':t}}).then(r=>r.json())));
console.log('bookings held:',mine.map(m=>m.results.filter(b=>b.slotKey&&b.slotKey.startsWith('court-3')).length));
