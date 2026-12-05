/** Browser/Node-compatible raw complex-baseband measurement. No I/O. */
export const IQ_LIMIT = 131072;
export const FILE_LIMIT = 4 * 1024 * 1024;
const num = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function check(v, where) {
  if (!Number.isFinite(v) || Math.abs(v) > 1e9) throw new Error(where+'不是有限采样值，或幅值大于 10⁹');
  return v;
}
function count(n) {
  if (n < 64 || n > IQ_LIMIT) throw new Error('需要 64 至 '+IQ_LIMIT+' 个复数样本');
}
export function readCSV(text) {
  if (text.length > FILE_LIMIT) throw new Error('CSV 大于 4 MiB');
  const rows = text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  const header = /^\s*i\s*,\s*q\s*$/i.test(rows[0]);
  const n = rows.length - Number(header);
  count(n);
  const i = new Float64Array(n), q = new Float64Array(n);
  for (let k=0;k<n;k++) {
    const at = k+Number(header), cells = rows[at].split(',').map(v=>v.trim());
    if (cells.length !== 2 || cells.some(v=>!num.test(v))) throw new Error('CSV 第 '+(at+1)+' 行需要两个数字：I,Q');
    i[k]=check(Number(cells[0]),'CSV 第 '+(at+1)+' 行'); q[k]=check(Number(cells[1]),'CSV 第 '+(at+1)+' 行');
  }
  return {i,q};
}
export function readCF32(buffer) {
  if (buffer.byteLength % 8) throw new Error('CF32 文件大小必须是 8 字节的整数倍');
  const n = buffer.byteLength/8; count(n);
  const view = new DataView(buffer), i=new Float64Array(n), q=new Float64Array(n);
  for (let k=0;k<n;k++) {
    i[k]=check(view.getFloat32(8*k,true),'CF32 样本 '+(k+1)+'：');
    q[k]=check(view.getFloat32(8*k+4,true),'CF32 样本 '+(k+1)+'：');
  }
  return {i,q};
}
function fft(re, im) {
  const n=re.length;
  for(let k=1,j=0;k<n;k++){
    let bit=n>>1;
    for(;j&bit;bit>>=1) j^=bit;
    j^=bit;
    if(k<j){[re[k],re[j]]=[re[j],re[k]];[im[k],im[j]]=[im[j],im[k]];}
  }
  for(let span=2;span<=n;span*=2){
    const half=span/2;
    for(let k=0;k<half;k++){
      const c=Math.cos(-2*Math.PI*k/span),s=Math.sin(-2*Math.PI*k/span);
      for(let j=k;j<n;j+=span){
        const r=j+half,u=re[r]*c-im[r]*s,v=re[r]*s+im[r]*c;
        re[r]=re[j]-u;im[r]=im[j]-v;re[j]+=u;im[j]+=v;
      }
    }
  }
}
export function analyzeIQ({i,q}, fs, {fftSize=1024, removeDC=true}={}) {
  if(!Number.isFinite(fs)||fs<1||fs>100e6) throw new Error('采样率必须在 1 至 100,000,000 Hz 之间');
  if(![64,128,256,512,1024,2048,4096].includes(fftSize)) throw new Error('FFT 点数不受支持');
  const n=i.length; count(n);
  if(q.length!==n||n<fftSize) throw new Error('FFT 点数不能超过复样本数，且 I、Q 必须等长');
  let di=0,dq=0,energy=0,peak=0;
  for(let k=0;k<n;k++){
    check(i[k],'I ');check(q[k],'Q ');
    const a=i[k]*i[k]+q[k]*q[k];
    di+=i[k];dq+=q[k];energy+=a;peak=Math.max(peak,a);
  }
  di/=n;dq/=n;
  const window=Float64Array.from({length:fftSize},(_,k)=>.5-.5*Math.cos(2*Math.PI*k/fftSize));
  const norm=fs*window.reduce((sum,v)=>sum+v*v,0);
  const sum=new Float64Array(fftSize), hop=fftSize/2;
  const r=new Float64Array(fftSize), j=new Float64Array(fftSize);
  let segments=0;
  for(let start=0;start+fftSize<=n;start+=hop){
    for(let k=0;k<fftSize;k++){
      r[k]=(i[start+k]-(removeDC?di:0))*window[k];
      j[k]=(q[start+k]-(removeDC?dq:0))*window[k];
    }
    fft(r,j);
    for(let k=0;k<fftSize;k++) sum[k]+=r[k]*r[k]+j[k]*j[k];
    segments++;
  }
  const resolutionHz=fs/fftSize;
  let best=-1,power=0;
  const bins=Array.from({length:fftSize},(_,k)=>{
    const density=sum[(k+fftSize/2)%fftSize]/(segments*norm);
    if(density>power){best=k;power=density;}
    return [(k-fftSize/2)*resolutionHz,density];
  });
  return {sampleCount:n,sampleRateHz:fs,durationSeconds:n/fs,fftSize,segments,resolutionHz,removeDC,
    rms:Math.sqrt(energy/n),peakMagnitude:Math.sqrt(peak),dcI:di,dcQ:dq,
    dominantHz:best<0?null:bins[best][0],bins};
}
export function demoIQ(){
  const i=new Float64Array(8192),q=new Float64Array(8192),fs=48000;
  for(let k=0;k<i.length;k++){
    const a=2*Math.PI*6000*k/fs,b=-2*Math.PI*9000*k/fs;
    i[k]=.18+.68*Math.cos(a)+.24*Math.cos(b);
    q[k]=-.09+.68*Math.sin(a)+.24*Math.sin(b);
  }
  return {i,q};
}
