"use client";

import { useRef, type ComponentProps, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

interface FilePickButtonProps extends ComponentProps<typeof Button> {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  /** Accessible name for the hidden file input. */
  inputLabel?: string;
  children: ReactNode;
}

export function FilePickButton({
  accept,
  multiple = false,
  onFiles,
  inputLabel,
  children,
  ...props
}: FilePickButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <Button onClick={() => inputRef.current?.click()} {...props}>
        {children}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        aria-label={inputLabel}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}
