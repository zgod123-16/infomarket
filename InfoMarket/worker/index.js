// Site-native marketplace API. Authentication headers are supplied by Sites dispatch.
const now=()=>new Date().toISOString(), uid=()=>crypto.randomUUID();
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const bad=(s='Недопустимое действие',code=400)=>{throw Object.assign(new Error(s),{status:code})};
const reqId=x=>{if(!uuid(x))bad('Некорректный идентификатор');return x};
const text=(v,max=200,min=0)=>{if(typeof v!=='string')bad('Некорректное значение');let s=v.trim();if(s.length<min||s.length>max)bad('Проверьте длину поля');return s};
const num=(v,min,max,integer=false)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))bad('Некорректное число');return v};
const choice=(v,a)=>{if(!a.includes(v))bad('Недопустимое значение');return v};
const bool=v=>{if(typeof v!=='boolean')bad('Некорректное значение');return v};
const stmt=(env,sql,p=[])=>env.DB.prepare(sql).bind(...p), all=async(env,sql,p=[])=>((await stmt(env,sql,p).all()).results||[]), one=(env,sql,p=[])=>stmt(env,sql,p).first(), run=(env,sql,p=[])=>stmt(env,sql,p).run(), batch=(env,list)=>env.DB.batch(list.map(([sql,p=[]])=>stmt(env,sql,p)));
const changed=r=>Number(r?.meta?.changes||0);
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const ok=data=>json({data,error:null});
const catSeed=[['Онлайн-курсы','🎓'],['Электронные книги','📖'],['Бизнес-гайды','📈'],['Маркетинг','📊'],['Программирование','⌘'],['Искусственный интеллект','✦'],['Дизайн','🎨'],['Шаблоны','▤'],['Промпты','✳'],['Чек-листы','✓'],['Обучающие материалы','📚']];
async function seed(env){if(await one(env,'SELECT key FROM settings WHERE key=?',['_initialized']))return;await batch(env,[...catSeed.map(([name,icon])=>['INSERT OR IGNORE INTO categories(name,icon) VALUES(?,?)',[name,icon]]),['INSERT OR IGNORE INTO settings VALUES(?,?)',['name','InfoMarket']],['INSERT OR IGNORE INTO settings VALUES(?,?)',['support','Обращения по сделкам рассматривает модерация.']],['INSERT OR IGNORE INTO settings VALUES(?,?)',['_initialized','1']]])}
function identity(req){const id=req.headers.get('oai-authenticated-user-id'),email=req.headers.get('oai-authenticated-user-email');if(!id||!email)return null;let name=req.headers.get('oai-authenticated-user-full-name')||'';try{if(req.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8')name=decodeURIComponent(name)}catch{}return {id,email,name}}
async function account(env,ident){if(!ident)return null;return one(env,'SELECT p.id,p.username,p.name,p.avatar,p.bio,r.role,r.blocked FROM profiles p JOIN user_roles r ON p.id=r.user_id WHERE p.identity=?',[ident.id])}
function usable(a){if(!a||a.blocked)bad('Войдите в активный аккаунт',401);return a.id}
const admin=a=>!!a&&!a.blocked&&['admin','owner'].includes(a.role), owner=a=>admin(a)&&a.role==='owner';
const isMember=(o,u)=>o&&[o.buyer_id,o.seller_id].includes(u);
async function notify(env,u,t,b='',href=null){await run(env,'INSERT INTO notifications VALUES(?,?,?,?,?,?,?)',[uid(),u,t,b,href,null,now()])}
async function log(env,u,a,e=null,d=null){await run(env,'INSERT INTO audit_logs(actor,action,entity,details,created_at) VALUES(?,?,?,?,?)',[u,a,e,d,now()])}
async function event(env){await run(env,'INSERT INTO events(created_at) VALUES(?)',[now()])}
async function blocked(env,a,b){return !!(await one(env,'SELECT 1 FROM blocks WHERE (blocker=? AND blocked=?) OR (blocker=? AND blocked=?)',[a,b,b,a]))}
async function productVisible(env,a,p){if(!p)return false;if(p.status==='published'&&await one(env,'SELECT 1 FROM user_roles WHERE user_id=? AND blocked=0',[p.seller_id]))return true;if(!a||a.blocked)return false;return admin(a)||a.id===p.seller_id||!!await one(env,'SELECT 1 FROM orders WHERE product_id=? AND (buyer_id=? OR seller_id=?)',[p.id,a.id,a.id])}
async function checkOrder(env,u,id){const o=await one(env,'SELECT * FROM orders WHERE id=?',[reqId(id)]);if(!isMember(o,u))bad('Нет доступа к заказу',403);return o}
async function checkChat(env,u,id){const c=await one(env,'SELECT * FROM conversations WHERE id=? AND (member_a=? OR member_b=?)',[reqId(id),u,u]);if(!c)bad('Нет доступа к диалогу',403);return c}
async function requireFile(env,u,path,bucket='private-files'){const p=text(path,150,3),r=await one(env,'SELECT * FROM files WHERE path=? AND bucket=? AND owner=?',[p,bucket,u]);if(!r)bad('Файл отсутствует или не принадлежит аккаунту');return r}
function productScope(a,alias='t'){
 const pub="("+alias+".status='published' AND EXISTS(SELECT 1 FROM user_roles z WHERE z.user_id="+alias+".seller_id AND z.blocked=0))";
 if(admin(a))return ['1=1',[]];if(!a||a.blocked)return [pub,[]];
 return ['('+pub+' OR '+alias+'.seller_id=? OR EXISTS(SELECT 1 FROM orders qo WHERE qo.product_id='+alias+'.id AND (qo.buyer_id=? OR qo.seller_id=?)))',[a.id,a.id,a.id]];
}
const tableColumns={
 profiles:['id','username','name','avatar','bio','created_at'],profile_contacts:['user_id','telegram','visible'],user_roles:['user_id','role','blocked'],categories:['id','name','icon'],
 products:['id','seller_id','category_id','title','summary','description','price','cover','format','delivery_method','terms','status','created_at','updated_at'],
 product_images:['id','product_id','path'],seller_payment_details:['seller_id','bank','recipient','details'],
 orders:['id','number','product_id','buyer_id','seller_id','title','price','status','previous_status','created_at','updated_at'],
 order_payment_snapshot:['order_id','bank','recipient','details'],payments:['id','order_id','buyer_id','proof_path','note','status','created_at'],
 conversations:['id','order_id','member_a','member_b','created_at'],messages:['id','conversation_id','sender_id','body','created_at','read_at'],
 attachments:['id','message_id','path','filename'],deliveries:['id','order_id','seller_id','kind','content','filename','created_at'],
 reviews:['id','order_id','product_id','buyer_id','rating','quality','speed','body','created_at'],favorites:['user_id','product_id','created_at'],
 notifications:['id','user_id','title','body','href','read_at','created_at'],disputes:['id','order_id','opened_by','reason','status','resolution','created_at'],
 reports:['id','reporter_id','target_type','target_id','reason','status','created_at'],settings:['key','value'],audit_logs:['id','actor','action','entity','details','created_at'],blocks:['blocker','blocked']
};
function scope(a,t){
 const u=a&&!a.blocked?a.id:null, adm=admin(a), none=['0=1',[]], own=k=>u?['t.'+k+'=?',[u]]:none;
 const ord=k=>u?['EXISTS(SELECT 1 FROM orders q WHERE q.id=t.'+k+' AND (q.buyer_id=? OR q.seller_id=?))',[u,u]]:none;
 const chat=k=>u?['EXISTS(SELECT 1 FROM conversations q WHERE q.id=t.'+k+' AND (q.member_a=? OR q.member_b=?))',[u,u]]:none;
 switch(t){
 case 'profiles':case 'categories':return ['1=1',[]];
 case 'settings':return ["t.key<>'_initialized'",[]];
 case 'products':return productScope(a);
 case 'product_images':case 'reviews':{const [s,p]=productScope(a,'p');return ['EXISTS(SELECT 1 FROM products p WHERE p.id=t.product_id AND '+s+')',p]}
 case 'profile_contacts':return own('user_id'); case 'user_roles':return adm?['1=1',[]]:own('user_id');
 case 'seller_payment_details':return own('seller_id');
 case 'orders':return adm?['1=1',[]]:u?['(t.buyer_id=? OR t.seller_id=?)',[u,u]]:none;
 case 'order_payment_snapshot':case 'payments':return ord('order_id');
 case 'conversations':return u?['(t.member_a=? OR t.member_b=?)',[u,u]]:none;
 case 'messages':return chat('conversation_id');
 case 'attachments':return u?['EXISTS(SELECT 1 FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.id=t.message_id AND (c.member_a=? OR c.member_b=?))',[u,u]]:none;
 case 'deliveries':return u?["EXISTS(SELECT 1 FROM orders q WHERE q.id=t.order_id AND (q.seller_id=? OR (q.buyer_id=? AND (q.status IN ('delivered','received','completed') OR (q.status='disputed' AND q.previous_status IN ('delivered','received','completed'))))))",[u,u]]:none;
 case 'favorites':case 'notifications':return own('user_id');
 case 'disputes':return adm?['1=1',[]]:ord('order_id');
 case 'reports':return adm?['1=1',[]]:own('reporter_id');
 case 'blocks':return own('blocker');
 case 'audit_logs':return adm?['1=1',[]]:none;
 default:return none;
 }
}
async function batchIn(env,prefix,ids){const r=[];for(let i=0;i<ids.length;i+=80){const part=ids.slice(i,i+80);r.push(...await all(env,prefix+'('+part.map(()=>'?').join(',')+')',part))}return r}
async function readQuery(env,a,q){
 const t=q.table,cols=Object.hasOwn(tableColumns,t)?tableColumns[t]:null;if(!cols)bad('Неизвестная таблица');let [where,p]=scope(a,t);let clauses=['('+where+')'];const fs=q.filters||[];if(!Array.isArray(fs)||fs.length>12)bad('Некорректный фильтр');
 const validVal=v=>v===null||typeof v==='number'||typeof v==='string'&&v.length<=500||typeof v==='boolean';
 for(const f of fs){if(!cols.includes(f.k)||!['eq','neq','is','in'].includes(f.op))bad('Недопустимый фильтр');const k='t.'+f.k;
 if(f.op==='in'){if(!Array.isArray(f.v)||f.v.length>80||f.v.some(v=>!validVal(v)))bad('Некорректный список');if(!f.v.length){clauses.push('0=1');continue}clauses.push(k+' IN ('+f.v.map(()=>'?').join(',')+')');p.push(...f.v.map(x=>typeof x==='boolean'?Number(x):x))}
 else {if(!validVal(f.v))bad('Некорректное значение');if(f.v===null){clauses.push(k+(f.op==='neq'?' IS NOT NULL':' IS NULL'))}else{clauses.push(k+(f.op==='neq'?'<>':'=')+'?');p.push(typeof f.v==='boolean'?Number(f.v):f.v)}}}
 if(q.or){const u=a?.id;if(t!=='orders'||!u||q.or!=='buyer_id.eq.'+u+',seller_id.eq.'+u)bad('Недопустимый фильтр');clauses.push('(t.buyer_id=? OR t.seller_id=?)');p.push(u,u)}
 if(p.length>90)bad('Слишком много фильтров');const from=' FROM '+t+' t WHERE '+clauses.join(' AND ');if(q.head){let ct=await one(env,'SELECT COUNT(*) AS n'+from,p);return {data:null,count:ct.n,error:null}}
 let order='';if(q.order){if(!cols.includes(q.order.k))bad('Некорректная сортировка');order=' ORDER BY t.'+q.order.k+(q.order.asc===false?' DESC':' ASC')}
 let result=await all(env,'SELECT '+cols.map(k=>'t.'+k).join(',')+from+order+' LIMIT ?', [...p,Math.max(1,Math.min(300,Number.isInteger(q.limit)?q.limit:250))]);
 const requested=typeof q.columns==='string'?q.columns:'';
 // Embed only approved public or already-scoped related fields.
 if(['products','reviews','user_roles'].includes(t)&&requested.includes('profiles')){
 const key=t==='products'?'seller_id':t==='reviews'?'buyer_id':'user_id',ids=[...new Set(result.map(r=>r[key]))];const profiles=await batchIn(env,'SELECT id,name,username,avatar FROM profiles WHERE id IN ',ids);const m=new Map(profiles.map(x=>[x.id,x]));for(const r of result)r.profiles=m.get(r[key])||null;
 }
 if(t==='messages'&&requested.includes('attachments')){let ids=result.map(r=>r.id);let as=await batchIn(env,'SELECT * FROM attachments WHERE message_id IN ',ids);for(const r of result)r.attachments=as.filter(x=>x.message_id===r.id)}
 if(t==='disputes'&&requested.includes('orders')){let ids=[...new Set(result.map(r=>r.order_id))];let os=await batchIn(env,'SELECT id,number,title FROM orders WHERE id IN ',ids);for(const r of result)r.orders=os.find(x=>x.id===r.order_id)||null}
 if(q.shape==='maybe'||q.shape==='single'){if(result.length>1||q.shape==='single'&&!result.length)bad('Запись не найдена или неоднозначна');return {data:result[0]||null,error:null}}
 return {data:result,error:null}
}
async function register(env,ident,args){if(!ident)bad('Сначала войдите через ChatGPT',401);const existing=await account(env,ident);if(existing)return existing.id;const name=text(args.name,80,2),username=text(args.username,32,3).toLowerCase(),telegram=text(args.telegram||'',32);if(!/^[a-z0-9_]{3,32}$/.test(username)||telegram&&!/^[a-zA-Z0-9_]{5,32}$/.test(telegram)||args.accepted!==true)bad('Проверьте username, Telegram и согласие с правилами');if(await one(env,'SELECT 1 FROM profiles WHERE username=?',[username]))bad('Username уже занят',409);
 const id=uid(),r=String(env.OWNER_EMAIL||'').toLowerCase()===ident.email.toLowerCase()?'owner':'user';await batch(env,[['INSERT INTO profiles(id,identity,username,name,created_at) VALUES(?,?,?,?,?)',[id,ident.id,username,name,now()]],['INSERT INTO user_roles(user_id,role) VALUES(?,?)',[id,r]],['INSERT INTO profile_contacts(user_id,telegram) VALUES(?,?)',[id,telegram||null]]]);return id}
async function transition(env,o,next,extra=[]){const rev=uid(),ts=now();const result=await batch(env,[['UPDATE orders SET status=?,revision=?,updated_at=? WHERE id=? AND revision=?',[next,rev,ts,o.id,o.revision]],...extra.map(f=>f(rev))]);if(changed(result[0])!==1)bad('Заказ уже изменён. Обновите страницу.',409);return rev}
async function action(env,a,ident,name,x){
 if(name==='register')return register(env,ident,x);
 const u=usable(a),id=()=>reqId(x.p_id),oid=()=>reqId(x.p_order),n=now();
 switch(name){
 case 'save_profile':{let name=text(x.p_name,80,2),bio=text(x.p_bio,1000),tg=text(x.p_telegram||'',32),visible=bool(x.p_visible),av=x.p_avatar||null;if(tg&&!/^[A-Za-z0-9_]{5,32}$/.test(tg))bad('Некорректный Telegram username');if(av)await requireFile(env,u,av,'public-media');await batch(env,[['UPDATE profiles SET name=?,bio=?,avatar=? WHERE id=?',[name,bio,av,u]],['UPDATE profile_contacts SET telegram=?,visible=? WHERE user_id=?',[tg||null,+visible,u]]]);return null}
 case 'get_contact':{let id=reqId(x.p_user);let r=await one(env,'SELECT telegram FROM profile_contacts WHERE user_id=? AND (visible=1 OR user_id=? OR EXISTS(SELECT 1 FROM orders WHERE (buyer_id=? AND seller_id=?) OR (seller_id=? AND buyer_id=?)))',[id,u,u,id,u,id]);return r?.telegram||null}
 case 'save_payment_details':await run(env,'INSERT INTO seller_payment_details VALUES(?,?,?,?) ON CONFLICT(seller_id) DO UPDATE SET bank=excluded.bank,recipient=excluded.recipient,details=excluded.details',[u,text(x.p_bank,100,2),text(x.p_recipient,100,2),text(x.p_details,200,3)]);return null;
 case 'save_product':{let pid=x.p_id?reqId(x.p_id):uid(),category=num(x.p_category,1,1e9,true);if(!await one(env,'SELECT 1 FROM categories WHERE id=?',[category]))bad('Категория недоступна');let vals=[category,text(x.p_title,100,3),text(x.p_summary,260,3),text(x.p_description,15000,3),Math.round(num(x.p_price,1,1000000)*100)/100,x.p_cover||null,text(x.p_format,80,1),text(x.p_method,120,1),text(x.p_terms||'',4000),choice(x.p_status,['published','hidden'])];if(vals[5])await requireFile(env,u,vals[5],'public-media');let images=x.p_images||[];if(!Array.isArray(images)||images.length>6||new Set(images).size!==images.length)bad('Не более шести изображений');for(let path of images)await requireFile(env,u,path,'public-media');
 if(x.p_id){let p=await one(env,'SELECT * FROM products WHERE id=? AND seller_id=? AND status<>?',[pid,u,'removed']);if(!p)bad('Нет доступа к товару',403);let r=await run(env,'UPDATE products SET category_id=?,title=?,summary=?,description=?,price=?,cover=?,format=?,delivery_method=?,terms=?,status=?,updated_at=? WHERE id=? AND seller_id=? AND status<>?',[...vals,n,pid,u,'removed']);if(!changed(r))bad('Товар недоступен',409)}
 else await run(env,'INSERT INTO products(id,seller_id,category_id,title,summary,description,price,cover,format,delivery_method,terms,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[pid,u,...vals,n,n]);
 await batch(env,[['DELETE FROM product_images WHERE product_id=?',[pid]],...images.map(path=>['INSERT INTO product_images VALUES(?,?,?)',[uid(),pid,path]])]);await log(env,u,'product.save',pid,x.p_status);return pid}
 case 'hide_product':{let r=await run(env,"UPDATE products SET status=?,updated_at=? WHERE id=? AND seller_id=? AND status<>'removed'",[x.p_remove===true?'removed':'hidden',n,id(),u]);if(!changed(r))bad('Нет доступа',403);await log(env,u,'product.hide',id());return null}
 case 'create_order':{let pid=reqId(x.p_product),p=await one(env,"SELECT p.* FROM products p JOIN user_roles r ON r.user_id=p.seller_id WHERE p.id=? AND p.status='published' AND r.blocked=0",[pid]);if(!p||p.seller_id===u||await blocked(env,u,p.seller_id))bad('Покупка недоступна');if(!await one(env,'SELECT 1 FROM seller_payment_details WHERE seller_id=?',[p.seller_id]))bad('Продавец ещё не настроил реквизиты');const o=uid(),rev=uid();const rs=await batch(env,[["INSERT INTO orders(id,product_id,buyer_id,seller_id,title,price,status,revision,created_at,updated_at) SELECT ?,p.id,?,p.seller_id,p.title,p.price,'awaiting_payment',?,?,? FROM products p JOIN user_roles r ON r.user_id=p.seller_id JOIN seller_payment_details d ON d.seller_id=p.seller_id WHERE p.id=? AND p.status='published' AND r.blocked=0 AND p.seller_id<>?",[o,u,rev,n,n,pid,u]],['INSERT INTO order_payment_snapshot SELECT o.id,d.bank,d.recipient,d.details FROM orders o JOIN seller_payment_details d ON d.seller_id=o.seller_id WHERE o.id=?',[o]],['INSERT INTO conversations(id,order_id,member_a,member_b,created_at) SELECT ?,id,buyer_id,seller_id,? FROM orders WHERE id=?',[uid(),n,o]]]);if(!changed(rs[0]))bad('Товар недоступен',409);await notify(env,p.seller_id,'Новый заказ',p.title,'order.html?id='+o);await log(env,u,'order.create',o);return o}
 case 'submit_payment':{let o=await checkOrder(env,u,oid());if(o.buyer_id!==u||!['awaiting_payment','payment_rejected'].includes(o.status))bad('Недопустимый статус',403);let proof=await requireFile(env,u,x.p_proof);if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(proof.mime))bad('Подтверждение должно быть PDF или изображением');let note=text(x.p_note||'',1000);await transition(env,o,'payment_review',[rev=>['INSERT INTO payments(id,order_id,buyer_id,proof_path,note,status,created_at) SELECT ?,id,?,?,?,\'pending\',? FROM orders WHERE id=? AND revision=?',[uid(),u,proof.path,note,n,o.id,rev]]]);await notify(env,o.seller_id,'Оплата на проверке',o.title,'order.html?id='+o.id);await log(env,u,'payment.submit',o.id);return null}
 case 'decide_payment':{let o=await checkOrder(env,u,oid());if(o.seller_id!==u||o.status!=='payment_review')bad('Только продавец может проверить оплату',403);const accepted=bool(x.p_accept),s=accepted?'payment_confirmed':'payment_rejected';if(!await one(env,"SELECT id FROM payments WHERE order_id=? AND status='pending'",[o.id]))bad('Нет ожидающей заявки');await transition(env,o,s,[rev=>["UPDATE payments SET status=? WHERE order_id=? AND status='pending' AND EXISTS(SELECT 1 FROM orders WHERE id=? AND revision=?)",[accepted?'confirmed':'rejected',o.id,o.id,rev]]]);await notify(env,o.buyer_id,accepted?'Оплата подтверждена':'Оплата отклонена',o.title,'order.html?id='+o.id);await log(env,u,'payment.decide',o.id,s);return null}
 case 'advance_order':{let o=await checkOrder(env,u,oid()),s;if(x.p_action==='prepare'&&u===o.seller_id&&o.status==='payment_confirmed')s='awaiting_delivery';else if(x.p_action==='receive'&&u===o.buyer_id&&o.status==='delivered')s='received';else if(x.p_action==='complete'&&u===o.buyer_id&&o.status==='received')s='completed';else if(x.p_action==='cancel'&&['awaiting_payment','payment_rejected'].includes(o.status))s='cancelled';else bad('Недопустимый переход',403);await transition(env,o,s);await notify(env,u===o.buyer_id?o.seller_id:o.buyer_id,'Статус заказа изменён',s,'order.html?id='+o.id);await log(env,u,'order.status',o.id,s);return null}
 case 'send_delivery':{let o=await checkOrder(env,u,oid());if(o.seller_id!==u||!['payment_confirmed','awaiting_delivery'].includes(o.status))bad('Отправка недоступна',403);let kind=choice(x.p_kind,['file','link','text','telegram']),content=text(x.p_content,10000,1),filename=x.p_filename?text(x.p_filename,200):null;if(kind==='file')await requireFile(env,u,content);if(kind==='link'){let z;try{z=new URL(content)}catch{}if(!z||z.protocol!=='https:')bad('Требуется HTTPS-ссылка')};await transition(env,o,'delivered',[rev=>['INSERT INTO deliveries(id,order_id,seller_id,kind,content,filename,created_at) SELECT ?,id,?,?,?,?,? FROM orders WHERE id=? AND revision=?',[uid(),u,kind,content,filename,n,o.id,rev]]]);await notify(env,o.buyer_id,'Товар отправлен',o.title,'order.html?id='+o.id);await log(env,u,'order.deliver',o.id,kind);return null}
 case 'start_chat':{const other=reqId(x.p_user);if(other===u||!await one(env,'SELECT 1 FROM user_roles WHERE user_id=? AND blocked=0',[other])||await blocked(env,u,other))bad('Контакт недоступен');let [aa,bb]=[u,other].sort(),r=await one(env,'SELECT id FROM conversations WHERE member_a=? AND member_b=? AND order_id IS NULL',[aa,bb]);if(r)return r.id;let c=uid();await run(env,'INSERT OR IGNORE INTO conversations(id,member_a,member_b,created_at) VALUES(?,?,?,?)',[c,aa,bb,n]);r=await one(env,'SELECT id FROM conversations WHERE member_a=? AND member_b=? AND order_id IS NULL',[aa,bb]);return r.id}
 case 'send_message':{let c=await checkChat(env,u,x.p_chat),other=c.member_a===u?c.member_b:c.member_a;if(await blocked(env,u,other)||!await one(env,'SELECT 1 FROM user_roles WHERE user_id=? AND blocked=0',[other]))bad('Контакт недоступен');const body=text(x.p_body||'',5000),path=x.p_path||null;if(!body&&!path)bad('Пустое сообщение');if(path)await requireFile(env,u,path);const mid=uid(),filename=path?text(x.p_filename,200,1):null;await batch(env,[['INSERT INTO messages VALUES(?,?,?,?,?,NULL)',[mid,c.id,u,body,n]],...(path?[['INSERT INTO attachments VALUES(?,?,?,?)',[uid(),mid,path,filename]]]:[])]);await notify(env,other,'Новое сообщение','','messages.html?id='+c.id);return mid}
 case 'read_chat':{let c=await checkChat(env,u,x.p_chat);let r=await run(env,'UPDATE messages SET read_at=? WHERE conversation_id=? AND sender_id<>? AND read_at IS NULL',[n,c.id,u]);return {changed:changed(r)}}
 case 'block_contact':{let other=reqId(x.p_user);if(other===u)bad('Недопустимый контакт');if(bool(x.p_block))await run(env,'INSERT OR IGNORE INTO blocks VALUES(?,?)',[u,other]);else await run(env,'DELETE FROM blocks WHERE blocker=? AND blocked=?',[u,other]);return null}
 case 'toggle_favorite':{let pid=reqId(x.p_product),r=await run(env,'DELETE FROM favorites WHERE user_id=? AND product_id=?',[u,pid]);if(changed(r))return false;let p=await one(env,'SELECT * FROM products WHERE id=?',[pid]);if(!await productVisible(env,a,p))bad('Товар недоступен');await run(env,'INSERT OR IGNORE INTO favorites VALUES(?,?,?)',[u,pid,n]);return true}
 case 'read_notifications':await run(env,'UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL',[n,u]);return null;
 case 'add_review':{let o=await checkOrder(env,u,oid());if(o.buyer_id!==u||o.status!=='completed')bad('Отзыв недоступен',403);await run(env,'INSERT INTO reviews VALUES(?,?,?,?,?,?,?,?,?)',[uid(),o.id,o.product_id,u,num(x.p_rating,1,5,true),num(x.p_quality,1,5,true),num(x.p_speed,1,5,true),text(x.p_body||'',3000),n]);await notify(env,o.seller_id,'Новый отзыв',o.title,'product.html?id='+o.product_id);return null}
 case 'open_dispute':{let o=await checkOrder(env,u,oid());if(!['payment_review','payment_confirmed','awaiting_delivery','delivered','received'].includes(o.status))bad('Спор недоступен');const rev=uid(),reason=text(x.p_reason,4000,3);const r=await batch(env,[["UPDATE orders SET previous_status=status,status='disputed',revision=?,updated_at=? WHERE id=? AND revision=?",[rev,n,o.id,o.revision]],["INSERT INTO disputes(id,order_id,opened_by,reason,status,created_at) SELECT ?,id,?,?,'open',? FROM orders WHERE id=? AND revision=?",[uid(),u,reason,n,o.id,rev]]]);if(!changed(r[0]))bad('Заказ изменился',409);await notify(env,u===o.buyer_id?o.seller_id:o.buyer_id,'Открыт спор',o.title,'order.html?id='+o.id);await log(env,u,'dispute.open',o.id);return null}
 case 'submit_report':{let type=choice(x.p_type,['product','message','user']),target=reqId(x.p_target);if(type==='product'&&!await productVisible(env,a,await one(env,'SELECT * FROM products WHERE id=?',[target])))bad('Объект недоступен');if(type==='message'&&!await one(env,'SELECT 1 FROM messages m JOIN conversations c ON m.conversation_id=c.id WHERE m.id=? AND (c.member_a=? OR c.member_b=?)',[target,u,u]))bad('Объект недоступен');if(type==='user'&&!await one(env,'SELECT 1 FROM profiles WHERE id=?',[target]))bad('Объект недоступен');await run(env,"INSERT INTO reports(id,reporter_id,target_type,target_id,reason,status,created_at) VALUES(?,?,?,?,?,'open',?)",[uid(),u,type,target,text(x.p_reason,4000,3),n]);return null}
 }
 if(!admin(a))bad('Нет административных полномочий',403);
 switch(name){
 case 'admin_category':await run(env,'INSERT INTO categories(name,icon) VALUES(?,?)',[text(x.p_name,80,2),text(x.p_icon,10,1)]);await log(env,u,'admin.category',null,x.p_name);return null;
 case 'admin_edit_category':{let cid=num(x.p_id,1,1e9,true);let r=x.p_delete===true?await run(env,'DELETE FROM categories WHERE id=?',[cid]):await run(env,'UPDATE categories SET name=?,icon=? WHERE id=?',[text(x.p_name,80,2),text(x.p_icon,10,1),cid]);if(!changed(r))bad('Категория не найдена');await log(env,u,'admin.category.edit',null,String(cid));return null}
 case 'admin_setting':if(!owner(a))bad('Только владелец',403);await run(env,'UPDATE settings SET value=? WHERE key=?',[text(x.p_value,1000,1),choice(x.p_key,['name','support'])]);await log(env,u,'admin.setting',null,x.p_key);return null;
 case 'admin_report_context':{let r=await one(env,'SELECT * FROM reports WHERE id=?',[reqId(x.p_report)]);if(!r)bad('Жалоба не найдена');let val=r.target_type==='message'?await one(env,'SELECT body AS val FROM messages WHERE id=?',[r.target_id]):r.target_type==='product'?await one(env,"SELECT title||char(10)||description AS val FROM products WHERE id=?",[r.target_id]):await one(env,'SELECT name AS val FROM profiles WHERE id=?',[r.target_id]);return val?.val||'Объект недоступен'}
 case 'admin_action':{let act=choice(x.p_action,['block','unblock','role','moderate','report','dispute']),p=id(),v=x.p_value??null,r;
 if(act==='block'||act==='unblock')r=await run(env,"UPDATE user_roles SET blocked=? WHERE user_id=? AND role='user'",[act==='block'?1:0,p]);
 else if(act==='role'){if(!owner(a))bad('Только владелец',403);r=await run(env,"UPDATE user_roles SET role=? WHERE user_id=? AND role<>'owner'",[choice(v,['user','admin']),p]);}
 else if(act==='moderate')r=await run(env,'UPDATE products SET status=?,updated_at=? WHERE id=?',[choice(v,['hidden','removed','published']),n,p]);
 else if(act==='report')r=await run(env,"UPDATE reports SET status='resolved' WHERE id=? AND status='open'",[p]);
 else {let d=await one(env,"SELECT * FROM disputes WHERE id=? AND status='open'",[p]);if(!d)bad('Спор не найден');let o=await one(env,"SELECT * FROM orders WHERE id=? AND status='disputed'",[d.order_id]);if(!o)bad('Заказ не в споре');let resolution=text(v,4000,3),rev=uid();let rs=await batch(env,[["UPDATE orders SET status=previous_status,previous_status=NULL,revision=?,updated_at=? WHERE id=? AND revision=?",[rev,n,o.id,o.revision]],["UPDATE disputes SET status='resolved',resolution=? WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND revision=?)",[resolution,p,o.id,rev]]]);r=rs[0];if(changed(r)){await notify(env,o.buyer_id,'Спор рассмотрен',resolution,'order.html?id='+o.id);await notify(env,o.seller_id,'Спор рассмотрен',resolution,'order.html?id='+o.id)}}
 if(!changed(r))bad('Объект недоступен или уже изменён',409);await log(env,u,'admin.'+act,p,v?String(v):null);return null}
 default:bad('Неизвестная операция');
 }
}
const imageMimes=['image/jpeg','image/png','image/webp'],privateMimes=[...imageMimes,'application/pdf','application/zip','application/x-zip-compressed','text/plain','application/epub+zip'];
function allowedPath(path,u){return typeof path==='string'&&path.startsWith(u+'/')&&/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i.test(path)}
async function fileAllowed(env,a,bucket,path){let f=await one(env,'SELECT * FROM files WHERE bucket=? AND path=?',[bucket,path]);if(!f)return null;if(bucket==='public-media')return f;if(!a||a.blocked)return null;let u=a.id;if(f.owner===u)return f;
 if(await one(env,'SELECT 1 FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.proof_path=? AND (o.buyer_id=? OR o.seller_id=?)',[path,u,u]))return f;
 if(await one(env,'SELECT 1 FROM attachments a JOIN messages m ON m.id=a.message_id JOIN conversations c ON c.id=m.conversation_id WHERE a.path=? AND (c.member_a=? OR c.member_b=?)',[path,u,u]))return f;
 if(await one(env,"SELECT 1 FROM deliveries d JOIN orders o ON o.id=d.order_id WHERE d.kind='file' AND d.content=? AND o.buyer_id=? AND (o.status IN ('delivered','received','completed') OR (o.status='disputed' AND o.previous_status IN ('delivered','received','completed')))",[path,u]))return f;return null}
function assertSameOrigin(req){const org=req.headers.get('Origin');if(org&&org!==new URL(req.url).origin)bad('Запрос с другого сайта запрещён',403);const site=req.headers.get('Sec-Fetch-Site');if(site==='cross-site')bad('Запрос с другого сайта запрещён',403);}
async function readBody(req){if(req.headers.get('Content-Type')?.split(';')[0]!=='application/json')bad('Ожидается JSON',415);const raw=await req.text();if(raw.length>80000)bad('Слишком большой запрос',413);try{return JSON.parse(raw)}catch{bad('Некорректный JSON')}}
async function handler(req,env){
 const url=new URL(req.url),p=url.pathname;
 if(!p.startsWith('/api/')){if(req.method!=='GET'&&req.method!=='HEAD')return new Response('Method not allowed',{status:405});const asset=ASSETS[p];if(!asset)return new Response('Страница не найдена',{status:404});return new Response(req.method==='HEAD'?null:asset.body,{headers:{'Content-Type':asset.type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-cache'}})}
 if(!env.DB||!env.BUCKET)bad('Хранилище временно недоступно',503);
 if(req.method!=='GET'&&req.method!=='POST')bad('Метод не поддерживается',405);
 if(req.method==='POST')assertSameOrigin(req);
 const ident=identity(req),a=await account(env,ident);
 if(p==='/api/session'&&req.method==='GET'){return ok({identity:ident?{authenticated:true,name:ident.name}:null,user:a?{id:a.id,email:ident.email}:null})}
 if(p==='/api/query'&&req.method==='POST'){await seed(env);return json(await readQuery(env,a,await readBody(req)))}
 if(p==='/api/action'&&req.method==='POST'){const b=await readBody(req);if(!b||typeof b.name!=='string'||!b.args||typeof b.args!=='object')bad('Некорректный запрос');const r=await action(env,a,ident,b.name,b.args);if(!['get_contact','admin_report_context'].includes(b.name)&&(b.name!=='read_chat'||r?.changed))await event(env);return ok(r)}
 if(p==='/api/changes'&&req.method==='GET'){const v=await one(env,'SELECT MAX(id) AS revision FROM events');return ok({revision:v.revision||0})}
 if(p==='/api/upload'&&req.method==='POST'){const u=usable(a),bucket=choice(url.searchParams.get('bucket'),['public-media','private-files']),path=url.searchParams.get('path'),mime=req.headers.get('Content-Type')||'',max=(bucket==='public-media'?5:25)*1024*1024;
 if(!allowedPath(path,u)||!(bucket==='public-media'?imageMimes:privateMimes).includes(mime)||Number(req.headers.get('Content-Length'))>max)bad('Формат или размер файла недопустим',413);
 let buf=await req.arrayBuffer();if(!buf.byteLength||buf.byteLength>max)bad('Файл превышает лимит',413);
 if(await one(env,'SELECT 1 FROM files WHERE path=?',[path]))bad('Файл уже существует',409);
 await run(env,'INSERT INTO files VALUES(?,?,?,?,?,?)',[path,bucket,u,mime,buf.byteLength,now()]);
 try{await env.BUCKET.put(bucket+'/'+path,buf,{httpMetadata:{contentType:mime}})}catch(e){await run(env,'DELETE FROM files WHERE path=? AND owner=?',[path,u]);throw e}
 return ok({path})}
 if(p==='/api/file-url'&&req.method==='POST'){const {bucket,path}=await readBody(req);if(!await fileAllowed(env,a,bucket,path))bad('Файл недоступен',403);return ok({signedUrl:url.origin+'/api/file?bucket='+encodeURIComponent(bucket)+'&path='+encodeURIComponent(path)})}
 if(p==='/api/file'&&req.method==='GET'){const bucket=url.searchParams.get('bucket'),path=url.searchParams.get('path');let f=await fileAllowed(env,a,bucket,path);if(!f)bad('Файл недоступен',403);const o=await env.BUCKET.get(bucket+'/'+path);if(!o)bad('Файл не найден',404);const headers={'Content-Type':f.mime,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; sandbox"};if(bucket==='private-files')headers['Content-Disposition']='attachment';return new Response(o.body,{headers})}
 bad('Маршрут не найден',404);
}
export default {async fetch(req,env){try{return await handler(req,env)}catch(e){let msg=e.status?e.message:(String(e?.message).includes('UNIQUE constraint')?'Такая запись уже существует':String(e?.message).includes('FOREIGN KEY constraint')?'Объект используется другими записями':'Временная ошибка сервера');if(!e.status)console.error('market request failed',e?.message);return json({data:null,error:{message:msg}},e.status||500)}}};
