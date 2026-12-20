"use client";

import { useEffect, useRef, useState } from "react";
import { CameraIcon, CameraOffIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";

import { FilePickButton } from "@/components/app/file-pick-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { useScanFiles } from "@/hooks/use-scan-files";
import { toAppError } from "@/lib/errors";
import { pluralize } from "@/lib/format";
import { useScanStore } from "@/lib/stores/scan-store";

function cameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Camera permission was denied. Allow camera access in your browser, or add photos instead.";
    }
    if (
      error.name === "NotFoundError" ||
      error.name === "DevicesNotFoundError"
    ) {
      return "No camera was found on this device. Add photos instead.";
    }
    if (error.name === "NotReadableError" || error.name === "TrackStartError") {
      return "The camera is busy in another app. Close it and try again, or add photos instead.";
    }
  }
  return "Could not start the camera. Add photos instead.";
}

export function ScanCameraDialog() {
  const open = useScanStore((state) => state.cameraOpen);
  const setOpen = useScanStore((state) => state.setCameraOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Scan with camera</DialogTitle>
          <DialogDescription>
            Frame the document, then capture. Photos stay in this tab and are
            never uploaded.
          </DialogDescription>
        </DialogHeader>
        {open ? <CameraSession /> : null}
      </DialogContent>
    </Dialog>
  );
}

function CameraSession() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<"starting" | "ready" | "error">(
    "starting",
  );
  const [error, setError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const { addFiles } = useScanFiles();
  const pageCount = useScanStore((state) => state.pages.length);
  const setOpen = useScanStore((state) => state.setCameraOpen);
  const supported =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    if (!supported) return;
    let active = true;
    let stream: MediaStream | null = null;
    const video = videoRef.current;

    void navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      })
      .then((opened) => {
        if (!active) {
          for (const track of opened.getTracks()) track.stop();
          return;
        }
        stream = opened;
        if (video) {
          video.srcObject = opened;
          void video.play().catch(() => undefined);
        }
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(cameraErrorMessage(reason));
        setStatus("error");
      });

    return () => {
      active = false;
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (video) video.srcObject = null;
    };
  }, [supported]);

  const capture = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || capturing) return;
    setCapturing(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Canvas is not available in this browser.");
      }
      context.drawImage(video, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92),
      );
      if (!blob) throw new Error("Could not encode the photo.");
      await addFiles([
        new File([blob], `scan-${Date.now()}.jpg`, { type: "image/jpeg" }),
      ]);
    } catch (captureError) {
      toast.error(toAppError(captureError).message);
    } finally {
      setCapturing(false);
    }
  };

  if (!supported || status === "error") {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-6 text-center"
      >
        <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
          <CameraOffIcon className="size-5" aria-hidden="true" />
        </span>
        <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
          {supported
            ? (error ?? cameraErrorMessage(null))
            : "This browser can't open a camera here. Use a secure connection (HTTPS or localhost), or add photos instead."}
        </p>
        <div className="flex items-center gap-2">
          <FilePickButton
            variant="outline"
            size="sm"
            accept="image/jpeg,image/png,image/webp"
            multiple
            inputLabel="Add scan photos"
            onFiles={(files) => void addFiles(files)}
          >
            <PlusIcon aria-hidden="true" />
            Add photos
          </FilePickButton>
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-xl border bg-black">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="Camera preview"
          onCanPlay={() => setStatus("ready")}
          className="aspect-video w-full object-contain"
        />
        {status === "starting" ? (
          <div className="absolute inset-0 grid place-items-center gap-2 text-xs text-white/80">
            <span className="flex items-center gap-2">
              <Spinner />
              Starting the camera
            </span>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">
          {pluralize(pageCount, "page")} in this scan.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
            Done
          </Button>
          <Button
            size="sm"
            onClick={() => void capture()}
            disabled={status !== "ready" || capturing}
          >
            <CameraIcon aria-hidden="true" />
            Capture photo
          </Button>
        </div>
      </div>
    </div>
  );
}
