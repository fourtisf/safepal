#!/usr/bin/env bash
# Pasang atau perbarui Portofolio di VPS. Pemakaian: bash deploy/pasang.sh DOMAIN [--ganti-pin] [--ganti-link] [--ganti-key] [--ganti-bot]
# Aman dijalankan ulang. Tidak menyentuh proyek lain di VPS ini.
set -euo pipefail
DOMAIN=${1:-}; OPT=" ${*:2} "; APP=/var/www/portofolio; DATA=/var/lib/portofolio; NAME=portofolio
SITE=/etc/nginx/sites-available/$NAME; ENABLED=/etc/nginx/sites-enabled/$NAME
SRC=$(cd "$(dirname "$0")/.." && pwd)
ok(){ echo "[OK] $*"; }; info(){ echo "[..] $*"; }; stop(){ echo "[BERHENTI] $*" >&2; exit 1; }

# 1. Periksa dulu, belum mengubah apa pun
[[ $DOMAIN =~ ^[a-z0-9.-]+\.[a-z]+$ ]] || stop "Tulis domainnya, contoh: bash deploy/pasang.sh safepal.si"
[ "$(id -u)" = 0 ] || stop "Jalankan sebagai root."
for c in node pm2 nginx curl ss; do command -v $c >/dev/null || stop "Program '$c' tidak ditemukan di VPS ini. Belum ada yang diubah."; done
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] || stop "Node.js $(node -v) terlalu lama, perlu versi 18 ke atas."
[ -d /etc/nginx/sites-enabled ] || stop "Folder /etc/nginx/sites-enabled tidak ada."
nginx -t 2>/dev/null || stop "Konfigurasi Nginx yang ada sudah bermasalah. Periksa dengan: nginx -t"
if [ ! -e "$SITE" ]; then
  [ ! -e "$ENABLED" ] || stop "$ENABLED sudah ada dan bukan milik skrip ini."
  USED=$(nginx -T 2>/dev/null | sed 's/#.*//' | tr '\n' ' ' | grep -oE 'server_name[[:space:]][^;]*' | tr -s '[:space:]' '\n' | grep -xF -e "$DOMAIN" -e "www.$DOMAIN" || true)
  if [ -n "$USED" ]; then stop "$DOMAIN sudah dipakai konfigurasi Nginx lain. Belum ada yang diubah."; fi
fi
if [ -d "$APP" ] && ! grep -q portofolio-server "$APP/package.json" 2>/dev/null && [ -n "$(ls -A "$APP")" ]; then stop "$APP sudah berisi proyek lain."; fi
OWNED=$(pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const i=s.indexOf("[{");const a=i<0?[]:JSON.parse(s.slice(i));const p=a.find(x=>x.name===process.argv[1]);console.log(p?p.pm2_env.pm_cwd:"")})' $NAME)
[ -z "$OWNED" ] || [ "$OWNED" = "$APP" ] || stop "Sudah ada proses PM2 lain bernama $NAME di $OWNED."
IPS=" $(hostname -I) "
at(){ local i; i=$(getent ahostsv4 "$1" | awk 'NR==1{print $1}') || true; [ -n "$i" ] && [[ $IPS == *" $i "* ]]; }
at "$DOMAIN" || stop "DNS $DOMAIN belum mengarah ke VPS ini."
val(){ sed -n "s/^$1=//p" "$APP/.env" 2>/dev/null | tail -1 || true; }
PIN=$(val SITE_PIN); LINK=$(val SECRET_LINK)
if [[ $OPT == *" --ganti-pin "* ]]; then PIN=; fi
if [[ $OPT == *" --ganti-link "* ]]; then LINK=; fi
if [ -z "$PIN" ]; then
  [ -t 0 ] || stop "PIN belum diatur. Jalankan langsung di terminal. Belum ada yang diubah."
  read -rsp "Buat PIN website, 6 sampai 12 angka (tidak terlihat di layar), lalu Enter: " PIN; echo
  [[ $PIN =~ ^[0-9]{6,12}$ ]] || stop "PIN harus 6 sampai 12 angka. Belum ada yang diubah."
  read -rsp "Ketik PIN sekali lagi: " PIN2; echo
  [ "$PIN" = "$PIN2" ] || stop "PIN tidak sama. Belum ada yang diubah."
