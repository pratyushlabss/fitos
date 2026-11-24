"use client";

import type { RecoveryCheckIn } from "@fitos/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity as ActivityIcon, HeartPulse, Moon, Sparkles } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import { useProfile } from "@/components/auth/AuthProvider";
import { HealthImport } from "@/components/recovery/HealthImport";
import { ScreenHeader } from "@/components/shell/ScreenHeader";
import { ActivityRings } from "@/components/ui/ActivityRings";
import { Button } from "@/components/ui/Button";
import { PullToRefresh } from "@/components/ui/PullToRefresh";
import { SectionCard } from "@/components/ui/SectionCard";
import { StatCard } from "@/components/ui/StatCard";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { localDayKey } from "@/lib/data/base";
import { getCheckIn, listRecoveryDays, loadDayFeatures, saveCheckIn, saveRecoveryDay } from "@/lib/data/recovery";
import { daysAgoKey } from "@/lib/logic/format";
import { hrZones } from "@/lib/logic/hrZones";
import { type ComponentKey, componentName, explain, scoreDay } from "@/lib/logic/recovery";

type Form = { sleep_hours: number; sleep_quality: number; stress: number; soreness: number; resting_hr: string };

const DEFAULT_FORM: Form = { sleep_hours: 7.5, sleep_quality: 70, stress: 30, soreness: 25, resting_hr: "" };

