import { Worker } from 'node:worker_threads';
import { Store } from './store.js';
export class JobQueue {
    store;
    concurrency;
    active = new Map();
    stopped = false;
    constructor(store, concurrency = 2){
        this.store = store;
        this.concurrency = concurrency;
    }
    pump() {
        if (this.stopped) return;
        for (const id of this.store.queue()){
            if (this.active.size >= this.concurrency) break;
            if (this.active.has(id)) continue;
            const run = this.store.getRun(id);
            this.store.update(id, {
                status: 'running',
                progress: 0
            });
            const worker = new Worker(new URL('./worker.js', import.meta.url), {
                workerData: run.config
            });
            this.active.set(id, worker);
            let settled = false;
            const finish = (status, result, error)=>{
                if (settled) return;
                settled = true;
                if (!this.stopped && this.store.getRun(id)?.status === 'running') {
                    this.store.update(id, {
                        status,
                        result,
                        error,
                        ...status === 'completed' ? {
                            progress: 100
                        } : {}
                    });
                }
                this.active.delete(id);
                if (!this.stopped) this.pump();
            };
            worker.on('message', (message)=>{
                if (settled || this.stopped) return;
                if (message.type === 'progress') {
                    if (this.store.getRun(id)?.status === 'running') this.store.update(id, {
                        progress: message.progress
                    });
                } else if (message.type === 'complete') finish('completed', message.result);
                else finish('failed', undefined, message.error ?? '计算失败');
            });
            worker.on('error', (error)=>finish('failed', undefined, error.message));
            worker.on('exit', (code)=>{
                if (!settled) finish('failed', undefined, '计算进程意外退出 (' + code + ')');
            });
        }
    }
    async cancel(id) {
        this.store.update(id, {
            status: 'cancelled'
        });
        const worker = this.active.get(id);
        if (worker) {
            this.active.delete(id);
            await worker.terminate();
        }
        this.pump();
    }
    async close() {
        this.stopped = true;
        await Promise.all([
            ...this.active.values()
        ].map((w)=>w.terminate()));
        this.active.clear();
    }
}
