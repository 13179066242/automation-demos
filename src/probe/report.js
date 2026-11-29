/**
 * 探测报告：同时落 JSON（给机器读、方便 diff）和 Markdown（给人看、方便贴进工单）
 */
import fs from 'node:fs';
import path from 'node:path';

export function buildMarkdown(results, meta = {}) {
  const lines = [];
  lines.push('# 接口探测报告');
  lines.push('');
  lines.push(`- 目标：${meta.baseUrl ?? '-'}`);
  lines.push(`- 时间：${meta.startedAt ?? '-'}`);
  lines.push(`- 条目：${results.length}`);
  lines.push(`- 分级统计：${summarize(results)}`);
  lines.push('');
  lines.push('| 名称 | 方法 | 路径 | HTTP | 分级 | 耗时 |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const r of results) {
    lines.push(
      `| ${r.name} | ${r.method} | \`${r.path}\` | ${r.status || '-'} | ${r.label} | ${r.durationMs}ms |`
    );
  }
  lines.push('');
  lines.push('## 明细');
  for (const r of results) {
    lines.push('');
    lines.push(`### ${r.name} · ${r.label}`);
    lines.push('');
    lines.push('```');
    lines.push(`${r.method} ${r.url}`);
    lines.push(`HTTP ${r.status}${r.error ? ` · ${r.error}` : ''}`);
    if (r.bodyPreview) lines.push(`body: ${r.bodyPreview}`);
    if (r.decryptedPreview) lines.push(`decrypted: ${r.decryptedPreview}`);
    lines.push('```');
  }
  lines.push('');
  return lines.join('\n');
}

export function writeReport(results, { outDir = 'output', meta = {} } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonPath = path.join(outDir, `probe-${stamp}.json`);
  const mdPath = path.join(outDir, `probe-${stamp}.md`);

  fs.writeFileSync(jsonPath, JSON.stringify({ meta, results }, null, 2), 'utf8');
  fs.writeFileSync(
    mdPath,
    buildMarkdown(results, { ...meta, startedAt: meta.startedAt ?? new Date().toISOString() }),
    'utf8'
  );

  return { jsonPath, mdPath };
}

function summarize(results) {
  const counts = new Map();
  for (const r of results) counts.set(r.label, (counts.get(r.label) ?? 0) + 1);
  return [...counts.entries()].map(([label, count]) => `${label} ${count}`).join(' / ') || '-';
}
