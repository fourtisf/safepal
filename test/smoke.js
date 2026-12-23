// Pemakaian: node test/smoke.js https://domain-anda.com [alamat_wallet_solana_publik]
'use strict';
const crypto=require('crypto'),B=(process.argv[2]||'http://127.0.0.1:3920').replace(/\/$/,''),W=process.argv[3]||'';let bad=0,warn=0;
const log=(s,n,x)=>{console.log(`${s.padEnd(6)} ${n}${x?' - '+x:''}`);if(s==='GAGAL')bad++;if(s==='CEK')warn++};
const go=async(n,f,soft)=>{try{log('OK',n,await f())}catch(e){log(soft?'CEK':'GAGAL',n,e.message)}};
const rq=(p,o={})=>fetch(B+p,{...o,signal:AbortSignal.timeout(20000)}),must=(c,m)=>{if(!c)throw Error(m)},J={'content-type':'application/json'};
(async()=>{
 await go('health',async()=>{const j=await(await rq('/api/health')).json();must(j.app==='portofolio','jawaban tidak sesuai')});
 await go('halaman utama',async()=>{const r=await rq('/'),t=await r.text();must(r.ok&&/Portofolio/.test(t)&&t.length>3e5,'halaman tidak lengkap');must(!/api-key=[0-9a-f-]{20,}/i.test(t),'ada API key di halaman');return(t.match(/>(v\d+)</)||[])[1]});
 await go('HTTPS',async()=>{must(B.startsWith('https://'),'belum HTTPS, sinkron tidak akan jalan')},!B.startsWith('https://'));
 await go('simpan dan baca sinkron',async()=>{const id=crypto.randomBytes(32).toString('hex'),d=crypto.randomBytes(64).toString('base64'),put=v=>rq('/api/vault/'+id,{method:'PUT',headers:J,body:JSON.stringify({v,d})});must((await rq('/api/vault/'+id)).status===404,'kode baru harus kosong');must((await put(0)).ok,'gagal simpan');must((await(await rq('/api/vault/'+id)).json()).d===d,'isi berbeda');must((await put(0)).status===409,'versi lama harus ditolak')});
 await go('.env dan server.js tertutup',async()=>{for(const p of['/.env','/server.js','/data/'])must((await rq(p)).status===404,p+' terbuka')});
 await go('metode Solana dibatasi',async()=>{const r=await rq('/api/solana',{method:'POST',headers:J,body:JSON.stringify({method:'sendTransaction',params:['So11111111111111111111111111111111111111112']})});must([400,503].includes(r.status),'status '+r.status)});
 await go('harga emas',async()=>{const j=await(await rq('/api/gold/galeri24')).json(),x=(j.data||[]).find(y=>y.materialType==='UBS'&&y.weight===1);must(x&&x.buybackPrice>5e5,'data emas kosong');return'UBS buyback Rp'+x.buybackPrice.toLocaleString('id-ID')+' ('+x.recordedDate+')'},true);
 const a=W||'So11111111111111111111111111111111111111112';
 await go('saldo SOL lewat Helius',async()=>{const r=await rq('/api/solana',{method:'POST',headers:J,body:JSON.stringify({method:'getBalance',params:[a]})});must(r.status!==503,'HELIUS_API_KEY belum diisi');const j=await r.json();must(j.result&&typeof j.result.value==='number','jawaban Helius tidak sesuai, status '+r.status);return W?j.result.value/1e9+' SOL':''},true);
 if(W)await go('token wallet lewat Helius',async()=>{const j=await(await rq('/api/solana',{method:'POST',headers:J,body:JSON.stringify({method:'getTokenAccountsByOwner',params:[a,{programId:'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'},{encoding:'jsonParsed'}]})})).json();must(j.result,'tidak ada hasil');return j.result.value.length+' akun token'},true);
 console.log(`\n${bad} gagal, ${warn} perlu dicek`);process.exit(bad?1:0)})();
