/**
 * Client-side multi-encoding text decoder for imported novel files (G01).
 *
 * Decoding order:
 *   1. UTF-16 LE / BE BOM
 *   2. UTF-8 (fatal, stripping optional UTF-8 BOM)
 *   3. GB18030 (with byte-range plausibility check for CJK text)
 *   4. UTF-8 replacement fallback (only if replacement ratio is tiny)
 *
 * Also strips zero-width formatting characters (U+200B..U+200D, U+FEFF).
 */

export interface DecodedNovelText {
  readonly text: string;
  readonly encoding: "utf-16le" | "utf-16be" | "utf-8" | "gb18030" | "utf-8-recovered";
  readonly warnings: readonly string[];
}

const MAX_FILE_BYTES = 200 * 1024 * 1024;
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/gu;

function stripZeroWidth(text: string): string {
  return text.replace(ZERO_WIDTH_RE, "");
}

function gbCommonByteRatio(bytes: Uint8Array): number {
  let doubleCount = 0;
  let commonCount = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const b1 = bytes[i];
    if (b1 < 0x80) continue;
    if (i + 1 >= bytes.length) break;
    const b2 = bytes[i + 1];
    doubleCount += 1;
    // GB2312 level-1 & level-2 Hanzi lead bytes: 0xB0..0xF7, trail: 0xA1..0xFE
    if (b1 >= 0xb0 && b1 <= 0xf7 && b2 >= 0xa1 && b2 <= 0xfe) {
      commonCount += 1;
    }
    i += 1;
  }
  return doubleCount === 0 ? 1 : commonCount / doubleCount;
}

export function decodeNovelBytes(buffer: ArrayBuffer): DecodedNovelText {
  if (buffer.byteLength > MAX_FILE_BYTES) {
    throw new Error("单个文件超过 200MB 上限，请拆分后导入。");
  }
  const bytes = new Uint8Array(buffer);
  const warnings: string[] = [];

  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      const text = new TextDecoder("utf-16le").decode(bytes.subarray(2));
      return { text: stripZeroWidth(text), encoding: "utf-16le", warnings };
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      const text = new TextDecoder("utf-16be").decode(bytes.subarray(2));
      return { text: stripZeroWidth(text), encoding: "utf-16be", warnings };
    }
  }

  try {
    const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(start));
    return { text: stripZeroWidth(text), encoding: "utf-8", warnings };
  } catch {
    // Fall through to GB18030
  }

  try {
    const decoded = new TextDecoder("gb18030", { fatal: false }).decode(bytes);
    const hanMatches = decoded.match(/[\u3400-\u9FFF]/gu);
    const hanCount = hanMatches ? hanMatches.length : 0;
    const ratio = gbCommonByteRatio(bytes);
    if (hanCount >= 20 && ratio < 0.55) {
      warnings.push("文件编码疑似非简体 GBK/GB18030（可能为 Big5 或含损坏字节），请核对正文是否乱码。");
    }
    return { text: stripZeroWidth(decoded), encoding: "gb18030", warnings };
  } catch {
    // Fallback to UTF-8 with replacement check
  }

  const recovered = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const replacementCount = (recovered.match(/\uFFFD/gu) ?? []).length;
  const maxAllowed = Math.max(4, Math.floor(bytes.length * 0.0002));
  if (replacementCount > maxAllowed) {
    throw new Error("无法识别文件编码，请先转换为 UTF-8 或 GBK 后重新导入。");
  }
  if (replacementCount > 0) {
    warnings.push(`文件包含 ${replacementCount} 处无法识别的字节，已尝试修复。`);
  }
  return { text: stripZeroWidth(recovered), encoding: "utf-8-recovered", warnings };
}

export async function readNovelFile(file: File): Promise<DecodedNovelText> {
  const buf = await file.arrayBuffer();
  return decodeNovelBytes(buf);
}
