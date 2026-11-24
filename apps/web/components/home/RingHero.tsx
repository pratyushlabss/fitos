"use client";

import type { ReactNode } from "react";

// Calorie ring (left) and streak gem (right) in plain SVG. Replaced the WebGL scene: no three.js on the home screen,
// so first paint and scrolling stay smooth on phones. The ring fill animates with a CSS transition on
// stroke-dashoffset (GPU-friendly, skipped under reduced motion via globals.css).
export function RingHero({ ratio, streak, center, orbLabel }: { ratio: number; streak: number; center: ReactNode; orbLabel: ReactNode }) {
  const r = 118;
  const cx = 165;
  const cy = 160;
  const circumference = 2 * Math.PI * r;
  const filled = Math.min(Math.max(ratio, 0), 1);
  const orbR = 22 + (Math.min(streak, 60) / 60) * 14;
  const sides = streak >= 30 ? 12 : streak >= 7 ? 8 : streak >= 3 ? 6 : 5;
  const pts = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
    return [370 + Math.cos(a) * orbR, 110 + Math.sin(a) * orbR];
  });
  return (
    <div className="relative aspect-[11/8] w-full select-none">
      <svg viewBox="0 0 440 320" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgb(var(--s3))" strokeWidth="22" />
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke="rgb(var(--max))"
          strokeWidth="26"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - filled)}
          transform={`rotate(-90 ${cx} ${cy})`}
          className="ring-fill"
          style={{ opacity: filled > 0 ? 1 : 0 }}
        />
        <g className="gem-float" style={{ transformOrigin: "370px 110px" }}>
          <polygon points={pts.map((p) => p.join(",")).join(" ")} fill={streak > 0 ? "rgb(var(--max))" : "rgb(var(--s3))"} />
          {pts.map((p, i) => (
            <line key={i} x1="370" y1="110" x2={p[0]} y2={p[1]} stroke="rgb(var(--bg))" strokeOpacity="0.35" strokeWidth="1" />
          ))}
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-[75%] items-center justify-center">{center}</div>
      <div className="pointer-events-none absolute bottom-[14%] right-0 flex w-[34%] justify-center">{orbLabel}</div>
    </div>
  );
}
