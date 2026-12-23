// Satu proses saja: batas permintaan dan kunci tulis disimpan di memori.
module.exports = { apps: [{ name: 'portofolio', script: 'server.js', cwd: __dirname, exec_mode: 'fork', instances: 1, max_memory_restart: '250M' }] };
