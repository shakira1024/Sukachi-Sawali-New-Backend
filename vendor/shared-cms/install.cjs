'use strict';

// Immutable Shared repository revision. Update this pin together in all apps.
const REVISION = 'f8dad521031459ab11155dd33f1091e9cd9facdb';
const DEFAULT_REPOSITORY = 'https://github.com/shakira1024/Sukachi-Sawali-New-Shared.git';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repository = process.env.SHARED_CMS_GIT_URL || DEFAULT_REPOSITORY;
if (/^https?:/i.test(repository)) {
  const url = new URL(repository);
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('SHARED_CMS_GIT_URL must not contain credentials, a query, or a fragment.');
  }
} else if (/^ssh:\/\//i.test(repository)) {
  const url = new URL(repository);
  if (url.password || url.search || url.hash) throw new Error('Do not embed credentials, a query, or a fragment in SHARED_CMS_GIT_URL.');
} else if (!/^git@[^:\s]+:[^\s]+\.git$/.test(repository)) {
  throw new Error('SHARED_CMS_GIT_URL must be an HTTPS or SSH Git repository URL.');
}
const target = path.resolve(__dirname);
if (!target.split(path.sep).includes('node_modules')) {
  throw new Error('Shared bootstrap must run from node_modules; npm install-links must be enabled.');
}
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'sukachi-shared-cms-'));
const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
const privateKey = process.env.SHARED_CMS_SSH_PRIVATE_KEY;
// Do not pass the private-key environment variable to Git or SSH.
delete env.SHARED_CMS_SSH_PRIVATE_KEY;
function git(...args) {
  return execFileSync('git', args, { cwd: temporary, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
try {
  if (privateKey) {
    if (process.platform === 'win32') throw new Error('Build-secret SSH mode requires POSIX file permissions.');
    // A fixed, independently verified host key prevents keyscan/MITM trust.
    if (!['git@github.com:shakira1024/Sukachi-Sawali-New-Shared.git', 'ssh://git@github.com/shakira1024/Sukachi-Sawali-New-Shared.git'].includes(repository)) {
      throw new Error('The SSH build secret is restricted to the GitHub Shared repository URL.');
    }
    const key = privateKey.replace(/\r\n/g, '\n').trim() + '\n';
    if (!/^-----BEGIN (?:OPENSSH|RSA|EC) PRIVATE KEY-----\n[\s\S]+\n-----END (?:OPENSSH|RSA|EC) PRIVATE KEY-----\n$/.test(key)) throw new Error('Invalid SSH private key format.');
    fs.chmodSync(temporary, 0o700);
    const keyFile = path.join(temporary, 'deploy-key');
    const hostsFile = path.join(temporary, 'known-hosts');
    const configFile = path.join(temporary, 'ssh-config');
    fs.writeFileSync(keyFile, key, { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(hostsFile, 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n', { mode: 0o600, flag: 'wx' });
    const quote = (value) => '"' + value.replace(/[\\"]/g, '\\$&') + '"';
    const config = ['Host github.com', '  HostName github.com', '  User git', '  IdentityFile ' + quote(keyFile), '  IdentitiesOnly yes', '  IdentityAgent none', '  BatchMode yes', '  StrictHostKeyChecking yes', '  UserKnownHostsFile ' + quote(hostsFile), '  GlobalKnownHostsFile /dev/null', '  HostKeyAlgorithms ssh-ed25519'].join('\n') + '\n';
    fs.writeFileSync(configFile, config, { mode: 0o600, flag: 'wx' });
    env.GIT_SSH_COMMAND = 'ssh -F ' + quote(configFile);
    env.GIT_CONFIG_NOSYSTEM = '1';
    env.GIT_CONFIG_GLOBAL = '/dev/null';
    delete env.GIT_SSH;
    delete env.SSH_AUTH_SOCK;
  }
  git('init', '--quiet');
  git('-c', 'credential.interactive=never', 'fetch', '--quiet', '--depth=1', '--', repository, REVISION);
  git('checkout', '--quiet', '--detach', 'FETCH_HEAD');
  if (git('rev-parse', 'HEAD') !== REVISION) throw new Error('Shared CMS revision did not match its pin.');
  const source = path.join(temporary, 'cms-rendering');
  if (!fs.existsSync(path.join(source, 'semantic-validation.js')) || !fs.existsSync(path.join(source, 'index.js'))) {
    throw new Error('Pinned Shared repository is missing required files.');
  }
  fs.cpSync(source, target, { recursive: true });
  fs.writeFileSync(path.join(target, 'index.d.ts'), 'declare const cms: any;\nexport = cms;\n');
  fs.writeFileSync(path.join(target, '.sukachi-shared-revision'), REVISION + '\n');
  console.log('Installed shared CMS revision ' + REVISION);
} catch (error) {
  console.error('Unable to install the pinned shared CMS. Check Git availability, repository access, SSH/credential-helper configuration and build network access.');
  // Never print Git stderr, environment values, key material, or key paths.
  process.exitCode = 1;
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
