'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('vendored Shared CMS is pinned and requires no installation script', () => {
  const dir = path.resolve(__dirname, '../vendor/shared-cms');
  const manifest = require(path.join(dir, 'package.json'));
  assert.equal(manifest.name, '@sukachi/shared-cms');
  assert.equal(manifest.version, '0.0.0-git.f8dad521031459ab11155dd33f1091e9cd9facdb');
  assert.equal(manifest.scripts?.postinstall, undefined);
  assert.equal(fs.existsSync(path.join(dir, 'install.cjs')), false);
  for (const file of ['index.js', 'semantic-validation.js', 'react-presentation.js', 'semantic-presentation.css']) assert.ok(fs.existsSync(path.join(dir, file)), file);
  assert.equal(typeof require(path.join(dir, 'semantic-validation.js')), 'object');
});
