// Server Portofolio: tanpa dependensi, Node.js 18 ke atas.
'use strict';
const http=require('http'),fs=require('fs'),fsp=fs.promises,path=require('path'),crypto=require('crypto');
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
// ---- harga CoinGecko lewat server: jawaban disimpan sebentar dan dipakai bersama semua perangkat
const CGK=process.env.COINGECKO_API_KEY||'',cgMem=new Map(),cgBusy=new Map();let cgRest=0;
function cgPath(p,q){const pick=(o,ks)=>{const u=new URLSearchParams();for(const[k,re]of Object.entries(ks)){const v=o.get(k);if(v===null)continue;if(!re.test(v))return null;u.set(k,v)}return u};let m,u;
 if(p==='coins/markets'){u=pick(q,{vs_currency:/^idr$/,order:/^market_cap_desc$/,per_page:/^\d{1,3}$/,page:/^1$/,ids:/^[\w.,-]{1,9000}$/,sparkline:/^true$/,price_change_percentage:/^1h,24h,7d$/});return u&&u.has('vs_currency')?{u:p+'?'+u,ttl:6e4}:null}
 if(m=/^coins\/([\w.-]{1,100})\/market_chart$/.exec(p)){u=pick(q,{vs_currency:/^idr$/,days:/^(1|7|30|90|365)$/});return u&&u.has('vs_currency')&&u.has('days')?{u:p+'?'+u,ttl:u.get('days')==='1'?3e5:u.get('days')==='365'?36e5:18e5}:null}
 if(p==='search'){u=pick(q,{query:/^.{1,60}$/});return u&&u.has('query')?{u:p+'?'+u,ttl:864e5}:null}return null}
async function cg(res,p,q){const w=cgPath(p,q);if(!w)return send(res,400,{error:'data'});const old=cgMem.get(w.u),json={'content-type':'application/json'};if(old&&Date.now()-old.t<w.ttl)return send(res,200,old.s,json);
 if(!cgBusy.has(w.u))cgBusy.set(w.u,(async()=>{if(Date.now()<cgRest)throw Error('upstream 429');try{const s=JSON.stringify(await up('https://api.coingecko.com/api/v3/'+w.u,{headers:{accept:'application/json',...(CGK?{'x-cg-demo-api-key':CGK}:{})}}));cgMem.delete(w.u);cgMem.set(w.u,{t:Date.now(),s});let n=0;for(const x of cgMem.values())n+=x.s.length;for(const[k,x]of cgMem){if(cgMem.size<=200&&n<=3e7)break;n-=x.s.length;cgMem.delete(k)}return s}catch(e){if(e.message==='upstream 429')cgRest=Date.now()+2e4;throw e}})().finally(()=>cgBusy.delete(w.u)));
 try{return send(res,200,await cgBusy.get(w.u),json)}catch(e){if(old&&Date.now()-old.t<w.ttl*10)return send(res,200,old.s,json);return send(res,e.message==='upstream 429'?429:502,{error:'upstream'})}}
