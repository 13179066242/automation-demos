import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { canonicalize } from '../src/sign/canonical.js';
import {
  createSigner,
  aes128EcbEncrypt,
  md5Hex,
  rsaDecrypt,
} from '../src/sign/envelope.js';
import { classify } from '../src/probe/classify.js';

test('canonicalize 按 key 倒序取值拼接', () => {
  assert.equal(canonicalize({ a: 1, b: 2 }), '21');
  assert.equal(canonicalize({ b: 2, a: { d: 4, c: 3 } }), '243');
  assert.equal(canonicalize({ a: [10, 20] }), '1020');
  assert.equal(canonicalize({ a: null, b: 1 }), '1');
  assert.equal(canonicalize({ a: 1, b: 2 }, { order: 'asc' }), '12');
});

test('signer 生成的 sign 可用同一把 key 复算，且 aesKey 能被私钥解开', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const signer = createSigner({ publicKeyPem: publicKey, headers: { clientType: 'web' } });
  const built = signer.build({ shareCode: 'aaaaaa' });

  assert.equal(built.key.length, 16);
  assert.equal(built.sign, md5Hex(aes128EcbEncrypt(built.signPlain, built.key)));
  assert.equal(rsaDecrypt(built.headers.aesKey, privateKey), built.key);
  assert.equal(built.headers.clientType, 'web');
});

test('无公钥时只出摘要，不出密钥字段', () => {
  const signer = createSigner({});
  const built = signer.build({ x: 1 });
  assert.equal(built.headers.aesKey, undefined);
  assert.ok(built.headers.sign);
});

test('响应解密与加密可逆', () => {
  const signer = createSigner({});
  const key = 'abcdefgabcdefg12';
  const cipher = aes128EcbEncrypt('{"code":0}', key);
  assert.equal(signer.decrypt(cipher, key), '{"code":0}');
});

test('classify 按规则表顺序命中', () => {
  const rules = [
    { label: 'sign-error', when: { status: 403 } },
    { label: 'needs-auth', when: { bodyIncludes: '"code":"401"' } },
    { label: 'public', when: { status: 200 } },
  ];
  assert.equal(classify({ status: 403, body: '' }, rules), 'sign-error');
  assert.equal(classify({ status: 200, body: '{"code":"401"}' }, rules), 'needs-auth');
  assert.equal(classify({ status: 200, body: '{"code":0}' }, rules), 'public');
  assert.equal(classify({ status: 418, body: '' }, rules), 'unknown');
});
