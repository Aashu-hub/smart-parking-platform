// Compiles all .ts source files into pure zero-dependency .mjs under api/_dist/
// so Vercel runs natively on Node 20/22/24 without needing TypeScript at runtime.

import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = process.cwd();
const OUT_ROOT = resolve(ROOT, 'api', '_dist');

rmSync(OUT_ROOT, { recursive: true, force: true });

function walkTsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === 'test' || entry === 'db') {
        if (entry === 'db') results.push(...walkTsFiles(full));
        continue;
      }
      results.push(...walkTsFiles(full));
    } else if (entry.endsWith('.ts')) {
      results.push(full);
    }
  }
  return results;
}

const sourceDirs = [
  resolve(ROOT, 'packages', 'shared-types', 'src'),
  resolve(ROOT, 'packages', 'pricing-engine', 'src'),
  resolve(ROOT, 'packages', 'qr-protocol', 'src'),
  resolve(ROOT, 'apps', 'api', 'src'),
];

let count = 0;
for (const dir of sourceDirs) {
  for (const file of walkTsFiles(dir)) {
    const rel = relative(ROOT, file);
    const outPath = resolve(OUT_ROOT, rel.replace(/\.ts$/, '.mjs'));
    mkdirSync(dirname(outPath), { recursive: true });

    const tsCode = readFileSync(file, 'utf8');
    let jsCode = stripTypeScriptTypes(tsCode, { mode: 'strip' });
    // Rewrite relative .ts imports to .mjs
    jsCode = jsCode.replace(/(from\s+['"][^'"]+)\.ts(['"])/g, '$1.mjs$2');
    writeFileSync(outPath, jsCode, 'utf8');
    count += 1;
  }
}

console.log(`Compiled ${count} TypeScript modules into api/_dist/ (.mjs)`);