// ---- pintu masuk: tanpa link rahasia semua terlihat kosong, dengan link diminta PIN
const LINK=/^[A-Za-z0-9_-]{20,}$/.test(process.env.SECRET_LINK||'')?process.env.SECRET_LINK:'',PIN=/^\d{6,12}$/.test(process.env.SITE_PIN||'')?process.env.SITE_PIN:'',OPEN=!!(LINK&&PIN),DAYS=7;
if(!OPEN)console.error('SECRET_LINK atau SITE_PIN belum diisi di .env, jadi website tertutup untuk semua orang.');
const sha=s=>crypto.createHash('sha256').update(s).digest(),same=(a,b)=>crypto.timingSafeEqual(sha(a),sha(b)),mac=x=>crypto.createHmac('sha256',LINK+'|'+PIN).update(x).digest('base64url');
const ticket=()=>{const e=String(Date.now()+DAYS*864e5);return'__Host-masuk='+e+'.'+mac(e)+'; Path=/; Max-Age='+DAYS*86400+'; HttpOnly; Secure; SameSite=Lax'};
const inside=req=>{const m=/(?:^|;\s*)__Host-masuk=(\d{13})\.([\w-]{43})(?:;|$)/.exec(req.headers.cookie||'');return OPEN&&!!m&&same(m[2],mac(m[1]))&&+m[1]>Date.now()};
// Salah PIN: 5 kali per alamat dalam 15 menit, 20 kali dari semua alamat dalam 1 jam
const miss=new Map(),missed=(k,ms)=>{const a=(miss.get(k)||[]).filter(t=>Date.now()-t<ms);a.length?miss.set(k,a):miss.delete(k);return a.length},shut=ip=>missed('ip'+ip,9e5)>=5||missed('semua',36e5)>=20;
setInterval(()=>{for(const k of miss.keys())missed(k,k==='semua'?36e5:9e5)},6e5).unref();
const NOBOT={'x-robots-tag':'noindex, nofollow'},blank=res=>send(res,404,'<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width"><title></title></head><body></body></html>',NOBOT);
// Dipasang sebagai aplikasi: ikon dan keterangan hanya tersedia di bawah link rahasia
const ICONS=['ikon-180.png','ikon-192.png','ikon-512.png','ikon-maskable.png'];
const pwa=()=>`<link rel="manifest" href="/${LINK}/app.webmanifest"><link rel="apple-touch-icon" href="/${LINK}/ikon-180.png"><link rel="icon" type="image/png" href="/${LINK}/ikon-192.png">`;
async function part(res,f){const h={...NOBOT,'cache-control':'private, max-age=86400'};if(f==='app.webmanifest'){const i=(s,n,p)=>({src:'/'+LINK+'/'+n,sizes:s+'x'+s,type:'image/png',purpose:p});return send(res,200,JSON.stringify({id:'/portofolio',name:'Portofolio',short_name:'Portofolio',lang:'id',start_url:'/'+LINK,scope:'/',display:'standalone',background_color:'#ffffff',theme_color:'#ffffff',icons:[i(192,'ikon-192.png','any'),i(512,'ikon-512.png','any'),i(512,'ikon-maskable.png','maskable')]}),{...h,'content-type':'application/manifest+json','cache-control':'no-store'})}
 if(!ICONS.includes(f))return blank(res);const b=await fsp.readFile(path.join(__dirname,'public',f));res.writeHead(200,{...h,'content-type':'image/png','x-content-type-options':'nosniff'});res.end(b)}
const pinPage=(res,code,msg,h)=>send(res,code,`<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PIN</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui,sans-serif;color:#10131a;background:#fff}form{width:240px;text-align:center}label{display:block;font-weight:600;margin-bottom:14px}input,button{box-sizing:border-box;width:100%;height:50px;border-radius:10px;font:inherit}input{border:1px solid #cfd4dd;text-align:center;font-size:22px;letter-spacing:.35em}button{margin-top:12px;border:0;background:#10131a;color:#fff;font-weight:600;cursor:pointer}p{min-height:22px;margin:14px 0 0;color:#c02532;font-size:14px}@media(prefers-color-scheme:dark){body{background:#0f1217;color:#e9ecf2}input{background:#161a21;border-color:#3d4553;color:inherit}button{background:#e9ecf2;color:#11141b}p{color:#f2727c}}</style>${pwa()}</head><body><form method="post"><label for="pin">Masukkan PIN</label><input id="pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="off" required autofocus><button>Buka</button><p role="alert">${msg}</p></form></body></html>`,{...NOBOT,...h});
const form=req=>new Promise((ok,no)=>{let s='';req.on('data',c=>{s+=c;if(s.length>200){no(Object.assign(Error('besar'),{code:413}));req.destroy()}});req.on('end',()=>ok(new URLSearchParams(s)));req.on('error',no)});
async function door(req,res,ip){if(req.method==='POST'){if(shut(ip))return pinPage(res,429,'Terlalu banyak salah. Coba lagi nanti.');const p=(await form(req)).get('pin')||'';if(shut(ip))return pinPage(res,429,'Terlalu banyak salah. Coba lagi nanti.');
  if(!same(p,PIN)){for(const k of['ip'+ip,'semua'])miss.set(k,[...(miss.get(k)||[]),Date.now()]);return pinPage(res,403,'PIN salah.')}
  miss.delete('ip'+ip);return send(res,303,'',{location:'/'+LINK,'set-cookie':ticket()})}
 if(req.method!=='GET'&&req.method!=='HEAD')return blank(res);
 return inside(req)?send(res,200,(await fsp.readFile(PAGE,'utf8')).replace('<!--PWA-->',pwa),{...NOBOT,'set-cookie':ticket()}):pinPage(res,200,'')}
