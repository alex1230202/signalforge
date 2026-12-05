import { mkdir, cp, copyFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

// Deterministic asset assembly. No package download or transpiler is needed.
await mkdir('dist/shared', { recursive: true });
await Promise.all([
  cp('src', 'dist/src', { recursive: true }),
  cp('public', 'dist/public', { recursive: true }),
  copyFile('shared/model.js', 'dist/shared/model.js'),
  copyFile('index.html', 'dist/index.html'),
]);
const { size } = await stat('src/main.js');
console.log('Built static application at ' + resolve('dist'));
console.log('Main module: ' + (size / 1024).toFixed(1) + ' KiB; runtime dependencies: 0');
