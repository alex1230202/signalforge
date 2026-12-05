import { test } from 'node:test';
import assert from 'node:assert/strict';
import { random, gaussian, mapSymbol, demapSymbol, qFunction, theory, wilson, fft, spectrum, simulate, simulatePoint, bitsPerSymbol } from '../shared/dsp.js';
import { DEFAULT_CONFIG, validateConfig, snrValues, runSchema, projectSchema, patchRunSchema } from '../shared/model.js';

const close = (actual, expected, tolerance) => assert.ok(Math.abs(actual-expected)<=tolerance, actual+' differs from '+expected+' by more than '+tolerance);
test('PRNG is reproducible, bounded, and seed-sensitive',()=>{
  const a=random(2026),b=random(2026),c=random(2027);
  for(let i=0;i<1000;i++){const x=a();assert.equal(x,b());assert.ok(x>=0&&x<1);assert.notEqual(x,c());}
});
test('Box-Muller noise has zero mean and unit variance',()=>{
  const g=gaussian(random(811));let sum=0,sq=0;
  for(let n=0;n<100000;n++){const x=g();sum+=x;sq+=x*x;}
  close(sum/100000,0,.015);close(sq/100000,1,.025);
});
for(const modulation of ['BPSK','QPSK','16QAM']){
  test(modulation+' has unit average symbol energy and noiseless roundtrip',()=>{
    const m=1<<bitsPerSymbol(modulation);let energy=0;
    for(let s=0;s<m;s++){const [i,q]=mapSymbol(s,modulation);energy+=i*i+q*q;assert.equal(demapSymbol(i,q,modulation),s);}
    close(energy/m,1,1e-14);
  });
  test(modulation+' Monte Carlo agrees with AWGN theory within five sigma',()=>{
    const config={...DEFAULT_CONFIG,modulation,bits:1000000};
    for(const snr of [0,4,8]){
      const {point:p}=simulatePoint(config,snr,snr);
      const expected=theory(config,snr), sigma=Math.sqrt(expected*(1-expected)/p.bits);
      close(p.ber,expected,5*sigma+2e-6);
    }
  });
}
test('Gray 16QAM adjacent axis levels differ by one bit',()=>{
  const ordered=[0,1,3,2],bits=x=>(x&1)+((x>>1)&1);
  for(let j=1;j<4;j++)assert.equal(bits(ordered[j]^ordered[j-1]),1);
});
test('Q function matches independent published standard-normal values',()=>{
  close(qFunction(0),.5,1e-7);close(qFunction(1),.1586552539,1e-7);
  close(qFunction(2),.02275013195,1e-7);close(qFunction(3),.00134989803,1e-7);
  close(qFunction(-2),1-qFunction(2),1e-14);
});
test('BPSK and QPSK have identical AWGN theoretical BER',()=>{
  for(const snr of [-4,0,4,8,12])assert.equal(theory({...DEFAULT_CONFIG,modulation:'BPSK'},snr),theory(DEFAULT_CONFIG,snr));
});
test('16QAM exact Gray BER tends to 0.5 at vanishing SNR',()=>{
  close(theory({...DEFAULT_CONFIG,modulation:'16QAM'},-100),.5,1e-5);
});
for(const modulation of ['BPSK','QPSK']){
  test(modulation+' Rayleigh hard decisions agree with analytic fading BER',()=>{
    const config={...DEFAULT_CONFIG,modulation,channel:'Rayleigh',bits:1000000};
    const {point:p}=simulatePoint(config,8,2),expected=theory(config,8);
    close(p.ber,expected,.0012);
  });
}
test('nonzero residual phase and Rayleigh 16QAM omit inapplicable references',()=>{
  assert.equal(theory({...DEFAULT_CONFIG,phase:10},4),null);
  assert.equal(theory({...DEFAULT_CONFIG,channel:'Rayleigh',modulation:'16QAM'},4),null);
});
test('positive and negative phase rotate the noiseless constellation symmetrically',()=>{
  const a=simulatePoint({...DEFAULT_CONFIG,phase:30},20,0),b=simulatePoint({...DEFAULT_CONFIG,phase:-30},20,0);
  assert.ok(a.point.evm>50&&b.point.evm>50);close(a.point.evm,b.point.evm,.3);
});
test('AWGN EVM matches noise-energy definition',()=>{
  const p=simulatePoint({...DEFAULT_CONFIG,bits:1000000},6,0).point;
  close(p.evm,100/Math.sqrt(2*10**.6),.2);
});
test('Wilson interval remains meaningful for zero and all errors',()=>{
  const [l,u]=wilson(0,10000);close(l,0,1e-15);close(u,.000383998,1e-8);
  const [l2,u2]=wilson(10000,10000);close(u2,1,1e-15);close(l2,1-u,1e-14);
  const [l3,u3]=wilson(100,1000);assert.ok(l3<.1&&u3>.1);
});
test('FFT complex sinusoid lands in expected bin and conserves energy',()=>{
  const n=256,k=17,re=Array.from({length:n},(_,i)=>Math.cos(2*Math.PI*k*i/n)),im=Array.from({length:n},(_,i)=>Math.sin(2*Math.PI*k*i/n));
  fft(re,im);close(re[k],n,1e-9);close(im[k],0,1e-9);
  close(re.reduce((sum,v,j)=>sum+v*v+im[j]*im[j],0)/n,n,1e-8);
  assert.throws(()=>fft([1,2,3],[0,0,0]));
});
test('PSD is fft-shifted and finite for zero input',()=>{
  const s=spectrum([],[]);assert.equal(s.length,256);assert.equal(s[0].frequency,-.5);
  assert.ok(s.every(p=>Number.isFinite(p.power)));
});
test('padding excludes surplus bits in partial final symbol',()=>{
  const p=simulatePoint({...DEFAULT_CONFIG,modulation:'16QAM',bits:10001},0,0).point;
  assert.equal(p.bits,10001);assert.equal(p.ber,p.errors/10001);
});
test('full sweep preserves every configured point, midpoint diagnostics, progress and exact deterministic data',()=>{
  const config={...DEFAULT_CONFIG,bits:10000,snrStart:0,snrEnd:5,snrStep:2},progress=[];
  const a=simulate(config,p=>progress.push(p)),b=simulate(config);
  assert.deepEqual(a.points,b.points);assert.deepEqual(a.diagnostics,b.diagnostics);
  assert.deepEqual(a.points.map(p=>p.snr),[0,2,4]);assert.equal(a.diagnostics.snr,2);
  assert.deepEqual(progress,[33,67,100]);assert.equal(a.engineVersion,'1.0.0');
});
test('decimal sweep avoids floating point accumulation',()=>{
  assert.deepEqual(snrValues({...DEFAULT_CONFIG,snrStart:.1,snrEnd:1.6,snrStep:.5}),[.1,.6,1.1,1.6]);
  assert.deepEqual(snrValues({...DEFAULT_CONFIG,snrStep:0}),[]);
});
test('strict validation rejects malformed, unbounded and excessive workloads',()=>{
  assert.deepEqual(validateConfig(DEFAULT_CONFIG),DEFAULT_CONFIG);
  for(const patch of [{bits:NaN},{seed:1.1},{phase:46},{bits:9999},{snrStep:0},{snrStart:10,snrEnd:2},{snrStart:-4,snrEnd:24,snrStep:.5},{bits:2000000,snrStep:.5},{channel:'none'},{x:1}]){
    assert.throws(()=>validateConfig({...DEFAULT_CONFIG,...patch}));
  }
  assert.throws(()=>validateConfig(null));assert.throws(()=>validateConfig([]));
  assert.throws(()=>runSchema.parse({name:'x',projectId:'x',config:DEFAULT_CONFIG,admin:true}));
  assert.throws(()=>projectSchema.parse({name:'  '}));assert.throws(()=>patchRunSchema.parse({starred:'yes'}));
});
