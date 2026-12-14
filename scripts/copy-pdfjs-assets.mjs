import { cp, copyFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const source = path.join(root, "node_modules", "pdfjs-dist");
const destination = path.join(root, "public", "pdfjs");

if (!existsSync(source)) {
  console.error("pdfjs-dist is not installed. Run `pnpm install` first.");
  process.exit(1);
}

await mkdir(destination, { recursive: true });

await copyFile(
  path.join(source, "build", "pdf.worker.min.mjs"),
  path.join(destination, "pdf.worker.min.mjs"),
);

for (const folder of ["cmaps", "standard_fonts", "wasm"]) {
  const from = path.join(source, folder);
  if (!existsSync(from)) continue;
  const to = path.join(destination, folder);
  await rm(to, { recursive: true, force: true });
  await cp(from, to, { recursive: true });
}

console.log("PDF.js runtime assets copied to public/pdfjs.");
