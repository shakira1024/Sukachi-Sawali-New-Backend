const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const env = require('../src/config/env');
// CORS does not depend on the database; keep this HTTP fixture isolated.
const database = require('../src/config/database');
database.verifyDatabaseConnection = async () => {};
const app = require('../src/app');

test('CORS allows configured origins and rejects others without leaking headers', async (t) => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await database.pool.end();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = env.corsOrigins[0];
  const allowed = await fetch(`${base}/api/health`, { headers: { Origin: origin } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
  const preflight = await fetch(`${base}/api/health`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  const rejected = await fetch(`${base}/api/health`, { headers: { Origin: 'https://untrusted.example' } });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('access-control-allow-origin'), null);
  assert.equal((await rejected.json()).message, 'Origin not allowed');
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  assert.equal((await fetch(`${base}/api/admin/dashboard`)).status, 401);
});
