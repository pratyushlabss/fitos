"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Droplet, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useToast } from "@/components/ui/Toast";
import { addWater, deleteWater, movementForDay, recentScores, saveDailyScore, waterForDay } from "@/lib/data/daily";
import { dailyScore, rings, type ScoreInputs } from "@/lib/logic/score";

type Props = {
  day: string;
  kcal: number;
  kcalTarget: number;
  protein: number;
  proteinTarget: number;
  mealsLogged: boolean;
  recoveryScore: number | null;
  goals: { exerciseMin: number; activeDays: number; waterMl: number };
  ready: boolean;
};

// Daily FitOS score with its three rings, the factors behind it, and water quick-add. All from logged data.
export function DailyScoreCard({ day, kcal, kcalTarget, protein, proteinTarget, mealsLogged, recoveryScore, goals, ready }: Props) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const water = useQuery({ queryKey: ["water", day], queryFn: () => waterForDay(day) });
  const movement = useQuery({ queryKey: ["movement", day], queryFn: () => movementForDay(day) });
  const history = useQuery({ queryKey: ["daily-scores"], queryFn: () => recentScores(30) });
  const add = useMutation({
    mutationFn: addWater,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["water", day] }),
    onError: (error) => toast(error.message, "error"),
  });
  const undo = useMutation({
    mutationFn: deleteWater,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["water", day] }),
    onError: (error) => toast(error.message, "error"),
  });

  const waterMl = (water.data ?? []).reduce((t, w) => t + w.amount_ml, 0);
  const inputs: ScoreInputs | null =
    ready && water.data && movement.data
      ? {
          kcal,
          kcalTarget,
          protein,
          proteinTarget,
          mealsLogged,
          exerciseMin: movement.data.exerciseMin,
          exerciseGoalMin: goals.exerciseMin,
          activeDaysThisWeek: movement.data.activeDaysThisWeek,
          activeDaysGoal: goals.activeDays,
          waterMl,
          waterTargetMl: goals.waterMl,
          waterLogged: water.data.length > 0,
          recoveryScore,
        }
      : null;
  const result = useMemo(() => (inputs ? dailyScore(inputs) : null), [inputs && JSON.stringify(inputs)]); // eslint-disable-line react-hooks/exhaustive-deps
  const ring = inputs ? rings(inputs) : { exercise: 0, protein: 0, consistency: 0 };

  // Persist today's score whenever its inputs change, so trends and the weekly average build up.
  useEffect(() => {
    if (!result || result.score === null || !inputs) return;
    const timer = window.setTimeout(() => {
      void saveDailyScore(day, result, inputs as unknown as Record<string, unknown>).then(() => queryClient.invalidateQueries({ queryKey: ["daily-scores"] })).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [result?.score, day]); // eslint-disable-line react-hooks/exhaustive-deps

  const past = (history.data ?? []).filter((h) => h.day < day);
  const yesterday = past.length ? past[past.length - 1] : null;
  const week = past.slice(-7);
  const weekAvg = week.length ? Math.round(week.reduce((t, h) => t + h.score, 0) / week.length) : null;
  const last = water.data?.[water.data.length - 1];

  return (
    <section className="rounded-card border border-line bg-surface-1 p-5" aria-label="FitOS score">
      <div className="flex items-center gap-5">
        <Rings exercise={ring.exercise} protein={ring.protein} consistency={ring.consistency} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">FitOS score</p>
          <p className="num mt-1 text-[44px] font-semibold leading-none text-max">{result?.score ?? "–"}</p>
          <p className="mt-1.5 text-xs text-muted">
            {result && result.score === null ? "Log a meal, water or a check-in to get today's score." : [yesterday ? `Yesterday ${yesterday.score}` : null, weekAvg !== null ? `7-day avg ${weekAvg}` : null].filter(Boolean).join(" · ") || "First score today"}
          </p>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        <RingLegend label="Exercise" value={`${movement.data?.exerciseMin ?? 0}/${goals.exerciseMin} min`} tone="bg-max" />
        <RingLegend label="Protein" value={`${Math.round(protein)}/${proteinTarget} g`} tone="bg-max/60" />
        <RingLegend label="Active days" value={`${movement.data?.activeDaysThisWeek ?? 0}/${goals.activeDays}`} tone="bg-max/30" />
      </dl>

      <div className="mt-4 flex items-center gap-2 rounded-2xl border border-line px-3 py-2">
        <Droplet size={16} className="shrink-0 text-muted" />
        <span className="num min-w-0 flex-1 text-xs text-fg">
          {waterMl.toLocaleString()} / {goals.waterMl.toLocaleString()} ml
        </span>
        {last ? (
          <button className="press flex h-9 w-9 items-center justify-center rounded-full text-muted" aria-label={`Undo ${last.amount_ml} ml`} disabled={undo.isPending} onClick={() => undo.mutate(last.id)}>
            <Undo2 size={15} />
          </button>
        ) : null}
        {[250, 500].map((ml) => (
          <button key={ml} className="press num h-9 rounded-full bg-max px-3 text-xs font-semibold text-bg disabled:opacity-50" disabled={add.isPending} onClick={() => add.mutate(ml)}>
            +{ml}
          </button>
        ))}
      </div>

      {result ? (
        <div className="mt-3">
          <button className="press flex min-h-[40px] w-full items-center justify-between text-xs font-medium text-fg" aria-expanded={open} onClick={() => setOpen(!open)}>
            Why this score
            <ChevronDown size={15} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </button>
          {open ? (
            <ul className="space-y-2 pb-1">
              {result.factors.map((f) => (
                <li key={f.key} className="flex items-start justify-between gap-3 text-xs">
                  <span className="min-w-0">
                    <span className="block text-fg">
                      {f.label} <span className="text-muted">· weight {f.weight}</span>
                    </span>
                    <span className="block text-muted">{f.detail}</span>
                  </span>
                  <span className="num shrink-0 text-fg">{f.value === null ? "not counted" : f.value}</span>
                </li>
              ))}
              <li className="pt-1 text-[11px] leading-5 text-muted">A personal guide from what you logged, not a medical measure. Factors with no data today are left out instead of counting as zero.</li>
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function RingLegend({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div>
      <dt className="flex items-center justify-center gap-1.5 text-[11px] text-muted">
        <span className={`h-1.5 w-1.5 rounded-full ${tone}`} aria-hidden="true" />
        {label}
      </dt>
      <dd className="num mt-0.5 text-xs text-fg">{value}</dd>
    </div>
  );
}

// Three concentric rings; fill animates with stroke-dashoffset (see .ring-fill). Past 100% the ring stays full.
function Rings({ exercise, protein, consistency }: { exercise: number; protein: number; consistency: number }) {
  const rows = [
    { r: 44, value: exercise, opacity: 1 },
    { r: 33, value: protein, opacity: 0.6 },
    { r: 22, value: consistency, opacity: 0.32 },
  ];
  return (
    <svg viewBox="0 0 104 104" className="h-[104px] w-[104px] shrink-0 -rotate-90" role="img" aria-label={`Exercise ${Math.round(exercise * 100)}%, protein ${Math.round(protein * 100)}%, active days ${Math.round(consistency * 100)}%`}>
      {rows.map(({ r, value, opacity }) => {
        const c = 2 * Math.PI * r;
        const filled = Math.min(Math.max(value, 0), 1);
        return (
          <g key={r}>
            <circle cx="52" cy="52" r={r} fill="none" stroke="rgb(var(--s3))" strokeWidth="8" />
            <circle cx="52" cy="52" r={r} fill="none" stroke={`rgb(var(--max) / ${opacity})`} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - filled)} className="ring-fill" style={{ opacity: filled > 0 ? 1 : 0 }} />
          </g>
        );
      })}
    </svg>
  );
}