export default function RecoveryPage() {
  const profile = useProfile();
  const toast = useToast();
  const queryClient = useQueryClient();
  const today = localDayKey();

  const checkIn = useQuery({ queryKey: ["checkin", today], queryFn: () => getCheckIn(today) });
  const trend = useQuery({ queryKey: ["recovery", "days", 7], queryFn: () => listRecoveryDays(daysAgoKey(6)) });
  const [form, setForm] = useState<Form>(DEFAULT_FORM);

  useEffect(() => {
    const saved = checkIn.data;
    if (!saved) return;
    setForm({
      sleep_hours: saved.sleep_hours ?? DEFAULT_FORM.sleep_hours,
      sleep_quality: saved.sleep_quality ?? DEFAULT_FORM.sleep_quality,
      stress: saved.stress ?? DEFAULT_FORM.stress,
      soreness: saved.soreness ?? DEFAULT_FORM.soreness,
      resting_hr: saved.resting_hr === null ? "" : String(saved.resting_hr),
    });
  }, [checkIn.data]);

  const draftCheckIn: RecoveryCheckIn = {
    day: today,
    sleep_hours: form.sleep_hours,
    sleep_quality: form.sleep_quality,
    stress: form.stress,
    soreness: form.soreness,
    resting_hr: form.resting_hr ? Number(form.resting_hr) : null,
    notes: null,
  };

  const base = useQuery({ queryKey: ["recovery-features", today], queryFn: () => loadDayFeatures(today, profile, null) });
  const features = useMemo(
    () =>
      base.data
        ? {
            ...base.data,
            sleep_hours: draftCheckIn.sleep_hours,
            sleep_score: draftCheckIn.sleep_quality,
            stress_score: draftCheckIn.stress,
            soreness_score: draftCheckIn.soreness,
            resting_hr: draftCheckIn.resting_hr,
          }
        : undefined,
    [base.data, draftCheckIn.sleep_hours, draftCheckIn.sleep_quality, draftCheckIn.stress, draftCheckIn.soreness, draftCheckIn.resting_hr],
  );
  const result = useMemo(() => (features ? scoreDay(features) : null), [features]);
  const advice = result ? explain(result, form.soreness) : null;
  const score = result?.recovery_score ?? null;

  const save = useMutation({
    mutationFn: async () => {
      await saveCheckIn(draftCheckIn);
      const fresh = scoreDay(await loadDayFeatures(today, profile, draftCheckIn));
      void queryClient.invalidateQueries({ queryKey: ["recovery-features", today] });
      await saveRecoveryDay(today, fresh);
    },
    onSuccess: () => {
      toast("Check-in saved", "success");
      void queryClient.invalidateQueries({ queryKey: ["checkin", today] });
      void queryClient.invalidateQueries({ queryKey: ["recovery"] });
    },
    onError: (error) => toast(error.message, "error"),
  });

  const days = Array.from({ length: 7 }, (_, index) => daysAgoKey(6 - index));
  const bars = days.map((day) => {
    if (day === today && score !== null) return score;
    return trend.data?.find((item) => item.day === day)?.recovery_score ?? null;
  });

  return (
    <PullToRefresh onRefresh={() => Promise.all([checkIn.refetch(), trend.refetch(), base.refetch()])}>
      <ScreenHeader eyebrow="Recovery" title="Know your training window" subtitle="Your check-in plus today's training and meals." />

      <div className="space-y-5">
        {/* Honest data source note: the web can't read a watch. */}
        <p className="rounded-2xl border border-dashed border-line px-4 py-3 text-xs leading-5 text-muted">
          Values here are what you enter (manual). Live heart rate, HRV and sleep stages from a watch need Apple Health in a native app, which isn&apos;t available on the web version of FitOS.
        </p>
        <section className="rounded-card border border-line bg-surface-1 p-5" aria-label="Readiness estimate">
          {(() => {
            const value = result?.readiness_score ?? null;
            const status = value === null ? null : value >= 70 ? { label: "Ready", color: "ring-2" as const, advice: "Good window for strength work." } : value >= 40 ? { label: "Moderate", color: "ring-4" as const, advice: "Train, but keep the hardest sets in reserve." } : { label: "Recover", color: "ring-1" as const, advice: "Reduce intensity and prioritise sleep and food." };
            return (
              <div className="flex items-center gap-5">
                <div className="relative">
                  <ActivityRings size={112} stroke={12} rings={[{ label: "Readiness", value: (value ?? 0) / 100, color: status?.color ?? "ring-3" }]} />
                  <span className="num absolute inset-0 flex items-center justify-center text-[30px] font-semibold text-max">{value ?? "–"}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="eyebrow">Readiness estimate</p>
                  {result ? (
                    <p className="mt-1 text-xl font-semibold" style={status ? { color: `rgb(var(--${status.color}-a))` } : undefined}>
                      {status?.label ?? "No check-in yet"}
                    </p>
                  ) : (
                    <Skeleton className="mt-2 h-6 w-24" />
                  )}
                  <p className="mt-1 text-sm leading-5 text-muted">{status?.advice ?? "Add today's check-in to get a score."}</p>
                </div>
              </div>
            );
          })()}
        </section>

        {checkIn.isError ? <ErrorState message={checkIn.error.message} onRetry={() => void checkIn.refetch()} /> : null}

        <div className="grid grid-cols-2 gap-3">
          <StatCard label="Check-in" value={checkIn.data ? "Saved" : "–"} hint={checkIn.data ? "today" : "not saved yet"} accent />
          <StatCard label="Confidence" value={result ? `${Math.round(result.confidence * 100)}%` : "–"} hint={result ? `${result.data_completeness}% data` : ""} />
          <StatCard label="Stress" value={`${form.stress}`} hint="lower is better" />
          <StatCard label="Soreness" value={`${form.soreness}`} hint="lower is better" />
        </div>

        <SectionCard title="Seven-day recovery">
          <div className="flex h-36 items-end gap-2 border-b border-white/10 pb-2">
            {bars.map((value, index) => (
              <div key={days[index]} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                <span className="text-[10px] text-slate-500">{value ?? "–"}</span>
                <div
                  className={`w-full rounded-t-lg transition-all ${index === bars.length - 1 ? "bg-emerald-400" : value === null ? "bg-slate-800" : "bg-slate-700"}`}
                  style={{ height: `${Math.max(value ?? 4, 4)}%` }}
                />
                <span className="text-[10px] text-slate-500">
                  {index === bars.length - 1 ? "Today" : new Date(`${days[index]}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" })}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">Saved check-ins are shown. Scores are estimates, not medical measurements.</p>
        </SectionCard>

        <SectionCard title="Daily check-in">
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <NumberInput label="Sleep hours" value={form.sleep_hours} step="0.25" min="0" max="16" onChange={(value) => setForm({ ...form, sleep_hours: value })} />
              <label className="block text-sm text-slate-300">
                <span className="mb-2 block">Resting HR (bpm)</span>
                <input
                  inputMode="numeric"
                  value={form.resting_hr}
                  placeholder="Optional"
                  onChange={(event) => setForm({ ...form, resting_hr: event.target.value.replace(/\D/g, "").slice(0, 3) })}
                  className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-base text-white outline-none focus:border-emerald-300/40"
                />
              </label>
            </div>
            <MetricSlider label="Sleep quality" value={form.sleep_quality} onChange={(value) => setForm({ ...form, sleep_quality: value })} icon={<Moon size={16} />} />
            <MetricSlider label="Stress" value={form.stress} onChange={(value) => setForm({ ...form, stress: value })} icon={<Sparkles size={16} />} />
            <MetricSlider label="Muscle soreness" value={form.soreness} onChange={(value) => setForm({ ...form, soreness: value })} icon={<ActivityIcon size={16} />} />
            <Button className="w-full" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "Saving…" : checkIn.data ? "Update check-in" : "Save check-in"}
            </Button>
          </div>
        </SectionCard>

        <SectionCard title="What the engine used">
          {result ? (
            <div className="space-y-3">
              {(Object.keys(result.inputs) as ComponentKey[]).map((key) => (
                <ComponentRow key={key} label={componentName(key)} value={result.inputs[key]} detail={detailFor(key, features)} />
              ))}
            </div>
          ) : (
            <Skeleton className="h-40 w-full" />
          )}
        </SectionCard>

        <SectionCard title="Recovery coach">
          {advice ? (
            <div className="rounded-2xl border border-amber-300/15 bg-amber-300/5 p-4">
              <p className="font-semibold text-white">{advice.headline}</p>
              <p className="mt-2 text-sm leading-6 text-slate-200">{advice.recommendation}</p>
              <p className="mt-2 text-xs leading-5 text-slate-400">{advice.body}</p>
              <p className="mt-3 text-xs text-amber-200">Focus: {advice.focus.join(" · ")}</p>
            </div>
          ) : (
            <Skeleton className="h-28 w-full" />
          )}
          <p className="mt-3 text-xs text-slate-500">Estimate only, not a medical measurement.</p>
        </SectionCard>
        <HealthImport />
        <HeartRateZones maxHr={profile.max_hr ?? null} measured={profile.max_hr_measured ?? false} birthYear={profile.birth_year ?? null} />
      </div>
    </PullToRefresh>
  );
}

function detailFor(key: ComponentKey, f: Awaited<ReturnType<typeof loadDayFeatures>> | undefined): string {
  if (!f) return "";
  switch (key) {
    case "sleep":
      return f.sleep_hours !== null ? `${f.sleep_hours} hours, quality ${f.sleep_score ?? "–"}` : "not logged";
    case "training_load":
      return f.training_load !== null ? `load ${Math.round(f.training_load)} from today's workouts` : "no workout today";
    case "activity_load":
      return f.activity_load !== null ? `${Math.round(f.activity_load)} active minutes` : "no activity today";
    case "nutrition":
      return f.calories !== null ? `${f.calories} kcal, ${f.protein_g} g protein` : "no meals logged";
    case "cardio":
      return f.resting_hr !== null ? `resting HR ${f.resting_hr}` : "add resting HR to include";
    case "stress":
      return f.stress_score !== null ? `stress ${f.stress_score}` : "not logged";
    case "soreness":
      return f.soreness_score !== null ? `soreness ${f.soreness_score}` : "not logged";
  }
}

function NumberInput({
  label,
  value,
  step,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  step: string;
  min: string;
  max: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block text-sm text-slate-300">
      <span className="mb-2 block">{label}</span>
      <input type="number" inputMode="decimal" value={value} step={step} min={min} max={max} onChange={(event) => onChange(Number(event.target.value))} className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-base text-white outline-none focus:border-emerald-300/40" />
    </label>
  );
}

function ComponentRow({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-sm">
        <span className="capitalize text-slate-300">{label}</span>
        <span className="text-white">{value === null ? "missing" : Math.round(value)}</span>
      </div>
      <div className="h-2 rounded-full bg-slate-950/70">
        <div className={`h-full rounded-full ${value === null ? "" : "bg-emerald-400/80"}`} style={{ width: `${value ?? 0}%` }} />
      </div>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function MetricSlider({ label, value, onChange, icon }: { label: string; value: number; onChange: (value: number) => void; icon: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 flex items-center justify-between text-sm text-slate-300">
        <span className="flex items-center gap-2">
          {icon}
          {label}
        </span>
        <strong className="text-white">{value}</strong>
      </span>
      <input className="h-2 w-full cursor-pointer accent-emerald-400" type="range" min="0" max="100" value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function HeartRateZones({ maxHr, measured, birthYear }: { maxHr: number | null; measured: boolean; birthYear: number | null }) {
  const zones = hrZones(maxHr, measured, birthYear);
  return (
    <SectionCard title="Heart-rate zones">
      {zones ? (
        <div className="space-y-2">
          <p className="text-xs text-muted">
            Max <span className="num text-fg">{zones.max}</span> bpm ·{" "}
            {zones.basis === "measured" ? "measured in a test" : "estimated from your age (can be off by 10+ bpm). Add a measured max in Edit profile."}
          </p>
          <ul className="space-y-1.5">
            {zones.zones.map((z) => (
              <li key={z.zone} className="flex items-center gap-3 text-sm">
                <span className="num flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-max text-xs font-semibold text-bg" style={{ opacity: 0.35 + z.zone * 0.13 }}>
                  {z.zone}
                </span>
                <span className="min-w-0 flex-1 text-fg">{z.name}</span>
                <span className="num text-xs text-muted">
                  {z.low}–{z.high} bpm
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted">Add your birth year or a measured max heart rate in Edit profile to see your zones.</p>
      )}
    </SectionCard>
  );
}
