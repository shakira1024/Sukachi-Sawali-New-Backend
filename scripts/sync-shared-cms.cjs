'use strict';

// Copy the reviewed Git tree, not the Shared working tree, into each app.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const revision = 'f8dad521031459ab11155dd33f1091e9cd9facdb';
const root = path.resolve(__dirname, '../..');
const shared = path.join(root, 'shared');
const git = (...args) => execFileSync('git', ['-C', shared, ...args]);
const resolved = git('rev-parse', `${revision}^{commit}`).toString().trim();
if (resolved !== revision) throw new Error('Shared pinned revision is unavailable.');
const files = git('ls-tree', '-r', '--name-only', revision, '--', 'cms-rendering/').toString().trim().split('\n').filter(Boolean);
if (!files.includes('cms-rendering/index.js') || !files.includes('cms-rendering/semantic-validation.js')) throw new Error('Pinned Shared source is incomplete.');
const manifest = { name: '@sukachi/shared-cms', version: `0.0.0-git.${revision}`, private: true, main: 'index.js', types: 'index.d.ts', files: ['*.js', '*.css', '*.d.ts', 'README.md'] };
for (const app of ['Backend', 'Admin', 'frontend']) {
  const dest = path.join(root, app, 'vendor', 'shared-cms');
  fs.mkdirSync(dest, { recursive: true });
  for (const name of files) {
    const relative = name.slice('cms-rendering/'.length);
    if (!relative || relative.includes('..') || path.isAbsolute(relative)) throw new Error('Invalid Shared tree path.');
    const file = path.join(dest, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, git('show', `${revision}:${name}`));
  }
  fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(dest, 'index.d.ts'), 'declare const cms: any;\nexport = cms;\n');
  const oldInstaller = path.join(dest, 'install.cjs');
  if (fs.existsSync(oldInstaller)) fs.unlinkSync(oldInstaller);
  console.log(`${app}: synchronized ${files.length} files at ${revision}`);
}
