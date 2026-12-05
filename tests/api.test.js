import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server/app.js';
import { DEFAULT_CONFIG } from '../shared/model.js';
import { request as httpRequest } from 'node:http';

async function setup(concurrency=2) {
  const dir=mkdtempSync(join(tmpdir(),'signalforge-api-'));
  const app=createApp({dbPath:join(dir,'lab.sqlite'),staticDir:resolve('.'),concurrency});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+app.server.address().port;
  const request=(path,method='GET',data,headers={})=>fetch(base+path,{method,headers:{...(data!==undefined?{'Content-Type':'application/json'}:{}),...headers},body:data!==undefined?JSON.stringify(data):undefined});
  const close=async()=>{await app.close();rmSync(dir,{recursive:true,force:true});};
  return {app,request,close,base};
}
async function waitFor(request,id) {
  for(let i=0;i<200;i++){
    const run=await (await request('/api/runs/'+id)).json();
    if(['completed','failed','cancelled'].includes(run.status))return run;
    await delay(20);
  }
  throw new Error('Worker timed out');
}
test('API complete lifecycle: create, compute, export, edit, delete',async()=>{
  const {request,close}=await setup();
  try{
    assert.equal((await request('/api/health')).status,200);
    const projects=await (await request('/api/projects')).json();
    const input={name:'基准测试',projectId:projects[0].id,config:{...DEFAULT_CONFIG,bits:50000},notes:'hello'};
    const create=await request('/api/runs','POST',input);assert.equal(create.status,202);
    const run=await create.json(),done=await waitFor(request,run.id);
    assert.equal(done.status,'completed');assert.equal(done.progress,100);assert.equal(done.result.points.length,7);
    const list=await (await request('/api/runs')).json();assert.equal(list[0].result,null);assert.equal(list[0].pointCount,7);
    const csv=await request('/api/runs/'+run.id+'/export?format=csv');
    assert.match(csv.headers.get('content-type'),/text\/csv/);assert.equal((await csv.text()).split('\r\n').length,8);
    const exported=await (await request('/api/runs/'+run.id+'/export')).json();assert.equal(exported.schemaVersion,1);assert.deepEqual(exported.config,input.config);
    const edit=await (await request('/api/runs/'+run.id,'PATCH',{starred:true,name:'更新',notes:'final'})).json();assert.equal(edit.notes,'final');assert.equal(edit.starred,true);
    assert.equal((await request('/api/runs/'+run.id+'/cancel','POST')).status,409);
    assert.equal((await request('/api/runs/'+run.id,'DELETE')).status,200);
    assert.equal((await request('/api/runs/'+run.id)).status,404);
  }finally{await close();}
});
test('API bounds bad input, invalid JSON, unknown keys and oversized requests',async()=>{
  const {request,close,base}=await setup(0);
  try{
    const id=(await (await request('/api/projects')).json())[0].id;
    for(const patch of [{bits:-1},{seed:'secret'},{modulation:'invalid'},{x:1}]){
      const r=await request('/api/runs','POST',{name:'bad',projectId:id,config:{...DEFAULT_CONFIG,...patch}});
      assert.equal(r.status,400);assert.ok((await r.json()).requestId);
    }
    assert.equal((await request('/api/projects','POST',{name:'',description:''})).status,400);
    assert.equal((await request('/api/runs','POST',{name:'bad',projectId:'missing',config:DEFAULT_CONFIG})).status,404);
    assert.equal((await fetch(base+'/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:'{bad'})).status,400);
    assert.equal((await fetch(base+'/api/projects',{method:'POST',body:'text'})).status,415);
    assert.equal((await request('/api/projects','POST',{name:'x'.repeat(70000)})).status,413);
    assert.equal((await request('/api/unknown')).status,404);
    assert.equal((await request('/api/runs','PUT',{})).status,405);
  }finally{await close();}
});
test('API rejects foreign origins and DNS rebinding; private files never served',async()=>{
  const {request,close,base}=await setup();
  try{
    assert.equal((await request('/api/projects','POST',{name:'x'},{Origin:'https://evil.example'})).status,403);
    assert.equal((await request('/api/projects','POST',{name:'x'},{Origin:'not a URL'})).status,400);
    const hostStatus = await new Promise((resolveStatus,reject)=> {
      const req = httpRequest(base+'/api/health',{headers:{Host:'evil.example'}},res=>{res.resume();resolveStatus(res.statusCode);});
      req.on('error',reject);req.end();
    });
    assert.equal(hostStatus,403);
    for(const path of ['/data/signalforge.sqlite','/server/app.js','/package.json','/tests/api.test.js','/.env'])assert.equal((await request(path)).status,404);
    const index=await request('/');assert.match(await index.text(),/SignalForge/);
    assert.match(index.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal((await request('/src/main.js')).status,200);
    assert.equal((await request('/shared/model.js')).status,200);
  }finally{await close();}
});
test('queued jobs can be cancelled, pending jobs cannot be deleted, and queue limits are enforced',async()=>{
  const {request,close}=await setup(0);
  try{
    const id=(await (await request('/api/projects')).json())[0].id,ids=[];
    for(let i=0;i<12;i++){const r=await request('/api/runs','POST',{name:'job '+i,projectId:id,config:DEFAULT_CONFIG});assert.equal(r.status,202);ids.push((await r.json()).id);}
    assert.equal((await request('/api/runs','POST',{name:'overflow',projectId:id,config:DEFAULT_CONFIG})).status,429);
    assert.equal((await request('/api/runs/'+ids[0],'DELETE')).status,409);
    assert.equal((await request('/api/runs/'+ids[0]+'/export?format=csv')).status,409);
    const cancel=await request('/api/runs/'+ids[0]+'/cancel','POST');assert.equal((await cancel.json()).status,'cancelled');
    assert.equal((await request('/api/runs/'+ids[0],'DELETE')).status,200);
  }finally{await close();}
});
test('running worker cancellation cannot overwrite cancelled status',async()=>{
  const {request,close}=await setup(1);
  try{
    const id=(await (await request('/api/projects')).json())[0].id;
    const run=await (await request('/api/runs','POST',{name:'long',projectId:id,config:{...DEFAULT_CONFIG,bits:2000000,snrEnd:20}})).json();
    await request('/api/runs/'+run.id+'/cancel','POST');await delay(100);
    const final=await (await request('/api/runs/'+run.id)).json();assert.equal(final.status,'cancelled');assert.equal(final.result,null);
  }finally{await close();}
});
test('project creation and empty project deletion preserve at least one project',async()=>{
  const {request,close}=await setup();
  try{
    const p=await (await request('/api/projects','POST',{name:'独立项目',description:'test'})).json();
    assert.equal((await request('/api/projects/'+p.id,'DELETE')).status,200);
    const first=(await (await request('/api/projects')).json())[0];
    assert.equal((await request('/api/projects/'+first.id,'DELETE')).status,409);
    assert.equal((await request('/api/projects/missing','DELETE')).status,404);
  }finally{await close();}
});
