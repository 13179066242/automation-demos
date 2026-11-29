/**
 * 签名信封（request envelope）
 *
 * 复刻的是一种很常见的「前端自签名」模式，三段式：
 *
 *   1. 客户端每次请求随机生成一把 16 字节对称密钥 K
 *   2. 用 RSA 公钥加密 K，放进请求头（服务端用私钥解开，拿到 K）
 *   3. 待签名串 = 时间戳 + 参数序列化后的 base64，用 K 做 AES 加密再取 MD5，作为 sign
 *
 * 这套东西的安全性完全取决于「公钥和算法都躺在浏览器里」这件事，
 * 所以它挡得住随手改包，挡不住认真看 bundle 的人 —— 这正是本模块要说明的事实。
 *
 * 所有真实参数（公钥、字段名、固定请求头、序列化规则）都由调用方注入，
 * 模块本身不含任何厂商信息。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { canonicalize } from './canonical.js';

export const DEFAULT_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const DEFAULT_KEY_LENGTH = 16;

/* ------------------------------ 基础密码学 ------------------------------ */

export function md5Hex(text) {
  return crypto.createHash('md5').update(text, 'utf8').digest('hex');
}

export function aes128EcbEncrypt(plain, key) {
  assertAesKey(key);
  const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from(key, 'utf8'), null);
  return Buffer.concat([cipher.update(Buffer.from(plain, 'utf8')), cipher.final()]).toString('base64');
}

export function aes128EcbDecrypt(cipherText, key) {
  assertAesKey(key);
  const decipher = crypto.createDecipheriv('aes-128-ecb', Buffer.from(key, 'utf8'), null);
  return Buffer.concat([decipher.update(Buffer.from(cipherText, 'base64')), decipher.final()]).toString('utf8');
}

/** RSA 公钥加密（PKCS#1 v1.5），返回 base64，直接塞进请求头 */
export function rsaEncrypt(plain, publicKeyPem) {
  return crypto
    .publicEncrypt(
      { key: publicKeyPem, padding: crypto.constants.RSA_PKCS1_PADDING },
      Buffer.from(plain, 'utf8')
    )
    .toString('base64');
}

export function rsaDecrypt(cipherText, privateKeyPem) {
  return crypto
    .privateDecrypt(
      { key: privateKeyPem, padding: crypto.constants.RSA_PKCS1_PADDING },
      Buffer.from(cipherText, 'base64')
    )
    .toString('utf8');
}

function assertAesKey(key) {
  if (Buffer.byteLength(String(key), 'utf8') !== 16) {
    throw new Error(`AES-128 密钥必须是 16 字节，当前是 ${Buffer.byteLength(String(key), 'utf8')} 字节`);
  }
}

/* ------------------------------ 密钥与载荷 ------------------------------ */

/** 用密码学安全随机数生成一次性的对称密钥 */
export function randomKey(alphabet = DEFAULT_ALPHABET, length = DEFAULT_KEY_LENGTH) {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[crypto.randomInt(0, alphabet.length)];
  return out;
}

/** 参数序列化后转 base64url（+/ 替换成 -_，避免 URL 与头部转义问题） */
export function encodePayload(params, canonicalOptions = {}) {
  const text = typeof params === 'string' ? params : canonicalize(params, canonicalOptions);
  return Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

/* -------------------------------- 签名器 -------------------------------- */

export function createSigner(options = {}) {
  const {
    publicKeyPem = null,
    keyAlphabet = DEFAULT_ALPHABET,
    keyLength = DEFAULT_KEY_LENGTH,
    timeOffsetMs = 0,
    canonical = {},
    headers = {},
    payloadPrefix = '',
  } = options;

  const fields = {
    key: options.fields?.key ?? 'aesKey',
    time: options.fields?.time ?? 'currentTime',
    sign: options.fields?.sign ?? 'sign',
  };

  /**
   * @param {object|string} params 参与签名的参数（或已经序列化好的字符串）
   * @returns {{key:string,currentTime:string,payload:string,signPlain:string,sign:string,headers:object}}
   */
  function build(params = {}) {
    const key = randomKey(keyAlphabet, keyLength);
    const currentTime = String(Date.now() + timeOffsetMs);
    const payload = encodePayload(params, canonical);
    const signPlain = payloadPrefix + currentTime + payload;
    const sign = md5Hex(aes128EcbEncrypt(signPlain, key));

    const out = {
      key,
      currentTime,
      payload,
      signPlain,
      sign,
      headers: {
        ...headers,
        [fields.time]: currentTime,
        [fields.sign]: sign,
      },
    };

    // 有公钥才做 RSA 包裹；没有公钥表示服务端不做密钥交换，只验摘要
    if (publicKeyPem) out.headers[fields.key] = rsaEncrypt(key, publicKeyPem);

    return out;
  }

  /** 响应体如果是被本次请求的 key 加密的，用同一个 key 解开 */
  function decrypt(cipherText, key) {
    return aes128EcbDecrypt(cipherText, key);
  }

  return { build, decrypt, fields, options: { ...options, fields } };
}

export function loadPublicKeyPem(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}
