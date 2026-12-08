import test from 'node:test';
import assert from 'node:assert/strict';

import { createDemoServer } from '../scripts/serve.mjs';

test('demo server serves only public assets and rejects repository files', async () => {
  const server = createDemoServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const demo = await globalThis.fetch(`${origin}/demo/`);
    assert.equal(demo.status, 200);
    assert.match(demo.headers.get('content-type'), /^text\/html/);

    const bundle = await globalThis.fetch(`${origin}/dist/injection.js`);
    assert.equal(bundle.status, 200);
    assert.match(bundle.headers.get('content-type'), /^text\/javascript/);

    for (const path of [
      '/README.md',
      '/.git/config',
      '/package.json',
      '/demo/../../package.json',
    ]) {
      const response = await globalThis.fetch(new URL(path, origin));
      assert.equal(response.status, 404, `${path} must not be exposed`);
    }

    const head = await globalThis.fetch(`${origin}/demo/index.html`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');

    const post = await globalThis.fetch(`${origin}/demo/`, { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD');
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
