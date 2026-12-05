import { iqView, bindIQ } from './iq-view.js';
import { DEFAULT_CONFIG, validateConfig, snrValues, ENGINE_VERSION, APP_VERSION } from '/shared/model.js';
import { api, esc, fmt, date, badge, icon, saveFile } from './utils.js';
import { berChart, constellationChart, waveChart, spectrumChart, colors } from './charts.js';

const root = document.getElementById('root');
const readLocal = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const writeLocal = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* App still works when storage is unavailable. */ } };
let draft = { ...DEFAULT_CONFIG };
try { draft = validateConfig(readLocal('sf-draft', DEFAULT_CONFIG)); } catch { /* Replace malformed local drafts. */ }
const storedCompare = readLocal('sf-compare', []);
const state = {
  view: location.hash.slice(1) || 'workbench', projects: [], runs: [], selected: null,
  selectedId: readLocal('sf-selected', null), projectId: readLocal('sf-project', ''),
  draft, name: '', notes: '', search: '', filter: 'all', starredOnly: false,
  compare: Array.isArray(storedCompare) ? [...new Set(storedCompare.filter(v => typeof v === 'string'))].slice(0,3) : [],
  cache: new Map(), online: false, ready: false, busy: false, chartTab: 'wave', error: '',
};
if (!['workbench','experiments','compare','iq','guide'].includes(state.view)) state.view = 'workbench';
let theme = readLocal('sf-theme', 'light');
document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
const nav = [
  ['workbench','lab','实验工作台','01'], ['experiments','archive','实验档案','02'],
  ['compare','compare','结果对比','03'], ['iq','activity','I/Q 信号分析','04'], ['guide','book','方法与文档','05'],
];
function shell() {
  root.innerHTML = '<div class="app-shell"><aside class="sidebar"><a class="brand" href="#workbench"><span class="brand-mark">'+icon('activity',25)+'</span><span>SignalForge<small>COMMUNICATION LAB</small></span></a>'+
    '<div class="nav-label">WORKSPACE</div><nav aria-label="主导航">'+nav.map(([id,ic,title,n])=>'<a href="#'+id+'" class="nav-item '+(state.view===id?'active':'')+'" data-nav="'+id+'">'+icon(ic)+'<span>'+title+'</span><small>'+n+'</small></a>').join('')+'</nav>'+
    '<div class="side-projects"><div class="nav-label">PROJECTS <button class="icon-btn" data-action="project" aria-label="新建项目">'+icon('plus',15)+'</button></div><div id="project-list"></div></div>'+
    '<div class="sidebar-bottom"><div class="local-badge">'+icon('cpu')+'<div>本地计算引擎<small>Worker threads · SQLite</small></div><span class="connection-dot"></span></div><button class="theme-toggle" data-action="theme">'+icon('sun')+'<span>切换外观</span><span class="keycap">◐</span></button><div class="side-version">SignalForge v'+APP_VERSION+'<span>LOCAL FIRST</span></div></div></aside>'+
    '<div class="workspace"><header class="topbar"><div class="breadcrumb">'+icon('folder',16)+'<span id="breadcrumb-project">我的工作空间</span><span class="slash">/</span><strong id="breadcrumb-view">实验工作台</strong></div><div class="top-actions"><span id="connection" class="engine-state">正在连接…</span><button class="icon-btn mobile-nav" data-action="menu" aria-label="展开导航">'+icon('menu')+'</button><button class="avatar" data-action="guide" aria-label="查看项目说明">SF</button></div></header><main id="main"></main><footer class="footer"><span>可复现的每一次探索。</span><span>Es = 1 · Gray mapping · Monte Carlo</span></footer></div></div><div id="toast" class="toast" role="status" aria-live="polite"></div><dialog id="dialog"></dialog><input type="file" id="import-file" accept=".json,application/json" hidden>';
}
function updateShell() {
  document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('active', el.dataset.nav===state.view));
  document.getElementById('breadcrumb-view').textContent = nav.find(v=>v[0]===state.view)?.[2] ?? '';
  document.getElementById('breadcrumb-project').textContent = state.projects.find(p=>p.id===state.projectId)?.name ?? '我的工作空间';
  document.getElementById('connection').innerHTML = '<i class="'+(state.online?'online':'offline')+'"></i>'+(state.online?'本机引擎在线':'连接已断开');
  document.getElementById('project-list').innerHTML = state.projects.map(p=>'<button class="project-item '+(p.id===state.projectId?'selected':'')+'" data-action="select-project" data-id="'+esc(p.id)+'">'+icon('folder',16)+'<span>'+esc(p.name)+'</span><small>'+state.runs.filter(r=>r.projectId===p.id).length+'</small></button>').join('');
}
function title(eyebrow, name, sub, actions = '') {
  return '<div class="page-title"><div><div class="eyebrow">'+eyebrow+'</div><h1>'+name+'</h1><p>'+sub+'</p></div><div class="page-actions">'+actions+'</div></div>';
}
function button(action, text, ic, cls='button', extra='') {
  return '<button type="button" class="'+cls+'" data-action="'+action+'" '+extra+'>'+(ic?icon(ic):'')+text+'</button>';
}
function runOptions() { return state.projects.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===state.projectId?'selected':'')+'>'+esc(p.name)+'</option>').join(''); }
function configNumber(key, text, min, max, step=1) {
  return '<label class="field"><span>'+text+'</span><input id="config-'+key+'" name="'+key+'" type="number" value="'+state.draft[key]+'" min="'+min+'" max="'+max+'" step="'+step+'" required></label>';
}
function configPanel() {
  const c=state.draft, n=snrValues(c).length;
  return '<section class="panel config-panel"><div class="panel-heading"><h2>'+icon('lab')+'链路配置</h2><span class="tiny-label">CONFIGURATION</span></div>'+
    '<form id="run-form"><label class="field"><span>实验名称</span><input id="run-name" name="name" maxlength="100" placeholder="自动命名：调制方式 · 信道" value="'+esc(state.name)+'"></label>'+
    '<label class="field"><span>所属项目</span><select id="run-project" name="projectId">'+runOptions()+'</select></label>'+
    '<div class="field"><span>调制方式 <span class="hint-inline">Gray 编码</span></span><div class="segmented" role="group" aria-label="调制方式">'+['BPSK','QPSK','16QAM'].map(m=>'<button type="button" class="'+(c.modulation===m?'selected':'')+'" data-action="modulation" data-value="'+m+'">'+(m==='16QAM'?'16-QAM':m)+'</button>').join('')+'</div></div>'+
    '<label class="field"><span>信道模型</span><select id="config-channel" name="channel"><option value="AWGN" '+(c.channel==='AWGN'?'selected':'')+'>AWGN · 加性高斯白噪声</option><option value="Rayleigh" '+(c.channel==='Rayleigh'?'selected':'')+'>Rayleigh · 平坦快衰落</option></select></label>'+
    '<div class="field-label">Eb/N₀ 扫描 <span class="unit">dB</span></div><div class="three-fields">'+configNumber('snrStart','起始',-4,24,.5)+configNumber('snrEnd','结束',-4,24,.5)+configNumber('snrStep','步长',.5,8,.5)+'</div>'+
    '<label class="field"><span>每点仿真比特数</span><select id="config-bits" name="bits">'+[10000,50000,200000,1000000,2000000].map(b=>'<option value="'+b+'" '+(c.bits===b?'selected':'')+'>'+b.toLocaleString('en-US')+' bit</option>').join('')+(![10000,50000,200000,1000000,2000000].includes(c.bits)?'<option selected value="'+c.bits+'">'+c.bits+' bit</option>':'')+'</select></label>'+
    '<div class="two-fields">'+configNumber('seed','随机种子',0,4294967295)+configNumber('phase','残余相位 (°)',-45,45,.5)+'</div>'+
    '<div class="compute-summary">'+icon('cpu',16)+'<span id="compute-summary">'+n+' 个扫描点 · '+fmt(n*c.bits/1000000,2)+' Mbit</span></div>'+
    '<div class="inline-error" id="form-error" role="alert"></div><button class="button primary run-button" type="submit" '+(state.busy?'disabled':'')+'>'+icon('play',17)+(state.busy?'正在提交…':'运行仿真')+'<span class="shortcut">Ctrl ↵</span></button><p class="form-footnote">固定种子可复现实验 · 结果自动保存</p></form></section>';
}
function chain() {
  const labels=[['01','比特源','Seeded PRNG'],['02','数字调制','Gray mapping'],['03','信道传输',state.draft.channel],['04','相干检测','Hard decision'],['05','性能统计','BER · EVM']];
  return '<section class="signal-chain" aria-label="通信链路">'+labels.map(([n,t,s],i)=>'<div class="chain-node"><span class="chain-index">'+n+'</span><div><strong>'+t+'</strong><small>'+s+'</small></div></div>'+(i<4?'<span class="chain-arrow">'+icon('chevron',17)+'</span>':'')).join('')+'</section>';
}
function stats() {
  const completed=state.runs.filter(r=>r.status==='completed').length, active=state.runs.filter(r=>r.status==='running'||r.status==='queued').length;
  const selected=state.selected, points=selected?.result?.points, last=points?.at(-1);
  return '<div class="stats-grid">'+[
    ['archive','已完成实验',String(completed),'每次运行均持久化保存','blue'],
    ['cpu','后台任务',String(active),active?'正在执行与排队的计算':'计算引擎已就绪','orange'],
    ['target','末点 BER',last?fmt(last.ber,6):'—',last?(last.errors===0?'零误码 · 95% 上界 '+fmt(last.upper):last.snr+' dB · '+last.errors+' 个误码'):'运行后显示统计结果','green'],
    ['bolt','计算耗时',selected?.result?fmt(selected.result.elapsedMs)+' ms':'—',selected?.result?selected.config.bits.toLocaleString('en-US')+' bit / 扫描点':'两路并行 · 独立工作线程','purple']
  ].map(([ic,l,v,s,color])=>'<div class="stat-card"><div class="stat-top"><span>'+l+'</span><span class="stat-icon '+color+'">'+icon(ic,18)+'</span></div><strong class="stat-value mono">'+v+'</strong><small>'+s+'</small></div>').join('')+'</div>';
}
function resultPanels(run) {
  if(!run) return '<section class="panel empty-result"><div class="empty-orbit">'+icon('activity',42)+'</div><h2>从一个好问题开始</h2><p>选择调制方式与信道，运行你的第一次链路实验。</p><div class="empty-chips"><span>误码率扫描</span><span>星座分析</span><span>可复现结果</span></div></section>';
  if(run.status==='running'||run.status==='queued') return '<section class="panel task-panel"><div class="task-spinner">'+icon('cpu',32)+'</div>'+badge(run.status)+'<h2>'+esc(run.name)+'</h2><p>后台正在计算 '+snrValues(run.config).length+' 个 Eb/N₀ 扫描点</p><div class="progress"><span style="width:'+run.progress+'%"></span></div><strong class="mono">'+run.progress+'%</strong><p>可以切换页面，实验将在后台继续。</p>'+button('cancel','取消本次计算','close','button','data-id="'+run.id+'"')+'</section>';
  if(!run.result) return '<section class="panel task-panel">'+badge(run.status)+'<h2>'+esc(run.name)+'</h2><p>'+esc(run.error ?? '本次实验已取消，可复用参数重新运行。')+'</p>'+button('reuse','复用参数','refresh','button','data-id="'+run.id+'"')+'</section>';
  const r=run.result,d=r.diagnostics,mid=r.points.find(p=>p.snr===d.snr);
  const theoryPresent=r.points.some(p=>p.theoretical!==null);
  return '<section class="panel ber-panel"><div class="panel-heading"><div><h2>误码率性能 <span class="tiny-label">BER PERFORMANCE</span></h2><p>'+esc(run.name)+' · '+run.config.bits.toLocaleString('en-US')+' bit / 点</p></div><div class="panel-tools">'+badge('completed')+button('compare-add','加入对比','plus','button small','data-id="'+run.id+'"')+'</div></div>'+
    '<div class="chart-legend"><span><i style="background:'+colors[0]+'"></i>仿真结果</span>'+(theoryPresent?'<span><i class="dash"></i>理论值</span>':'')+'<span><i class="band"></i>95% 置信区间</span><span class="legend-note">悬停数据点查看详情</span></div>'+
    berChart([{name:run.name,points:r.points}])+'<div class="chart-caption">'+icon('info',14)+'零误码点以 ▼ 标在 95% 置信上界；BER 数值仍为 0。</div></section>'+
    '<div class="diagnostic-grid"><section class="panel constellation-panel"><div class="panel-heading"><h2>接收星座图</h2><span class="chip">'+d.snr+' dB</span></div>'+constellationChart(d)+'<div class="constellation-footer"><span><i class="dot purple"></i>接收符号</span><span><i class="cross">+</i>理想点</span><strong>EVM '+fmt(mid.evm)+'%</strong></div></section>'+
    '<section class="panel waveform-panel"><div class="panel-heading"><div class="chart-tabs" role="group" aria-label="信号视图"><button data-action="chart-tab" data-value="wave" class="'+(state.chartTab==='wave'?'active':'')+'">I/Q 序列</button><button data-action="chart-tab" data-value="spectrum" class="'+(state.chartTab==='spectrum'?'active':'')+'">功率谱</button></div><span class="tiny-label">'+d.snr+' dB</span></div>'+
    (state.chartTab==='wave'?'<div class="chart-legend compact"><span><i style="background:'+colors[0]+'"></i>同相 I</span><span><i style="background:'+colors[1]+'"></i>正交 Q</span></div>'+waveChart(d):'<div class="chart-legend compact"><span><i style="background:#16a58a"></i>256-point FFT · Hann</span></div>'+spectrumChart(d))+
    '<div class="chart-caption">'+(state.chartTab==='wave'?'符号率复基带采样，折线连接符号；尚未进行脉冲成形。':'双边符号率周期图；频率以符号率 Rs 归一化。')+'</div></section></div>'+
    '<section class="panel result-details"><details><summary>逐点数据与实验笔记 <span>'+r.points.length+' 个扫描点 '+icon('chevron',16)+'</span></summary><div class="details-content">'+dataTable(r.points)+
    '<form id="notes-form"><label class="field"><span>实验名称</span><input name="name" maxlength="100" required value="'+esc(run.name)+'"></label><label class="field"><span>实验笔记 / 观察与结论</span><textarea name="notes" rows="3" maxlength="5000" placeholder="记录你观察到的现象、原因和下一步实验…">'+esc(run.notes)+'</textarea></label><div class="notes-actions"><span>Engine v'+r.engineVersion+' · Seed '+run.config.seed+' · '+date(run.createdAt)+'</span><button class="button small" type="submit">'+icon('check',15)+'保存笔记</button></div></form></div></details></section>';
}
function dataTable(points) {
  return '<div class="table-scroll"><table class="data-table"><thead><tr><th>Eb/N₀ (dB)</th><th>误码数 / bit</th><th>BER</th><th>95% CI</th><th>理论 BER</th><th>EVM</th></tr></thead><tbody>'+points.map(p=>'<tr><td>'+p.snr+'</td><td>'+p.errors+' / '+p.bits+'</td><td>'+fmt(p.ber,6)+'</td><td>['+fmt(p.lower,6)+', '+fmt(p.upper,6)+']</td><td>'+fmt(p.theoretical,6)+'</td><td>'+fmt(p.evm)+'%</td></tr>').join('')+'</tbody></table></div>';
}
function workbench() {
  const has=state.selected?.result;
  return title('BUILD. SIMULATE. DISCOVER.','让每一个信号，都有答案。','配置通信链路，验证理论，把灵感变成可复现的实验。',button('import','导入配置','upload','button ghost')+(has?button('export-menu','导出实验','download','button'):button('guide','实验指南','book','button')))+
    '<div class="presets"><span class="preset-label">'+icon('bolt',16)+'快速开始</span>'+[['qpsk','QPSK 基准验证','入门'],['qam','16-QAM 高阶调制','进阶'],['fading','Rayleigh 衰落','信道']].map(([v,t,b])=>'<button data-action="preset" data-value="'+v+'">'+t+'<small>'+b+'</small>'+icon('arrow',14)+'</button>').join('')+'</div>'+
    stats()+chain()+'<div class="lab-grid">'+configPanel()+'<div class="results-column">'+resultPanels(state.selected)+'</div></div>'+
    '<section class="bottom-note">'+icon('info',17)+'<div><strong>设计实验，也理解结果。</strong><span>在相同 Eb/N₀ 下，Gray 编码的 BPSK 与 QPSK 具有相同理论 BER。试着分别运行，再到「结果对比」验证。</span></div>'+button('guide','了解原理','arrow','text-button')+'</section>';
}
function experiments() {
  let rows=state.runs.filter(r=>r.projectId===state.projectId);
  if(state.search) rows=rows.filter(r=>(r.name+' '+r.config.modulation+' '+r.config.channel+' '+r.notes).toLowerCase().includes(state.search.toLowerCase()));
  if(state.filter!=='all')rows=rows.filter(r=>r.status===state.filter);
  if(state.starredOnly)rows=rows.filter(r=>r.starred);
  return title('YOUR RESEARCH, ORGANIZED.','实验档案','每一次计算，都是下一次探索的起点。显示最近 500 次实验。',button('project-manage','项目管理','folder','button ghost')+button('new','新建实验','plus','button primary'))+
    '<section class="panel archive-panel"><div class="archive-toolbar"><label class="search-field">'+icon('search')+'<input id="search" placeholder="搜索名称、调制方式或笔记…" value="'+esc(state.search)+'"></label><div class="filter-actions"><select id="status-filter" aria-label="按状态筛选">'+[['all','全部状态'],['completed','已完成'],['running','计算中'],['queued','等待中'],['failed','失败'],['cancelled','已取消']].map(([v,t])=>'<option value="'+v+'" '+(state.filter===v?'selected':'')+'>'+t+'</option>').join('')+'</select>'+button('filter-stars','收藏','star','button small '+(state.starredOnly?'is-active':''))+'</div></div>'+
    (rows.length?'<div class="table-scroll"><table class="experiment-table"><thead><tr><th style="width:42px"></th><th>实验名称 / 创建时间</th><th>链路配置</th><th>扫描范围</th><th>状态</th><th>操作</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><button class="icon-btn star-button '+(r.starred?'starred':'')+'" aria-label="'+(r.starred?'取消收藏':'收藏实验')+'" data-action="star" data-id="'+r.id+'">'+icon('star',17)+'</button></td><td><button class="run-link" data-action="open" data-id="'+r.id+'">'+esc(r.name)+'</button><small>'+date(r.createdAt)+' · Seed '+r.config.seed+'</small></td><td><span class="mod-chip">'+r.config.modulation.replace('16QAM','16-QAM')+'</span><small>'+r.config.channel+' · '+fmt(r.config.bits/1000)+'k bit</small></td><td class="mono">'+r.config.snrStart+' → '+r.config.snrEnd+' dB<small>步长 '+r.config.snrStep+' dB</small></td><td>'+badge(r.status)+(r.status==='running'?'<small>'+r.progress+'%</small>':'')+'</td><td><div class="row-actions">'+button('reuse','','copy','icon-btn','data-id="'+r.id+'" aria-label="复用实验参数"')+(r.status==='completed'?button('compare-add','','compare','icon-btn','data-id="'+r.id+'" aria-label="加入对比"'):'')+(['queued','running'].includes(r.status)?button('cancel','','close','icon-btn','data-id="'+r.id+'" aria-label="取消实验"'):button('delete','','trash','icon-btn danger','data-id="'+r.id+'" aria-label="删除实验"'))+'</div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-state">'+icon('archive',40)+'<h2>这里还没有实验</h2><p>运行一个实验，或调整筛选条件。</p>'+button('new','开始一个新实验','plus','button primary')+'</div>')+
    '<div class="table-foot">'+rows.length+' 个实验<span>SQLite 持久化 · 配置与结果一同归档</span></div></section>';
}
function compareView() {
  const selected=state.compare.map(id=>state.cache.get(id)).filter(r=>r?.result);
  const eligible=state.runs.filter(r=>r.status==='completed');
  return title('COMPARE. QUESTION. UNDERSTAND.','把差异，放在同一张图里。','最多同时比较三个实验。统一坐标显示 BER；虚线为对应理论值。',button('compare-clear','清空对比','close','button ghost'))+
    '<div class="compare-layout"><section class="panel compare-picker"><div class="panel-heading"><h2>选择实验</h2><span class="chip">'+selected.length+' / 3</span></div><div class="compare-list">'+(eligible.length?eligible.map(r=>'<button class="compare-option '+(state.compare.includes(r.id)?'selected':'')+'" data-action="compare-toggle" data-id="'+r.id+'"><span class="checkbox">'+(state.compare.includes(r.id)?icon('check',13):'')+'</span><div><strong>'+esc(r.name)+'</strong><small>'+r.config.modulation+' · '+r.config.channel+' · '+fmt(r.config.bits/1000)+'k bit</small></div></button>').join(''):'<p class="muted">完成实验后即可加入对比。</p>')+'</div><p class="picker-tip">'+icon('info',15)+'不同信道、样本量和相位条件会影响对比结论，请结合下方配置表判断。</p></section>'+
    '<div class="results-column"><section class="panel"><div class="panel-heading"><h2>BER 曲线对比</h2><span class="tiny-label">COMPARATIVE ANALYSIS</span></div><div class="chart-legend">'+selected.map((r,i)=>'<span><i style="background:'+colors[i]+'"></i>'+esc(r.name)+'</span>').join('')+'</div>'+berChart(selected.map((r,i)=>({name:r.name,points:r.result.points,color:colors[i]})),330)+'<div class="chart-caption">▼ 为零误码点的 95% 置信上界；虚线为理论 BER。</div></section>'+
    (selected.length?'<section class="panel"><div class="panel-heading"><h2>实验条件与结果</h2></div><div class="table-scroll"><table class="compare-table"><thead><tr><th>指标</th>'+selected.map((r,i)=>'<th style="color:'+colors[i]+'">'+esc(r.name)+'</th>').join('')+'</tr></thead><tbody>'+[
      ['调制方式',r=>r.config.modulation],['信道模型',r=>r.config.channel],['每点比特数',r=>r.config.bits.toLocaleString('en-US')],['Eb/N₀ 扫描',r=>r.config.snrStart+' → '+r.config.snrEnd+' dB'],['残余相位',r=>r.config.phase+'°'],['随机种子',r=>r.config.seed],['末点 BER',r=>fmt(r.result.points.at(-1).ber,6)],['末点 95% 上界',r=>fmt(r.result.points.at(-1).upper,6)],['总耗时',r=>r.result.elapsedMs+' ms'],['引擎版本',r=>r.result.engineVersion]
    ].map(([t,f])=>'<tr><td>'+t+'</td>'+selected.map(r=>'<td>'+esc(f(r))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></section>':'')+'</div></div>';
}
function guide() {
  return title('THE SCIENCE BEHIND THE SIGNAL.','从运行结果，走向工程判断。','理解模型、统计和软件实现，才能把这个项目讲清楚。')+
    '<div class="guide-grid"><section class="panel guide-card"><span class="guide-number">01 / QUICK START</span><h2>三次实验，理解一条链路</h2><ol><li>运行「QPSK 基准验证」，观察仿真 BER 是否接近理论虚线。</li><li>保持其余配置不变，切换 BPSK。把两次实验加入对比，验证相同 Eb/N₀ 下的 BER 关系。</li><li>运行「Rayleigh 衰落」，比较相同 Eb/N₀ 下的误码率。然后增加比特数，观察置信区间收缩。</li></ol><div class="guide-callout">快捷键 <kbd>Ctrl</kbd> + <kbd>Enter</kbd> 运行仿真；实验会自动保存，可跨刷新和重启恢复。</div></section>'+
    '<section class="panel guide-card"><span class="guide-number">02 / SIGNAL MODEL</span><h2>归一化、噪声与检测</h2><p>每种调制方式的平均符号能量 Es = 1，k = log₂M。横轴统一使用每比特信噪比 Eb/N₀。</p><div class="formula">σ² = 1 / (2k · 10^(Eb/N₀ / 10))</div><p>I、Q 两个噪声分量独立且方差均为 σ²。接收机使用相干硬判决；QPSK 与 16-QAM 使用 Gray 映射。</p><p>Rayleigh 模型中 h ~ CN(0, 1)，每个符号独立变化；接收机假设精确知道 h，进行零迫均衡。残余相位在均衡后施加。</p></section>'+
    '<section class="panel guide-card"><span class="guide-number">03 / STATISTICS</span><h2>读懂零误码与置信区间</h2><p>BER = 误码数 / 实际比特数。零误码说明本次样本没有检测到错误，增加样本后仍可能出现误码。</p><p>图中阴影是 95% Wilson 区间；零误码点绘制在该区间的上界，悬停或展开表格可查看原始统计。</p><p>衰落下同一符号的比特错误会相关，Wilson 区间作为按比特统计的近似区间使用。EVM 为均衡后所有符号的 RMS 误差；深衰落会显著放大 EVM。</p><div class="guide-callout">高信噪比、低 BER 区域需要更长的仿真。使用上界判断结果，不要把图中的下移当作严格的 BER 测量。</div></section>'+
    '<section class="panel guide-card"><span class="guide-number">04 / THEORY & DIAGNOSTICS</span><h2>可核验的理论参考</h2><p>AWGN 下 BPSK / QPSK：Pb = Q(√(2γb))。16-QAM 使用 Gray 方形星座的精确比特误码公式。</p><div class="formula">Pb,16QAM = ¾Q(a) + ½Q(3a) − ¼Q(5a)<br>a = √(0.8γb)</div><p>Rayleigh 下 BPSK / QPSK：Pb = ½(1 − √(γb/(1+γb)))。非零残余相位及 Rayleigh 16-QAM 不显示理论参考线。</p><p>星座图与频谱取扫描的中间点。频谱来自 256 点 Hann 窗符号率序列，适合观察复基带统计；脉冲成形和射频带宽属于后续扩展。</p></section>'+
    '<section class="panel guide-card wide"><span class="guide-number">05 / ENGINEERING</span><h2>可以写进简历，也值得深入理解的实现</h2><div class="engineering-grid"><div><h3>确定性的计算引擎</h3><p>固定 PRNG、Box–Muller 高斯噪声、逐点独立种子、Gray 判决、FFT 与理论公式测试。结果附带版本和参数。</p></div><div><h3>持久化后台任务</h3><p>SQLite WAL 归档配置、结果与笔记。两路 Worker 并行；任务可取消，服务重启会重新排队未完成的计算。</p></div><div><h3>清晰的数据边界</h3><p>严格参数校验、队列限额、请求体限额、本机来源检查、参数化 SQL。JSON / CSV / HTML 报告导出。</p></div></div><div class="guide-callout">此版本面向本机单用户研究。源代码包含架构、API、测试与面试讲解文档；I/Q 分析可导入外部复基带样本。可继续扩展 RRC 成形、同步算法和 OFDM。</div></section></div>';
}
function render() {
  const focused=document.activeElement, id=focused?.id;
  const selection=focused instanceof HTMLInputElement && ['text','search'].includes(focused.type)?[focused.selectionStart,focused.selectionEnd]:null;
  updateShell();
  const main=document.getElementById('main');
  if(state.view==='iq') {main.innerHTML=iqView();bindIQ(()=>{if(state.view==='iq')render();});}
  else if(!state.ready) main.innerHTML='<div class="loading-screen"><div class="task-spinner">'+icon('activity',36)+'</div><h2>正在连接实验工作空间…</h2></div>';
  else main.innerHTML=(state.error?'<div class="error-banner" role="alert">'+icon('info')+esc(state.error)+button('refresh','重新连接','refresh','text-button')+'</div>':'')+({workbench,experiments,compare:compareView,iq:iqView,guide}[state.view]());
  if(id) { const next=document.getElementById(id); if(next) {next.focus({preventScroll:true}); if(selection) next.setSelectionRange(...selection);} }
}
let toastTimer;
function toast(message, error=false) {
  const el=document.getElementById('toast'); el.innerHTML=icon(error?'info':'check',18)+'<span>'+esc(message)+'</span>'; el.className='toast visible '+(error?'toast-error':'');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('visible'),4000);
}
function navigate(view) { if(location.hash==='#'+view) {state.view=view;render();} else location.hash=view; }
function persistDraft() { writeLocal('sf-draft',state.draft); writeLocal('sf-project',state.projectId); }
async function loadRun(id) {
  const run=await api('/runs/'+encodeURIComponent(id)); state.cache.set(id,run); return run;
}
let refreshing=false;
async function refresh(force=false) {
  if(refreshing)return; refreshing=true;
  try {
    const [runs,projects]=await Promise.all([api('/runs'),api('/projects')]);
    const changed=JSON.stringify(runs)!==JSON.stringify(state.runs)||!state.online;
    state.runs=runs; state.projects=projects;
    if(!projects.some(p=>p.id===state.projectId))state.projectId=projects[0]?.id ?? '';
    if(!state.ready && !state.selectedId)state.selectedId=runs[0]?.id ?? null;
    if(state.selectedId && !runs.some(r=>r.id===state.selectedId)) {state.selectedId=null;state.selected=null;}
    if(state.selectedId) {
      const summary=runs.find(r=>r.id===state.selectedId), cached=state.cache.get(state.selectedId);
      if(force||!cached||summary?.updatedAt!==cached.updatedAt)state.selected=await loadRun(state.selectedId);
      else state.selected=cached;
    }
    state.compare=state.compare.filter(id=>runs.some(r=>r.id===id&&r.status==='completed'));
    for(const id of state.compare) if(!state.cache.has(id)||force) await loadRun(id);
    state.online=true;state.error='';state.ready=true;
    if(changed||force)render();else updateShell();
  } catch(error) {
    state.online=false;state.ready=true;state.error='无法连接计算服务：'+error.message;
    if(force||!document.querySelector('.error-banner'))render();
  } finally {refreshing=false;}
}
function dialog(content,onSubmit) {
  const d=document.getElementById('dialog');
  d.innerHTML='<div class="dialog-heading">'+button('dialog-close','','close','icon-btn','aria-label="关闭对话框"')+'</div>'+content+'<div id="dialog-error" class="inline-error" role="alert"></div>';
  d.onclose=()=>{d.innerHTML='';};
  const form=d.querySelector('form');
  if(form)form.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('[type="submit"]');if(b)b.disabled=true;try{await onSubmit(new FormData(form));if(d.open)d.close();}catch(error){document.getElementById('dialog-error').textContent=error.message;if(b)b.disabled=false;}};
  d.showModal();
  d.addEventListener('click',e=>{if(e.target===d)d.close();},{once:true});
}
async function addCompare(id,toggle=false) {
  if(toggle&&state.compare.includes(id))state.compare=state.compare.filter(v=>v!==id);
  else if(!state.compare.includes(id)) {
    if(state.compare.length>=3) {toast('最多比较三个实验，请先移除一个。',true);return;}
    state.compare.push(id);
    try { await loadRun(id); }
    catch (error) { state.compare=state.compare.filter(v=>v!==id); throw error; }
  }
  writeLocal('sf-compare',state.compare);render();
  if(!toggle)toast('已加入结果对比');
}
async function submitRun() {
  if(state.busy)return;
  state.busy=true;
  const errorEl=document.getElementById('form-error');
  try {
    const config=validateConfig(state.draft);
    const name=state.name.trim()||(config.modulation.replace('16QAM','16-QAM')+' · '+config.channel+' 实验');
    const run=await api('/runs',{method:'POST',body:JSON.stringify({name,projectId:state.projectId,config})});
    state.selectedId=run.id;state.selected=run;state.cache.set(run.id,run);writeLocal('sf-selected',run.id);
    await refresh(true);toast('实验已提交，计算结果将自动保存');
  }catch(error){if(errorEl)errorEl.textContent=error.message;toast(error.message,true);}
  finally{state.busy=false;const b=document.querySelector('.run-button');if(b)b.disabled=false;}
}
function report(run) {
  const html='<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>'+esc(run.name)+' · SignalForge</title><style>:root{--panel:#fff}body{font:15px/1.7 system-ui,sans-serif;max-width:1000px;margin:48px auto;color:#182337;padding:0 24px}.chart{width:100%}.chart-label{fill:#6d7890;font-size:11px}.gridline{stroke:#e8edf4;stroke-dasharray:3 4}.axisline{stroke:#b0bbc9}table{width:100%;border-collapse:collapse;font-size:12px}td,th{padding:9px;text-align:left;border-bottom:1px solid #ddd}h1{font-size:32px}p{white-space:pre-wrap}code{background:#f3f5fa;padding:12px;display:block;white-space:pre-wrap}.metadata{color:#61708a}footer{margin-top:32px;border-top:1px solid #ddd;padding-top:14px;font-size:12px}@media print{body{margin:0}.chart{max-height:300px}}</style><h1>'+esc(run.name)+'</h1><p class="metadata">SignalForge · Engine '+run.result.engineVersion+' · '+esc(run.createdAt)+'</p><h2>实验配置</h2><code>'+esc(JSON.stringify(run.config,null,2))+'</code><h2>误码率性能</h2>'+berChart([{name:run.name,points:run.result.points}],310)+'<p>实线为仿真；虚线为理论值；阴影为 95% Wilson 区间；▼ 为零误码的置信上界。</p>'+dataTable(run.result.points)+'<h2>接收星座图 · '+run.result.diagnostics.snr+' dB</h2>'+constellationChart(run.result.diagnostics)+'<h2>实验笔记</h2><p>'+esc(run.notes||'暂无笔记')+'</p><footer>符号率复基带仿真；Es = 1。Rayleigh 为逐符号独立平坦衰落，使用理想 CSI 均衡。衰落中的按比特 Wilson 区间为近似统计。计算耗时 '+run.result.elapsedMs+' ms。</footer></html>';
  saveFile('signalforge-report-'+run.id.slice(0,8)+'.html',html,'text/html;charset=utf-8');
}
const actions = {
  refresh:()=>refresh(true), guide:()=>navigate('guide'),
  menu:()=>document.querySelector('.sidebar').classList.toggle('mobile-open'),
  theme:()=>{theme=theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;writeLocal('sf-theme',theme);},
  modulation:el=>{state.draft.modulation=el.dataset.value;persistDraft();render();},
  'chart-tab':el=>{state.chartTab=el.dataset.value;render();},
  preset:el=>{
    const presets={qpsk:{...DEFAULT_CONFIG},qam:{...DEFAULT_CONFIG,modulation:'16QAM',snrEnd:16},fading:{...DEFAULT_CONFIG,modulation:'BPSK',channel:'Rayleigh',snrEnd:20}};
    state.draft={...presets[el.dataset.value]};state.name='';persistDraft();render();toast('已载入配置，点击运行仿真开始计算');
  },
  new:()=>{state.selectedId=null;state.selected=null;state.name='';state.draft={...DEFAULT_CONFIG};writeLocal('sf-selected',null);persistDraft();navigate('workbench');},
  'select-project':el=>{state.projectId=el.dataset.id;persistDraft();render();},
  open:async el=>{state.selectedId=el.dataset.id;state.selected=await loadRun(el.dataset.id);state.projectId=state.selected.projectId;writeLocal('sf-selected',state.selectedId);persistDraft();navigate('workbench');},
  reuse:async el=>{const run=await loadRun(el.dataset.id);state.draft={...run.config};state.name=run.name+' · 复验';state.projectId=run.projectId;persistDraft();navigate('workbench');toast('已复用参数，可修改后运行');},
  cancel:async el=>{await api('/runs/'+el.dataset.id+'/cancel',{method:'POST'});await refresh(true);toast('实验已取消');},
  star:async el=>{const run=state.runs.find(r=>r.id===el.dataset.id);await api('/runs/'+run.id,{method:'PATCH',body:JSON.stringify({starred:!run.starred})});await refresh(true);},
  'filter-stars':()=>{state.starredOnly=!state.starredOnly;render();},
  'compare-add':el=>addCompare(el.dataset.id),
  'compare-toggle':el=>addCompare(el.dataset.id,true),
  'compare-clear':()=>{state.compare=[];writeLocal('sf-compare',[]);render();},
  delete:el=>{
    const run=state.runs.find(r=>r.id===el.dataset.id);
    dialog('<h2>删除这次实验？</h2><p>「'+esc(run.name)+'」的配置、结果和笔记将一并删除。</p><form><div class="dialog-actions"><button class="button danger-fill" type="submit">确认删除</button></div></form>',async()=>{await api('/runs/'+run.id,{method:'DELETE'});state.cache.delete(run.id);await refresh(true);toast('实验已删除');});
  },
  project:()=>dialog('<h2>新建研究项目</h2><p>将相关实验保存在一起。</p><form><label class="field"><span>项目名称</span><input name="name" maxlength="80" required autofocus placeholder="例如：数字调制与信道编码"></label><label class="field"><span>项目说明</span><textarea name="description" rows="3" maxlength="1000"></textarea></label><div class="dialog-actions"><button class="button primary" type="submit">创建项目</button></div></form>',async data=>{const p=await api('/projects',{method:'POST',body:JSON.stringify(Object.fromEntries(data))});state.projectId=p.id;persistDraft();await refresh(true);toast('项目已创建');}),
  'project-manage':()=>{const p=state.projects.find(p=>p.id===state.projectId);const count=state.runs.filter(r=>r.projectId===p.id).length;dialog('<h2>'+esc(p.name)+'</h2><p>'+esc(p.description||'暂无项目说明')+'</p><p>最近归档中包含 '+count+' 个实验。</p><form><p class="muted">仅空项目可以删除；至少保留一个项目。</p><div class="dialog-actions"><button class="button danger-fill" type="submit" '+(count||state.projects.length<=1?'disabled':'')+'>删除空项目</button></div></form>',async()=>{await api('/projects/'+p.id,{method:'DELETE'});await refresh(true);toast('项目已删除');});},
  'dialog-close':()=>document.getElementById('dialog').close(),
  import:()=>document.getElementById('import-file').click(),
  'export-menu':()=>{
    const run=state.selected;if(!run?.result)return;
    dialog('<h2>导出实验</h2><p>'+esc(run.name)+'</p><div class="export-options"><a class="button" href="/api/runs/'+run.id+'/export?format=json" download>'+icon('download')+'完整 JSON 数据</a><a class="button" href="/api/runs/'+run.id+'/export?format=csv" download>'+icon('download')+'逐点 CSV 表格</a>'+button('report','独立 HTML 报告','book','button')+'</div><p class="muted">JSON 包含参数、结果与笔记，可导入参数重新运行。HTML 报告可直接打印为 PDF。</p>');
  },
  report:()=>{report(state.selected);document.getElementById('dialog').close();toast('报告已导出');},
};
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-action]');if(!el||el.disabled)return;
  const fn=actions[el.dataset.action];if(!fn)return;
  try{await fn(el);}catch(error){toast(error.message,true);}
});
document.addEventListener('submit',async e=>{
  if(e.target.id==='run-form'){e.preventDefault();if(e.target.reportValidity())await submitRun();}
  if(e.target.id==='notes-form'){
    e.preventDefault();try{const values=Object.fromEntries(new FormData(e.target));const run=await api('/runs/'+state.selectedId,{method:'PATCH',body:JSON.stringify(values)});state.selected=run;state.cache.set(run.id,run);await refresh();toast('笔记已保存');}catch(error){toast(error.message,true);}
  }
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='run-name'){state.name=el.value;return;}
  if(el.id==='search'){state.search=el.value;render();return;}
  if(el.closest('#run-form') && el.name in state.draft) {
    state.draft[el.name]=el.name==='channel'?el.value:Number(el.value);persistDraft();
    const count=snrValues(state.draft).length;const summary=document.getElementById('compute-summary');
    if(summary)summary.textContent=count+' 个扫描点 · '+fmt(count*state.draft.bits/1000000,2)+' Mbit';
  }
});
document.addEventListener('change',async e=>{
  const el=e.target;
  if(el.id==='run-project'){state.projectId=el.value;persistDraft();updateShell();}
  if(el.id==='config-channel')render();
  if(el.id==='status-filter'){state.filter=el.value;render();}
  if(el.id==='import-file'&&el.files?.[0]){
    try{
      const file=el.files[0];if(file.size>5000000)throw new Error('配置文件不能超过 5 MB');
      const data=JSON.parse(await file.text());
      if(data.schemaVersion!==undefined&&data.schemaVersion!==1)throw new Error('不支持此文件版本');
      state.draft=validateConfig(data.config ?? data);state.name=typeof data.name==='string'?data.name.slice(0,100)+' · 导入':'';
      persistDraft();navigate('workbench');toast('配置已导入，运行后将生成新的实验');
    }catch(error){toast('导入失败：'+error.message,true);}
    el.value='';
  }
});
window.addEventListener('hashchange',()=>{state.view=['workbench','experiments','compare','iq','guide'].includes(location.hash.slice(1))?location.hash.slice(1):'workbench';document.querySelector('.sidebar').classList.remove('mobile-open');render();window.scrollTo({top:0});});
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&state.view==='workbench'&&!document.getElementById('dialog').open){e.preventDefault();const form=document.getElementById('run-form');if(form?.reportValidity())void submitRun();}});
shell();render();void refresh(true);
setInterval(()=>{if(!document.hidden&&!document.getElementById('dialog').open&&!document.activeElement?.closest('#notes-form'))void refresh();},1200);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh(true);});
