import { DEFAULT_REPORT_DESIGN_POLICY } from './report-design';

// Resolve explicit text budgets before trusting a model's self-reported wordLimit.
export function requestedReportWords(requirements: string): number | undefined {
  const text = String(requirements || '').normalize('NFKC');
  let result: number | undefined;
  for (const match of text.matchAll(/(\d{3,5}|\d(?:\.\d+)?[千万]|[一二两三四五六七八九十百千万零〇]+)\s*(?:个)?字/g)) {
    if (/(?:增加|新增|扩写|扩充|多写|加上|加)\s*$/.test(text.slice(Math.max(0, match.index! - 8), match.index))) continue;
    const raw = match[1];
    let count = Number(raw);
    if (!Number.isFinite(count)) {
      const scaled = /^(\d(?:\.\d+)?)([千万])$/.exec(raw);
      if (scaled) count = Number(scaled[1]) * (scaled[2] === '千' ? 1000 : 10000);
      else {
        const digits: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
        const units: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
        count = 0; let digit = 0;
        for (const char of raw) {
          if (char in digits) digit = digits[char];
          else { count += (digit || 1) * units[char]; digit = 0; }
        }
        count += digit;
      }
    }
    if (Number.isInteger(count) && count >= 600 && count <= 6000) result = count;
  }
  return result;
}

// Layout bounds come from the server. Model output never controls renderer code or file paths.
export function reportLayout(requirements: string, policy = DEFAULT_REPORT_DESIGN_POLICY, previous?: { layout?: { targetPages?: number; actualPages?: number }; design?: { wordLimit?: number } }, imagePageTarget = 0) {
  const normal = requirements.normalize('NFKC');
  const numeral = (s: string) => ({ 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }[s] || Number(s));
  const explicit = /(?:共|总共|总计|控制在|写成|做成|制作|需要|要求|要)?\s*([1-9]\d?|[一二两三四五六七八九十])\s*(?:到|至|[-~～—])?\s*(?:[1-9]\d?|[一二两三四五六七八九十])?\s*页/.exec(normal);
  const extra = /(?:增加|新增|多生成|多写|多加|加上|扩充|加|多)\s*([1-9]|[一二两三四五六七八九十])\s*页/.exec(normal);
  const previousPages = previous?.layout?.actualPages || previous?.layout?.targetPages;
  const target = extra && previousPages ? previousPages + numeral(extra[1]) : explicit ? numeral(explicit[1]) : imagePageTarget || previousPages || policy.defaultPageMin;
  const additionalWords = /(?:增加|新增|扩写|扩充|多写|加上|加)\s*(\d{2,4})\s*(?:个)?字/.exec(normal);
  const extraWords = previous && (additionalWords || extra || /加(?:一些|点|些)字/.test(normal));
  const suggestedWords = requestedReportWords(normal) ?? (extraWords ? Math.min(6000, (previous.design?.wordLimit || policy.defaultWords) + (additionalWords ? Number(additionalWords[1]) : 350 * (extra ? numeral(extra[1]) : 1))) : previous?.design?.wordLimit || policy.defaultWords);
  return { targetPages: Math.max(1, Math.min(20, target)), maxPages: explicit || extra || imagePageTarget || previousPages ? Math.max(1, Math.min(20, target)) : policy.defaultPageMax, suggestedWords };
}
