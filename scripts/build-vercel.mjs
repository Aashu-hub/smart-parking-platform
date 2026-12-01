// Compiles all .ts source files into pure zero-dependency ESM .js under lib/
// and bundles the 3 HTML portals into lib/portals.js so Vercel needs zero extra file tracing.

import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = process.cwd();
const OUT_ROOT = resolve(ROOT, 'lib');

rmSync(OUT_ROOT, { recursive: true, force: true });

function walkTsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === 'test') continue;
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
    const outPath = resolve(OUT_ROOT, rel.replace(/\.ts$/, '.js'));
    mkdirSync(dirname(outPath), { recursive: true });

    const tsCode = readFileSync(file, 'utf8');
    let jsCode = stripTypeScriptTypes(tsCode, { mode: 'strip' });
    // Rewrite relative .ts imports to .js
    jsCode = jsCode.replace(/(from\s+['"][^'"]+)\.ts(['"])/g, '$1.js$2');
    writeFileSync(outPath, jsCode, 'utf8');
    count += 1;
  }
}

// Bundle the 4 HTML portals directly as JS strings so Vercel never misses them
const landingHtml = readFileSync(resolve(ROOT, 'apps', 'landing', 'index.html'), 'utf8');
const commuterHtml = readFileSync(resolve(ROOT, 'apps', 'mobile-commuter', 'index.html'), 'utf8');
const guardHtml = readFileSync(resolve(ROOT, 'apps', 'mobile-guard', 'index.html'), 'utf8');
const adminHtml = readFileSync(resolve(ROOT, 'apps', 'web-admin', 'index.html'), 'utf8');

writeFileSync(
  resolve(OUT_ROOT, 'portals.js'),
  `export const PORTALS = {\n  landing: ${JSON.stringify(landingHtml)},\n  commuter: ${JSON.stringify(commuterHtml)},\n  guard: ${JSON.stringify(guardHtml)},\n  admin: ${JSON.stringify(adminHtml)},\n};\n`,
  'utf8',
);

console.log(`Compiled ${count} modules + 4 HTML portals into lib/ (.js)`);
