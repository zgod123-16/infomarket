'use strict';
// Thin same-origin client. The server owns every authorization decision.
(()=> {
async function api(path,body,method=body===undefined?'GET':'POST',headers={}) {
 try {const response=await fetch(path,{method,credentials:'same-origin',headers:body===undefined?headers:{'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 const result=await response.json();return response.ok?result:{error:{message:result.error?.message||'Ошибка сервера'}};
 } catch {return {error:{message:'Не удалось связаться с InfoMarket. Проверьте соединение.'}};}
}
class Query {
 constructor(table){this.args={table,filters:[],limit:250,shape:'many',head:false,columns:'*'}}
 select(columns='*',opts={}){this.args.columns=columns;this.args.head=!!opts.head;this.args.count=opts.count==='exact';return this}
 filter(k,op,v){this.args.filters.push({k,op,v});return this}
 eq(k,v){return this.filter(k,'eq',v)} neq(k,v){return this.filter(k,'neq',v)} is(k,v){return this.filter(k,'is',v)} in(k,v){return this.filter(k,'in',v)}
 or(expression){this.args.or=expression;return this}
 order(k,options={}){this.args.order={k,asc:options.ascending!==false};return this}
 limit(n){this.args.limit=n;return this}
 maybeSingle(){this.args.shape='maybe';return this}
 single(){this.args.shape='single';return this}
 then(ok,fail){return api('/api/query',this.args).then(ok,fail)}
}
window.InfoMarketClient={
 from:table=>new Query(table),
 rpc:(name,args={})=>api('/api/action',{name,args}),
 auth:{
 getSession:async()=>{const r=await api('/api/session');if(r.error)return r;window.marketIdentity=r.data.identity;return {data:{session:r.data.user?{user:r.data.user}:null},error:null}},
 signOut:async()=>{location.href='/signout-with-chatgpt?return_to=%2F';return {data:null,error:null}}
 },
 storage:{from:bucket=>({
 getPublicUrl:path=>({data:{publicUrl:location.origin+'/api/file?bucket='+encodeURIComponent(bucket)+'&path='+encodeURIComponent(path)}}),
 upload:async(path,file,opts)=>{try{const response=await fetch('/api/upload?bucket='+encodeURIComponent(bucket)+'&path='+encodeURIComponent(path),{method:'POST',credentials:'same-origin',headers:{'Content-Type':opts.contentType||file.type},body:file});return await response.json()}catch{return {error:{message:'Ошибка загрузки файла'}}}},
 createSignedUrl:async(path)=>api('/api/file-url',{bucket,path})
 })},
 changes:()=>api('/api/changes')
};
})();
