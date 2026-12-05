import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server/app.js';
import { DEFAULT_CONFIG } from '../shared/model.js';
import { simulate } from '../shared/dsp.js';

test('interrupted real worker is recomputed after service restart with identical numeric output',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'signalforge-recovery-')),dbPath=join(dir,'recovery.sqlite');
  let app=createApp({dbPath,concurrency:1});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const config={...DEFAULT_CONFIG,bits:1000000};
  const run=app.store.createRun('restart',app.store.projects()[0].id,config,'');
  app.queue.pump();
  assert.equal(app.store.getRun(run.id).status,'running');
  await app.close();
  app=createApp({dbPath,concurrency:1});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  try{
    let result;
    for(let i=0;i<300;i++){
      result=app.store.getRun(run.id);
      if(result.status==='completed'||result.status==='failed')break;
      await delay(20);
    }
    assert.equal(result.status,'completed');
    const expected=simulate(config);
    assert.deepEqual(result.result.points,expected.points);
    assert.deepEqual(result.result.diagnostics,expected.diagnostics);
  }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});
test('queue honors the two-worker concurrency limit and eventually drains',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'signalforge-concurrency-'));
  const app=createApp({dbPath:join(dir,'queue.sqlite'),concurrency:2});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  try{
    const runs=Array.from({length:3},(_,i)=>app.store.createRun('parallel '+i,app.store.projects()[0].id,{...DEFAULT_CONFIG,bits:1000000},''));
    app.queue.pump();
    const initial=runs.map(r=>app.store.getRun(r.id).status);
    assert.equal(initial.filter(s=>s==='running').length,2);
    assert.equal(initial.filter(s=>s==='queued').length,1);
    for(let i=0;i<300&&app.store.activeCount()>0;i++)await delay(20);
    assert.ok(runs.every(r=>app.store.getRun(r.id).status==='completed'));
  }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});
