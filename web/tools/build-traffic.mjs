import { existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../simulation/traffic.rs', import.meta.url));
const output = fileURLToPath(new URL('../public/traffic.wasm', import.meta.url));
const target = 'wasm32-unknown-unknown';
const ci = process.env.GITHUB_ACTIONS === 'true' && process.platform === 'linux';
const required = process.argv.includes('--required');
function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' failed building traffic.wasm');
}
function hasTarget() {
  const result = spawnSync('rustc', ['--print', 'target-libdir', '--target', target], { encoding: 'utf8' });
  return result.status === 0 && existsSync(result.stdout.trim());
}
rmSync(output, { force: true });
if (!existsSync(source) && !required) {
  console.log('Web-only checkout: using JS traffic.');
} else if (!hasTarget() && !ci && !required) {
  console.log('Using JS traffic. For WASM, install Rust and run rustup target add ' + target);
} else {
  if (!hasTarget() && ci) run('rustup', ['target', 'add', target]);
  run('rustc', [
    source,
    '--edition=2021',
    '--crate-type=cdylib',
    '--target',
    target,
    '-O',
    '-C',
    'panic=abort',
    '-C',
    'strip=symbols',
    '-o',
    output,
  ]);
}
