// All-in-one coach logging beyond meals: workouts, weigh-ins and cardio.
// draft* stores a pending coach_actions row and returns a summary card; confirmAction writes the real rows.
// Nothing is saved to workouts / body_measurements / activities until the user confirms.
import type { Ctx } from "./pipeline.ts";

export type ActionKind = "workout" | "weight" | "activity";
type SetIn = { reps?: number; weight_kg?: number; rpe?: number };
type ExerciseIn = { name: string; sets: SetIn[] };
export type WorkoutPayload = { title: string; date: string; exercises: Array<{ name: string; exercise_id: string | null; muscle_group: string | null; equipment: string | null; sets: Array<{ reps: number | null; weight_kg: number | null; rpe: number | null }> }> };
export type WeightPayload = { weight_kg: number; date: string };
export type ActivityPayload = { sport: "run" | "ride" | "walk" | "hike" | "other"; title: string; date: string; distance_km: number | null; duration_min: number | null };
export type ActionCard = { kind: "action"; title: string; action: { id: string; kind: ActionKind; status: "pending"; lines: string[] } };

const num = (x: unknown) => (x === null || x === undefined || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const r1 = (x: number) => Math.round(x * 10) / 10;
const SPORTS = ["run", "ride", "walk", "hike", "other"] as const;

// Noon in the user's timezone is close enough for a day-level log and never crosses the date line.
function noonIso(date: string): string {
  return new Date(`${date}T12:00:00Z`).toISOString();
}
function validDate(value: unknown, today: string): string {
  const s = String(value ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && s <= today ? s : today;
}
export function workoutVolume(p: WorkoutPayload): number {
  return r1(p.exercises.reduce((t, e) => t + e.sets.reduce((s, x) => s + (x.reps ?? 0) * (x.weight_kg ?? 0), 0), 0));
}
function pace(p: ActivityPayload): string | null {
  if (!p.distance_km || !p.duration_min) return null;
  const s = Math.round((p.duration_min * 60) / p.distance_km);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} /km`;
}

// Best catalog match: exact name, then a name containing every word, shortest first. Unmatched stays custom.
async function matchExercise(ctx: Ctx, name: string): Promise<{ id: string; name: string; muscle_group: string | null; equipment: string | null } | null> {
  const words = name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 3);
  if (!words.length) return null;
  let query = ctx.user.from("exercises").select("id, name, muscle_group, equipment").or(`is_global.eq.true,user_id.eq.${ctx.userId}`);
  for (const w of words) query = query.ilike("name", `%${w}%`);
  const { data } = await query.limit(20);
  const rows = (data ?? []) as Array<{ id: string; name: string; muscle_group: string | null; equipment: string | null }>;
  return rows.find((r) => r.name.toLowerCase() === name.toLowerCase()) ?? rows.sort((a, b) => a.name.length - b.name.length)[0] ?? null;
}

async function store(ctx: Ctx, kind: ActionKind, payload: unknown): Promise<string> {
  const { data, error } = await ctx.user.from("coach_actions").insert({ user_id: ctx.userId, kind, payload, source: "coach", confidence: 0.9 }).select("id").single();
  if (error) throw new Error(`save draft: ${error.message}`);
  return String(data.id);
}

export function linesFor(kind: ActionKind, payload: unknown): string[] {
  if (kind === "workout") {
    const p = payload as WorkoutPayload;
    return [
      ...p.exercises.map((e) => `${e.name}: ${e.sets.map((s) => `${s.reps ?? "?"}${s.weight_kg ? ` × ${s.weight_kg} kg` : ""}`).join(", ")}`),
      `Volume ${workoutVolume(p)} kg · ${p.date}`,
    ];
  }
  if (kind === "weight") {
    const p = payload as WeightPayload;
    return [`${p.weight_kg} kg on ${p.date}`];
  }
  const p = payload as ActivityPayload;
  return [[p.distance_km ? `${p.distance_km} km` : null, p.duration_min ? `${p.duration_min} min` : null, pace(p)].filter(Boolean).join(" · ") + ` · ${p.date}`];
}

function card(id: string, kind: ActionKind, title: string, payload: unknown): ActionCard {
  return { kind: "action", title, action: { id, kind, status: "pending", lines: linesFor(kind, payload) } };
}

export async function draftWorkout(ctx: Ctx, args: Record<string, unknown>, today: string) {
  const input = (Array.isArray(args.exercises) ? args.exercises : []) as ExerciseIn[];
  const exercises: WorkoutPayload["exercises"] = [];
  for (const e of input.slice(0, 15)) {
    const sets = (Array.isArray(e.sets) ? e.sets : []).slice(0, 20).map((s) => ({ reps: num(s.reps), weight_kg: num(s.weight_kg), rpe: num(s.rpe) })).filter((s) => s.reps || s.weight_kg);
    if (!String(e.name ?? "").trim() || !sets.length) continue;
    const hit = await matchExercise(ctx, String(e.name));
    exercises.push({ name: hit?.name ?? String(e.name).trim(), exercise_id: hit?.id ?? null, muscle_group: hit?.muscle_group ?? null, equipment: hit?.equipment ?? null, sets });
  }
  if (!exercises.length) return { result: { error: "No exercises with sets. Ask which exercises, sets, reps and weights." } };
  const payload: WorkoutPayload = { title: String(args.title ?? "").trim().slice(0, 80) || "Workout", date: validDate(args.date, today), exercises };
  const id = await store(ctx, "workout", payload);
  return { result: { draft_id: id, kind: "workout", title: payload.title, date: payload.date, exercises: payload.exercises.map((e) => ({ name: e.name, sets: e.sets })), total_volume_kg: workoutVolume(payload) }, card: card(id, "workout", payload.title, payload) };
}

export async function draftWeight(ctx: Ctx, args: Record<string, unknown>, today: string) {
  const kg = num(args.weight_kg);
  if (!kg || kg < 25 || kg > 350) return { result: { error: "Weight must be in kg between 25 and 350. Ask the user to confirm the number and unit." } };
  const payload: WeightPayload = { weight_kg: r1(kg), date: validDate(args.date, today) };
  const id = await store(ctx, "weight", payload);
  return { result: { draft_id: id, kind: "weight", ...payload }, card: card(id, "weight", "Weigh-in", payload) };
}

export async function draftActivity(ctx: Ctx, args: Record<string, unknown>, today: string) {
  const sport = (SPORTS as readonly string[]).includes(String(args.sport)) ? (String(args.sport) as ActivityPayload["sport"]) : "other";
  const distance = num(args.distance_km);
  const duration = num(args.duration_min);
  if (!distance && !duration) return { result: { error: "Need a distance or a duration. Ask for one." } };
  const label = { run: "Run", ride: "Ride", walk: "Walk", hike: "Hike", other: "Activity" }[sport];
  const payload: ActivityPayload = { sport, title: String(args.title ?? "").trim().slice(0, 80) || label, date: validDate(args.date, today), distance_km: distance ? r1(distance) : null, duration_min: duration ? Math.round(duration) : null };
  const id = await store(ctx, "activity", payload);
  return { result: { draft_id: id, kind: "activity", ...payload, pace: pace(payload) }, card: card(id, "activity", payload.title, payload) };
}

// Same formula and record types as the web logger (apps/web/lib/logic/workout.ts), so PRs line up.
function e1rm(weight: number, reps: number): number {
  if (reps <= 0 || weight <= 0) return 0;
  if (reps === 1) return weight;
  return Math.round(weight * (1 + Math.min(reps, 12) / 30) * 10) / 10;
}

async function recordPrs(ctx: Ctx, workoutId: string, achievedAt: string, p: WorkoutPayload): Promise<number> {
  const names = [...new Set(p.exercises.map((e) => e.name))];
  const { data } = await ctx.user.from("personal_records").select("exercise_name, record_type, value").eq("user_id", ctx.userId).in("exercise_name", names);
  const prior = new Map<string, number>();
  for (const r of (data ?? []) as Array<{ exercise_name: string; record_type: string; value: number }>) {
    const key = `${r.exercise_name.toLowerCase()}|${r.record_type}`;
    prior.set(key, Math.max(prior.get(key) ?? 0, Number(r.value)));
  }
  const rows = [];
  for (const e of p.exercises) {
    const sets = e.sets.filter((s) => (s.reps ?? 0) > 0);
    if (!sets.length) continue;
    const bests: Record<string, number> = {
      max_weight: Math.max(0, ...sets.map((s) => s.weight_kg ?? 0)),
      max_reps: Math.max(0, ...sets.map((s) => s.reps ?? 0)),
      estimated_1rm: Math.max(0, ...sets.map((s) => e1rm(s.weight_kg ?? 0, s.reps ?? 0))),
      volume: Math.round(sets.reduce((t, s) => t + (s.reps ?? 0) * (s.weight_kg ?? 0), 0) * 100) / 100,
    };
    for (const [type, value] of Object.entries(bests)) {
      if (value <= 0) continue;
      const before = prior.get(`${e.name.toLowerCase()}|${type}`);
      if (before !== undefined && value <= before) continue;
      rows.push({ user_id: ctx.userId, exercise_id: e.exercise_id, exercise_name: e.name, record_type: type, value, workout_id: workoutId, is_baseline: before === undefined, achieved_at: achievedAt });
    }
  }
  if (rows.length) await ctx.user.from("personal_records").insert(rows);
  return rows.filter((r) => !r.is_baseline).length;
}

// Writes the real rows. Used by the confirm_action tool (after a "yes") and by the card's Save button.
export async function confirmAction(ctx: Ctx, id: string): Promise<{ saved: boolean; kind?: ActionKind; result_id?: string; new_prs?: number; error?: string }> {
  const { data } = await ctx.user.from("coach_actions").select("id, kind, payload, status").eq("id", id).eq("user_id", ctx.userId).maybeSingle();
  if (!data) return { saved: false, error: "Draft not found." };
  if (data.status !== "pending") return { saved: false, error: `That draft was already ${data.status}.` };
  const kind = data.kind as ActionKind;
  let resultId = "";
  if (kind === "weight") {
    const p = data.payload as WeightPayload;
    const { data: row, error } = await ctx.user.from("body_measurements").insert({ user_id: ctx.userId, measured_at: noonIso(p.date), weight_kg: p.weight_kg, notes: "Logged with the coach" }).select("id").single();
    if (error) return { saved: false, error: error.message };
    resultId = String(row.id);
  } else if (kind === "activity") {
    const p = data.payload as ActivityPayload;
    const start = noonIso(p.date);
    const durationS = p.duration_min ? p.duration_min * 60 : null;
    const { data: row, error } = await ctx.user.from("activities").insert({
      user_id: ctx.userId, sport: p.sport, source: "manual", title: p.title, started_at: start,
      ended_at: durationS ? new Date(Date.parse(start) + durationS * 1000).toISOString() : null,
      duration_s: durationS, distance_m: p.distance_km ? p.distance_km * 1000 : null,
      avg_pace_s_per_km: p.distance_km && durationS ? Math.round(durationS / p.distance_km) : null, elevation_gain_m: null, visibility: "private",
    }).select("id").single();
    if (error) return { saved: false, error: error.message };
    resultId = String(row.id);
  } else {
    const p = data.payload as WorkoutPayload;
    const start = noonIso(p.date);
    const { data: w, error } = await ctx.user.from("workouts").insert({ user_id: ctx.userId, title: p.title, started_at: start, completed_at: start, total_volume_kg: workoutVolume(p), visibility: "private", notes: "Logged with the coach" }).select("id").single();
    if (error) return { saved: false, error: error.message };
    resultId = String(w.id);
    for (const [index, e] of p.exercises.entries()) {
      const { data: we, error: exError } = await ctx.user.from("workout_exercises").insert({ workout_id: resultId, exercise_id: e.exercise_id, exercise_name: e.name, muscle_group: e.muscle_group, equipment: e.equipment, order_index: index }).select("id").single();
      if (exError) return { saved: false, error: exError.message };
      const { error: setError } = await ctx.user.from("workout_sets").insert(e.sets.map((s, i) => ({ workout_exercise_id: we.id, set_index: i, reps: s.reps, weight_kg: s.weight_kg, rpe: s.rpe, completed: true, is_warmup: false })));
      if (setError) return { saved: false, error: setError.message };
    }
  }
  const newPrs = kind === "workout" ? await recordPrs(ctx, resultId, noonIso((data.payload as WorkoutPayload).date), data.payload as WorkoutPayload) : undefined;
  await ctx.user.from("coach_actions").update({ status: "saved", result_id: resultId, updated_at: new Date().toISOString() }).eq("id", id);
  return { saved: true, kind, result_id: resultId, new_prs: newPrs };
}

export async function discardAction(ctx: Ctx, id: string): Promise<void> {
  await ctx.user.from("coach_actions").update({ status: "discarded", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending");
}
