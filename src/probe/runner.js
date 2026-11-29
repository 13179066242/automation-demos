/**
 * 批量探测执行器
 *
 * 相比「一个接口一个 await 手写一遍」，这里补上了真正会烦人的几件事：
 *   - 并发池：几十个接口不会串行跑到天荒地老
 *   - 超时：单个接口卡住不会拖死整批
 *   - 重试：只对网络层错误重试，业务错误不重试
 *   - 限速：每次请求之间留间隔，避免把对方当成攻击
 *   - 白名单：目标主机不在 scope.allowedHosts 里直接拒绝，防止误扫
 */
import { classify } from './classify.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function assertInScope(url, allowedHosts = []) {
  const host = new URL(url).host;
  if (!allowedHosts.includes(host)) {
    throw new Error(
      `目标主机 ${host} 不在 scope.allowedHosts 白名单内，已拒绝执行。\n` +
        `本工具只应用于你自有或已获得书面授权的系统。`
    );
  }
}

export async function runProbes({ config, signer = null, dryRun = false, only = null, logger = console }) {
  const probeCfg = {
    concurrency: 4,
    timeoutMs: 10000,
    retries: 1,
    delayMs: 200,
    ...(config.probe ?? {}),
  };
  const rules = config.classify ?? [];
  const encryptedHeader = (config.sign?.responseEncryptedHeader ?? 'ecy').toLowerCase();

  const targets = (config.targets ?? []).filter((t) => !only || t.name === only);
  if (targets.length === 0) throw new Error('配置里没有可执行的 targets');

  // 先整体校验一遍范围，避免跑到一半才发现越界
  for (const target of targets) {
    assertInScope(buildUrl(target, config.baseUrl).toString(), config.scope?.allowedHosts ?? []);
  }

  if (dryRun) {
    for (const target of targets) {
      const url = buildUrl(target, config.baseUrl);
      const built = signer ? signer.build(target.params ?? {}) : { headers: {}, signPlain: '' };
      logger.log(`\n[dry-run] ${target.name}  ${(target.method ?? 'GET').toUpperCase()} ${url}`);
      logger.log(`  待签名串: ${JSON.stringify(built.signPlain)}`);
      logger.log(`  请求头:   ${JSON.stringify(redact(built.headers), null, 2).replace(/\n/g, '\n            ')}`);
    }
    return { dryRun: true, results: [] };
  }

  const results = await pool(targets, probeCfg.concurrency, async (target) => {
    const record = await probeOnce(target, { config, signer, probeCfg, rules, encryptedHeader });
    logger.log(
      `[${record.label.padEnd(12)}] ${String(record.status).padEnd(3)} ` +
        `${record.durationMs}ms  ${record.name}`
    );
    if (probeCfg.delayMs) await sleep(probeCfg.delayMs);
    return record;
  });

  return { dryRun: false, results };
}

async function probeOnce(target, { config, signer, probeCfg, rules, encryptedHeader }) {
  const method = (target.method ?? 'GET').toUpperCase();
  const url = buildUrl(target, config.baseUrl);
  const params = target.params ?? {};

  const built = signer ? signer.build(params) : { headers: {}, key: null };
  const headers = { ...built.headers, ...(target.headers ?? {}) };

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const init = { method, headers };
  if (hasBody) init.body = JSON.stringify(params);

  const started = Date.now();
  let status = 0;
  let body = '';
  let responseHeaders = {};
  let error = null;
  let decrypted = null;

  for (let attempt = 0; attempt <= probeCfg.retries; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(probeCfg.timeoutMs) });
      status = res.status;
      responseHeaders = Object.fromEntries([...res.headers].map(([k, v]) => [k.toLowerCase(), v]));
      body = await res.text();
      error = null;
      break;
    } catch (err) {
      error = err?.name === 'TimeoutError' ? `超时(${probeCfg.timeoutMs}ms)` : String(err?.message ?? err);
      if (attempt < probeCfg.retries) await sleep(300 * (attempt + 1));
    }
  }

  // 响应体被本次请求的对称密钥加密时，用同一个 key 解开
  if (!error && signer?.key && responseHeaders[encryptedHeader] === '1') {
    const data = extractEncryptedField(body);
    if (data) {
      try {
        decrypted = signer.decrypt(data, built.key);
      } catch (err) {
        decrypted = `[解密失败] ${err.message}`;
      }
    }
  }

  const result = { name: target.name, method, url: url.toString(), status, headers: responseHeaders, body, error };
  const label = error ? 'network-error' : classify(result, rules);

  return {
    name: target.name,
    method,
    path: target.path,
    url: url.toString(),
    status,
    label,
    durationMs: Date.now() - started,
    error,
    bodyPreview: truncate(body, 400),
    decryptedPreview: decrypted ? truncate(decrypted, 800) : null,
  };
}

function buildUrl(target, baseUrl) {
  if (!baseUrl) throw new Error('配置缺少 baseUrl');
  const url = new URL(target.path, baseUrl);
  const params = target.params ?? {};
  if ((target.method ?? 'GET').toUpperCase() === 'GET') {
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  }
  return url;
}

/** 常见形态：{"code":...,"data":"<密文>"}；也兼容 data 本身是对象的情况 */
function extractEncryptedField(text) {
  try {
    const json = JSON.parse(text);
    if (typeof json?.data === 'string' && json.data.length > 8) return json.data;
  } catch {
    /* 非 JSON，忽略 */
  }
  return null;
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const size = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (true) {
        const index = cursor++;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    })
  );
  return results;
}

function truncate(text, max) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 输出前把登录态与随机密钥打码，避免截图/日志泄露 */
function redact(headers) {
  const masked = { ...headers };
  for (const key of Object.keys(masked)) {
    if (/^(token|authorization|cookie|aeskey|uid)$/i.test(key)) {
      masked[key] = masked[key] ? '***' : '';
    }
  }
  return masked;
}
