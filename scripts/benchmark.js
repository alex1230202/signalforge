import { simulate } from '../shared/dsp.js';
import { DEFAULT_CONFIG } from '../shared/model.js';
import { platform, arch, cpus } from 'node:os';

const rows = ['BPSK','QPSK','16QAM'].map(modulation => {
  const config = { ...DEFAULT_CONFIG, modulation, bits: 1000000, snrStart: 0, snrEnd: 12, snrStep: 2 };
  const result = simulate(config);
  return { modulation, totalBits: config.bits * result.points.length, elapsedMs: result.elapsedMs, MbitPerSecond: +(7 / (result.elapsedMs / 1000)).toFixed(2), lastBer: result.points.at(-1).ber };
});
console.log(JSON.stringify({ node: process.version, platform: platform(), arch: arch(), cpu: cpus()[0]?.model, engineVersion:'1.0.0', rows },null,2));
