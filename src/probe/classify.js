/**
 * 响应分级
 *
 * 探测几十个接口以后，人真正想知道的是「这个接口要不要登录、签名过不过、报没报错」，
 * 而不是每条原始响应。所以把判断写成规则表，从上到下第一个命中的生效：
 *
 *   { "label": "needs-auth", "when": { "bodyIncludes": "\"code\":\"401\"" } }
 *   { "label": "sign-error", "when": { "status": 403 } }
 *
 * 支持的 when 条件（同一个 when 内的多个条件是与关系）：
 *   status        数字，精确匹配 HTTP 状态码
 *   statusIn      数字数组，状态码属于其中之一
 *   bodyIncludes  字符串，响应体包含该子串
 *   bodyMatches   字符串，作为正则匹配响应体
 *   headerEquals  { "头名": "值" }，头名大小写不敏感
 */
export function classify(result, rules = []) {
  for (const rule of rules) {
    if (matches(result, rule.when ?? {})) return rule.label ?? 'unknown';
  }
  return 'unknown';
}

function matches(result, when) {
  if (when.status !== undefined && result.status !== when.status) return false;
  if (when.statusIn && !when.statusIn.includes(result.status)) return false;

  const body = String(result.body ?? '');
  if (when.bodyIncludes && !body.includes(when.bodyIncludes)) return false;
  if (when.bodyMatches && !new RegExp(when.bodyMatches).test(body)) return false;

  if (when.headerEquals) {
    const headers = result.headers ?? {};
    for (const [name, expected] of Object.entries(when.headerEquals)) {
      if (headers[name.toLowerCase()] !== String(expected)) return false;
    }
  }

  return true;
}
