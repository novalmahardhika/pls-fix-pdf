"use client";

import { type ReactNode } from "react";
import { cn } from "cn";

import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { PAGE_ANCHORS, type PageAnchor } from "@/lib/pdf/anchors";

export function PanelSection({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      {title ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {title}
          </h3>
          {description ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function FieldLabel({
  children,
  hint,
  htmlFor,
}: {
  children: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={htmlFor} className="text-xs font-medium">
        {children}
      </Label>
      {hint ? (
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  label: string;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "grid gap-1 rounded-lg bg-muted p-1",
        options.length === 2 ? "grid-cols-2" : "grid-cols-3",
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active
                ? "bg-background text-foreground shadow-sm ring-1 ring-foreground/5"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function RangeField({
  label,
  value,
  onValueChange,
  min,
  max,
  step = 1,
  format,
}: {
  label: string;
  value: number;
  onValueChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <FieldLabel hint={format ? format(value) : value}>{label}</FieldLabel>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        onValueChange={(next) => {
          const numeric = Array.isArray(next) ? next[0] : next;
          if (typeof numeric === "number") onValueChange(numeric);
        }}
      />
    </div>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  children,
  hint,
  id,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  hint?: ReactNode;
  id?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor={id} hint={hint}>
        {label}
      </FieldLabel>
      <NativeSelect
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full"
      >
        {children}
      </NativeSelect>
    </div>
  );
}

export function ToggleField({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-xs font-medium">{label}</span>
        {description ? (
          <span className="text-[11px] leading-relaxed text-muted-foreground">
            {description}
          </span>
        ) : null}
      </div>
      <Switch
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(Boolean(next))}
        aria-label={label}
      />
    </div>
  );
}

const ANCHOR_POSITION: Record<PageAnchor, string> = {
  "top-left": "items-start justify-start",
  "top-center": "items-start justify-center",
  "top-right": "items-start justify-end",
  "middle-left": "items-center justify-start",
  "middle-center": "items-center justify-center",
  "middle-right": "items-center justify-end",
  "bottom-left": "items-end justify-start",
  "bottom-center": "items-end justify-center",
  "bottom-right": "items-end justify-end",
};

export function AnchorPicker({
  value,
  onChange,
  label = "Position",
}: {
  value: PageAnchor;
  onChange: (anchor: PageAnchor) => void;
  label?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel>{label}</FieldLabel>
      <div
        role="radiogroup"
        aria-label={label}
        className="grid w-[104px] grid-cols-3 gap-1 rounded-lg border bg-muted/50 p-1"
      >
        {PAGE_ANCHORS.map((anchor) => {
          const active = anchor === value;
          return (
            <button
              key={anchor}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={anchor.replaceAll("-", " ")}
              onClick={() => onChange(anchor)}
              className={cn(
                "grid aspect-square place-items-center rounded-[5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-background/60 hover:bg-background",
              )}
            >
              <span
                className={cn(
                  "flex size-full p-1.5",
                  ANCHOR_POSITION[anchor],
                )}
              >
                <span
                  className={cn(
                    "size-1 rounded-full",
                    active ? "bg-primary-foreground" : "bg-muted-foreground/60",
                  )}
                />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <FieldLabel>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <span className="font-mono text-[11px] uppercase text-muted-foreground">
          {value}
        </span>
        <label className="relative size-7 cursor-pointer overflow-hidden rounded-md ring-1 ring-foreground/15 transition-shadow focus-within:ring-2 focus-within:ring-ring">
          <span
            aria-hidden="true"
            className="absolute inset-0"
            style={{ backgroundColor: value }}
          />
          <input
            type="color"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label={label}
          />
        </label>
      </div>
    </div>
  );
}

export function InlineNote({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "warning";
}) {
  return (
    <p
      className={cn(
        "rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed",
        tone === "warning"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
          : "bg-muted/40 text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}
