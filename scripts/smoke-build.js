import { createApp } from '../server/app.js';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import assert from 'node:assert/strict';

const dir=mkdtempSync(join(tmpdir(),'signalforge-build-'));
const app=createApp({dbPath:join(dir,'smoke.sqlite'),staticDir:resolve('dist')});
await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+app.server.address().port;
try{
  for(const path of ['/','/src/main.js','/src/styles.css','/src/charts.js','/src/iq.js','/src/iq-view.js','/src/iq-worker.js','/shared/model.js','/public/favicon.svg','/api/health']){
    const response=await fetch(base+path);assert.equal(response.status,200,path+' should load');await response.arrayBuffer();
  }
  assert.equal((await fetch(base+'/server/app.js')).status,404);
  console.log('Built-asset smoke check passed.');
}finally{await app.close();rmSync(dir,{recursive:true,force:true});}
