interface SourceLike {
  id: string;
  pageCount: number;
}

interface PageLike {
  sourceId: string;
  rotation: number;
}

/**
 * Returns the single source document when the workspace contains every page
 * of exactly one source, in its original order, with no rotations applied.
 */
export function isUntouchedSingleSource<S extends SourceLike, P extends PageLike>(
  sources: readonly S[],
  pages: readonly P[],
  getPageIndex: (page: P) => number,
): S | null {
  if (sources.length !== 1) return null;
  const source = sources[0];
  if (!source) return null;
  if (pages.length !== source.pageCount) return null;

  const untouched = pages.every(
    (page, index) =>
      page.sourceId === source.id &&
      getPageIndex(page) === index &&
      page.rotation === 0,
  );
  return untouched ? source : null;
}

export function shouldKeepOriginal(options: {
  keepIfLarger: boolean;
  originalBytes: number;
  outputBytes: number;
}): boolean {
  return (
    options.keepIfLarger && options.outputBytes >= options.originalBytes
  );
}
