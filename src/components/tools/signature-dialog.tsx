"use client";

import { useState, type ReactElement } from "react";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SignatureCapture } from "./signature-pad";
import { createId } from "@/lib/id";
import type { SignatureAsset } from "@/lib/pdf/types";
import { useSignaturesStore } from "@/lib/stores/signatures-store";

export function SignatureDialog({
  trigger,
  defaultOpen = false,
  onCreated,
}: {
  trigger?: ReactElement;
  defaultOpen?: boolean;
  onCreated?: (signature: SignatureAsset) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const addSignature = useSignaturesStore((state) => state.addSignature);
  const count = useSignaturesStore((state) => state.signatures.length);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button variant="outline" size="sm">
              <PlusIcon aria-hidden="true" />
              New signature
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create a signature</DialogTitle>
          <DialogDescription>
            Draw with a pointer, type your name, or upload a signature image.
            Signatures live in memory for this session only and are cleared when
            you reload.
          </DialogDescription>
        </DialogHeader>
        <SignatureCapture
          onSave={(captured) => {
            const signature: SignatureAsset = {
              id: createId(),
              name: captured.name ?? `Signature ${count + 1}`,
              dataUrl: captured.dataUrl,
              width: captured.width,
              height: captured.height,
              createdAt: Date.now(),
            };
            addSignature(signature);
            onCreated?.(signature);
            toast.success("Signature added", {
              description: "Session-only — reload to remove it.",
            });
            setOpen(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
