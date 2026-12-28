// Chapter seam inspection & AI trailer ending detection (G29).

import { ENDING_AI_RE } from "./rules.ts";

export interface SeamChapterInput {
  readonly documentId: string;
  readonly chapterNo: number;
  readonly title: string;
  readonly body: string;
}

export interface ChapterSeamReport {
  readonly fromDocumentId: string;
  readonly toDocumentId: string;
  readonly fromChapterNo: number;
  readonly toChapterNo: number;
  readonly tailExcerpt: string;
  readonly headExcerpt: string;
  readonly endingAiClicheHits: readonly string[];
}

function splitNonEmptyLines(text: string): string[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Inspects consecutive chapter seams for ending AI trailer clichés and handoff excerpts (G29). */
export function inspectSeams(chapters: readonly SeamChapterInput[]): ChapterSeamReport[] {
  const reports: ChapterSeamReport[] = [];
  for (let i = 0; i < chapters.length; i += 1) {
    const cur = chapters[i];
    const next = chapters[i + 1];
    const curLines = splitNonEmptyLines(cur.body);
    const tail = curLines.slice(-2).join(" ");
    const endingHits = [...tail.matchAll(ENDING_AI_RE)].map((m) => m[0]);

    if (!next) {
      if (endingHits.length > 0) {
        reports.push({
          fromDocumentId: cur.documentId,
          toDocumentId: "",
          fromChapterNo: cur.chapterNo,
          toChapterNo: cur.chapterNo + 1,
          tailExcerpt: tail.slice(-120),
          headExcerpt: "",
          endingAiClicheHits: [...new Set(endingHits)],
        });
      }
      continue;
    }

    const nextLines = splitNonEmptyLines(next.body);
    const head = nextLines.slice(0, 2).join(" ");
    reports.push({
      fromDocumentId: cur.documentId,
      toDocumentId: next.documentId,
      fromChapterNo: cur.chapterNo,
      toChapterNo: next.chapterNo,
      tailExcerpt: tail.slice(-120),
      headExcerpt: head.slice(0, 120),
      endingAiClicheHits: [...new Set(endingHits)],
    });
  }
  return reports;
}