fi
[ -n "$LINK" ] || LINK=$(node -p 'require("crypto").randomBytes(18).toString("hex")')
CERT=(-d "$DOMAIN"); NAMES=$DOMAIN
if at "www.$DOMAIN"; then CERT+=(-d "www.$DOMAIN"); NAMES="$DOMAIN www.$DOMAIN"; fi
ok "Pemeriksaan lolos: $NAMES"

# 2. Salin file dan siapkan data
mkdir -p "$APP" "$DATA"; chmod 700 "$DATA"
[ ! -f "$APP/public/index.html" ] || cp "$APP/public/index.html" "$APP/index-sebelumnya.html"
tar -C "$SRC" --exclude=.git --exclude=.env --exclude=./data -cf - . | tar -C "$APP" --no-same-owner -xf -
if [ ! -f "$APP/.env" ]; then
  PORT=; BUSY=" $(ss -ltnH | awk '{sub(/.*:/,"",$4); printf "%s ", $4}')"; for p in $(seq 3920 3949); do if [[ $BUSY != *" $p "* ]]; then PORT=$p; break; fi; done
  [ -n "$PORT" ] || stop "Tidak ada port kosong antara 3920 dan 3949."
  (umask 077; sed "s/^PORT=.*/PORT=$PORT/" "$APP/.env.example" > "$APP/.env")
fi
chmod 600 "$APP/.env"
put(){ if grep -q "^$1=" "$APP/.env"; then sed -i "s/^$1=.*/$1=$2/" "$APP/.env"; else [ -z "$(tail -c1 "$APP/.env")" ] || echo >> "$APP/.env"; echo "$1=$2" >> "$APP/.env"; fi; }
put SITE_PIN "$PIN"; put SECRET_LINK "$LINK"
if [[ $OPT == *" --ganti-key "* ]]; then put HELIUS_API_KEY ""; fi
if [[ $OPT == *" --ganti-bot "* ]]; then put TELEGRAM_BOT_TOKEN ""; fi
PORT=$(sed -n 's/^PORT=//p' "$APP/.env")
if [ -t 0 ] && grep -q '^HELIUS_API_KEY=$' "$APP/.env"; then
  read -rsp "Tempel key Helius BARU lalu Enter (tidak terlihat di layar; Enter saja untuk melewati): " K; echo
  K=${K//[[:space:]]/}
  if [[ $K =~ ^[A-Za-z0-9-]{8,80}$ ]]; then sed -i "s/^HELIUS_API_KEY=\$/HELIUS_API_KEY=$K/" "$APP/.env"; ok "Key tersimpan di server"; elif [ -n "$K" ]; then info "Bentuk key tidak dikenali, dilewati."; fi
  unset K
fi
if [ -t 0 ] && [ -z "$(val TELEGRAM_BOT_TOKEN)" ]; then
  read -rsp "Tempel token bot Telegram untuk notifikasi harga lalu Enter (tidak terlihat di layar; Enter saja untuk melewati): " K; echo
  K=${K//[[:space:]]/}
  if [[ $K =~ ^[0-9]{6,12}:[A-Za-z0-9_-]{30,60}$ ]]; then put TELEGRAM_BOT_TOKEN "$K"; ok "Token bot tersimpan di server"; elif [ -n "$K" ]; then info "Bentuk token tidak dikenali, dilewati."; fi
  unset K
fi
ok "File ada di $APP, port $PORT"

# 3. Jalankan dengan PM2, hanya proses ini
cd "$APP"
CLEAN=(env -u PORT -u HOST -u DATA_DIR -u TRUST_PROXY -u MAX_VAULTS -u SECRET_LINK -u SITE_PIN -u HELIUS_API_KEY -u COINGECKO_API_KEY -u TELEGRAM_BOT_TOKEN -u ENV_FILE)
if [ -n "$OWNED" ]; then "${CLEAN[@]}" pm2 restart $NAME >/dev/null; else "${CLEAN[@]}" pm2 start ecosystem.config.cjs >/dev/null; fi
UP=; for _ in $(seq 20); do if [[ $(curl -fsS -m 2 "http://127.0.0.1:$PORT/api/health" 2>/dev/null || true) == *'"portofolio"'* ]]; then UP=1; break; fi; sleep .5; done
[ -n "$UP" ] || { pm2 logs $NAME --lines 20 --nostream; stop "Server tidak mau jalan. Lihat log di atas."; }
ok "Server jalan"
# Jangan timpa daftar tersimpan kalau ada proyek lain yang tersimpan tetapi sedang tidak ada di PM2
MISSING=$(pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let o=[];try{o=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))}catch(e){}const n=new Set(JSON.parse(s.slice(s.indexOf("[{"))).map(x=>x.name));console.log([...new Set(o.map(x=>x.name).filter(x=>!n.has(x)))].join(", "))})' "${PM2_HOME:-$HOME/.pm2}/dump.pm2")
if [ -z "$MISSING" ]; then pm2 save >/dev/null; ok "Daftar PM2 disimpan"; else info "pm2 save dilewati, karena proyek ini tersimpan tetapi sedang tidak ada di PM2: $MISSING"; fi

