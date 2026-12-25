'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const revision = 'f8dad521031459ab11155dd33f1091e9cd9facdb';
const fakeKey = '-----BEGIN OPENSSH PRIVATE KEY-----\nfixture-only-not-a-real-key\n-----END OPENSSH PRIVATE KEY-----\n';
const apps = ['Backend', 'Admin', 'frontend'];
function simulate(app, options = {}) {
  const file = path.resolve(__dirname, '../../', app, 'vendor/shared-cms/install.cjs');
  const source = fs.readFileSync(file, 'utf8');
  const writes = new Map(); const modes = new Map(); const removed = []; const calls = []; const logs = [];
  const temp = '/tmp/fixture shared';
  const memoryFs = {
    mkdtempSync: () => temp,
    chmodSync: (name, mode) => modes.set(name, mode),
    writeFileSync: (name, value, options) => { writes.set(name, String(value)); if (options?.mode) modes.set(name, options.mode); },
    existsSync: () => !options.missingFiles,
    cpSync: () => {},
    rmSync: (name) => { removed.push(name); for (const key of writes.keys()) if (key.startsWith(name + '/')) writes.delete(key); },
  };
  const fakeProcess = { platform: 'linux', env: { ...(options.secret ? { SHARED_CMS_SSH_PRIVATE_KEY: options.invalidKey ? 'not-a-key' : fakeKey, SHARED_CMS_GIT_URL: 'git@github.com:shakira1024/Sukachi-Sawali-New-Shared.git' } : {}), ...(options.missingUrl ? { SHARED_CMS_GIT_URL: '' } : {}) }, exitCode: 0 };
  const fakeRequire = (name) => {
    if (name === 'node:fs') return memoryFs;
    if (name === 'node:os') return { tmpdir: () => '/tmp' };
    if (name === 'node:path') return path.posix;
    if (name === 'node:child_process') return { execFileSync: (_cmd, args, config) => {
      calls.push({ args, env: { ...config.env }, files: new Map(writes) });
      if ((options.fail && args.includes('fetch')) || (options.failStage && args.includes(options.failStage))) { const error = new Error(fakeKey); error.stderr = options.stderr || fakeKey; throw error; }
      return args.includes('rev-parse') ? revision : '';
    } };
    throw new Error('Unexpected module');
  };
  vm.runInNewContext(source, { require: fakeRequire, process: fakeProcess, __dirname: '/app/node_modules/@sukachi/shared-cms', URL, console: { log: (x) => logs.push(x), error: (x) => logs.push(x) } });
  return { writes, modes, removed, calls, logs, fakeProcess, temp };
}

for (const app of apps) test(`${app}: SSH secret is restricted and removed on success and failure`, () => {
  const result = simulate(app, { secret: true });
  const fetch = result.calls.find((call) => call.args.includes('fetch'));
  assert.ok(fetch);
  assert.equal(fetch.env.SHARED_CMS_SSH_PRIVATE_KEY, undefined);
  assert.equal(fetch.env.GIT_TERMINAL_PROMPT, '0');
  assert.match(fetch.env.GIT_SSH_COMMAND, /^ssh -F /);
  assert.equal(result.modes.get(result.temp), 0o700);
  assert.equal(result.modes.get(`${result.temp}/deploy-key`), 0o600);
  const config = fetch.files.get(`${result.temp}/ssh-config`);
  assert.match(config, /StrictHostKeyChecking yes/);
  assert.match(config, /IdentitiesOnly yes/);
  assert.match(config, /BatchMode yes/);
  const host = fetch.files.get(`${result.temp}/known-hosts`).trim().split(' ')[2];
  assert.equal(crypto.createHash('sha256').update(Buffer.from(host, 'base64')).digest('base64').replace(/=+$/, ''), '+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU');
  assert.ok(result.removed.includes(result.temp));
  assert.ok(![...result.writes.keys()].some((name) => name.startsWith(result.temp)));
  assert.ok(!result.logs.join('\n').includes(fakeKey));
  const failure = simulate(app, { secret: true, fail: true });
  assert.equal(failure.fakeProcess.exitCode, 1);
  assert.ok(failure.removed.includes(failure.temp));
  assert.ok(!failure.logs.join('\n').includes(fakeKey));
  const local = simulate(app);
  assert.equal(local.calls[0].env.GIT_SSH_COMMAND, undefined);
});

for (const app of apps) test(`${app}: stage diagnostics are safe and distinguish common failures`, () => {
  const scenarios = [
    [{ secret: true, missingUrl: true }, 'SHARED_GIT_URL_MISSING'],
    [{ secret: true, invalidKey: true }, 'SHARED_KEY_FORMAT_INVALID'],
    [{ secret: true, failStage: 'init' }, 'SHARED_GIT_INIT_FAILED'],
    [{ secret: true, failStage: 'fetch', stderr: 'Permission denied (publickey)' }, 'SHARED_AUTH_FAILED'],
    [{ secret: true, failStage: 'fetch', stderr: 'Host key verification failed' }, 'SHARED_HOST_KEY_FAILED'],
    [{ secret: true, failStage: 'fetch', stderr: 'Could not resolve hostname' }, 'SHARED_NETWORK_FAILED'],
    [{ secret: true, failStage: 'fetch', stderr: 'fatal: remote error: upload-pack: not our ref' }, 'SHARED_FETCH_FAILED'],
    [{ secret: true, failStage: 'checkout' }, 'SHARED_CHECKOUT_FAILED'],
    [{ secret: true, missingFiles: true }, 'SHARED_FILES_FAILED'],
  ];
  for (const [options, expected] of scenarios) {
    const result = simulate(app, options);
    assert.equal(result.fakeProcess.exitCode, 1, expected);
    assert.ok(result.logs.join('\n').includes(expected), expected);
    assert.ok(!result.logs.join('\n').includes(fakeKey));
    assert.ok(!result.logs.join('\n').includes(options.stderr || 'nonexistent raw stderr'));
    if (!options.missingUrl) assert.ok(result.removed.includes(result.temp), expected);
  }
  const local = simulate(app);
  assert.ok(local.logs.join('\n').includes('git_url_available=false ssh_private_key_available=false mode=HTTPS'));
  assert.ok(local.logs.join('\n').includes('SHARED_SECRET_MISSING'));
  const ssh = simulate(app, { secret: true });
  assert.ok(ssh.logs.join('\n').includes('git_url_available=true ssh_private_key_available=true mode=SSH'));
});
