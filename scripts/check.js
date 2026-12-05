import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function run(args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(join(dir, item.name)) : item.name.endsWith('.js') ? [join(dir, item.name)] : []);
}
for (const file of ['server','shared','src','scripts','tests','e2e'].flatMap(walk)) run(['--check',file]);
console.log('All JavaScript modules passed syntax checks.');
run(['--test','tests/*.test.js']);
run(['scripts/build.js']);
run(['scripts/smoke-build.js']);
