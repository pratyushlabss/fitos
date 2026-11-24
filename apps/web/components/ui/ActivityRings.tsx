"use client";

import { useEffect, useId, useState } from "react";

export type Ring = { label: string; value: number; color: "ring-1" | "ring-2" | "ring-3" | "ring-4" };

// Apple Fitness-style concentric rings. Each ring: a dim track in its own colour, a gradient arc with round caps that
// draws in on mount, and past 100% a second lap whose end cap carries a soft shadow so the overlap reads.
// Colours are the --ring-* tokens in globals.css.
export function ActivityRings({ rings, size = 120, stroke = 13, gap = 3 }: { rings: Ring[]; size?: number; stroke?: number; gap?: number }) {
  const id = useId().replace(/:/g, "");
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const c = size / 2;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="shrink-0" role="img" aria-label={rings.map((r) => `${r.label} ${Math.round(r.value * 100)}%`).join(", ")}>
      <defs>
        {rings.map((r) => (
          <linearGradient key={r.color} id={`${id}-${r.color}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={`rgb(var(--${r.color}-a))`} />
            <stop offset="100%" stopColor={`rgb(var(--${r.color}-b))`} />
          </linearGradient>
        ))}
        <filter id={`${id}-cap`} x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx="0" dy="0" stdDeviation="1.6" floodColor="#000" floodOpacity="0.45" />
        </filter>
      </defs>
      <g transform={`rotate(-90 ${c} ${c})`}>
        {rings.map((ring, i) => {
          const r = c - stroke / 2 - i * (stroke + gap);
          const circ = 2 * Math.PI * r;
          const value = Math.max(0, ring.value);
          const first = Math.min(value, 1);
          const lap = Math.min(Math.max(value - 1, 0), 1);
          const arc = (fraction: number) => (drawn ? circ * (1 - fraction) : circ);
          return (
            <g key={ring.color}>
              <circle cx={c} cy={c} r={r} fill="none" stroke={`rgb(var(--${ring.color}-a) / 0.22)`} strokeWidth={stroke} />
              {first > 0 ? (
                <circle cx={c} cy={c} r={r} fill="none" stroke={`url(#${id}-${ring.color})`} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={arc(first)} className="ring-fill" />
              ) : null}
              {lap > 0 ? (
                <circle cx={c} cy={c} r={r} fill="none" stroke={`rgb(var(--${ring.color}-b))`} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={arc(lap)} className="ring-fill" filter={`url(#${id}-cap)`} style={{ transitionDelay: "0.6s" }} />
              ) : null}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
