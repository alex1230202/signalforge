import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.js';
const dbPath = resolve(process.env.SIGNALFORGE_DB ?? 'data/signalforge.sqlite');
mkdirSync(dirname(dbPath), {
    recursive: true
});
const port = Number(process.env.PORT ?? 4318), host = process.env.HOST ?? '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const app = createApp({
    dbPath,
    seedDemo: true,
    staticDir: resolve(process.env.SIGNALFORGE_STATIC ?? '.')
});
app.server.on('error', (error)=>{
    console.error(error.message);
    process.exitCode = 1;
});
app.server.listen(port, host, ()=>console.log('SignalForge ready at http://localhost:' + port));
let closing = false;
for (const signal of [
    'SIGTERM',
    'SIGINT'
])process.on(signal, ()=>{
    if (closing) return;
    closing = true;
    void app.close().then(()=>process.exit(0));
});
