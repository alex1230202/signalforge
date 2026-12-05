import { esc, fmt } from './utils.js';
export const colors = ['#5865ef', '#f28a43', '#16a58a', '#be6cde'];
const line = (x1,y1,x2,y2,cls = 'gridline') => '<line class="' + cls + '" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"/>';
const label = (x,y,text,anchor = 'middle') => '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '" class="chart-label">' + esc(text) + '</text>';
function svg(content, viewBox, name, cls = '') {
  return '<svg class="chart ' + cls + '" role="img" aria-label="' + esc(name) + '" viewBox="' + viewBox + '">' + content + '</svg>';
}
export function berChart(series, height = 270) {
  const valid = series.filter(s => s.points?.length);
  if (!valid.length) return '<div class="chart-empty">运行实验后，误码率曲线将在此显示</div>';
  const points = valid.flatMap(s => s.points), minX = Math.min(...points.map(p => p.snr)), maxX = Math.max(minX + 1, ...points.map(p => p.snr));
  const floor = -Math.min(8, Math.max(5, Math.ceil(-Math.log10(Math.min(...points.map(p => p.ber || p.upper)))) + 1));
  const w = 650, h = height, left = 60, right = 28, top = 18, bottom = 42;
  const x = v => left + (v - minX) / (maxX - minX) * (w-left-right);
  const y = v => top + Math.log10(Math.max(10 ** floor, v)) / floor * (h-top-bottom);
  let out = '';
  for (let e = 0; e >= floor; e--) { out += line(left,y(10**e),w-right,y(10**e)) + label(left-12,y(10**e)+4,e === 0 ? '1' : '10' + ['⁰','¹','²','³','⁴','⁵','⁶','⁷','⁸'][-e].replace(/^/, '⁻'),'end'); }
  const ticks = [...new Set(points.map(p => p.snr))].sort((a,b)=>a-b);
  ticks.filter((_,i)=>i % Math.max(1,Math.ceil(ticks.length / 9)) === 0).forEach(v => { out += line(x(v),top,x(v),h-bottom) + label(x(v),h-bottom+22,fmt(v,1)); });
  valid.forEach((s,index) => {
    const color = s.color ?? colors[index % colors.length];
    if (valid.length === 1) {
      const bounds = s.points.map(p => x(p.snr)+','+y(p.upper)).concat([...s.points].reverse().map(p=>x(p.snr)+','+y(p.lower)));
      out += '<polygon points="' + bounds.join(' ') + '" fill="' + color + '" opacity=".09"/>';
    }
    const theory = s.points.filter(p => p.theoretical !== null);
    if (theory.length) out += '<polyline fill="none" stroke="' + color + '" stroke-width="1.7" stroke-dasharray="5 5" opacity=".55" points="' + theory.map(p=>x(p.snr)+','+y(p.theoretical)).join(' ') + '"/>';
    // Zero-error upper bounds are statistical limits, not BER estimates: keep them disconnected.
    let segment = [];
    const flush = () => {
      if (segment.length > 1) out += '<polyline fill="none" stroke="' + color + '" stroke-width="2.4" points="' + segment.join(' ') + '"/>';
      segment = [];
    };
    s.points.forEach(p => { if (p.errors === 0) flush(); else segment.push(x(p.snr)+','+y(p.ber)); });
    flush();
    s.points.forEach(p => {
      const title = esc(s.name + ' | ' + p.snr + ' dB | BER ' + fmt(p.ber,6) + ' | errors ' + p.errors + ' / ' + p.bits + ' | 95% CI [' + fmt(p.lower,6) + ', ' + fmt(p.upper,6) + ']');
      out += p.errors === 0 ? '<path d="M'+(x(p.snr)-4)+','+(y(p.upper)-3)+'h8l-4 7z" fill="'+color+'"><title>'+title+'</title></path>' :
        '<circle cx="'+x(p.snr)+'" cy="'+y(p.ber)+'" r="3.8" fill="var(--panel)" stroke="'+color+'" stroke-width="2"><title>'+title+'</title></circle>';
    });
  });
  out += label((w+left-right)/2,h-3,'Eb/N₀ (dB)') + label(left,10,'BER','start');
  return svg(out,'0 0 '+w+' '+h,'误码率对比曲线；纵轴为对数刻度，零误码使用置信上界');
}
export function constellationChart(d) {
  if (!d) return '<div class="chart-empty">等待接收符号</div>';
  const w=330,h=252,cx=165,cy=118,scale=44,limit=2.6;
  let out='';
  for(let i=-2;i<=2;i++) out+=line(cx+i*scale,cy-limit*scale,cx+i*scale,cy+limit*scale,i===0?'axisline':'gridline')+line(cx-limit*scale,cy+i*scale,cx+limit*scale,cy+i*scale,i===0?'axisline':'gridline');
  let clipped=0;
  d.constellation.forEach(([i,q]) => {
    if(Math.abs(i)>limit || Math.abs(q)>limit) {clipped++; return;}
    out+='<circle cx="'+(cx+i*scale).toFixed(2)+'" cy="'+(cy-q*scale).toFixed(2)+'" r="1.65" fill="#6c78f2" opacity=".39"/>';
  });
  d.reference.forEach(([i,q])=>out+='<path d="M'+(cx+i*scale-4)+','+(cy-q*scale)+'h8M'+(cx+i*scale)+','+(cy-q*scale-4)+'v8" stroke="#f28a43" stroke-width="2.2"/>');
  out+=label(w-35,cy-7,'I')+label(cx+12,14,'Q')+label(cx,h-5,clipped ? clipped+' 个越界符号未绘制' : d.constellation.length+' 个接收符号 · 归一化 Es = 1');
  return svg(out,'0 0 '+w+' '+h,'接收星座图，橙色十字为理想星座点');
}
export function waveChart(d) {
  if(!d)return '<div class="chart-empty">等待符号序列</div>';
  const w=650,h=205,l=42,r=18,t=15,b=34, data=d.waveform;
  const max=Math.max(2,...data.i.map(Math.abs),...data.q.map(Math.abs));
  const x=n=>l+n/(data.i.length-1)*(w-l-r),y=v=>t+(max-v)/(2*max)*(h-t-b);
  let out='';
  [-max,0,max].forEach(v=>out+=line(l,y(v),w-r,y(v))+label(l-8,y(v)+4,fmt(v,1),'end'));
  for(let n=0;n<96;n+=16)out+=label(x(n),h-b+20,n);
  ['i','q'].forEach((k,j)=>out+='<polyline fill="none" stroke="'+colors[j]+'" stroke-width="1.6" opacity=".9" points="'+data[k].map((v,n)=>x(n)+','+y(v)).join(' ')+'"/>');
  return svg(out+label((w+l-r)/2,h-1,'符号索引'),'0 0 '+w+' '+h,'接收基带 I Q 符号序列，未经脉冲成形');
}
export function spectrumChart(d) {
  if(!d)return '<div class="chart-empty">等待频谱数据</div>';
  const w=650,h=205,l=42,r=18,t=15,b=34;
  const x=v=>l+(v+.5)*(w-l-r),y=v=>t+(12-Math.max(-45,Math.min(12,v)))/57*(h-t-b);
  let out='';
  [-40,-20,0].forEach(v=>out+=line(l,y(v),w-r,y(v))+label(l-8,y(v)+4,v,'end'));
  [-.5,-.25,0,.25,.5].forEach(v=>out+=label(x(v),h-b+20,v));
  out+='<polyline fill="none" stroke="#16a58a" stroke-width="1.4" points="'+d.spectrum.map(p=>x(p.frequency)+','+y(p.power)).join(' ')+'"/>';
  return svg(out+label((w+l-r)/2,h-1,'归一化频率 f / Rs')+label(l,10,'PSD (dB)','start'),'0 0 '+w+' '+h,'256 点 Hann 窗双边符号率功率谱');
}
