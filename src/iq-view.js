import { FILE_LIMIT, IQ_LIMIT } from './iq.js';
import { esc, saveFile } from './utils.js';

const inspect={file:null,busy:false,error:'',rate:'48000',fftSize:1024,dc:true,result:null};
let running;
const f=(v,d=3)=>Number(v.toPrecision(d)).toLocaleString('zh-CN',{maximumSignificantDigits:d});
const powerDB=y=>10*Math.log10(y);
function graph(title,xLabel,yLabel,series,xLo,xHi,yLo,yHi,dots=false){
  const w=dots?380:665,h=dots?305:220,l=dots?66:70,r=dots?58:26,t=19,b=dots?30:49;
  const x=v=>l+(v-xLo)/(xHi-xLo)*(w-l-r);
  const y=v=>h-b-(v-yLo)/(yHi-yLo)*(h-t-b);
  const label=(a,b,value,anchor='middle')=>'<text class="chart-label" x="'+a+'" y="'+b+'" text-anchor="'+anchor+'">'+esc(String(value))+'</text>';
  let marks='';
  for(let k=0;k<=4;k++){
    const xv=xLo+k*(xHi-xLo)/4, yv=yLo+k*(yHi-yLo)/4;
    marks+='<path class="gridline" d="M'+x(xv)+' '+t+'V'+(h-b)+' M'+l+' '+y(yv)+'H'+(w-r)+'"/>'+
      label(x(xv),h-b+(dots?13:18),f(xv))+label(l-8,y(yv)+4,f(yv),'end');
  }
  for(const [data,color] of series){
    if(dots) marks+=data.map(([u,v])=>'<circle cx="'+x(u).toFixed(2)+'" cy="'+y(v).toFixed(2)+'" r="2" fill="'+color+'" opacity=".5"/>').join('');
    else marks+='<polyline stroke="'+color+'" fill="none" stroke-width="1.5" points="'+data.map(([u,v])=>x(u).toFixed(2)+','+y(v).toFixed(2)).join(' ')+'"/>';
  }
  marks+=label(l,t-6,yLabel,'start')+label((l+w-r)/2,h-(dots?3:7),xLabel);
  return '<svg class="chart" role="img" aria-label="'+esc(title)+'" viewBox="0 0 '+w+' '+h+'">'+marks+'</svg>';
}
function result(){
  const {d,sample,head,source}=inspect.result;
  const hi=d.bins.reduce((m,p)=>Math.max(m,p[1]),0);
  const top=hi?Math.ceil(powerDB(hi)/10)*10:0, low=top-90;
  const mag=Math.max(d.peakMagnitude,1e-12)*1.12;
  const psd=d.bins.map(([x,v])=>[x/1000,Math.max(low,v===0?low:powerDB(v))]);
  const c1='var(--accent, #5865ef)',c2='#ed893c';
  return '<section class="panel iq-panel" aria-label="IQ 分析结果"><div class="panel-heading"><div><h2>复基带频谱</h2><p>'+esc(source)+' · '+f(d.sampleRateHz,7)+' Hz · '+(d.removeDC?'已去直流':'保留直流')+'</p></div><button class="button small" id="iq-export" type="button">导出 PSD CSV</button></div>'+
    '<dl class="iq-metrics"><div><dt>复样本</dt><dd>'+f(d.sampleCount,6)+'</dd></div><div><dt>主峰</dt><dd id="iq-peak">'+(d.dominantHz===null?'无':f(d.dominantHz,7)+' Hz')+'</dd></div><div><dt>频率分辨率</dt><dd>'+f(d.resolutionHz,5)+' Hz</dd></div><div><dt>原始 RMS</dt><dd>'+f(d.rms,4)+'</dd></div></dl>'+
    graph('双边功率谱密度','基带频率 (kHz)','PSD (dB re 1 unit²/Hz)',[[psd,c1]],-d.sampleRateHz/2000,d.sampleRateHz/2000,low,top)+
    '<p class="chart-caption">Hann 窗 · 50% 重叠 · '+d.segments+' 段。纵轴相对 1 幅值单位²/Hz，不代表 dBm。主峰取离散频率格点。</p></section>'+
    '<div class="iq-charts"><section class="panel iq-panel"><div class="panel-heading"><h2>I/Q 时域</h2><span class="tiny-label">前 '+head.length+' 点</span></div>'+
    graph('I/Q 时域','时间 (ms)','幅值',[[head.map((v,k)=>[1000*k/d.sampleRateHz,v[0]]),c1],[head.map((v,k)=>[1000*k/d.sampleRateHz,v[1]]),c2]],0,1000*(head.length-1)/d.sampleRateHz,-mag,mag)+'<p class="chart-caption">蓝紫为 I，橙色为 Q。时域和散点均保留原始直流。</p></section>'+
    '<section class="panel iq-panel"><div class="panel-heading"><h2>I/Q 散点</h2><span class="tiny-label">原始采样，不作符号判决</span></div>'+
    graph('原始 I/Q 散点','I','Q',[[sample,c1]],-mag,mag,-mag,mag,true)+'<p class="chart-caption">直流偏置：I '+f(d.dcI,4)+'，Q '+f(d.dcQ,4)+'；文件时长 '+f(d.durationSeconds,5)+' s。</p></section></div>';
}
export function iqView(){
  return '<div class="page-title"><div><div class="eyebrow">MEASURE. INSPECT. VERIFY.</div><h1>I/Q 信号分析</h1><p>导入 GNU Radio 或 SDR 导出的复基带样本，从时域和频谱定位异常。</p></div></div>'+
  '<section class="panel iq-panel iq-controls"><div class="panel-heading"><div><h2>选择输入</h2><p>样本留在浏览器，不上传、不写入实验库。</p></div><button class="button" id="iq-demo" type="button">加载双音样例</button></div>'+
  '<form id="iq-form"><div class="iq-fields">'+
  '<label class="field"><span>样本文件</span><input type="file" id="iq-file" accept=".csv,.cf32,.cfile,.fc32"></label>'+
  '<label class="field"><span>采样率 (Hz)</span><input id="iq-rate" type="number" min="1" max="100000000" step="any" value="'+esc(inspect.rate)+'" required></label>'+
  '<label class="field"><span>FFT 点数</span><select id="iq-fft">'+[64,128,256,512,1024,2048,4096].map(n=>'<option '+(n===inspect.fftSize?'selected':'')+'>'+n+'</option>').join('')+'</select></label></div>'+
  '<div class="iq-actions"><label><input id="iq-dc" type="checkbox" '+(inspect.dc?'checked':'')+'> 频谱去直流</label>'+
  '<button class="button primary" id="iq-run" type="submit" '+(inspect.busy?'disabled':'')+'>'+(inspect.busy?'正在分析…':'分析样本')+'</button></div>'+
  '<p class="iq-help">支持两列 I,Q 的 CSV，或小端交错 float32 I/Q（.cf32 / .cfile / .fc32）。最多 '+IQ_LIMIT.toLocaleString('zh-CN')+' 样本、4 MiB；采样率需手动填入。'+(inspect.file?' 当前文件：'+esc(inspect.file.name)+'。':'')+'</p>'+
  '<p class="inline-error" id="iq-error" role="alert">'+esc(inspect.error)+'</p></form></section>'+
  (inspect.result?result():'<section class="panel iq-empty"><strong>先用一个已知信号检验读数</strong><p>双音样例含 +6 kHz、−9 kHz 以及直流偏置。试着切换「去直流」，看看频谱中间发生了什么。</p></section>');
}
export function bindIQ(paint){
  const form=document.querySelector('#iq-form');
  if(!form)return;
  const get=id=>document.getElementById(id);
  get('iq-file').onchange=e=>{
    const file=e.target.files?.[0];
    if(!file)return;
    running?.terminate(); running=null; inspect.busy=false; inspect.error=''; inspect.result=null; inspect.file=file;
    paint();
  };
  get('iq-rate').oninput=e=>{inspect.rate=e.target.value;};
  get('iq-fft').onchange=e=>{inspect.fftSize=Number(e.target.value);};
  get('iq-dc').onchange=e=>{inspect.dc=e.target.checked;};
  const start=()=>{
    running?.terminate(); running=null; inspect.error=''; inspect.result=null; inspect.busy=false;
    const file=inspect.file;
    if(file&&(file.size>FILE_LIMIT||!/\.(csv|cf32|fc32|cfile)$/i.test(file.name))){
      inspect.error='需要支持的文件类型，且文件不得超过 4 MiB';paint();return;
    }
    try{
      const worker=new Worker(new URL('./iq-worker.js',import.meta.url),{type:'module'});
      running=worker;inspect.busy=true;paint();
      const finish=({d,sample,head,error})=>{
        if(running!==worker)return;
        worker.terminate();running=null;inspect.busy=false;
        if(error) inspect.error=error;
        else inspect.result={d,sample,head,source:file?.name??'内置双音样例'};
        paint();
      };
      worker.onmessage=e=>finish(e.data);
      worker.onerror=()=>finish({error:'无法启动分析线程，请刷新后重试'});
      worker.postMessage({file,binary:file&&!/\.csv$/i.test(file.name),rate:Number(inspect.rate),fftSize:inspect.fftSize,dc:inspect.dc});
    }catch(error){running?.terminate();running=null;inspect.busy=false;inspect.error=error.message;paint();}
  };
  form.onsubmit=e=>{e.preventDefault();start();};
  get('iq-demo').onclick=()=>{inspect.file=null;inspect.rate='48000';inspect.fftSize=1024;inspect.dc=true;start();};
  const exportButton=get('iq-export');
  if(exportButton)exportButton.onclick=()=>{
    const d=inspect.result.d;
    const header='frequency_hz,psd_units_squared_per_hz';
    saveFile('signalforge-iq-psd.csv',[header,...d.bins.map(p=>p.join(','))].join('\r\n'),'text/csv;charset=utf-8');
  };
}
