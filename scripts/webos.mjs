// Thin wrapper around the ares-* CLI so the target TV is configurable.
// Device comes from WEBOS_DEVICE (or --device <name>), defaulting to KakidTV.
// Usage: node scripts/webos.mjs <install|launch|inspect> [--device NAME]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

const APP_ID = 'com.vitrine.player';
const IPK = join('out', `${APP_ID}_${pkg.version}_all.ipk`);

const args = process.argv.slice(2);
const command = args[0];

const deviceFlagIndex = args.indexOf('--device');
const device =
  (deviceFlagIndex !== -1 ? args[deviceFlagIndex + 1] : undefined) ||
  process.env.WEBOS_DEVICE ||
  'KakidTV';

const COMMANDS = {
  install: ['ares-install', ['-d', device, IPK]],
  launch: ['ares-launch', ['-d', device, APP_ID]],
  inspect: ['ares-inspect', ['-d', device, '-a', APP_ID, '--open']],
};

if (!COMMANDS[command]) {
  console.error(`Unknown command "${command ?? ''}". Expected one of: ${Object.keys(COMMANDS).join(', ')}`);
  process.exit(1);
}

const [bin, binArgs] = COMMANDS[command];
console.log(`> ${bin} ${binArgs.join(' ')}`);
// ares-* are shell scripts/.cmd shims on Windows, so they need shell resolution.
const result = spawnSync(bin, binArgs, { stdio: 'inherit', shell: true, cwd: ROOT });
process.exit(result.status ?? 1);
