import { spawnSync } from 'node:child_process';
import { mkdirSync,writeFileSync } from 'node:fs';

mkdirSync('docs/verification',{recursive:true});
function capture(args,file){
  const result=spawnSync(process.execPath,args,{encoding:'utf8',maxBuffer:10*1024*1024});
  writeFileSync('docs/verification/'+file,result.stdout+(result.stderr?'\n'+result.stderr:''));
  if(result.status!==0){console.error(result.stdout,result.stderr);process.exit(result.status??1);}
  return result.stdout;
}
const output=capture(['--test','--test-reporter=tap','--experimental-test-coverage','tests/*.test.js'],'core-tests.txt');
capture(['scripts/benchmark.js'],'benchmark.json');
const get=key=>Number(output.match(new RegExp('# '+key+' (\\d+)'))?.[1]??0);
const summary={recordedAt:new Date().toISOString(),node:process.version,tests:get('tests'),passed:get('pass'),failed:get('fail'),scope:'Node-loaded server/shared/chart modules. Browser workflow coverage is recorded separately.'};
writeFileSync('docs/verification/core-summary.json',JSON.stringify(summary,null,2)+'\n');
writeFileSync('docs/verification/node-version.txt',process.version+'\n');
console.log(JSON.stringify(summary,null,2));
