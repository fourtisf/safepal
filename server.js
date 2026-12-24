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
async function up(url,opt,ms=12000){const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);try{const r=await fetch(url,{...opt,signal:c.signal});if(!r.ok)throw Error('upstream '+r.status);return await r.json()}finally{clearTimeout(t)}}
// ---- harga CoinGecko lewat server: jawaban disimpan sebentar dan dipakai bersama semua perangkat
const CGK=process.env.COINGECKO_API_KEY||'',cgMem=new Map(),cgBusy=new Map();let cgRest=0;
function cgPath(p,q){const pick=(o,ks)=>{const u=new URLSearchParams();for(const[k,re]of Object.entries(ks)){const v=o.get(k);if(v===null)continue;if(!re.test(v))return null;u.set(k,v)}return u};let m,u;
 if(p==='coins/markets'){u=pick(q,{vs_currency:/^idr$/,order:/^market_cap_desc$/,per_page:/^\d{1,3}$/,page:/^1$/,ids:/^[\w.,-]{1,9000}$/,sparkline:/^true$/,price_change_percentage:/^1h,24h,7d$/});return u&&u.has('vs_currency')?{u:p+'?'+u,ttl:6e4}:null}
 if(m=/^coins\/([\w.-]{1,100})\/market_chart$/.exec(p)){u=pick(q,{vs_currency:/^idr$/,days:/^(1|7|30|90|365)$/});return u&&u.has('vs_currency')&&u.has('days')?{u:p+'?'+u,ttl:u.get('days')==='1'?3e5:u.get('days')==='365'?36e5:18e5}:null}
 if(p==='search'){u=pick(q,{query:/^.{1,60}$/});return u&&u.has('query')?{u:p+'?'+u,ttl:864e5}:null}return null}
async function cgGet(w){const old=cgMem.get(w.u);if(old&&Date.now()-old.t<w.ttl)return old.s;
 if(!cgBusy.has(w.u))cgBusy.set(w.u,(async()=>{if(Date.now()<cgRest)throw Error('upstream 429');try{const s=JSON.stringify(await up('https://api.coingecko.com/api/v3/'+w.u,{headers:{accept:'application/json',...(CGK?{'x-cg-demo-api-key':CGK}:{})}}));cgMem.delete(w.u);cgMem.set(w.u,{t:Date.now(),s});let n=0;for(const x of cgMem.values())n+=x.s.length;for(const[k,x]of cgMem){if(cgMem.size<=200&&n<=3e7)break;n-=x.s.length;cgMem.delete(k)}return s}catch(e){if(e.message==='upstream 429')cgRest=Date.now()+2e4;throw e}})().finally(()=>cgBusy.delete(w.u)));
 try{return await cgBusy.get(w.u)}catch(e){if(old&&Date.now()-old.t<w.ttl*10)return old.s;throw e}}
