import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runProbes, assertInScope } from '../src/probe/runner.js';
import { writeReport } from '../src/probe/report.js';
import { createSigner } from '../src/sign/envelope.js';

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/public')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, data: 'ok' }));
      return;
    }
    if (req.url.startsWith('/private')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: '401', msg: 'need login' }));
      return;
    }
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: 'sign-error' }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

test('端到端：并发探测 + 分级 + 报告落盘', async () => {
  const { server, port } = await startServer();
  const host = `127.0.0.1:${port}`;

  const config = {
    baseUrl: `http://${host}`,
    scope: { allowedHosts: [host] },
    probe: { concurrency: 3, timeoutMs: 3000, retries: 0, delayMs: 0 },
    classify: [
      { label: 'sign-error', when: { status: 403 } },
      { label: 'needs-auth', when: { bodyIncludes: '"code":"401"' } },
      { label: 'public', when: { status: 200 } },
    ],
    targets: [
      { name: 'a', method: 'GET', path: '/public/a', params: {} },
      { name: 'b', method: 'GET', path: '/private/b', params: { id: 1 } },
      { name: 'c', method: 'GET', path: '/other/c', params: {} },
    ],
  };

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-report-'));

  try {
    const { results } = await runProbes({
      config,
      signer: createSigner({ headers: { clientType: 'web' } }),
      logger: { log() {} },
    });

    const byName = Object.fromEntries(results.map((r) => [r.name, r]));
    assert.equal(byName.a.label, 'public');
    assert.equal(byName.b.label, 'needs-auth');
    assert.equal(byName.c.label, 'sign-error');

    const { jsonPath, mdPath } = writeReport(results, {
      outDir,
      meta: { baseUrl: config.baseUrl, startedAt: new Date().toISOString() },
    });

    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    assert.equal(parsed.results.length, 3);
    assert.match(fs.readFileSync(mdPath, 'utf8'), /接口探测报告/);
  } finally {
    server.close();
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('白名单外的目标直接拒绝', () => {
  assert.throws(() => assertInScope('https://evil.example/', ['api.example.com']), /白名单/);
  assert.doesNotThrow(() => assertInScope('https://api.example.com/x', ['api.example.com']));
});
