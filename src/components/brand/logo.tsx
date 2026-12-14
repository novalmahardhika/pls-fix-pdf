import { cn } from "cn";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 400"
      aria-hidden="true"
      focusable="false"
      className={cn("size-9 shrink-0", className)}
    >
      <rect width="400" height="400" rx="92" fill="var(--brand-blue)" />
      <g
        stroke="var(--brand-ink)"
        strokeWidth="9"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path
          d="M108 74 Q170 56 248 72 L312 136 Q290 190 314 232 Q330 290 298 330 Q250 312 208 336 Q160 358 100 326 Q116 262 92 216 Q74 150 108 74Z"
          fill="var(--brand-paper)"
        />
        <path
          d="M248 72 Q238 118 252 136 Q276 148 312 136Z"
          fill="var(--brand-tomato)"
        />
        <circle cx="160" cy="176" r="42" fill="var(--brand-paper)" />
        <circle cx="245" cy="194" r="24" fill="var(--brand-paper)" />
        <path
          d="M162 176 q10 -2 8 9 q-4 13 -19 7 q-15 -10 -5 -25 q14 -17 33 -5"
          fill="none"
          strokeWidth="7"
        />
        <path d="M140 260 q18 -22 36 0 t36 0 t36 0" fill="none" />
        <path
          d="M213 264 q-3 42 22 40 q22 -4 12 -44"
          fill="var(--brand-tomato)"
        />
        <g transform="rotate(-28 122 104)">
          <rect
            x="60"
            y="82"
            width="126"
            height="44"
            rx="22"
            fill="var(--brand-sun)"
          />
          <path d="M104 82v44M142 82v44" fill="none" strokeWidth="5" />
        </g>
        <path
          d="M330 70 l30 -14 l-6 36z"
          fill="var(--brand-sun)"
          strokeWidth="7"
        />
        <circle
          cx="52"
          cy="270"
          r="15"
          fill="var(--brand-tomato)"
          strokeWidth="7"
        />
      </g>
      <path
        d="M326 332 q18 -18 24 2 t26 0"
        fill="none"
        stroke="var(--brand-paper)"
        strokeWidth="9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      {compact ? null : (
        <span className="flex flex-col leading-none">
          <span className="flex items-center gap-1.5">
            <span className="text-[17px] font-bold tracking-tight">pls fix</span>
            <span className="rounded-[5px] bg-brand-tomato px-1.5 py-0.5 text-[15px] leading-none font-bold tracking-tight text-brand-tomato-foreground">
              pdf
            </span>
          </span>
          <span className="mt-1.5 text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
            local-only toolkit
          </span>
        </span>
      )}
    </span>
  );
}
