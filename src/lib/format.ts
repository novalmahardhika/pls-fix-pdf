export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"] as const;
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  const digits = exponent === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[exponent]}`;
}

export function formatSizeChange(before: number, after: number): string {
  if (before <= 0) return formatBytes(after);
  const delta = after - before;
  if (delta === 0) return `no change (${formatBytes(after)})`;
  const percent = Math.round((Math.abs(delta) / before) * 100);
  const label = percent === 0 ? "<1%" : `${percent}%`;
  return `${formatBytes(before)} → ${formatBytes(after)} (${delta < 0 ? "-" : "+"}${label})`;
}

export function formatDateTime(timestamp: number): string {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
}

export function sanitizeFileName(name: string): string {
  const base = name
    .replace(/\.pdf$/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return base.slice(0, 80) || "document";
}

export function uniqueFileName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let index = 2;
  let candidate = `${base} (${index})${extension}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${base} (${index})${extension}`;
  }
  used.add(candidate);
  return candidate;
}

export function pluralize(count: number, singular: string, plural?: string) {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}
