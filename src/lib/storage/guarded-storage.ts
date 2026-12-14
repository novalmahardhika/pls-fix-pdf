import type { StateStorage } from "zustand/middleware";

import { STORAGE_LIMIT_BYTES } from "../config";

export const STORAGE_ERROR_EVENT = "pfd:storage-error";

interface StorageErrorDetail {
  message: string;
}

const memory = new Map<string, string>();
let useMemoryFallback = false;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function notify(message: string): void {
  if (!isBrowser()) return;
  window.dispatchEvent(
    new CustomEvent<StorageErrorDetail>(STORAGE_ERROR_EVENT, {
      detail: { message },
    }),
  );
}

export function isQuotaError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" ||
      error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

function payloadSize(value: string): number {
  return new TextEncoder().encode(value).length;
}

const guardedStorage: StateStorage = {
  getItem(name) {
    if (!isBrowser() || useMemoryFallback) return memory.get(name) ?? null;
    try {
      return window.localStorage.getItem(name);
    } catch {
      return memory.get(name) ?? null;
    }
  },
  setItem(name, value) {
    if (!isBrowser()) return;

    if (payloadSize(value) > STORAGE_LIMIT_BYTES) {
      notify(
        "Local settings are too large to save. Remove a few presets or clear history.",
      );
      return;
    }

    if (useMemoryFallback) {
      memory.set(name, value);
      return;
    }

    try {
      window.localStorage.setItem(name, value);
    } catch (error) {
      if (isQuotaError(error)) {
        useMemoryFallback = true;
        memory.set(name, value);
        notify(
          "Browser storage is full. Settings now live in this tab only.",
        );
      } else {
        notify("Could not save local settings.");
      }
    }
  },
  removeItem(name) {
    if (!isBrowser()) return;
    memory.delete(name);
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore removal failures.
    }
  },
};

export function getGuardedStorage(): StateStorage {
  return guardedStorage;
}

export interface StorageUsage {
  bytes: number;
  limit: number;
  percent: number;
}

export function readStorageUsage(): StorageUsage {
  if (!isBrowser()) {
    return { bytes: 0, limit: STORAGE_LIMIT_BYTES, percent: 0 };
  }

  let bytes = 0;
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith("pfd:")) continue;
      const value = window.localStorage.getItem(key) ?? "";
      bytes += payloadSize(key) + payloadSize(value);
    }
  } catch {
    bytes = 0;
  }

  return {
    bytes,
    limit: STORAGE_LIMIT_BYTES,
    percent: Math.min(100, Math.round((bytes / STORAGE_LIMIT_BYTES) * 100)),
  };
}

export function clearLocalData(): void {
  if (!isBrowser()) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("pfd:")) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Ignore cleanup failures.
  }
  memory.clear();
  useMemoryFallback = false;
}
