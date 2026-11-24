"use client";

import type { ActivitySport, GeoPoint, Visibility } from "@fitos/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bike, FileUp, Footprints, Mountain, Pause, PenLine, Play, Square, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { RouteMap } from "@/components/activity/RouteMap";
import { useGpsTracker } from "@/components/activity/useGpsTracker";
import { useProfile } from "@/components/auth/AuthProvider";
import { ScreenHeader } from "@/components/shell/ScreenHeader";
import { Button } from "@/components/ui/Button";
import { Field, Segmented, TextInput } from "@/components/ui/Field";
import { PullToRefresh } from "@/components/ui/PullToRefresh";
import { SectionCard } from "@/components/ui/SectionCard";
import { Sheet } from "@/components/ui/Sheet";
import { EmptyState, QueryView } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { listActivities, saveActivity } from "@/lib/data/activities";
import { localDayKey } from "@/lib/data/base";
import { createPost } from "@/lib/data/social";
import { formatClock, formatDuration, shortDate, startOfWeekIso } from "@/lib/logic/format";
import { caloriesEstimate, elevationGain, formatDistance, formatPace, kmSplits, paceSecondsPerKm, parseGpx, simplify, totalDistance } from "@/lib/logic/geo";

const SPORT_LABELS: Record<ActivitySport, string> = { run: "Run", ride: "Ride", walk: "Walk", hike: "Hike", other: "Activity" };

type Draft = {
  sport: ActivitySport;
  source: "native_gps" | "gpx";
  startedAt: string;
  endedAt: string;
  durationS: number;
  distanceM: number;
  points: GeoPoint[];
  title: string;
};

const SPORT_ICONS: Record<ActivitySport, typeof Footprints> = { run: Zap, ride: Bike, walk: Footprints, hike: Mountain, other: Zap };
const START_SPORTS: ActivitySport[] = ["run", "walk", "ride", "hike"];
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];

