import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp } from '../server/app.js';
import { DEFAULT_CONFIG } from '../shared/model.js';

let chromium;
try {
  const modulePath = process.env.SIGNALFORGE_PLAYWRIGHT;
  ({ chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : 'playwright'));
} catch {
  console.error('Browser tests need Playwright. Run npm ci and npx playwright install chromium.');
  process.exit(1);
}
const temp = await mkdtemp(join(tmpdir(),'signalforge-e2e-'));
const output = resolve('test-results');
await mkdir(output,{recursive:true});
const app=createApp({dbPath:join(temp,'e2e.sqlite'),staticDir:resolve('.'),seedDemo:true});
await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+app.server.address().port;
let browser;
const results=[],errors=[];
const step=async(name,fn)=>{
  const start=performance.now();
  await fn();
  results.push({name,status:'passed',elapsedMs:Math.round(performance.now()-start)});
  console.log('PASS '+name);
};
try {
  browser=await chromium.launch({headless:true,...(process.env.SIGNALFORGE_BROWSER?{executablePath:process.env.SIGNALFORGE_BROWSER}:{})});
  const page=await browser.newPage({viewport:{width:1440,height:1050}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  async function navigate(view) {
    await page.locator('[data-nav="'+view+'"]').click();
    await page.waitForFunction(v=>location.hash==='#'+v,view);
  }
  async function run(name) {
    await page.locator('#run-name').fill(name);
    await page.locator('#config-bits').selectOption('50000');
    await page.locator('.run-button').click();
    await page.waitForFunction(n=>document.querySelector('.ber-panel .panel-heading p')?.textContent.includes(n),name,{timeout:20000});
  }
  await step('Initial real baseline and all diagnostic charts',async()=>{
    await page.goto(base);
    await page.waitForSelector('.ber-panel svg');
    assert.match(await page.locator('h1').innerText(),/信号/);
    assert.equal(await page.locator('svg.chart').count(),3);
    await page.locator('[data-action="chart-tab"][data-value="spectrum"]').click();
    assert.match(await page.locator('.waveform-panel').innerText(),/Hann/);
    await page.locator('[data-action="chart-tab"][data-value="wave"]').click();
  });
  await step('Create project and run QPSK experiment through the form',async()=>{
    await page.locator('[data-action="project"]').click();
    await page.locator('dialog input[name="name"]').fill('E2E 通信研究');
    await page.locator('dialog textarea').fill('真实 UI 自动化验收');
    await page.locator('dialog button[type="submit"]').click();
    await page.waitForSelector('dialog:not([open])',{state:'attached'});
    await run('QPSK 自动化实验');
    assert.match(await page.locator('#breadcrumb-project').innerText(),/E2E/);
  });
  await step('Notes and renamed experiments persist across refresh',async()=>{
    await page.locator('.result-details summary').click();
    await page.locator('#notes-form input[name="name"]').fill('QPSK 已验证');
    await page.locator('#notes-form textarea').fill('0 dB 的 BER 接近 0.07865。');
    await page.locator('#notes-form button[type="submit"]').click();
    await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('笔记已保存'));
    await page.reload();
    await page.waitForSelector('.ber-panel svg');
    await page.locator('.result-details summary').click();
    assert.equal(await page.locator('#notes-form textarea').inputValue(),'0 dB 的 BER 接近 0.07865。');
    assert.equal(await page.locator('#notes-form input[name="name"]').inputValue(),'QPSK 已验证');
  });
  await step('Archive search, star filtering and parameter reuse',async()=>{
    await navigate('experiments');
    await page.locator('#search').fill('已验证');
    assert.equal(await page.locator('.experiment-table tbody tr').count(),1);
    await page.locator('[data-action="star"]').click();
    await page.locator('[data-action="filter-stars"]').click();
    assert.equal(await page.locator('.experiment-table tbody tr').count(),1);
    await page.locator('[data-action="reuse"]').click();
    await page.waitForSelector('#run-name');
    assert.match(await page.locator('#run-name').inputValue(),/复验/);
    await page.locator('[data-action="modulation"][data-value="BPSK"]').click();
    await run('BPSK 对照实验');
  });
  await step('Comparison of independent persisted experiments',async()=>{
    await page.locator('[data-action="compare-add"]').click();
    await navigate('compare');
    const qpsk=page.locator('.compare-option').filter({hasText:'QPSK 已验证'});
    await qpsk.click();
    await page.waitForFunction(()=>document.querySelectorAll('.compare-option.selected').length===2);
    assert.equal(await page.locator('.compare-option.selected').count(),2);
    assert.match(await page.locator('.compare-table').innerText(),/BPSK/);
    assert.match(await page.locator('.compare-table').innerText(),/QPSK/);
  });
  await step('JSON, CSV and self-contained HTML report downloads',async()=>{
    await navigate('workbench');
    for(const format of ['json','csv','html']){
      await page.locator('[data-action="export-menu"]').click();
      const downloadPromise=page.waitForEvent('download');
      if(format==='html')await page.locator('[data-action="report"]').click();
      else {await page.locator('dialog a[href*="format='+format+'"]').click();await page.locator('[data-action="dialog-close"]').click();}
      const download=await downloadPromise;
      const file=join(output,'export.'+format);
      await download.saveAs(file);
      const text=await readFile(file,'utf8');
      if(format==='json')assert.equal(JSON.parse(text).schemaVersion,1);
      if(format==='csv')assert.match(text,/CI95_upper/);
      if(format==='html'){assert.match(text,/<!doctype html>/i);assert.match(text,/<svg/);assert.ok(!text.includes('<script'));}
    }
  });
  await step('Import validates JSON and safely renders untrusted names',async()=>{
    const input={schemaVersion:1,name:'<img src=x onerror=alert(1)>',config:{...DEFAULT_CONFIG,bits:10000}};
    await page.locator('#import-file').setInputFiles({name:'config.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(input))});
    assert.match(await page.locator('#run-name').inputValue(),/<img/);
    assert.equal(await page.locator('#main img').count(),0);
    await page.locator('#import-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{oops')});
    await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('导入失败'));
    await page.locator('#run-name').fill('BPSK 对照实验');
  });
  await step('Dark mode persists and mobile layouts have no page overflow',async()=>{
    await page.locator('[data-action="theme"]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    await page.reload();await page.waitForSelector('.ber-panel svg');
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    await page.locator('[data-action="theme"]').click();
    for(const width of [1440,1024,768,390]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);
    }
    await page.locator('[data-action="menu"]').click();
    await page.locator('[data-nav="experiments"]').click();
    await page.locator('.sidebar.mobile-open').waitFor({state:'detached'});
    await page.setViewportSize({width:1440,height:1050});
  });
  await step('Destructive operations require a dialog and delete correctly',async()=>{
    if(await page.locator('[data-action="filter-stars"]').evaluate(el=>el.classList.contains('is-active')))await page.locator('[data-action="filter-stars"]').click();
    await page.locator('#search').fill('BPSK');
    await page.locator('[data-action="delete"]').click();
    await page.locator('dialog button[type="submit"]').click();
    await page.waitForSelector('dialog:not([open])',{state:'attached'});
    assert.equal(await page.locator('.experiment-table tbody tr').count(),0);
  });
  await step('Documentation renders and no browser errors occurred',async()=>{
    await navigate('guide');
    assert.match(await page.locator('.guide-grid').innerText(),/Wilson/);
    assert.deepEqual(errors,[]);
  });
  await navigate('experiments');
  await page.locator('#search').fill('');
  await page.locator('.run-link').first().click();
  await page.waitForSelector('.ber-panel svg');
  await step('Invalid sweep conditions produce a useful validation error',async()=>{
    await page.locator('#config-snrStart').fill('10');
    await page.locator('#config-snrEnd').fill('2');
    await page.locator('.run-button').click();
    assert.match(await page.locator('#form-error').innerText(),/结束信噪比/);
    await page.locator('[data-action="preset"][data-value="qpsk"]').click();
  });
  await step('Malformed saved preferences recover without a blank screen',async()=>{
    const context=await browser.newContext();
    await context.addInitScript(()=>{
      localStorage.setItem('sf-compare','{"bad":true}');
      localStorage.setItem('sf-draft','{"bits":-10}');
    });
    const p=await context.newPage();
    await p.goto(base);await p.waitForSelector('.ber-panel svg');
    assert.equal(await p.locator('#config-bits').inputValue(),'200000');
    await context.close();
  });
  await step('IQ dual-tone demo renders signed PSD, waveform and scatter',async()=>{
    await navigate('iq');
    await page.locator('#iq-demo').click();
    await page.waitForSelector('#iq-peak');
    assert.match(await page.locator('#iq-peak').innerText(),/6,000 Hz/);
    assert.equal(await page.locator('svg.chart').count(),3);
    const downloading=page.waitForEvent('download');
    await page.locator('#iq-export').click();
    const exported=await downloading;
    const raw=await readFile(await exported.path(),'utf8');
    assert.equal(raw.split('\r\n').length,1025);
    assert.match(raw,/-9000,/);
    await page.locator('#toast.visible').waitFor({state:'hidden',timeout:6000});
    await page.screenshot({path:join(output,'iq-desktop.png'),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:join(output,'iq-mobile.png'),fullPage:true});
    await page.setViewportSize({width:1440,height:1050});
  });
  await step('Local CF32 and CSV through file picker, plus readable failure',async()=>{
    const buffer=Buffer.alloc(128*8);
    for(let k=0;k<128;k++){
      buffer.writeFloatLE(Math.cos(-2*Math.PI*k/8),k*8);
      buffer.writeFloatLE(Math.sin(-2*Math.PI*k/8),k*8+4);
    }
    await page.locator('#iq-file').setInputFiles({name:'tone.cf32',mimeType:'application/octet-stream',buffer});
    await page.locator('#iq-fft').selectOption('64');
    await page.locator('#iq-run').click();
    await page.waitForSelector('#iq-peak');
    assert.match(await page.locator('#iq-peak').innerText(),/-6,000 Hz/);
    await page.locator('#iq-file').setInputFiles({name:'signal.csv',mimeType:'text/csv',buffer:Buffer.from('I,Q\n'+Array(64).fill('0.125,0.25').join('\n'))});
    await page.locator('#iq-dc').uncheck();
    await page.locator('#iq-run').click();
    await page.waitForSelector('#iq-peak');
    assert.equal(await page.locator('#iq-peak').innerText(),'0 Hz');
    await page.locator('#iq-file').setInputFiles({name:'bad.cf32',mimeType:'application/octet-stream',buffer:Buffer.alloc(513)});
    await page.locator('#iq-run').click();
    await page.waitForFunction(()=>document.querySelector('#iq-error').textContent.includes('8 字节'));
    assert.equal(await page.locator('#iq-peak').count(),0);
  });
  await step('Import bundled GNU Radio capture without making a write request',async()=>{
    const writes=[];
    const observe=req=>{if(!['GET','HEAD'].includes(req.method()))writes.push(req.url());};
    page.on('request',observe);
    try{
      await page.locator('#iq-file').setInputFiles(resolve('examples/gnuradio-dual-tone.cf32'));
      await page.locator('#iq-fft').selectOption('1024');
      await page.locator('#iq-dc').check();
      await page.locator('#iq-run').click();
      await page.waitForSelector('#iq-peak');
      assert.match(await page.locator('#iq-peak').innerText(),/6,000 Hz/);
      assert.match(await page.locator('.iq-metrics').innerText(),/46\.875/);
      assert.match(await page.locator('.iq-panel').nth(1).innerText(),/gnuradio-dual-tone/);
      assert.deepEqual(writes,[]);
    } finally {page.off('request',observe);}
  });
  await navigate('workbench');
  assert.deepEqual(errors,[]);
  await page.locator('#toast.visible').waitFor({state:'hidden',timeout:6000});
  await page.screenshot({path:join(output,'workbench-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:join(output,'workbench-mobile.png'),fullPage:true});
  console.log('All '+results.length+' browser scenarios passed.');
} catch(error) {
  results.push({name:'failure',status:'failed',error:error.stack});
  console.error(error);
  process.exitCode=1;
  const p=browser?.contexts()[0]?.pages()[0];
  if(p)await p.screenshot({path:join(output,'failure.png'),fullPage:true}).catch(()=>{});
} finally {
  await writeFile(join(output,'e2e-results.json'),JSON.stringify({browser:browser?await browser.version():null,results,consoleErrors:errors},null,2));
  if(browser)await browser.close();
  await app.close();
  await rm(temp,{recursive:true,force:true});
}
