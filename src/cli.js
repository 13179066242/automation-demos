#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSigner } from './sign/envelope.js';
import { runProbes } from './probe/runner.js';
import { writeReport } from './probe/report.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE_CONFIG = path.join(ROOT, 'config', 'config.example.json');
const LOCAL_CONFIG = path.join(ROOT, 'config', 'config.json');

const HELP = `automation-demos —— 请求签名封装 + 批量接口探测

用法：
  node src/cli.js init                       生成 config/config.json（从示例复制，不覆盖已有文件）
  node src/cli.js probe [选项]                按配置批量探测

选项：
  --config <path>   指定配置文件，默认 config/config.json，不存在则用示例配置
  --out <dir>       报告输出目录，默认 output/
  --only <name>     只跑某个 target
  --dry-run         只打印将要发送的请求头与待签名串，不发网络请求

示例：
  node src/cli.js probe --dry-run
  node src/cli.js probe --config config/config.json --only user-info
`;

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));

  if (command === 'help' || command === '--help' || command === '-h') {
    console.log(HELP);
    return;
  }

  if (command === 'init') {
    if (fs.existsSync(LOCAL_CONFIG) && !flags.force) {
      console.log(`config/config.json 已存在，未覆盖。需要重置请加 --force`);
      return;
    }
    fs.mkdirSync(path.dirname(LOCAL_CONFIG), { recursive: true });
    fs.copyFileSync(EXAMPLE_CONFIG, LOCAL_CONFIG);
    console.log('已生成 config/config.json，请填入你自己的 baseUrl、scope.allowedHosts 与请求头。');
    return;
  }

  if (command !== 'probe') {
    console.log(HELP);
    process.exitCode = 1;
    return;
  }

  const configPath = flags.config ? path.resolve(flags.config) : defaultConfigPath();
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const signer = buildSigner(config, configPath);

  const startedAt = new Date().toISOString();
  const { results, dryRun } = await runProbes({
    config,
    signer,
    dryRun: Boolean(flags.dryRun),
    only: flags.only ?? null,
  });

  if (dryRun) return;

  const outDir = flags.out ? path.resolve(flags.out) : path.join(ROOT, 'output');
  const { jsonPath, mdPath } = writeReport(results, {
    outDir,
    meta: { baseUrl: config.baseUrl, config: path.basename(configPath), startedAt },
  });

  console.log(`\n共 ${results.length} 条。报告已写入：`);
  console.log(`  ${path.relative(process.cwd(), jsonPath)}`);
  console.log(`  ${path.relative(process.cwd(), mdPath)}`);
}

function defaultConfigPath() {
  return fs.existsSync(LOCAL_CONFIG) ? LOCAL_CONFIG : EXAMPLE_CONFIG;
}

function buildSigner(config, configPath) {
  if (config.sign?.enabled === false) return null;

  const sign = config.sign ?? {};
  let publicKeyPem = null;
  if (sign.publicKeyFile) {
    const keyPath = path.resolve(path.dirname(configPath), sign.publicKeyFile);
    if (!fs.existsSync(keyPath)) {
      throw new Error(`找不到公钥文件：${keyPath}\n先运行 npm run genkey 生成示例密钥，或改成你自己的公钥。`);
    }
    publicKeyPem = fs.readFileSync(keyPath, 'utf8');
  }

  return createSigner({
    publicKeyPem,
    keyAlphabet: sign.keyAlphabet,
    keyLength: sign.keyLength,
    timeOffsetMs: sign.timeOffsetMs ?? 0,
    canonical: sign.canonical ?? {},
    headers: { ...(config.request?.headers ?? {}), ...(config.request?.auth ?? {}) },
    fields: {
      key: sign.keyField ?? 'aesKey',
      time: sign.timeField ?? 'currentTime',
      sign: sign.signField ?? 'sign',
    },
  });
}

function parseArgs(argv) {
  const [command = 'help', ...rest] = argv;
  const flags = { _: [] };

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    switch (arg) {
      case '--dry-run':
        flags.dryRun = true;
        break;
      case '--force':
        flags.force = true;
        break;
      case '--config':
        flags.config = rest[++i];
        break;
      case '--out':
        flags.out = rest[++i];
        break;
      case '--only':
        flags.only = rest[++i];
        break;
      default:
        flags._.push(arg);
    }
  }

  return { command, flags };
}

main().catch((err) => {
  console.error(`\n执行失败：${err.message}`);
  process.exitCode = 1;
});
