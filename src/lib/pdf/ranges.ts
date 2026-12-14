export class PageRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PageRangeError";
  }
}

const TOKEN = /^(\d+)(?:\s*-\s*(\d+))?$/;

function normalizeGroup(token: string, pageCount: number): number[] {
  const match = TOKEN.exec(token.trim());
  if (!match) {
    throw new PageRangeError(`"${token}" is not a page number or range.`);
  }

  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : start;

  if (!Number.isInteger(start) || !Number.isInteger(end)) {
    throw new PageRangeError(`"${token}" is not a valid page range.`);
  }
  if (start < 1 || end < 1) {
    throw new PageRangeError("Page numbers start at 1.");
  }
  if (start > end) {
    throw new PageRangeError(`"${token}" runs backwards.`);
  }
  if (end > pageCount) {
    throw new PageRangeError(
      `Page ${end} does not exist. This document has ${pageCount} pages.`,
    );
  }

  const pages: number[] = [];
  for (let page = start; page <= end; page += 1) pages.push(page);
  return pages;
}

/**
 * Parses comma-separated ranges into output groups. Every comma group becomes
 * one document: `1-3, 4-6` produces two documents.
 */
export function parseRangeGroups(
  input: string,
  pageCount: number,
): number[][] {
  const tokens = input
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    throw new PageRangeError("Enter at least one page or range.");
  }

  const groups = tokens.map((token) => normalizeGroup(token, pageCount));
  if (groups.every((group) => group.length === 0)) {
    throw new PageRangeError("Enter at least one page or range.");
  }
  return groups;
}

/**
 * Parses ranges into a single ordered, de-duplicated page selection.
 */
export function parsePageSelection(
  input: string,
  pageCount: number,
): number[] {
  const tokens = input
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) return [];

  const selected = new Set<number>();
  for (const token of tokens) {
    for (const page of normalizeGroup(token, pageCount)) selected.add(page);
  }
  return [...selected].sort((a, b) => a - b);
}

export function everyNPages(pageCount: number, step: number): number[][] {
  const size = Math.max(1, Math.floor(step));
  const groups: number[][] = [];
  for (let start = 1; start <= pageCount; start += size) {
    const group: number[] = [];
    for (let page = start; page < start + size && page <= pageCount; page += 1) {
      group.push(page);
    }
    groups.push(group);
  }
  return groups;
}

export function selectionToRanges(pages: number[]): string {
  if (pages.length === 0) return "";
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0];
  let previous = sorted[0];

  for (let index = 1; index <= sorted.length; index += 1) {
    const current = sorted[index];
    if (current !== undefined && current === previous + 1) {
      previous = current;
      continue;
    }
    parts.push(start === previous ? `${start}` : `${start}-${previous}`);
    start = current;
    previous = current;
  }

  return parts.join(", ");
}
