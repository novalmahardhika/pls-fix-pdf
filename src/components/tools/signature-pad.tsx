"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { EraserIcon, ImageUpIcon, PenLineIcon, TypeIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CapturedSignature } from "@/lib/signature-image";
import { cn } from "@/lib/utils";
import { UploadPad } from "./signature-upload";

const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 220;
const INK = "#111827";

export type { CapturedSignature } from "@/lib/signature-image";

function setupCanvas(canvas: HTMLCanvasElement) {
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = 3.4;
  context.strokeStyle = INK;
  context.fillStyle = INK;
  return context;
}

function DrawPad({ onSave }: { onSave: (signature: CapturedSignature) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setupCanvas(canvas);
  }, []);

  const pointFor = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * CANVAS_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * CANVAS_HEIGHT,
    };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const point = pointFor(event);
    drawing.current = true;
    last.current = point;
    context.beginPath();
    context.arc(point.x, point.y, 1.4, 0, Math.PI * 2);
    context.fill();
    setHasInk(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const context = canvasRef.current?.getContext("2d");
    const previous = last.current;
    if (!context || !previous) return;
    const point = pointFor(event);
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    last.current = point;
  };

  const endStroke = () => {
    drawing.current = false;
    last.current = null;
  };

  const clear = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    setHasInk(false);
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-xl border bg-white">
        <canvas
          ref={canvasRef}
          aria-label="Signature drawing area"
          className="block aspect-[640/220] w-full cursor-crosshair touch-none select-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onPointerLeave={endStroke}
        />
        {!hasInk ? (
          <p className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-muted-foreground">
            Sign here with your mouse, finger, or stylus
          </p>
        ) : null}
      </div>
      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={clear} disabled={!hasInk}>
          <EraserIcon aria-hidden="true" />
          Clear
        </Button>
        <Button
          size="sm"
          disabled={!hasInk}
          onClick={() => {
            const canvas = canvasRef.current;
            if (canvas) {
              onSave({
                dataUrl: canvas.toDataURL("image/png"),
                width: canvas.width,
                height: canvas.height,
              });
            }
          }}
        >
          <PenLineIcon aria-hidden="true" />
          Use signature
        </Button>
      </div>
    </div>
  );
}

function TypedPad({ onSave }: { onSave: (signature: CapturedSignature) => void }) {
  const [name, setName] = useState("");

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const canvas = document.createElement("canvas");
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) {
      toast.error("Could not create the typed signature.");
      return;
    }
    context.fillStyle = INK;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font =
      'italic 78px "Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive';
    context.fillText(trimmed, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 4, CANVAS_WIDTH - 64);
    onSave({
      dataUrl: canvas.toDataURL("image/png"),
      width: canvas.width,
      height: canvas.height,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid min-h-[132px] place-items-center overflow-hidden rounded-xl border bg-white px-4">
        <span
          className={cn(
            "max-w-full truncate text-4xl text-zinc-900 sm:text-5xl",
            "italic",
          )}
          style={{
            fontFamily:
              '"Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive',
          }}
        >
          {name.trim() || "Your name"}
        </span>
      </div>
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Type your name"
        maxLength={40}
        aria-label="Name for typed signature"
        className="h-9"
      />
      <div className="flex justify-end">
        <Button size="sm" disabled={!name.trim()} onClick={save}>
          <TypeIcon aria-hidden="true" />
          Use typed signature
        </Button>
      </div>
    </div>
  );
}

export function SignatureCapture({
  onSave,
}: {
  onSave: (signature: CapturedSignature) => void;
}) {
  const [tab, setTab] = useState("draw");

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
      <TabsList className="w-full">
        <TabsTrigger value="draw">
          <PenLineIcon aria-hidden="true" />
          Draw
        </TabsTrigger>
        <TabsTrigger value="type">
          <TypeIcon aria-hidden="true" />
          Type
        </TabsTrigger>
        <TabsTrigger value="upload">
          <ImageUpIcon aria-hidden="true" />
          Upload
        </TabsTrigger>
      </TabsList>
      <TabsContent value="draw" className="pt-3">
        <DrawPad onSave={onSave} />
      </TabsContent>
      <TabsContent value="type" className="pt-3">
        <TypedPad onSave={onSave} />
      </TabsContent>
      <TabsContent value="upload" className="pt-3">
        <UploadPad onSave={onSave} />
      </TabsContent>
    </Tabs>
  );
}