async function cg(res,p,q){const w=cgPath(p,q);if(!w)return send(res,400,{error:'data'});try{return send(res,200,await cgGet(w),{'content-type':'application/json'})}catch(e){return send(res,e.message==='upstream 429'?429:502,{error:'upstream'})}}
// ---- harga saham dari Yahoo Finance. Kunci IDX:BBCA untuk bursa Indonesia, US:AAPL untuk bursa Amerika
const SYM=/^(IDX:[A-Z0-9]{4,6}|US:[A-Z][A-Z0-9.]{0,9})$/,stMem=new Map(),stBusy=new Map();let stRest=0;
const ySym=k=>k==='FX:USDIDR'?'IDR=X':k.startsWith('IDX:')?k.slice(4)+'.JK':k.slice(3).replace('.','-');
async function yahoo(k,q){if(Date.now()<stRest)throw Error('upstream 429');let e;for(const h of['query1','query2'])try{const j=await up('https://'+h+'.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(ySym(k))+'?'+q,{headers:{accept:'application/json','user-agent':'Mozilla/5.0'}},5000),r=j.chart&&j.chart.result&&j.chart.result[0],m=r&&r.meta;if(!m||!(m.regularMarketPrice>0)||m.currency!==(k.startsWith('US:')?'USD':'IDR'))throw Error('upstream 404');const c=(r.indicators.quote[0]||{}).close||[];return{m,v:(r.timestamp||[]).map((t,i)=>[t*1000,c[i]]).filter(x=>x[1]>0)}}catch(x){e=x;if(x.message==='upstream 404')break}
 if(e.message==='upstream 429')stRest=Date.now()+12e4;throw e}
const stKeep=async(id,ttl,old,f)=>{const o=stMem.get(id);if(o&&Date.now()-o.t<ttl)return o.x;if(!stBusy.has(id))stBusy.set(id,f().then(x=>{stMem.delete(id);stMem.set(id,{t:Date.now(),x});while(stMem.size>300)stMem.delete(stMem.keys().next().value);return x}).finally(()=>stBusy.delete(id)));return stBusy.get(id).catch(e=>{if(o&&e.message!=='upstream 404'&&Date.now()-o.t<old)return o.x;throw e})};
// p harga, d perubahan dari penutupan sebelumnya (%), t waktu harga terakhir di bursa
const stock=k=>stKeep(k,18e4,864e5,async()=>{const{m,v}=await yahoo(k,'range=10d&interval=1d'),day=t=>Math.floor((t+(m.gmtoffset||0)*1000)/864e5),t=m.regularMarketTime*1000,b=v.filter(x=>day(x[0])<day(t)).pop();return{p:m.regularMarketPrice,d:b?(m.regularMarketPrice/b[1]-1)*100:0,t,n:String(m.longName||m.shortName||k.split(':')[1]).slice(0,60),c:m.currency}});
// Kurs harian, supaya harga lama saham Amerika memakai kurs pada tanggalnya
const fxHist=()=>stKeep('FX:USDIDR',216e5,1728e5,async()=>(await yahoo('FX:USDIDR','range=2y&interval=1d')).v);
const stockHist=(k,d)=>stKeep(k+'|'+d,d===1?3e5:18e5,216e5,async()=>{const n=Date.now(),a=n-d*864e5,{m,v}=await yahoo(k,'period1='+Math.floor((a-10*864e5)/1000)+'&period2='+Math.floor(n/1000)+'&interval='+(d===1?'15m':d<=30?'1h':'1d')),l=v.filter(x=>x[0]>a),b=v.filter(x=>x[0]<=a).pop();if(b)l.unshift([a,b[1]]);if(l.length)l.push([n,m.regularMarketPrice]);return{c:m.currency,v:l,...(m.currency==='USD'?{fx:(await fxHist()).filter(x=>x[0]>a-10*864e5)}:{})}});
const upErr=(res,e)=>{const c=/^upstream (404|429)$/.exec(e.message);send(res,c?+c[1]:502,{error:'upstream'})};
// ---- notifikasi harga lewat Telegram. Server hanya tahu batas harga, bukan jumlah aset
const TG=/^\d{6,12}:[\w-]{30,60}$/.test(process.env.TELEGRAM_BOT_TOKEN||'')?process.env.TELEGRAM_BOT_TOKEN:'',NF=path.join(DIR,'notif','notif.json'),NK=/^(gold:(antam|ubs|g24|spot)|cg:[a-z0-9._-]{1,100})$/i;
const BOT=TG.split(':')[0];let N={chat:0,bot:'',rules:[],id:0,gh:{}},nInfo={last:0,err:''},tgName='',pair=null,ticking=false;try{N={...N,...JSON.parse(fs.readFileSync(NF,'utf8'))}}catch(e){if(e.code!=='ENOENT')console.error('Notifikasi: daftar tidak terbaca')}
// Bot diganti: bot baru belum boleh mengirim pesan, jadi harus dihubungkan lagi
if(N.bot!==BOT)N.chat=0;
const nSave=()=>lock('notif',async()=>{await fsp.mkdir(path.dirname(NF),{recursive:true,mode:0o700});await fsp.writeFile(NF+'.tmp',JSON.stringify(N),{mode:0o600});await fsp.rename(NF+'.tmp',NF)});
const tg=async(m,b)=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),15000);try{const r=await fetch('https://api.telegram.org/bot'+TG+'/'+m,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b||{}),signal:c.signal}),j=await r.json().catch(()=>({}));if(!j.ok)throw Error('telegram '+(j.error_code||r.status));return j.result}catch(e){throw Error(/^telegram \d+$/.test(e.message)?e.message:'telegram tidak terjangkau')}finally{clearTimeout(t)}};
const rp=v=>'Rp'+v.toLocaleString('id-ID',{maximumFractionDigits:v<100?4:v<1e4?2:0}),pct=v=>Math.abs(v).toLocaleString('id-ID',{maximumFractionDigits:2})+'%';
const goldGet=async s=>{const c=gold.get(s);if(c&&Date.now()-c.t<9e5)return c.j;const j=await up(GOLD+s);if(!j.success)throw Error('kosong');gold.set(s,{t:Date.now(),j});return j};
// Harga dalam rupiah untuk semua kunci sekaligus: {kunci:{p,d,t}}. Yang gagal tidak ada di hasil
async function prices(ks){const o={},cgk=ks.filter(k=>k.startsWith('cg:')).map(k=>k.slice(3)),st=ks.filter(k=>SYM.test(k)),g=ks.filter(k=>k.startsWith('gold:')&&k!=='gold:spot'),kurs=()=>m.tether&&m.tether.p;cgk.push('tether');if(ks.includes('gold:spot'))cgk.push('pax-gold');
 const m={};try{for(const c of JSON.parse(await cgGet(cgPath('coins/markets',new URLSearchParams({vs_currency:'idr',per_page:'250',ids:[...new Set(cgk)].sort().join(',')})))))if(c.current_price>0)m[c.id]={p:c.current_price,d:typeof c.price_change_percentage_24h==='number'?c.price_change_percentage_24h:null,t:Date.parse(c.last_updated)||Date.now()}}catch(e){}
 for(const k of ks)if(k.startsWith('cg:')&&m[k.slice(3)])o[k]=m[k.slice(3)];if(m['pax-gold']&&ks.includes('gold:spot'))o['gold:spot']={...m['pax-gold'],p:m['pax-gold'].p/31.1034768};
 await Promise.all(st.map(k=>stock(k).then(q=>{const r=q.c==='USD'?kurs():1;if(r)o[k]={p:q.p*r,...(q.c==='USD'?{u:q.p}:{}),d:Date.now()-q.t<864e5?q.d:null,t:q.t,m:new Date(q.t).toISOString().slice(0,10)}},()=>{})));
 if(g.length)try{const j=await goldGet('galeri24');for(const k of g){const l=(j.data||[]).filter(x=>x.materialType==={antam:'ANTAM',ubs:'UBS',g24:'GALERI 24'}[k.slice(5)]&&x.weight>=1&&x.sellPrice>0).sort((a,b)=>a.weight-b.weight),x=l.find(y=>y.buybackPrice>0)||l[0];if(!x)continue;const p=(x.buybackPrice>0?x.buybackPrice:x.sellPrice)/x.weight,h=N.gh[k],day=String(x.recordedDate||'').slice(0,10);if(!(p>5e5&&p<2e7))continue;
  // Emas batangan: dibandingkan dengan harga hari pencatatan sebelumnya
  const near=(a,b)=>Date.parse(b)-Date.parse(a)<=4*864e5;if(!h||h.day<day)N.gh[k]={day,p,b:h&&near(h.day,day)?h.p:0};else if(h.day===day)h.p=p;const z=N.gh[k];o[k]={p,d:z.b&&Date.now()-Date.parse(z.day)<=4*864e5?(p/z.b-1)*100:null,t:Date.now(),m:z.day}}}catch(e){}
 for(const k in o)if(!o[k].u&&kurs())o[k].u=o[k].p/kurs();return o}
