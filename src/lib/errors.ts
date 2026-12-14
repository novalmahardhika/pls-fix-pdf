export type AppErrorCode =
  | "invalid-type"
  | "too-large"
  | "empty"
  | "encrypted"
  | "corrupt"
  | "no-pages"
  | "quota"
  | "worker"
  | "unsupported-font"
  | "form-field"
  | "cancelled"
  | "unknown";

export class AppError extends Error {
  readonly code: AppErrorCode;

  constructor(code: AppErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AppError";
    this.code = code;
  }
}

export function isCancelled(error: unknown): boolean {
  return (
    error instanceof AppError && error.code === "cancelled"
  ) || (error instanceof Error && /cancel/i.test(error.message));
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (error instanceof DOMException) {
    if (error.name === "QuotaExceededError") {
      return new AppError(
        "quota",
        "Browser storage is full. Clear local history or presets and try again.",
      );
    }
    if (error.name === "PasswordException") {
      return new AppError(
        "encrypted",
        "Password-protected PDFs are not supported yet.",
      );
    }
  }

  const message =
    error instanceof Error ? error.message : "Something went wrong.";

  if (/encrypt|password/i.test(message)) {
    return new AppError(
      "encrypted",
      "Password-protected PDFs are not supported yet.",
      { cause: error },
    );
  }
  if (/invalid pdf|no pdf header|cannot parse/i.test(message)) {
    return new AppError(
      "corrupt",
      "That PDF appears to be damaged or is not a valid PDF.",
      { cause: error },
    );
  }
  if (/cancelled/i.test(message)) {
    return new AppError("cancelled", "Processing was cancelled.", {
      cause: error,
    });
  }
  if (/worker/i.test(message)) {
    return new AppError(
      "worker",
      "The PDF engine stopped unexpectedly. Try again.",
      { cause: error },
    );
  }

  return new AppError("unknown", message, { cause: error });
}
