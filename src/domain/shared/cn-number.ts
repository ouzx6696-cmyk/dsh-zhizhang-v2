// Pure Chinese numeral parsing/formatting and chapter range helpers (G02, G08).

const FULLWIDTH_DIGIT_RE = /[０-９]/gu;

export function normalizeDigits(input: string): string {
  return input.replace(FULLWIDTH_DIGIT_RE, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

const CN_DIGITS: Readonly<Record<string, number>> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  兩: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const CN_UNITS: Readonly<Record<string, number>> = {
  十: 10,
  百: 100,
  千: 1000,
  万: 10000,
  萬: 10000,
};

/** Parses Arabic or Chinese numerals (支持零〇两、十百千万、全角数字) into a positive/non-negative integer. */
export function parseCnInt(raw: string | number): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw >= 0 ? raw : null;
  }
  const s = normalizeDigits(String(raw)).trim();
  if (!s) return null;
  if (/^\d+$/u.test(s)) {
    const n = Number.parseInt(s, 10);
    return Number.isSafeInteger(n) ? n : null;
  }
  let total = 0;
  let section = 0;
  let current = 0;
  let sawAny = false;
  for (const ch of s) {
    if (Object.hasOwn(CN_DIGITS, ch)) {
      current = CN_DIGITS[ch];
      sawAny = true;
    } else if (Object.hasOwn(CN_UNITS, ch)) {
      const unit = CN_UNITS[ch];
      sawAny = true;
      if (unit === 10000) {
        section = (section + (current || (section === 0 ? 1 : 0))) * 10000;
        total += section;
        section = 0;
        current = 0;
      } else {
        const digit = current === 0 && unit === 10 && section === 0 ? 1 : current;
        section += digit * unit;
        current = 0;
      }
    } else {
      return null;
    }
  }
  if (!sawAny) return null;
  return total + section + current;
}

const NUM_TO_CN = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"] as const;

/** Formats a positive integer into standard Chinese chapter numeral (e.g. 12 -> "十二", 105 -> "一百零五"). */
export function chineseNum(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n < 10) return NUM_TO_CN[n];
  if (n < 20) return `十${n % 10 === 0 ? "" : NUM_TO_CN[n % 10]}`;
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `${NUM_TO_CN[tens]}十${ones === 0 ? "" : NUM_TO_CN[ones]}`;
  }
  if (n < 1000) {
    const hundreds = Math.floor(n / 100);
    const rem = n % 100;
    if (rem === 0) return `${NUM_TO_CN[hundreds]}百`;
    if (rem < 10) return `${NUM_TO_CN[hundreds]}百零${NUM_TO_CN[rem]}`;
    if (rem < 20) return `${NUM_TO_CN[hundreds]}百一十${rem % 10 === 0 ? "" : NUM_TO_CN[rem % 10]}`;
    return `${NUM_TO_CN[hundreds]}百${chineseNum(rem)}`;
  }
  if (n < 10000) {
    const thousands = Math.floor(n / 1000);
    const rem = n % 1000;
    if (rem === 0) return `${NUM_TO_CN[thousands]}千`;
    if (rem < 100) return `${NUM_TO_CN[thousands]}千零${chineseNum(rem)}`;
    return `${NUM_TO_CN[thousands]}千${chineseNum(rem)}`;
  }
  const wan = Math.floor(n / 10000);
  const rem = n % 10000;
  if (rem === 0) return `${chineseNum(wan)}万`;
  if (rem < 1000) return `${chineseNum(wan)}万零${chineseNum(rem)}`;
  return `${chineseNum(wan)}万${chineseNum(rem)}`;
}

/** Formats 1-based chapter order number into canonical C-code (`C001`, `C1000`). */
export function cid(chapterNo: number): string {
  const safe = Math.max(1, Math.floor(chapterNo));
  return `C${String(safe).padStart(3, "0")}`;
}

/**
 * Parses a chapter range expression like `"C001-C008, C010"` or `"1~5,7"` into
 * sorted unique 1-based chapter numbers clamped to `[1, maxChapter]`.
 */
export function parseChapterRange(expr: string, maxChapter?: number): number[] {
  const normalized = normalizeDigits(expr).trim();
  if (!normalized) return [];
  const out = new Set<number>();
  for (const rawPart of normalized.split(/[,，、;\s]+/u)) {
    const part = rawPart.trim();
    if (!part) continue;
    const rangeMatch = /^[Cc]?(\d+)\s*[-~～—–]\s*[Cc]?(\d+)$/u.exec(part);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1], 10);
      const end = Number.parseInt(rangeMatch[2], 10);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) continue;
      const lo = Math.min(start, end);
      const hi = maxChapter !== undefined ? Math.min(Math.max(start, end), maxChapter) : Math.max(start, end);
      for (let i = Math.max(1, lo); i <= hi; i += 1) {
        out.add(i);
      }
      continue;
    }
    const singleMatch = /^[Cc]?(\d+)$/u.exec(part);
    if (singleMatch) {
      const num = Number.parseInt(singleMatch[1], 10);
      if (num >= 1 && (maxChapter === undefined || num <= maxChapter)) {
        out.add(num);
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}
