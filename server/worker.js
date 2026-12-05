import { parentPort, workerData } from 'node:worker_threads';
import { simulate } from '../shared/dsp.js';
try {
    const result = simulate(workerData, (progress)=>parentPort?.postMessage({
            type: 'progress',
            progress
        }));
    parentPort?.postMessage({
        type: 'complete',
        result
    });
} catch (error) {
    parentPort?.postMessage({
        type: 'error',
        error: error instanceof Error ? error.message : '计算失败'
    });
}