async function handle(req,res){const ip=PROXY?String(req.headers['x-forwarded-for']||'').split(',').pop().trim()||req.socket.remoteAddress:req.socket.remoteAddress,url=new URL(req.url,'http://x'),p=url.pathname;let m;
 // Pemeriksaan dari dalam VPS (tidak lewat Nginx) tetap boleh
 if(p==='/api/health'&&!req.headers['x-forwarded-for'])return send(res,200,{app:'portofolio'});
 if(OPEN&&same(p.replace(/\/$/,''),'/'+LINK))return door(req,res,ip);
 if(OPEN&&req.method==='GET'&&(m=/^\/([\w-]{20,})\/([\w.-]{1,30})$/.exec(p))&&same(m[1],LINK))return part(res,m[2]);
 if(!inside(req))return blank(res);
 if(p==='/api/keluar'&&req.method==='POST')return send(res,200,{ok:true},{'set-cookie':'__Host-masuk=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax'});
 if(p.startsWith('/api/cg/')&&req.method==='GET'){if(!allow(ip,'c',150))return send(res,429,{error:'limit'});return cg(res,p.slice(8),url.searchParams)}
 if(p==='/api/health')return send(res,200,{app:'portofolio'});
 if(m=/^\/api\/vault\/([0-9a-f]{64})$/.exec(p)){if(!allow(ip,'v',120))return send(res,429,{error:'limit'});const f=path.join(DIR,m[1]+'.json');
  if(req.method==='GET'){const x=await load(f);return x?send(res,200,x):send(res,404,{error:'none'})}
  if(req.method==='PUT'){const b=await read(req,LIM);if(!b||!Number.isInteger(b.v)||typeof b.d!=='string'||!/^[A-Za-z0-9+/]{24,}={0,2}$/.test(b.d))return send(res,400,{error:'data'});
   return lock(m[1],async()=>{const x=await load(f);if((x?x.v:0)!==b.v)return send(res,409,{error:'versi'});if(!x&&count>=MAXV)return send(res,507,{error:'penuh'});if(!x&&!allow(ip,'n',10))return send(res,429,{error:'limit'});const n={v:b.v+1,d:b.d},t=f+'.tmp';await fsp.writeFile(t,JSON.stringify(n),{mode:0o600});await fsp.rename(t,f);if(!x)count++;send(res,200,{v:n.v})})}
  return send(res,405,{error:'method'})}
 if(p==='/api/solana'&&req.method==='POST'){if(!KEY)return send(res,503,{error:'key'});if(!allow(ip,'s',60))return send(res,429,{error:'limit'});const b=await read(req,2048),a=b&&b.params;
  if(!b||!['getBalance','getTokenAccountsByOwner'].includes(b.method)||!Array.isArray(a)||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a[0]))return send(res,400,{error:'data'});
  try{return send(res,200,await up('https://mainnet.helius-rpc.com/?api-key='+KEY,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:b.method,params:a.slice(0,3)})}))}catch(e){console.error('Helius:',e.message);return send(res,502,{error:'upstream'})}}
 if(m=/^\/api\/gold\/(galeri24|hartadinataabadi)$/.exec(p)){if(!allow(ip,'g',30))return send(res,429,{error:'limit'});const c=gold.get(m[1]);if(c&&Date.now()-c.t<9e5)return send(res,200,c.j);try{const j=await up(GOLD+m[1]);if(!j.success)throw Error('kosong');gold.set(m[1],{t:Date.now(),j});return send(res,200,j)}catch(e){return c?send(res,200,c.j):send(res,502,{error:'upstream'})}}
 blank(res)}
http.createServer((q,s)=>handle(q,s).catch(e=>{if(!s.headersSent)send(s,e.code>=400&&e.code<600?e.code:500,{error:'gagal'});if(!(e.code>=400))console.error(e.message)})).listen(PORT,HOST,()=>console.log(`Portofolio jalan di http://${HOST}:${PORT}`));
