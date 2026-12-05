import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeIQ, readCSV, readCF32, demoIQ, IQ_LIMIT } from '../src/iq.js';
const near=(a,b,d=1e-9)=>assert.ok(Math.abs(a-b)<d,`${a} differs from ${b}`);
const make=(length,fn)=>({i:Float64Array.from({length},(_,k)=>fn(k)[0]),q:Float64Array.from({length},(_,k)=>fn(k)[1])});

test('IQ CSV accepts BOM, optional I/Q header, CRLF, and decimal exponents',()=>{
  const rows=Array(64).fill(' +.5 , -2e-1 ').join('\r\n');
  for(const csv of ['\uFEFFI, q\r\n'+rows,rows]){
    const {i,q}=readCSV(csv);
    assert.equal(i.length,64);
    assert.equal(i[63],.5);assert.equal(q[63],-.2);
  }
});
test('IQ CSV rejects extra columns, blank interior rows, and nonnumeric values',()=>{
  for(const row of ['1,2,3','1,NaN','1,','1,Infinity','','0x10,2','1e999,2']){
    const text=['I,Q',...Array(64).fill('0,0')];
    text[13]=row;
    assert.throws(()=>readCSV(text.join('\n')),/第 14 行/);
  }
  assert.throws(()=>readCSV(Array(IQ_LIMIT+1).fill('0,0').join('\n')),/样本/);
});
test('CF32 decodes interleaved little-endian bytes and rejects broken lengths',()=>{
  const buffer=new ArrayBuffer(512), view=new DataView(buffer);
  view.setFloat32(0,.125,true);view.setFloat32(4,-.75,true);
  assert.deepEqual([readCF32(buffer).i[0],readCF32(buffer).q[0]],[.125,-.75]);
  assert.throws(()=>readCF32(new ArrayBuffer(513)),/8 字节/);
  view.setFloat32(8,Infinity,true);
  assert.throws(()=>readCF32(buffer),/样本 2/);
});
test('Welch uses signed FFT bins, correct rate scaling and sample count',()=>{
  for(const bin of [-8,8]){
    const x=make(128,k=>[.5*Math.cos(2*Math.PI*bin*k/64),.5*Math.sin(2*Math.PI*bin*k/64)]);
    const d=analyzeIQ(x,32000,{fftSize:64});
    assert.equal(d.dominantHz,bin*500); assert.equal(d.segments,3);
    assert.equal(d.sampleCount,128); assert.equal(d.durationSeconds,.004);
    near(d.rms,.5);
    near(d.bins.reduce((acc,[,v])=>acc+v*d.resolutionHz,0),.25);
  }
});
test('Nyquist tone occupies negative edge, not an extra positive bin',()=>{
  const d=analyzeIQ(make(64,k=>[(-1)**k,0]),64000,{fftSize:64});
  assert.equal(d.dominantHz,-32000);
  assert.equal(d.bins.at(-1)[0],31000);
});
test('DC settings separate spectral processing from raw RMS and bias metrics',()=>{
  const x=make(64,()=>[.25,-.5]);
  const keep=analyzeIQ(x,64,{fftSize:64,removeDC:false});
  const drop=analyzeIQ(x,64,{fftSize:64,removeDC:true});
  assert.equal(keep.dominantHz,0);
  assert.equal(drop.dominantHz,null);assert.ok(drop.bins.every(p=>p[1]===0));
  assert.equal(drop.dcI,.25);assert.equal(drop.dcQ,-.5);assert.equal(keep.rms,drop.rms);
});
test('Two-tone fixture recovers both labeled peaks and injected DC',()=>{
  const d=analyzeIQ(demoIQ(),48000);
  assert.equal(d.dominantHz,6000);
  const powers=Object.fromEntries(d.bins);
  near(d.dcI,.18);near(d.dcQ,-.09);
  assert.ok(powers[-9000]>powers[-8953.125]*3.99);
  assert.ok(powers[6000]>powers[-9000]*8);
});
test('FFT density agrees with direct DFT oracle at positive, negative and DC bins',()=>{
  const n=64,fs=96000,x=make(n,k=>[Math.sin(.73*k)+.2,Math.cos(.91*k)*.3]);
  const got=analyzeIQ(x,fs,{fftSize:n,removeDC:false});
  const w=Array.from({length:n},(_,k)=>.5-.5*Math.cos(2*Math.PI*k/n));
  const norm=fs*w.reduce((a,b)=>a+b*b,0);
  for(const bin of [-31,-9,0,7,24]){
    let re=0,im=0;
    for(let k=0;k<n;k++){
      const angle=-2*Math.PI*k*bin/n,c=Math.cos(angle),s=Math.sin(angle);
      re+=(x.i[k]*c-x.q[k]*s)*w[k];im+=(x.i[k]*s+x.q[k]*c)*w[k];
    }
    near(got.bins[bin+n/2][1],(re*re+im*im)/norm,1e-14);
  }
});
test('IQ analysis rejects invalid dimensions, sampling rates and unsupported FFT sizes',()=>{
  const x=demoIQ();
  for(const fs of [0,-1,Infinity,101e6])assert.throws(()=>analyzeIQ(x,fs),/采样率/);
  assert.throws(()=>analyzeIQ(x,48000,{fftSize:99}),/点数/);
  assert.throws(()=>analyzeIQ({i:x.i,q:x.q.slice(1)},48000),/等长/);
  assert.throws(()=>analyzeIQ(make(64,()=>[0,0]),48000),/点数/);
});
