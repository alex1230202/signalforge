import { ENGINE_VERSION, snrValues } from './model.js';
export function random(seed) {
    let a = seed >>> 0;
    return ()=>{
        a = a + 0x6d2b79f5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
export function gaussian(rng) {
    let spare = null;
    return ()=>{
        if (spare !== null) {
            const x = spare;
            spare = null;
            return x;
        }
        const radius = Math.sqrt(-2 * Math.log(1 - rng()));
        const angle = 2 * Math.PI * rng();
        spare = radius * Math.sin(angle);
        return radius * Math.cos(angle);
    };
}
export function bitsPerSymbol(m) {
    return m === 'BPSK' ? 1 : m === 'QPSK' ? 2 : 4;
}
const levels = [
    -3,
    -1,
    3,
    1
];
export function mapSymbol(symbol, m) {
    if (m === 'BPSK') return [
        symbol ? 1 : -1,
        0
    ];
    if (m === 'QPSK') return [
        ((symbol >> 1) * 2 - 1) / Math.SQRT2,
        ((symbol & 1) * 2 - 1) / Math.SQRT2
    ];
    return [
        levels[symbol >> 2] / Math.sqrt(10),
        levels[symbol & 3] / Math.sqrt(10)
    ];
}
export function demapSymbol(i, q, m) {
    if (m === 'BPSK') return +(i >= 0);
    if (m === 'QPSK') return +(i >= 0) << 1 | +(q >= 0);
    const axis = (v)=>+(v >= 0) << 1 | +(Math.abs(v) < 2 / Math.sqrt(10));
    return axis(i) << 2 | axis(q);
}
export function qFunction(x) {
    const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
    const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
    const tail = 0.5 * poly * Math.exp(-x * x / 2);
    return x >= 0 ? tail : 1 - tail;
}
export function theory(config, snr) {
    if (config.phase !== 0) return null;
    const g = 10 ** (snr / 10);
    if (config.channel === 'Rayleigh') return config.modulation === '16QAM' ? null : 0.5 * (1 - Math.sqrt(g / (1 + g)));
    if (config.modulation !== '16QAM') return qFunction(Math.sqrt(2 * g));
    const a = Math.sqrt(0.8 * g);
    return 0.75 * qFunction(a) + 0.5 * qFunction(3 * a) - 0.25 * qFunction(5 * a);
}
export function wilson(errors, n) {
    const z = 1.959963984540054, p = errors / n, d = 1 + z * z / n;
    const center = (p + z * z / (2 * n)) / d;
    const delta = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return [
        Math.max(0, center - delta),
        Math.min(1, center + delta)
    ];
}
export function fft(re, im) {
    const n = re.length;
    if (n < 2 || n & n - 1 || im.length !== n) throw new Error('FFT length must be a power of two');
    for(let i = 1, j = 0; i < n; i++){
        let bit = n >> 1;
        for(; j & bit; bit >>= 1)j ^= bit;
        j ^= bit;
        if (i < j) {
            [re[i], re[j]] = [
                re[j],
                re[i]
            ];
            [im[i], im[j]] = [
                im[j],
                im[i]
            ];
        }
    }
    for(let len = 2; len <= n; len <<= 1){
        const angle = -2 * Math.PI / len;
        for(let i = 0; i < n; i += len){
            for(let j = 0; j < len / 2; j++){
                const c = Math.cos(angle * j), s = Math.sin(angle * j), b = i + j + len / 2, a = i + j;
                const r = re[b] * c - im[b] * s, q = re[b] * s + im[b] * c;
                re[b] = re[a] - r;
                im[b] = im[a] - q;
                re[a] += r;
                im[a] += q;
            }
        }
    }
}
export function spectrum(i, q) {
    const n = 256, re = [], im = [];
    let energy = 0;
    for(let k = 0; k < n; k++){
        const w = 0.5 * (1 - Math.cos(2 * Math.PI * k / (n - 1)));
        energy += w * w;
        re.push((i[k] ?? 0) * w);
        im.push((q[k] ?? 0) * w);
    }
    fft(re, im);
    return Array.from({
        length: n
    }, (_, k)=>{
        const j = (k + n / 2) % n;
        return {
            frequency: k / n - 0.5,
            power: 10 * Math.log10(Math.max(1e-12, (re[j] ** 2 + im[j] ** 2) / energy))
        };
    });
}
export function simulatePoint(config, snr, pointIndex) {
    const rng = random(config.seed + Math.imul(pointIndex + 1, 0x9e3779b9) >>> 0), normal = gaussian(rng);
    const k = bitsPerSymbol(config.modulation), m = 1 << k, count = Math.ceil(config.bits / k);
    const refs = Array.from({
        length: m
    }, (_, n)=>mapSymbol(n, config.modulation));
    const sigma = Math.sqrt(1 / (2 * k * 10 ** (snr / 10)));
    const phi = config.phase * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
    let errors = 0, errorEnergy = 0, refEnergy = 0;
    const constellation = [], wi = [], wq = [];
    for(let n = 0; n < count; n++){
        const symbol = Math.floor(rng() * m), [txi, txq] = refs[symbol];
        let ri, rq;
        if (config.channel === 'Rayleigh') {
            const hi = normal() / Math.SQRT2, hq = normal() / Math.SQRT2;
            const yi = txi * hi - txq * hq + sigma * normal();
            const yq = txi * hq + txq * hi + sigma * normal();
            const h2 = Math.max(hi * hi + hq * hq, 1e-20);
            ri = (yi * hi + yq * hq) / h2;
            rq = (yq * hi - yi * hq) / h2;
        } else {
            ri = txi + sigma * normal();
            rq = txq + sigma * normal();
        }
        const rxI = ri * c - rq * s, rxQ = ri * s + rq * c;
        let diff = symbol ^ demapSymbol(rxI, rxQ, config.modulation);
        const validBits = Math.min(k, config.bits - n * k);
        diff >>= k - validBits;
        while(diff){
            errors += diff & 1;
            diff >>>= 1;
        }
        errorEnergy += (rxI - txi) ** 2 + (rxQ - txq) ** 2;
        refEnergy += txi * txi + txq * txq;
        if (n < 900) constellation.push([
            rxI,
            rxQ
        ]);
        if (n < 256) {
            wi.push(rxI);
            wq.push(rxQ);
        }
    }
    const [lower, upper] = wilson(errors, config.bits);
    return {
        point: {
            snr,
            bits: config.bits,
            errors,
            ber: errors / config.bits,
            lower,
            upper,
            theoretical: theory(config, snr),
            evm: Math.sqrt(errorEnergy / refEnergy) * 100
        },
        diagnostics: {
            snr,
            constellation,
            reference: refs,
            waveform: {
                i: wi.slice(0, 96),
                q: wq.slice(0, 96)
            },
            spectrum: spectrum(wi, wq)
        }
    };
}
export function simulate(config, onProgress) {
    const start = performance.now(), values = snrValues(config), points = [];
    let diagnostics;
    for (const [index, snr] of values.entries()){
        const r = simulatePoint(config, snr, index);
        points.push(r.point);
        if (index === Math.floor(values.length / 2)) diagnostics = r.diagnostics;
        onProgress?.(Math.round((index + 1) / values.length * 100));
    }
    return {
        points,
        diagnostics,
        elapsedMs: Math.round(performance.now() - start),
        engineVersion: ENGINE_VERSION
    };
}
