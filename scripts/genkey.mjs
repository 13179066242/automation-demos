#!/usr/bin/env node
// 生成一对 2048 位 RSA 密钥：
//   config/public_key.example.pem   示例公钥（公开信息，可以入库，仅用于跑通流程）
//   config/private_key.local.pem    本地私钥（.gitignore 已忽略，只用于自测验签）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_DIR = path.join(ROOT, 'config');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

fs.mkdirSync(CONFIG_DIR, { recursive: true });

const pubPath = path.join(CONFIG_DIR, 'public_key.example.pem');
const privPath = path.join(CONFIG_DIR, 'private_key.local.pem');

if (fs.existsSync(pubPath) && !process.argv.includes('--force')) {
  console.log(`已存在 ${path.relative(ROOT, pubPath)}，未覆盖。需要重新生成请加 --force`);
} else {
  fs.writeFileSync(pubPath, publicKey, 'utf8');
  console.log(`已写入 ${path.relative(ROOT, pubPath)}（可入库）`);
}

fs.writeFileSync(privPath, privateKey, 'utf8');
console.log(`已写入 ${path.relative(ROOT, privPath)}（本地自测用，勿上传）`);
