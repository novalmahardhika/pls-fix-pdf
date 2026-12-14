"use client";

import * as Comlink from "comlink";

import type {
  PdfJob,
  PdfResult,
  PdfWorkerApi,
  ProgressUpdate,
} from "./worker-protocol";

let worker: Worker | null = null;
let remote: Comlink.Remote<PdfWorkerApi> | null = null;

function getRemote(): Comlink.Remote<PdfWorkerApi> {
  if (!remote) {
    worker = new Worker(new URL("../../workers/pdf.worker.ts", import.meta.url), {
      type: "module",
      name: "pdf-engine",
    });
    worker.addEventListener("error", () => {
      worker?.terminate();
      worker = null;
      remote = null;
    });
    remote = Comlink.wrap<PdfWorkerApi>(worker);
  }
  return remote;
}

export async function runPdfJob(
  job: PdfJob,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const client = getRemote();
  const callback = onProgress ? Comlink.proxy(onProgress) : undefined;
  return client.process(job, callback);
}

export function cancelPdfJob(jobId: string): void {
  void getRemote().cancel(jobId);
}

export function resetPdfWorker(): void {
  worker?.terminate();
  worker = null;
  remote = null;
}
