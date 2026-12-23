// Server Portofolio: tanpa dependensi, Node.js 18 ke atas.
'use strict';
const http=require('http'),fs=require('fs'),fsp=fs.promises,path=require('path');
// Baca file .env sederhana (NAMA=nilai). Variabel yang sudah ada tidak ditimpa.
try{for(const l of fs.readFileSync(process.env.ENV_FILE||path.join(__dirname,'.env'),'utf8').split(/\r?\n/)){const m=/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(l);if(m&&process.env[m[1]]===undefined)process.env[m[1]]=m[2].replace(/^(["'])(.*)\1$/,'$2')}}catch(e){if(e.code!=='ENOENT')throw e}
const PORT=+process.env.PORT||3000,HOST=process.env.HOST||'127.0.0.1',KEY=process.env.HELIUS_API_KEY||'',DIR=path.resolve(process.env.DATA_DIR||path.join(__dirname,'data')),PROXY=process.env.TRUST_PROXY==='1',MAXV=+process.env.MAX_VAULTS||20000;
const PAGE=path.join(__dirname,'public','index.html'),LIM=700*1024;
fs.mkdirSync(DIR,{recursive:true,mode:0o700});let count=fs.readdirSync(DIR).filter(f=>f.endsWith('.json')).length;
const hits=new Map();setInterval(()=>hits.clear(),60000).unref();
const allow=(ip,k,n)=>{const x=k+ip,c=(hits.get(x)||0)+1;hits.set(x,c);return c<=n};
const send=(res,code,body,h={})=>{const j=typeof body!=='string';res.writeHead(code,{'content-type':j?'application/json':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY',...h});res.end(j?JSON.stringify(body):body)};
const read=(req,max)=>new Promise((ok,no)=>{let n=0;const a=[];req.on('data',c=>{n+=c.length;if(n>max){no(Object.assign(Error('besar'),{code:413}));req.destroy()}else a.push(c)});req.on('end',()=>{try{ok(JSON.parse(Buffer.concat(a).toString('utf8')))}catch(e){no(Object.assign(Error('json'),{code:400}))}});req.on('error',no)});
const locks=new Map();const lock=(id,f)=>{const p=(locks.get(id)||Promise.resolve()).then(f,f);locks.set(id,p);p.catch(()=>{}).finally(()=>{if(locks.get(id)===p)locks.delete(id)});return p};
const load=async f=>{try{return JSON.parse(await fsp.readFile(f,'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}};
const gold=new Map(),GOLD='https://logam-mulia-api.iamutaki.workers.dev/api/prices/';
async function up(url,opt){const c=new AbortController(),t=setTimeout(()=>c.abort(),12000);try{const r=await fetch(url,{...opt,signal:c.signal});if(!r.ok)throw Error('upstream '+r.status);return await r.json()}finally{clearTimeout(t)}}
async function handle(req,res){const ip=PROXY?String(req.headers['x-forwarded-for']||'').split(',').pop().trim()||req.socket.remoteAddress:req.socket.remoteAddress,p=new URL(req.url,'http://x').pathname;let m;
 if(p==='/api/health')return send(res,200,{app:'portofolio'});
 if(m=/^\/api\/vault\/([0-9a-f]{64})$/.exec(p)){if(!allow(ip,'v',120))return send(res,429,{error:'limit'});const f=path.join(DIR,m[1]+'.json');
  if(req.method==='GET'){const x=await load(f);return x?send(res,200,x):send(res,404,{error:'none'})}
  if(req.method==='PUT'){const b=await read(req,LIM);if(!b||!Number.isInteger(b.v)||typeof b.d!=='string'||!/^[A-Za-z0-9+/]{24,}={0,2}$/.test(b.d))return send(res,400,{error:'data'});
   return lock(m[1],async()=>{const x=await load(f);if((x?x.v:0)!==b.v)return send(res,409,{error:'versi'});if(!x&&count>=MAXV)return send(res,507,{error:'penuh'});if(!x&&!allow(ip,'n',10))return send(res,429,{error:'limit'});const n={v:b.v+1,d:b.d},t=f+'.tmp';await fsp.writeFile(t,JSON.stringify(n),{mode:0o600});await fsp.rename(t,f);if(!x)count++;send(res,200,{v:n.v})})}
  return send(res,405,{error:'method'})}
 if(p==='/api/solana'&&req.method==='POST'){if(!KEY)return send(res,503,{error:'key'});if(!allow(ip,'s',60))return send(res,429,{error:'limit'});const b=await read(req,2048),a=b&&b.params;
  if(!b||!['getBalance','getTokenAccountsByOwner'].includes(b.method)||!Array.isArray(a)||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a[0]))return send(res,400,{error:'data'});
  try{return send(res,200,await up('https://mainnet.helius-rpc.com/?api-key='+KEY,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:b.method,params:a.slice(0,3)})}))}catch(e){return send(res,502,{error:'upstream'})}}
 if(m=/^\/api\/gold\/(galeri24|hartadinataabadi)$/.exec(p)){if(!allow(ip,'g',30))return send(res,429,{error:'limit'});const c=gold.get(m[1]);if(c&&Date.now()-c.t<9e5)return send(res,200,c.j);try{const j=await up(GOLD+m[1]);if(!j.success)throw Error('kosong');gold.set(m[1],{t:Date.now(),j});return send(res,200,j)}catch(e){return c?send(res,200,c.j):send(res,502,{error:'upstream'})}}
 if((p==='/'||p==='/index.html')&&(req.method==='GET'||req.method==='HEAD'))return send(res,200,await fsp.readFile(PAGE,'utf8'),{'cache-control':'no-cache'});
 send(res,404,{error:'none'})}
http.createServer((q,s)=>handle(q,s).catch(e=>{if(!s.headersSent)send(s,e.code>=400&&e.code<600?e.code:500,{error:'gagal'});if(!(e.code>=400))console.error(e.message)})).listen(PORT,HOST,()=>console.log(`Portofolio jalan di http://${HOST}:${PORT}`));
