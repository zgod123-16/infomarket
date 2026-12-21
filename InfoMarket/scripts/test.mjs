import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON;');
sqlite.exec((await readFile('drizzle/0000_market.sql','utf8')).replaceAll('--> statement-breakpoint',''));
class Prepared{
 constructor(sql,params=[]){this.sql=sql;this.params=params}
 bind(...p){return new Prepared(this.sql,p)}
 async all(){return {results:sqlite.prepare(this.sql).all(...this.params)}}
 async first(){return sqlite.prepare(this.sql).get(...this.params)||null}
 async run(){let r=sqlite.prepare(this.sql).run(...this.params);return {meta:{changes:r.changes}}}
}
const storage=new Map();
const env={DB:{prepare:s=>new Prepared(s),async batch(stmts){sqlite.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());sqlite.exec('COMMIT');return r}catch(e){sqlite.exec('ROLLBACK');throw e}}},BUCKET:{async put(k,b){storage.set(k,b)},async get(k){return storage.has(k)?{body:storage.get(k)}:null}},OWNER_EMAIL:'owner@example.test'};
const who={owner:['identity-owner','owner@example.test'],buyer:['identity-buyer','buyer@example.test'],other:['identity-other','other@example.test']};
async function request(route,person,body,opts={}){
 let h={};if(person){h={'oai-authenticated-user-id':who[person][0],'oai-authenticated-user-email':who[person][1]}}
 if(body!==undefined)h['Content-Type']='application/json';
 const req=new Request('https://market.test'+route,{method:body===undefined?'GET':'POST',headers:{...h,...opts.headers},body:body===undefined?undefined:JSON.stringify(body),...opts});
 const res=await worker.fetch(req,env);return {status:res.status,json:await res.json().catch(()=>null)};
}
async function act(person,name,args={},expect=200){const r=await request('/api/action',person,{name,args});assert.equal(r.status,expect,JSON.stringify(r));return r.json.data}
async function query(person,table,filters=[],extra={}){const r=await request('/api/query',person,{table,filters,...extra});assert.equal(r.status,200,JSON.stringify(r));return r.json.data}
const eq=(k,v)=>({k,op:'eq',v});
const cats=await query(null,'categories');assert.equal(cats.length,11);
const seller=await act('owner','register',{name:'Test seller',username:'test_seller',telegram:'test_seller',accepted:true});
const buyer=await act('buyer','register',{name:'Test buyer',username:'test_buyer',telegram:'',accepted:true});
const other=await act('other','register',{name:'Outsider',username:'test_other',telegram:'',accepted:true});
assert.equal((await query('owner','user_roles',[eq('user_id',seller)]))[0].role,'owner');
assert.equal((await query('buyer','user_roles')).length,1);
assert.equal((await query(null,'user_roles')).length,0);
assert.ok(!(await query(null,'profiles'))[0].identity);
await act('owner','save_payment_details',{p_bank:'Test Bank',p_recipient:'Test recipient',p_details:'TEST ONLY'});
const product=await act('owner','save_product',{p_id:null,p_category:cats[0].id,p_title:'Test course',p_summary:'Test summary',p_description:'Test description',p_price:100,p_cover:null,p_format:'TXT',p_method:'Site',p_terms:'Test',p_status:'published',p_images:[]});
assert.equal((await query('buyer','products',[eq('id',product)],{columns:'*,profiles(name)'}))[0].profiles.name,'Test seller');
await act('other','hide_product',{p_id:product,p_remove:true},403);
await act('buyer','admin_action',{p_action:'role',p_id:buyer,p_value:'owner'},403);
const order=await act('buyer','create_order',{p_product:product});
await act('owner','save_product',{p_id:product,p_category:cats[0].id,p_title:'Test course updated',p_summary:'Updated summary',p_description:'Test description',p_price:200,p_cover:null,p_format:'TXT',p_method:'Site',p_terms:'Test',p_status:'published',p_images:[]});
assert.equal((await query('buyer','orders',[eq('id',order)]))[0].price,100);
assert.equal((await query('other','orders',[eq('id',order)])).length,0);
assert.equal((await query('other','order_payment_snapshot')).length,0);
const upload=async(person,user,mime,ext)=>{const path=user+'/'+crypto.randomUUID()+'.'+ext;let res=await worker.fetch(new Request('https://market.test/api/upload?bucket=private-files&path='+encodeURIComponent(path),{method:'POST',headers:{'oai-authenticated-user-id':who[person][0],'oai-authenticated-user-email':who[person][1],'Content-Type':mime},body:'test file'}),env);assert.equal(res.status,200,await res.text());return path};
const proof=await upload('buyer',buyer,'application/pdf','pdf');
await act('buyer','submit_payment',{p_order:order,p_proof:proof,p_note:'test'});
await act('buyer','decide_payment',{p_order:order,p_accept:true},403);
await act('other','decide_payment',{p_order:order,p_accept:true},403);
let restricted=await request('/api/file-url','other',{bucket:'private-files',path:proof});assert.equal(restricted.status,403);
await act('owner','decide_payment',{p_order:order,p_accept:true});
const material=await upload('owner',seller,'text/plain','txt');
assert.equal((await request('/api/file-url','buyer',{bucket:'private-files',path:material})).status,403);
await act('owner','send_delivery',{p_order:order,p_kind:'file',p_content:material,p_filename:'test.txt'});
assert.equal((await request('/api/file-url','buyer',{bucket:'private-files',path:material})).status,200);
assert.equal((await request('/api/file-url','other',{bucket:'private-files',path:material})).status,403);
await act('buyer','advance_order',{p_order:order,p_action:'receive'});
await act('buyer','advance_order',{p_order:order,p_action:'complete'});
await act('buyer','add_review',{p_order:order,p_rating:5,p_quality:5,p_speed:5,p_body:'Test'});
assert.equal((await query('buyer','reviews')).length,1);
const chat=(await query('buyer','conversations',[eq('order_id',order)]))[0].id;
await act('buyer','send_message',{p_chat:chat,p_body:'Test message',p_path:null,p_filename:null});
assert.equal((await query('owner','messages',[eq('conversation_id',chat)],{columns:'*,attachments(*)'}))[0].body,'Test message');
assert.equal((await query('other','messages',[eq('conversation_id',chat)])).length,0);
await act('other','send_message',{p_chat:chat,p_body:'Should fail',p_path:null,p_filename:null},403);
await act('buyer','block_contact',{p_user:seller,p_block:true});
await act('owner','send_message',{p_chat:chat,p_body:'Should fail',p_path:null,p_filename:null},400);
await act('buyer','block_contact',{p_user:seller,p_block:false});
const o2=await act('buyer','create_order',{p_product:product});
const p2=await upload('buyer',buyer,'application/pdf','pdf');
await act('buyer','submit_payment',{p_order:o2,p_proof:p2,p_note:'test'});
await act('buyer','open_dispute',{p_order:o2,p_reason:'test dispute'});
const dispute=(await query('owner','disputes',[eq('order_id',o2)]))[0].id;
await act('owner','admin_action',{p_action:'dispute',p_id:dispute,p_value:'test resolution'});
assert.equal((await query('buyer','orders',[eq('id',o2)]))[0].status,'payment_review');
console.log('PASS: 3-account registration; roles; product publication; order price snapshot; payment review; private-file authorization; delivery; completion; review; chat; contact block; dispute resolution.');