# 4. Nginx
if [ ! -e "$SITE" ] || [ ! -e "$ENABLED" ]; then
  [ -e "$SITE" ] || sed -e "s/server_name DOMAIN;/server_name $NAMES;/" -e "s/127.0.0.1:3920/127.0.0.1:$PORT/" "$APP/deploy/nginx.conf" > "$SITE"
  ln -sfn "$SITE" "$ENABLED"
  if ! nginx -t; then rm -f "$ENABLED"; grep -q ssl_certificate "$SITE" || rm -f "$SITE"; stop "Nginx menolak konfigurasi. Sudah dibatalkan, proyek lain tidak terganggu."; fi
  systemctl reload nginx
fi
ok "Nginx siap"

# 5. HTTPS
if ! grep -q ssl_certificate "$SITE"; then
  [[ $(certbot plugins 2>/dev/null || true) == *nginx* ]] || { info "Memasang certbot..."; apt-get update -qq; apt-get install -y -qq certbot python3-certbot-nginx >/dev/null; }
  certbot --nginx "${CERT[@]}" --redirect -n --agree-tos --register-unsafely-without-email || stop "HTTPS gagal dipasang. Website sudah jalan di http, jalankan skrip ini lagi nanti."
fi
ok "HTTPS siap"

# 6. Cadangan harian, disimpan 14 hari
cat > /etc/cron.d/portofolio-backup <<'C'
17 3 * * * root mkdir -p -m 700 /var/backups/portofolio && tar -C /var/lib -czf /var/backups/portofolio/data-$(date +\%F).tgz portofolio && find /var/backups/portofolio -name 'data-*.tgz' -mtime +14 -delete
C
chmod 644 /etc/cron.d/portofolio-backup; ok "Cadangan harian dijadwalkan"

# 7. Tes akhir
for _ in $(seq 20); do curl -fsS -m 3 -o /dev/null "https://$DOMAIN/$LINK" 2>/dev/null && break; sleep .5; done
echo; node "$APP/test/smoke.js" "https://$DOMAIN" || stop "Ada tes yang GAGAL. Kirim hasil di atas ke Claude."
systemctl is-enabled pm2-root >/dev/null 2>&1 || info "PM2 belum otomatis menyala setelah VPS restart. Jangan restart VPS dulu, kirim pesan ini ke Claude."
echo; pm2 ls; echo; ok "SELESAI. Link rahasia Anda, simpan dan jangan dibagikan:"; echo; echo "    https://$DOMAIN/$LINK"; echo