const px=(r,q)=>r.c==='USD'?q.u:q.p,uang=(r,v)=>r.c==='USD'?'$'+v.toLocaleString('id-ID',{maximumFractionDigits:v<1?8:2}):rp(v);
const hit=(r,q)=>r.k==='up'?px(r,q)>=r.v:r.k==='dn'?px(r,q)<=r.v:q.d!==null&&Math.abs(q.d)>=r.v&&(q.m?r.g!==q.m:Date.now()-(r.f||0)>=864e5);
const msg=(r,q)=>r.k==='mv'?`${r.n} ${q.d<0?'turun':'naik'} ${pct(q.d)} dalam sehari. Harga sekarang ${uang(r,px(r,q))}.`:`${r.n} ${r.k==='up'?'sudah naik ke':'sudah turun ke'} ${uang(r,px(r,q))}. Batas Anda ${uang(r,r.v)}.`;
async function tick(){if(ticking||!TG||!N.chat)return;const act=N.rules.filter(r=>r.k==='mv'||!r.f);if(!act.length)return;ticking=true;let ch=false;try{const chat=N.chat,P=await prices([...new Set(act.map(r=>r.s))]);nInfo.last=Date.now();for(const r of act){const q=P[r.s]&&px(r,P[r.s])?P[r.s]:null;r.x=q?0:(r.x||0)+1;if(!N.rules.includes(r)||N.chat!==chat)continue;
  // Pesan yang gagal terkirim disimpan dan dicoba lagi, walaupun harganya sudah berbalik
  const late=r.w;if(!late){if(!q||!hit(r,q))continue;r.w={t:msg(r,q),g:q.m||''};ch=true}try{await tg('sendMessage',{chat_id:chat,text:(late?'Pesan tertunda: ':'')+r.w.t});r.f=Date.now();r.g=r.w.g;delete r.w;nInfo.err='';ch=true}catch(e){nInfo.err=e.message;console.error('Notifikasi:',e.message)}}}catch(e){nInfo.err='gagal';console.error('Notifikasi:',e.message)}finally{ticking=false;if(ch||Object.keys(N.gh).length)await nSave().catch(e=>console.error('Notifikasi:',e.code||'gagal menyimpan'))}}
