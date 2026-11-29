/**
 * 参数序列化（canonicalization）
 *
 * 很多 Web 前端在发请求前会把参数「压平」成一个字符串再参与签名，常见做法是：
 *   按键名排序 -> 拼成 k=v -> 丢掉键名只留 v -> 直接首尾相连
 *
 * 不同实现细节不一样（升序还是降序、数组用 k[0] 还是重复 k=），
 * 所以这里把这两点做成选项，而不是写死：
 *
 *   order:      'desc' | 'asc' | 'none'   键名排序方向，默认 desc
 *   arrayStyle: 'indexed' | 'repeated'    数组写法，默认 indexed（k[0]=v）
 *   skipNull:   boolean                   是否跳过 null / undefined，默认 true
 *
 * 用法：
 *   canonicalize({ b: 2, a: { d: 4, c: 3 } })
 *   // desc: 先 b 后 a；a 内部先 d 后 c -> "2" + "4" + "3" = "243"
 */
export function canonicalize(input, options = {}) {
  const { order = 'desc', arrayStyle = 'indexed', skipNull = true } = options;

  if (!isPlainObject(input)) return '';

  const keys = Object.keys(input);
  if (order === 'desc') keys.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  else if (order === 'asc') keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const parts = [];

  for (const key of keys) {
    const value = input[key];
    if (skipNull && (value === null || value === undefined)) continue;

    if (Array.isArray(value)) {
      if (arrayStyle === 'indexed') {
        value.forEach((item, i) => {
          if (skipNull && (item === null || item === undefined)) return;
          parts.push(`${key}[${i}]=${flatten(item)}`);
        });
      } else {
        for (const item of value) {
          if (skipNull && (item === null || item === undefined)) continue;
          parts.push(`${key}=${isPlainObject(item) ? canonicalize(item, options) : flatten(item)}`);
        }
      }
    } else if (isPlainObject(value)) {
      parts.push(`${key}=${canonicalize(value, options)}`);
    } else {
      parts.push(`${key}=${flatten(value)}`);
    }
  }

  // 只保留等号右侧，丢弃键名
  return parts.map((entry) => entry.slice(entry.indexOf('=') + 1)).join('');
}

function flatten(value) {
  if (isPlainObject(value) || Array.isArray(value)) return JSON.stringify(value);
  return String(value);
}

export function isPlainObject(value) {
  return Object.prototype.toString.call(value) === '[object Object]';
}
