import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../server/store.js';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CONFIG } from '../shared/model.js';

test('SQLite stores project, experiment metadata, results and notes across reopening',()=>{
  const dir=mkdtempSync(join(tmpdir(),'signalforge-store-')),path=join(dir,'lab.sqlite');
  let s=new Store(path);
  try {
    const initial=s.projects()[0];assert.ok(initial);
    const project=s.createProject("研究 ' ; DROP TABLE runs; --",'描述');
    const run=s.createRun('<script>alert(1)</script>',project.id,DEFAULT_CONFIG,'初始笔记');
    s.update(run.id,{notes:'更新笔记',starred:true,status:'completed',progress:100,result:{points:[{snr:0,ber:.1}],diagnostics:{},elapsedMs:10,engineVersion:'1.0.0'}});
    s.close();s=new Store(path);
    const loaded=s.getRun(run.id);assert.equal(loaded.notes,'更新笔记');assert.equal(loaded.starred,true);assert.equal(loaded.result.points[0].ber,.1);
    assert.equal(s.runs().find(r=>r.id===run.id).result,null);
    assert.throws(()=>s.deleteProject(project.id));
    assert.equal(s.deleteRun(run.id),true);assert.equal(s.getRun(run.id),undefined);
    assert.equal(s.deleteProject(project.id),true);assert.equal(s.projects()[0].id,initial.id);
    assert.throws(()=>s.deleteProject(initial.id));
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});
test('restart requeues incomplete running jobs and retains completed jobs',()=>{
  const dir=mkdtempSync(join(tmpdir(),'signalforge-restart-')),path=join(dir,'lab.sqlite');
  let s=new Store(path);
  try{
    const id=s.projects()[0].id,a=s.createRun('interrupted',id,DEFAULT_CONFIG,''),b=s.createRun('finished',id,DEFAULT_CONFIG,'');
    s.update(a.id,{status:'running',progress:50});s.update(b.id,{status:'completed',progress:100});
    s.close();s=new Store(path);
    assert.equal(s.getRun(a.id).status,'queued');assert.equal(s.getRun(a.id).progress,0);
    assert.equal(s.getRun(b.id).status,'completed');assert.deepEqual(s.queue(),[a.id]);
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});
test('a newer database schema is rejected without downgrading its version',()=>{
  const dir=mkdtempSync(join(tmpdir(),'signalforge-schema-')),path=join(dir,'lab.sqlite');
  let db=new DatabaseSync(path);db.exec('PRAGMA user_version=99');db.close();
  try{
    assert.throws(()=>new Store(path),/newer/);
    db=new DatabaseSync(path);assert.equal(db.prepare('PRAGMA user_version').get().user_version,99);db.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