setInterval(tick,3e5);setTimeout(tick,15000);
// Menghubungkan: pengguna menekan Start di bot dengan kode sekali pakai, berlaku 10 menit
async function pairing(me){let off=0;while(pair===me&&Date.now()<me.end){try{for(const u of await tg('getUpdates',{offset:off,timeout:8,allowed_updates:['message']})){off=u.update_id+1;const m=u.message;if(pair===me&&m&&m.chat&&m.chat.type==='private'&&m.text==='/start '+me.code){N.chat=m.chat.id;N.bot=BOT;pair=null;nInfo.err='';await nSave();await tg('getUpdates',{offset:off,timeout:0}).catch(()=>{});await tg('sendMessage',{chat_id:N.chat,text:'Terhubung. Notifikasi harga akan dikirim ke sini.'}).catch(()=>{});return}}}catch(e){nInfo.err=e.message;await new Promise(r=>setTimeout(r,4000))}}if(pair===me)pair=null}
const nView=()=>({bot:!!TG,linked:!!N.chat,wait:!!pair,last:nInfo.last,err:nInfo.err,rules:N.rules.map(({id,s,n,k,v,c,f,x})=>({id,s,n,k,v,c:c||'IDR',f:f||0,x:x||0}))});
async function notif(req,res){if(req.method==='GET')return send(res,200,nView());if(req.method!=='POST')return send(res,405,{error:'method'});if(!TG)return send(res,503,{error:'bot'});const b=await read(req,2048)||{};
 if(b.op==='link'){try{if(!tgName)tgName=(await tg('getMe')).username}catch(e){return send(res,502,{error:e.message==='telegram 401'?'token':'telegram'})}pair={code:crypto.randomBytes(16).toString('hex'),end:Date.now()+6e5};pairing(pair);return send(res,200,{url:'https://t.me/'+tgName+'?start='+pair.code})}
 if(b.op==='unlink'){pair=null;N.chat=0}
 else if(b.op==='test'){if(!N.chat)return send(res,409,{error:'link'});try{await tg('sendMessage',{chat_id:N.chat,text:'Tes berhasil. Notifikasi harga sudah jalan.'});nInfo.err=''}catch(e){return send(res,502,{error:'telegram'})}return send(res,200,nView())}
 else if(b.op==='del')N.rules=N.rules.filter(r=>r.id!==b.id);
 else if(b.op==='add'){const s=String(b.s),v=+b.v,mv=b.k==='mv';if(!NK.test(s)&&!SYM.test(s)||!(v>0)||!isFinite(v)||mv&&(v<.5||v>90)||typeof b.n!=='string'||!b.n.trim())return send(res,400,{error:'data'});if(N.rules.length>=50)return send(res,409,{error:'penuh'});const r={c:b.c==='USD'?'USD':'IDR'},q=(await prices([s]))[s],p=q&&px(r,q);if(!p)return send(res,502,{error:'harga'});if(!mv&&v===p)return send(res,400,{error:'sama'});N.rules.push({id:++N.id,s,n:b.n.trim().replace(/\s+/g,' ').slice(0,60),k:mv?'mv':v>p?'up':'dn',v,c:r.c})}
 else return send(res,400,{error:'data'});
 await nSave();send(res,200,nView());if(b.op==='add')tick()}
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
 if(p==='/api/saham'&&req.method==='GET'){if(!allow(ip,'h',60))return send(res,429,{error:'limit'});const ks=[...new Set((url.searchParams.get('k')||'').split(','))].slice(0,60);if(!ks.every(k=>SYM.test(k)))return send(res,400,{error:'data'});const o={};await Promise.all(ks.map(k=>stock(k).then(q=>{o[k]=q},e=>{o[k]={e:e.message==='upstream 404'?404:502}})));return send(res,200,o)}
 if((m=/^\/api\/saham\/([A-Z0-9:.]{4,14})\/(1|7|30|90|365)$/.exec(p))&&SYM.test(m[1])&&req.method==='GET'){if(!allow(ip,'h',120))return send(res,429,{error:'limit'});try{return send(res,200,await stockHist(m[1],+m[2]))}catch(e){return upErr(res,e)}}
 if(p==='/api/notif'){if(!allow(ip,'t',60))return send(res,429,{error:'limit'});return notif(req,res)}
 // Sinkron otomatis: kode sinkron pemilik, hanya untuk yang sudah masuk. Yang pertama menyimpan menang, tidak bisa ditimpa
 if(p==='/api/akun'){if(!allow(ip,'k',60))return send(res,429,{error:'limit'});const f=path.join(DIR,'akun','akun.json');if(req.method==='GET'){const x=await load(f);return send(res,200,{code:x&&x.code||''})}
  if(req.method!=='POST')return send(res,405,{error:'method'});const b=await read(req,512);if(!b||typeof b.code!=='string'||!/^([A-HJ-NP-Z2-9]{5}-){3}[A-HJ-NP-Z2-9]{5}$/.test(b.code))return send(res,400,{error:'data'});
  return lock('akun',async()=>{const x=await load(f);if(x&&x.code)return send(res,200,{code:x.code});await fsp.mkdir(path.dirname(f),{recursive:true,mode:0o700});await fsp.writeFile(f+'.tmp',JSON.stringify({code:b.code}),{mode:0o600});await fsp.rename(f+'.tmp',f);send(res,200,{code:b.code})})}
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
