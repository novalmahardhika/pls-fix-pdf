const TEXT_REPLACEMENTS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201A": "'",
  "\u201B": "'",
  "\u201C": '"',
  "\u201D": '"',
  "\u201E": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2022": "-",
  "\u2026": "...",
  "\u20AC": "EUR",
  "\u2122": "(TM)",
  "\u00A0": " ",
};

/**
 * pdf-lib's built-in fonts use WinAnsi encoding. Map common typographic
 * characters to safe equivalents and replace anything unsupported.
 */
export function sanitizePdfText(text: string): string {
  const normalized = text.normalize("NFC");
  let output = "";
  for (const char of normalized) {
    const mapped = TEXT_REPLACEMENTS[char];
    if (mapped !== undefined) {
      output += mapped;
      continue;
    }
    if (char === "\t") {
      output += " ";
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    if (
      code === 10 ||
      code === 13 ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff)
    ) {
      output += char;
    } else if (code >= 0x01 && code <= 0x1f) {
      // Drop unsupported control characters.
    } else {
      output += "?";
    }
  }
  return output;
}

/**
 * Characters that `sanitizePdfText` would have to replace because the
 * standard PDF fonts cannot render them.
 */
export function unsupportedPdfCharacters(text: string): string[] {
  const unsupported = new Set<string>();
  for (const char of text.normalize("NFC")) {
    if (TEXT_REPLACEMENTS[char] !== undefined) continue;
    if (char === "\t" || char === "\n" || char === "\r") continue;
    const code = char.codePointAt(0) ?? 0;
    if (
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff) ||
      (code >= 0x01 && code <= 0x1f)
    ) {
      continue;
    }
    unsupported.add(char);
  }
  return [...unsupported];
}

export function wrapText(
  text: string,
  maxWidth: number,
  measure: (value: string) => number,
): string[] {
  const lines: string[] = [];
  const hardLines = text.split(/\r?\n/);

  for (const hardLine of hardLines) {
    const words = hardLine.split(/(\s+)/).filter((part) => part.length > 0);
    let current = "";

    const flush = () => {
      const trimmed = current.trimEnd();
      if (trimmed.length > 0 || lines.length === 0) lines.push(trimmed);
      current = "";
    };

    for (const word of words) {
      const isSpace = /^\s+$/.test(word);
      if (isSpace) {
        if (current.length > 0) current += word;
        continue;
      }

      const candidate = current + word;
      if (measure(candidate) <= maxWidth || current.length === 0) {
        if (current.length === 0 && measure(word) > maxWidth) {
          let chunk = "";
          for (const char of word) {
            if (chunk.length > 0 && measure(chunk + char) > maxWidth) {
              lines.push(chunk);
              chunk = char;
            } else {
              chunk += char;
            }
          }
          current = chunk;
        } else {
          current = candidate;
        }
      } else {
        flush();
        if (measure(word) > maxWidth) {
          let chunk = "";
          for (const char of word) {
            if (chunk.length > 0 && measure(chunk + char) > maxWidth) {
              lines.push(chunk);
              chunk = char;
            } else {
              chunk += char;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }

    const trimmed = current.trimEnd();
    if (trimmed.length > 0 || (hardLines.length === 1 && lines.length === 0)) {
      lines.push(trimmed);
    }
  }

  return lines.length > 0 ? lines : [""];
}
