import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ValidationError } from '../shared/model.js';
import { ENGINE_VERSION, DEFAULT_CONFIG, projectSchema, runSchema, patchRunSchema } from '../shared/model.js';
import { Store } from './store.js';
import { JobQueue } from './queue.js';
class HttpError extends Error {
    status;
    constructor(status, message){
        super(message), this.status = status;
    }
}
async function body(req) {
    if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, '请使用 application/json');
    let size = 0;
    const chunks = [];
    for await (const chunk of req){
        size += chunk.length;
        if (size > 65_536) throw new HttpError(413, '请求内容超过 64 KB');
        chunks.push(Buffer.from(chunk));
    }
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch  {
        throw new HttpError(400, 'JSON 格式无效');
    }
}
function json(res, status, data) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(data));
}
export function createApp(options) {
    const store = new Store(options.dbPath), queue = new JobQueue(store, options.concurrency ?? 2);
    if (options.seedDemo && store.isFresh) {
        store.createRun('QPSK · AWGN 基准实验', store.projects()[0].id, { ...DEFAULT_CONFIG }, '自动运行的基准实验。可用 BPSK 复验，检查相同 Eb/N₀ 下的 BER。');
    }
    queue.pump();
    const server = createServer(async (req, res)=>{
        const requestId = randomUUID();
        res.setHeader('X-Request-Id', requestId);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
        try {
            const host = req.headers.host ?? '';
            if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) throw new HttpError(403, '仅允许本机访问');
            const url = new URL(req.url ?? '/', 'http://' + host), path = url.pathname, method = req.method;
            if (req.headers.origin) {
                let origin;
                try { origin = new URL(req.headers.origin); }
                catch { throw new HttpError(400, 'Origin 无效'); }
                const allowed = origin.origin === 'http://' + host;
                if (!allowed) throw new HttpError(403, '请求来源不受信任');
            }
            if (path === '/api/health' && method === 'GET') return json(res, 200, {
                ok: true,
                version: ENGINE_VERSION,
                active: store.activeCount(),
                concurrency: queue.concurrency
            });
            if (path === '/api/projects') {
                if (method === 'GET') return json(res, 200, store.projects());
                if (method === 'POST') {
                    const input = projectSchema.parse(await body(req));
                    if (store.projects().length >= 100) throw new HttpError(409, '最多创建 100 个项目');
                    return json(res, 201, store.createProject(input.name, input.description));
                }
                throw new HttpError(405, '此操作不受支持');
            }
            const projectMatch = path.match(/^\/api\/projects\/([^/]+)$/);
            if (projectMatch && method === 'DELETE') {
                if (!store.project(projectMatch[1])) throw new HttpError(404, '项目不存在');
                try {
                    if (!store.deleteProject(projectMatch[1])) throw new HttpError(404, '项目不存在');
                } catch (e) {
                    if (e instanceof HttpError) throw e;
                    throw new HttpError(409, e.message);
                }
                return json(res, 200, {
                    ok: true
                });
            }
            if (path === '/api/runs') {
                if (method === 'GET') return json(res, 200, store.runs());
                if (method === 'POST') {
                    const input = runSchema.parse(await body(req));
                    if (!store.project(input.projectId)) throw new HttpError(404, '项目不存在');
                    if (store.activeCount() >= 12) throw new HttpError(429, '任务队列已满，请等待或取消任务');
                    const run = store.createRun(input.name, input.projectId, input.config, input.notes);
                    json(res, 202, run);
                    queue.pump();
                    return;
                }
                throw new HttpError(405, '此操作不受支持');
            }
            const match = path.match(/^\/api\/runs\/([^/]+)(?:\/(cancel|export))?$/);
            if (match) {
                const run = store.getRun(match[1]);
                if (!run) throw new HttpError(404, '实验不存在');
                if (match[2] === 'cancel' && method === 'POST') {
                    if (run.status !== 'running' && run.status !== 'queued') throw new HttpError(409, '只有等待中或运行中的实验可以取消');
                    await queue.cancel(run.id);
                    return json(res, 200, store.getRun(run.id));
                }
                if (match[2] === 'export' && method === 'GET') {
                    if (url.searchParams.get('format') === 'csv') {
                        if (!run.result) throw new HttpError(409, '实验完成后才能导出 CSV');
                        const header = 'EbN0_dB,bits,errors,BER,CI95_lower,CI95_upper,theoretical_BER,EVM_percent';
                        const rows = run.result.points.map((p)=>[
                                p.snr,
                                p.bits,
                                p.errors,
                                p.ber,
                                p.lower,
                                p.upper,
                                p.theoretical ?? '',
                                p.evm
                            ].join(','));
                        res.writeHead(200, {
                            'Content-Type': 'text/csv; charset=utf-8',
                            'Content-Disposition': 'attachment; filename="signalforge-' + run.id + '.csv"',
                            'Cache-Control': 'no-store'
                        });
                        res.end([
                            header,
                            ...rows
                        ].join('\r\n'));
                        return;
                    }
                    res.setHeader('Content-Disposition', 'attachment; filename="signalforge-' + run.id + '.json"');
                    return json(res, 200, {
                        schemaVersion: 1,
                        exportedAt: new Date().toISOString(),
                        engineVersion: ENGINE_VERSION,
                        ...run
                    });
                }
                if (!match[2]) {
                    if (method === 'GET') return json(res, 200, run);
                    if (method === 'PATCH') return json(res, 200, store.update(run.id, patchRunSchema.parse(await body(req))));
                    if (method === 'DELETE') {
                        if (run.status === 'running' || run.status === 'queued') throw new HttpError(409, '请先取消正在执行的实验');
                        store.deleteRun(run.id);
                        return json(res, 200, {
                            ok: true
                        });
                    }
                }
                throw new HttpError(405, '此操作不受支持');
            }
            if (path.startsWith('/api/')) throw new HttpError(404, '接口不存在');
            if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, '此操作不受支持');
            if (!options.staticDir) throw new HttpError(404, '前端资源未构建');
            const allowedStatic = path === '/' || path === '/index.html' ||
                /^\/src\/[a-zA-Z0-9_-]+\.(js|css)$/.test(path) ||
                path === '/shared/model.js' || /^\/public\/[a-zA-Z0-9_.-]+\.(svg|png)$/.test(path);
            if (!allowedStatic) throw new HttpError(404, '文件不存在');
            const root = resolve(options.staticDir);
            let target = resolve(root, '.' + decodeURIComponent(path));
            if (target !== root && !target.startsWith(root + sep)) throw new HttpError(403, '路径无效');
            try {
                if (!(await stat(target)).isFile()) target = resolve(root, 'index.html');
            } catch  {
                if (extname(path)) throw new HttpError(404, '文件不存在');
                target = resolve(root, 'index.html');
            }
            const content = await readFile(target), ext = extname(target);
            const mime = {
                '.html': 'text/html; charset=utf-8',
                '.js': 'text/javascript; charset=utf-8',
                '.css': 'text/css; charset=utf-8',
                '.svg': 'image/svg+xml',
                '.png': 'image/png'
            };
            res.writeHead(200, {
                'Content-Type': mime[ext] ?? 'application/octet-stream',
                'Cache-Control': 'no-cache'
            });
            res.end(method === 'HEAD' ? undefined : content);
        } catch (error) {
            if (res.headersSent) {
                res.end();
                return;
            }
            if (error instanceof ValidationError) return json(res, 400, {
                error: error.message,
                requestId
            });
            if (error instanceof HttpError) return json(res, error.status, {
                error: error.message,
                requestId
            });
            console.error(JSON.stringify({
                level: 'error',
                requestId,
                error: error instanceof Error ? error.message : 'Unknown error'
            }));
            json(res, 500, {
                error: '服务发生异常，请稍后重试',
                requestId
            });
        }
    });
    server.requestTimeout = 15_000;
    server.headersTimeout = 10_000;
    return {
        server,
        store,
        queue,
        async close () {
            await queue.close();
            await new Promise((resolveClose, reject)=>server.close((e)=>e ? reject(e) : resolveClose()));
            store.close();
        }
    };
}
