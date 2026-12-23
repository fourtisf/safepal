// Pemakaian: node test/smoke.js https://domain-anda.com [alamat_wallet_solana_publik]
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto'),B=(process.argv[2]||'http://127.0.0.1:3920').replace(/\/$/,''),W=process.argv[3]||'';let bad=0,warn=0,CK='';
// Link dan PIN dibaca dari .env di server, tidak pernah dicetak
const E={};try{for(const l of fs.readFileSync(process.env.ENV_FILE||path.join(__dirname,'..','.env'),'utf8').split(/\r?\n/)){const m=/^([A-Z_]+)=(.*)$/.exec(l);if(m)E[m[1]]=m[2].trim()}}catch(e){}
const LINK=process.env.SECRET_LINK||E.SECRET_LINK||'',PIN=process.env.SITE_PIN||E.SITE_PIN||'';
const log=(s,n,x)=>{console.log(`${s.padEnd(6)} ${n}${x?' - '+x:''}`);if(s==='GAGAL')bad++;if(s==='CEK')warn++};
const go=async(n,f,soft)=>{try{log('OK',n,await f())}catch(e){log(soft?'CEK':'GAGAL',n,e.message)}};
const rq=(p,o={})=>fetch(B+p,{...o,headers:{...o.headers,...(CK?{cookie:CK}:{})},signal:AbortSignal.timeout(20000)}),must=(c,m)=>{if(!c)throw Error(m)},J={'content-type':'application/json'};
(async()=>{
 await go('tanpa link terlihat kosong',async()=>{for(const p of['/','/index.html','/api/gold/galeri24','/api/vault/'+'0'.repeat(64)]){const r=await rq(p),t=await r.text();must(r.status===404&&!/Portofolio|PIN|error/.test(t),p+' terlihat')}});
 await go('link meminta PIN',async()=>{must(LINK&&PIN,'SECRET_LINK atau SITE_PIN belum diisi di .env');const r=await rq('/'+LINK),t=await r.text();must(r.ok&&/Masukkan PIN/.test(t)&&!/Portofolio/.test(t),'halaman PIN tidak muncul')});
 await go('masuk dengan PIN',async()=>{const r=await rq('/'+LINK,{method:'POST',redirect:'manual',body:new URLSearchParams({pin:PIN})});must(r.status===303,'PIN ditolak, status '+r.status);CK=(r.headers.get('set-cookie')||'').split(';')[0];must(CK,'tidak ada tanda masuk')});
 await go('health',async()=>{const j=await(await rq('/api/health')).json();must(j.app==='portofolio','jawaban tidak sesuai')});
 await go('halaman utama',async()=>{const r=await rq('/'+LINK),t=await r.text();must(r.ok&&/Portofolio/.test(t)&&t.length>3e5,'halaman tidak lengkap');must(!/api-key=[0-9a-f-]{20,}/i.test(t),'ada API key di halaman');return(t.match(/>(v\d+)</)||[])[1]});
 await go('harga lewat server',async()=>{const r=await rq('/api/cg/coins/markets?vs_currency=idr&per_page=100&page=1&order=market_cap_desc');must(r.ok,'status '+r.status);const j=await r.json();must(j.length>50&&j[0].current_price>0,'data kosong');return j.length+' koin'},true);
 await go('siap dipasang sebagai aplikasi',async()=>{const m=await(await rq('/'+LINK+'/app.webmanifest')).json();for(const i of m.icons)must((await rq(i.src)).ok,'ikon tidak ada')});
 await go('HTTPS',async()=>{must(B.startsWith('https://'),'belum HTTPS, sinkron tidak akan jalan')},!B.startsWith('https://'));
 await go('simpan dan baca sinkron',async()=>{const id=crypto.randomBytes(32).toString('hex'),d=crypto.randomBytes(64).toString('base64'),put=v=>rq('/api/vault/'+id,{method:'PUT',headers:J,body:JSON.stringify({v,d})});must((await rq('/api/vault/'+id)).status===404,'kode baru harus kosong');must((await put(0)).ok,'gagal simpan');must((await(await rq('/api/vault/'+id)).json()).d===d,'isi berbeda');must((await put(0)).status===409,'versi lama harus ditolak')});
 await go('.env dan server.js tertutup',async()=>{for(const p of['/.env','/server.js','/data/'])must((await rq(p)).status===404,p+' terbuka')});
 await go('metode Solana dibatasi',async()=>{const r=await rq('/api/solana',{method:'POST',headers:J,body:JSON.stringify({method:'sendTransaction',params:['So11111111111111111111111111111111111111112']})});must([400,503].includes(r.status),'status '+r.status)});
 await go('harga emas',async()=>{const j=await(await rq('/api/gold/galeri24')).json(),x=(j.data||[]).find(y=>y.materialType==='UBS'&&y.weight===1);must(x&&x.buybackPrice>5e5,'data emas kosong');return'UBS buyback Rp'+x.buybackPrice.toLocaleString('id-ID')+' ('+x.recordedDate+')'},true);
 await go('harga saham',async()=>{const j=await(await rq('/api/saham?k=IDX:BBCA,US:AAPL')).json(),a=j['IDX:BBCA'],b=j['US:AAPL'];must(a&&a.p>0&&b&&b.p>0,'Yahoo Finance belum menjawab');return'BBCA Rp'+a.p.toLocaleString('id-ID')+', AAPL $'+b.p},true);
 await go('notifikasi Telegram',async()=>{const j=await(await rq('/api/notif')).json();must(j.bot,'token bot belum diisi');return j.linked?'terhubung':'belum dihubungkan dari website'},true);
 const a=W||'So11111111111111111111111111111111111111112';
 await go('saldo SOL lewat Helius',async()=>{const r=await rq('/api/solana',{method:'POST',headers:J,body:JSON.stringify({method:'getBalance',params:[a]})});must(r.status!==503,'HELIUS_API_KEY belum diisi');const j=await r.json();must(j.result&&typeof j.result.value==='number','jawaban Helius tidak sesuai, status '+r.status);return W?j.result.value/1e9+' SOL':''},true);
 if(W)await go('token wallet lewat Helius',async()=>{const j=await(await rq('/api/solana',{method:'POST',headers:J,body:JSON.stringify({method:'getTokenAccountsByOwner',params:[a,{programId:'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'},{encoding:'jsonParsed'}]})})).json();must(j.result,'tidak ada hasil');return j.result.value.length+' akun token'},true);
 console.log(`\n${bad} gagal, ${warn} perlu dicek`);process.exit(bad?1:0)})();
