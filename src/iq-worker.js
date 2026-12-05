import { readCSV, readCF32, analyzeIQ, demoIQ } from './iq.js';
self.onmessage=async ({data})=>{
  try{
    const x=data.file?(data.binary?readCF32(await data.file.arrayBuffer()):readCSV(await data.file.text())):demoIQ();
    const d=analyzeIQ(x,data.rate,{fftSize:data.fftSize,removeDC:data.dc});
    const sample=Array.from({length:256},(_,k)=>{
      const at=Math.min(x.i.length-1,Math.floor(k*x.i.length/256)+(x.i.length>=4096?k%13:0));
      return [x.i[at],x.q[at]];
    });
    const head=Array.from({length:Math.min(x.i.length,128)},(_,k)=>[x.i[k],x.q[k]]);
    self.postMessage({d,sample,head});
  }catch(error){self.postMessage({error:error.message});}
};
