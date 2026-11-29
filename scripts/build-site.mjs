/**
 * Assembles the GitHub Pages site: the landing page from site/ at the root and
 * the demo build (dist-demo/, from `npm run build:demo`) under app/.
 */

import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OUT = '_site';
const DEMO = 'dist-demo';

if (!existsSync(DEMO)) {
  console.error(`${DEMO}/ is missing: run "npm run build:demo" first.`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
cpSync('site', OUT, { recursive: true });
cpSync(DEMO, join(OUT, 'app'), { recursive: true });

// Source maps triple the upload and only help someone debugging the demo itself.
const assets = join(OUT, 'app', 'assets');
for (const file of readdirSync(assets)) {
  if (file.endsWith('.map')) rmSync(join(assets, file));
}

console.log(`GitHub Pages site written to ${OUT}/`);