export default function ActivityPage() {
  const profile = useProfile();
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const tracker = useGpsTracker();
  const [now, setNow] = useState(() => Date.now());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [sport, setSport] = useState<ActivitySport>("run");
  const [manual, setManual] = useState(false);
  const gpxInput = useRef<HTMLInputElement>(null);

  const activities = useQuery({ queryKey: ["activities"], queryFn: () => listActivities({ limit: 30 }) });
  const week = (activities.data ?? []).filter((activity) => activity.started_at >= startOfWeekIso());
  const weekDistance = week.reduce((sum, a) => sum + a.distance_m, 0);
  const weekTime = week.reduce((sum, a) => sum + a.duration_s, 0);
  const weekCalories = week.reduce((sum, a) => sum + caloriesEstimate(a.sport, a.distance_m), 0);
  // Distance per weekday, Monday first.
  const perDay = DAYS.map((_, i) => week.filter((a) => (new Date(a.started_at).getDay() + 6) % 7 === i).reduce((t, a) => t + a.distance_m, 0));
  const maxDay = Math.max(...perDay, 1);
  const todayIndex = (new Date().getDay() + 6) % 7;

  useEffect(() => {
    if (!tracker.state) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [tracker.state]);

  const live = tracker.state;
  const moving = tracker.movingSeconds(now);
  const elevation = live ? elevationGain(live.points) : 0;
  const splits = useMemo(() => (live ? kmSplits(live.points) : []), [live]);

  function finishTracking() {
    if (!live) return;
    tracker.pause();
    const duration = Math.round(tracker.movingSeconds(Date.now()));
    setDraft({
      sport: live.sport,
      source: "native_gps",
      startedAt: live.startedAt,
      endedAt: new Date().toISOString(),
      durationS: duration,
      distanceM: live.distanceM,
      points: live.points,
      title: `${new Date(live.startedAt).getHours() < 12 ? "Morning" : new Date(live.startedAt).getHours() < 17 ? "Afternoon" : "Evening"} ${SPORT_LABELS[live.sport].toLowerCase()}`,
    });
  }

  async function importGpx(file: File) {
    try {
      const { points, name } = parseGpx(await file.text());
      const times = points.map((p) => (p.recorded_at ? Date.parse(p.recorded_at) : NaN)).filter(Number.isFinite);
      const startedAt = times.length ? new Date(Math.min(...times)).toISOString() : new Date().toISOString();
      const endedAt = times.length ? new Date(Math.max(...times)).toISOString() : startedAt;
      setDraft({
        sport: "run",
        source: "gpx",
        startedAt,
        endedAt,
        durationS: Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000),
        distanceM: totalDistance(points),
        points,
        title: name ?? "Imported activity",
      });
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not read that file", "error");
    }
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["activities"] });
    void queryClient.invalidateQueries({ queryKey: ["streak"] });
    void queryClient.invalidateQueries({ queryKey: ["feed"] });
    void queryClient.invalidateQueries({ queryKey: ["movement"] });
  };

  return (
    <PullToRefresh onRefresh={() => activities.refetch()}>
      <ScreenHeader eyebrow="Activity" title={live ? `${SPORT_LABELS[live.sport]} in progress` : "Run log"} subtitle="" />

      <div className="space-y-4">
        {live ? (
          <section className="overflow-hidden rounded-card border border-line bg-surface-1" aria-label="Recording">
            <div className="flex items-center justify-between px-5 pt-4">
              <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold ${live.resumedAt === null ? "bg-surface-3 text-fg" : "bg-max text-bg"}`}>
                <span className={`h-2 w-2 rounded-full ${live.resumedAt === null ? "bg-muted" : "animate-pulse bg-[rgb(var(--ring-1-a))]"}`} />
                {live.resumedAt === null ? "Paused" : "Recording"}
              </span>
              <GpsSignal accuracy={tracker.accuracy} />
            </div>
            <div className="px-5 pb-2 pt-4 text-center">
              <p className="num text-[64px] font-semibold leading-none tracking-tight text-max">{formatClock(moving)}</p>
              <p className="eyebrow mt-2">moving time</p>
            </div>
            <div className="grid grid-cols-3 divide-x divide-line border-y border-line py-3 text-center">
              <LiveStat value={(live.distanceM / 1000).toFixed(2)} unit="km" label="Distance" big />
              <LiveStat
                value={live.sport === "ride" ? (moving > 0 ? ((live.distanceM / 1000) / (moving / 3600)).toFixed(1) : "0.0") : formatPace(paceSecondsPerKm(live.distanceM, moving)).replace("/km", "")}
                unit={live.sport === "ride" ? "km/h" : "/km"}
                label={live.sport === "ride" ? "Speed" : "Avg pace"}
              />
              <LiveStat value={String(elevation)} unit="m" label="Climb" />
            </div>
            {splits.length ? (
              <p className="num px-5 pt-3 text-center text-xs text-muted">
                Km {splits.length}: <span className="text-fg">{formatPace(splits[splits.length - 1]).replace("/km", "")}</span>
                {splits.length > 1 ? ` · fastest ${formatPace(Math.min(...splits)).replace("/km", "")}` : ""}
              </p>
            ) : null}
            <div className="mt-3 border-y border-line">
              <RouteMap points={live.points} label={tracker.error ?? (live.points.length ? undefined : "Waiting for GPS…")} height={150} />
            </div>
            {tracker.error ? <p className="px-5 pt-3 text-xs text-fg">{tracker.error}</p> : null}
            <div className="flex items-center justify-center gap-6 px-5 py-5">
              {live.resumedAt === null ? (
                <RoundButton label="Resume" onClick={tracker.resume} primary>
                  <Play size={26} fill="currentColor" />
                </RoundButton>
              ) : (
                <RoundButton label="Pause" onClick={tracker.pause}>
                  <Pause size={26} fill="currentColor" />
                </RoundButton>
              )}
              <RoundButton label="Finish" onClick={finishTracking} primary={live.resumedAt !== null}>
                <Square size={22} fill="currentColor" />
              </RoundButton>
            </div>
            <p className="px-5 text-center text-[11px] leading-4 text-muted">Keep FitOS open with the screen on: iPhone pauses web GPS in the background.</p>
            <button className="press mx-auto mb-3 mt-1 block min-h-[40px] px-4 text-xs text-muted" onClick={() => window.confirm("Discard this activity?") && tracker.reset()}>
              Discard
            </button>
          </section>
        ) : (
          <section className="rounded-card border border-line bg-surface-1 p-5" aria-label="Start an activity">
            <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Activity type">
              {START_SPORTS.map((s) => {
                const Icon = SPORT_ICONS[s];
                const on = sport === s;
                return (
                  <button
                    key={s}
                    role="radio"
                    aria-checked={on}
                    className={`press flex flex-col items-center gap-1.5 rounded-2xl border py-3 text-xs transition-colors ${on ? "border-fg bg-max text-bg" : "border-line text-fg"}`}
                    onClick={() => setSport(s)}
                  >
                    <Icon size={20} strokeWidth={1.75} />
                    {SPORT_LABELS[s]}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-col items-center py-6">
              <button className="press relative flex h-28 w-28 items-center justify-center rounded-full bg-max text-lg font-semibold text-bg shadow-[0_10px_40px_rgb(0_0_0/0.25)]" onClick={() => tracker.start(sport)} aria-label={`Start ${SPORT_LABELS[sport].toLowerCase()}`}>
                <span className="absolute inset-0 animate-ping rounded-full bg-max opacity-10" aria-hidden="true" />
                Start
              </button>
              <p className="mt-3 text-center text-[11px] text-muted">Uses your phone&apos;s GPS. You&apos;ll be asked for location the first time.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" className="gap-2 text-xs" onClick={() => setManual(true)}>
                <PenLine size={14} /> Log manually
              </Button>
              <Button variant="secondary" className="gap-2 text-xs" onClick={() => gpxInput.current?.click()}>
                <FileUp size={14} /> Import GPX
              </Button>
            </div>
            <input
              ref={gpxInput}
              hidden
              type="file"
              accept=".gpx,application/gpx+xml,application/xml,text/xml"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void importGpx(file);
              }}
            />
          </section>
        )}

        <section className="rounded-card border border-line bg-surface-1 p-5" aria-label="This week">
          <div className="flex items-end justify-between">
            <div>
              <p className="eyebrow">This week</p>
              <p className="num mt-1 text-[34px] font-semibold leading-none text-max">
                {(weekDistance / 1000).toFixed(1)}
                <span className="ml-1 text-base font-normal text-muted">km</span>
              </p>
            </div>
            <div className="flex h-14 items-end gap-1.5" aria-hidden="true">
              {perDay.map((m, i) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className="w-3 rounded-full bg-surface-3" style={{ height: 40 }}>
                    <div className={`w-3 rounded-full ${i === todayIndex ? "bg-[rgb(var(--ring-1-a))]" : "bg-max"}`} style={{ height: Math.max(m > 0 ? 4 : 0, (m / maxDay) * 40), marginTop: 40 - Math.max(m > 0 ? 4 : 0, (m / maxDay) * 40) }} />
                  </div>
                  <span className={`text-[9px] ${i === todayIndex ? "font-semibold text-fg" : "text-muted"}`}>{DAYS[i]}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="num mt-4 grid grid-cols-3 gap-2 border-t border-line pt-3 text-center text-xs">
            <div>
              <p className="text-fg">{formatDuration(weekTime)}</p>
              <p className="text-[10px] text-muted">time</p>
            </div>
            <div>
              <p className="text-fg">{formatPace(paceSecondsPerKm(weekDistance, weekTime)).replace("/km", "")}</p>
              <p className="text-[10px] text-muted">avg /km</p>
            </div>
            <div>
              <p className="text-fg">{weekCalories.toLocaleString()}</p>
              <p className="text-[10px] text-muted">kcal (est.)</p>
            </div>
          </div>
        </section>

        <SectionCard title="Recent">
          <QueryView
            query={activities}
            isEmpty={(data) => data.length === 0}
            empty={<EmptyState title="No activities yet" body="Pick a sport and tap Start, or log one manually." />}
          >
            {(data) => (
              <ul className="-mx-1 divide-y divide-line">
                {data.map((item) => {
                  const Icon = SPORT_ICONS[item.sport] ?? Zap;
                  const pace = paceSecondsPerKm(item.distance_m, item.duration_s);
                  return (
                    <li key={item.id}>
                      <Link href={`/activity/detail?id=${item.id}`} className="press flex items-center gap-3 px-1 py-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-fg">
                          <Icon size={18} strokeWidth={1.75} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-fg">{item.title ?? SPORT_LABELS[item.sport]}</span>
                          <span className="num block text-[11px] text-muted">
                            {shortDate(item.started_at)} · {formatDuration(item.duration_s)}
                            {pace && item.sport !== "ride" ? ` · ${formatPace(pace)}` : ""}
                            {item.source === "manual" ? " · manual" : ""}
                          </span>
                        </span>
                        <span className="num shrink-0 text-right text-base font-semibold text-fg">{(item.distance_m / 1000).toFixed(2)}<span className="ml-0.5 text-[11px] font-normal text-muted">km</span></span>
                        {item.polyline?.length ? (
                          <span className="pointer-events-none h-10 w-14 shrink-0 overflow-hidden rounded-lg border border-line">
                            <RouteMap points={item.polyline} height={40} />
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </QueryView>
        </SectionCard>
      </div>

      <SaveActivitySheet
        draft={draft}
        defaultVisibility={profile.default_visibility}
        onClose={() => setDraft(null)}
        onSaved={(id) => {
          tracker.reset();
          setDraft(null);
          refresh();
          router.push(`/activity/detail?id=${id}`);
        }}
      />
      <ManualLogSheet
        open={manual}
        sport={sport}
        defaultVisibility={profile.default_visibility}
        onClose={() => setManual(false)}
        onSaved={(id) => {
          setManual(false);
          refresh();
          router.push(`/activity/detail?id=${id}`);
        }}
      />
    </PullToRefresh>
  );
}

function LiveStat({ value, unit, label, big = false }: { value: string; unit: string; label: string; big?: boolean }) {
  return (
    <div>
      <p className={`num font-semibold leading-none text-fg ${big ? "text-[28px]" : "text-[22px]"}`}>
        {value}
        <span className="ml-0.5 text-[11px] font-normal text-muted">{unit}</span>
      </p>
      <p className="mt-1 text-[10px] uppercase tracking-[0.12em] text-muted">{label}</p>
    </div>
  );
}

function RoundButton({ label, onClick, primary = false, children }: { label: string; onClick: () => void; primary?: boolean; children: ReactNode }) {
  return (
    <button className={`press flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-full text-[10px] font-semibold ${primary ? "bg-max text-bg" : "border border-line bg-surface-2 text-fg"}`} onClick={onClick} aria-label={label}>
      {children}
      {label}
    </button>
  );
}

// Signal bars from the last fix's accuracy radius (the tracker drops fixes worse than 35 m).
function GpsSignal({ accuracy }: { accuracy: number | null }) {
  const bars = accuracy === null ? 0 : accuracy <= 8 ? 4 : accuracy <= 15 ? 3 : accuracy <= 35 ? 2 : 1;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-muted" aria-label={accuracy === null ? "No GPS signal yet" : `GPS accuracy ${Math.round(accuracy)} metres`}>
      <span className="flex items-end gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4].map((b) => (
          <span key={b} className={`w-1 rounded-sm ${b <= bars ? "bg-fg" : "bg-surface-3"}`} style={{ height: 3 + b * 3 }} />
        ))}
      </span>
      <span className="num">{accuracy === null ? "GPS…" : `±${Math.round(accuracy)} m`}</span>
    </span>
  );
}

// A run, ride or walk recorded elsewhere (treadmill, a watch without export): distance and time only, no route.
function ManualLogSheet({ open, sport: initialSport, defaultVisibility, onClose, onSaved }: { open: boolean; sport: ActivitySport; defaultVisibility: Visibility; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const today = localDayKey(); // the user's local date, not UTC
  const [form, setForm] = useState({ sport: initialSport, date: today, km: "", h: "", m: "", s: "", title: "" });
  const [visibility, setVisibility] = useState<Visibility>(defaultVisibility === "public" ? "friends" : defaultVisibility);
  const durationS = (Number(form.h) || 0) * 3600 + (Number(form.m) || 0) * 60 + (Number(form.s) || 0);
  const distanceM = Math.round((Number(form.km) || 0) * 1000);
  const pace = paceSecondsPerKm(distanceM, durationS);
  const save = useMutation({
    mutationFn: async () => {
      if (!(distanceM > 0 || durationS > 0)) throw new Error("Add a distance or a time.");
      if (distanceM > 300_000 || durationS > 86_400) throw new Error("That looks too long for one activity.");
      const started = new Date(`${form.date}T12:00:00`);
      const activity = await saveActivity({
        sport: form.sport,
        source: "manual",
        started_at: started.toISOString(),
        ended_at: new Date(started.getTime() + durationS * 1000).toISOString(),
        duration_s: durationS,
        distance_m: distanceM,
        elevation_gain_m: null,
        avg_pace_s_per_km: pace,
        polyline: [],
        visibility,
        title: form.title.trim() || SPORT_LABELS[form.sport],
      });
      return activity.id;
    },
    onSuccess: (id) => {
      setForm({ sport: initialSport, date: today, km: "", h: "", m: "", s: "", title: "" });
      onSaved(id);
    },
    onError: (error) => toast(error.message, "error"),
  });
  const digits = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);
  return (
    <Sheet open={open} onClose={onClose} title="Log an activity">
      <div className="space-y-4 pb-2">
        <Segmented value={form.sport} onChange={(v) => setForm({ ...form, sport: v })} options={START_SPORTS.map((s) => ({ value: s, label: SPORT_LABELS[s] }))} />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Distance (km)">
            <TextInput inputMode="decimal" placeholder="5.00" value={form.km} onChange={(e) => setForm({ ...form, km: e.target.value.replace(/[^\d.]/g, "").slice(0, 6) })} />
          </Field>
          <Field label="Date">
            <TextInput type="date" max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value || today })} />
          </Field>
        </div>
        <Field label="Time">
          <div className="grid grid-cols-3 gap-2">
            <TextInput inputMode="numeric" placeholder="h" aria-label="Hours" value={form.h} onChange={(e) => setForm({ ...form, h: digits(e.target.value, 2) })} />
            <TextInput inputMode="numeric" placeholder="min" aria-label="Minutes" value={form.m} onChange={(e) => setForm({ ...form, m: digits(e.target.value, 2) })} />
            <TextInput inputMode="numeric" placeholder="sec" aria-label="Seconds" value={form.s} onChange={(e) => setForm({ ...form, s: digits(e.target.value, 2) })} />
          </div>
        </Field>
        <p className="num text-center text-sm text-fg">{pace && form.sport !== "ride" ? `${formatPace(pace)} average` : distanceM && durationS ? `${((distanceM / 1000) / (durationS / 3600)).toFixed(1)} km/h average` : "\u00a0"}</p>
        <Field label="Title (optional)">
          <TextInput value={form.title} placeholder={SPORT_LABELS[form.sport]} onChange={(e) => setForm({ ...form, title: e.target.value.slice(0, 80) })} />
        </Field>
        <Field label="Who can see it">
          <Segmented value={visibility} onChange={setVisibility} options={[{ value: "private", label: "Only me" }, { value: "friends", label: "Followers" }, { value: "public", label: "Everyone" }]} />
        </Field>
        <Button className="w-full" disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </Sheet>
  );
}

function SaveActivitySheet({
  draft,
  defaultVisibility,
  onClose,
  onSaved,
}: {
  draft: Draft | null;
  defaultVisibility: Visibility;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [sport, setSport] = useState<ActivitySport>("run");
  const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
  const [share, setShare] = useState(defaultVisibility !== "private");
  const [key, setKey] = useState<string | null>(null);
  if (draft && key !== draft.startedAt) {
    setKey(draft.startedAt);
    setTitle(draft.title);
    setSport(draft.sport);
  }
  const save = useMutation({
    mutationFn: async () => {
      const d = draft!;
      const points = simplify(d.points);
      const activity = await saveActivity({
        sport,
        source: d.source,
        started_at: d.startedAt,
        ended_at: d.endedAt,
        duration_s: d.durationS,
        distance_m: d.distanceM,
        elevation_gain_m: elevationGain(d.points),
        avg_pace_s_per_km: paceSecondsPerKm(d.distanceM, d.durationS),
        polyline: points,
        visibility,
        title: title.trim() || SPORT_LABELS[sport],
      });
      if (share && visibility !== "private") await createPost({ post_type: "activity", activity_id: activity.id, body: null, visibility });
      return activity.id;
    },
    onSuccess: onSaved,
    onError: (error) => toast(error.message, "error"),
  });

  return (
    <Sheet open={draft !== null} onClose={onClose} title="Save activity">
      {draft ? (
        <div className="space-y-4 pb-2">
          <p className="text-sm text-slate-300">
            {formatDistance(draft.distanceM)} · {formatDuration(draft.durationS)} · {formatPace(paceSecondsPerKm(draft.distanceM, draft.durationS))}
          </p>
          {draft.distanceM < 50 ? <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">Very little distance was recorded. GPS may not have had a signal.</p> : null}
          <Field label="Title">
            <TextInput value={title} onChange={(event) => setTitle(event.target.value)} />
          </Field>
          <Field label="Type">
            <Segmented
              value={sport}
              onChange={setSport}
              options={[
                { value: "run", label: "Run" },
                { value: "ride", label: "Ride" },
                { value: "walk", label: "Walk" },
                { value: "hike", label: "Hike" },
              ]}
            />
          </Field>
          <Field label="Who can see it">
            <Segmented
              value={visibility}
              onChange={(value) => {
                setVisibility(value);
                if (value === "private") setShare(false);
              }}
              options={[
                { value: "private", label: "Only me" },
                { value: "friends", label: "Followers" },
                { value: "public", label: "Everyone" },
              ]}
            />
          </Field>
          <label className="flex items-center gap-3 text-sm text-slate-300">
            <input type="checkbox" className="h-5 w-5 accent-emerald-400" checked={share} disabled={visibility === "private"} onChange={(event) => setShare(event.target.checked)} />
            Post to my feed
          </label>
          <Button className="w-full" disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Save activity"}
          </Button>
        </div>
      ) : null}
    </Sheet>
  );
}
