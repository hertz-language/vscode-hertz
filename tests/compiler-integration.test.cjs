const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const compiler = process.env.HERTZ_COMPILER;
if (!compiler) {
  console.log('Hertz compiler integration tests skipped (set HERTZ_COMPILER to enable).');
  process.exit(0);
}

const directory = mkdtempSync(join(tmpdir(), 'hertz-vscode-e2e-'));
try {
  const source = join(directory, 'main.hz');
  writeFileSync(source, 'def main() -> int:\n    return 42\n', 'utf8');
  const compile = spawnSync(compiler, ['compile', source], {encoding: 'utf8'});
  assert.equal(compile.status, 0, compile.stderr || compile.stdout);
  const executable = source.replace(/\.hz$/i, '') + (process.platform === 'win32' ? '.hertz-bin.exe' : '.hertz-bin');
  const directRun = spawnSync(executable, [], {encoding: 'utf8'});
  assert.equal(directRun.status, 42, directRun.stderr || directRun.stdout);
  const cliRun = spawnSync(compiler, ['run', source], {encoding: 'utf8'});
  assert.equal(cliRun.status, 42, cliRun.stderr || cliRun.stdout);
  console.log('Hertz compile, native executable and CLI run integration tests passed (expected exit code 42).');
} finally {
  rmSync(directory, {recursive: true, force: true});
}
