import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Exercise the real Android entry with an empty config. Never bind public ports
// or pick up the developer's service data. On newer hosts select the Node 18 path.
test('Android main.cjs reaches health check without build-time packages', () => {
  const root = fileURLToPath(new URL(process.env.LOGVAR_TEST_RUNTIME || '../app/src/main/assets/nodejs-project/danmu_api/', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'logvar-start-'));
  try {
    cpSync(join(root, '..', 'main.cjs'), join(dir, 'main.cjs'));
    cpSync(join(root, '..', 'package.json'), join(dir, 'package.json'));
    cpSync(root, join(dir, 'danmu_api'), {recursive:true});
    symlinkSync(realpathSync(join(root,'..','node_modules')), join(dir,'node_modules'), 'junction');
    const child = spawnSync(process.execPath, ['-e', '(' + startup.toString() + ')()'], {
      cwd:dir, encoding:'utf8', timeout:15000,
      env:{...process.env, USE_BANGUMI_DATA:'false', DANMU_API_PORT:'9321'}
    });
    assert.equal(child.status, 0, child.error?.message || child.stderr.match(/(?:Cannot find module|Error:)[^\r\n]*/)?.[0] || 'Server exited before health check');
    assert.match(child.stdout, /ANDROID_HEALTH_OK/);
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
});

function startup() {
  const net = require('node:net');
  const Module = require('node:module');
  const load = Module._load, listen = net.Server.prototype.listen;
  Object.defineProperty(process.versions, 'node', {value:'18.20.4'});
  Module._load = function(id, ...args) {
    if (id === 'esbuild') throw new Error("Cannot find module 'esbuild' in Android release");
    return load.call(this, id, ...args);
  };
  net.Server.prototype.listen = function(options, ...args) {
    if (options.port === 9321) this.once('listening', async () => {
      const url = 'http://127.0.0.1:' + this.address().port + '/_logvar/health';
      const result = await fetch(url);
      const health = await result.json();
      if (!result.ok || !health.ready) process.exit(2);
      if (health.version !== '15.0.0-rust-beta.1') process.exit(5);
      if (result.headers.get('x-logvar-edition') !== 'rust') process.exit(3);
      const expected = process.env.LOGVAR_TEST_ADDON ? 'rust+node' : 'node-fallback';
      if (result.headers.get('x-logvar-processing') !== expected) process.exit(4);
      console.log('ANDROID_HEALTH_OK');
      process.exit(0);
    });
    return listen.call(this, {...options, host:'127.0.0.1', port:0}, ...args);
  };
  process.argv[2] = process.cwd();
  process.argv[3] = process.env.LOGVAR_TEST_ADDON;
  require('./main.cjs');
}
