// Home dashboard data: water, today's exercise minutes, active days this week, and the daily score history.
// Every figure comes from rows the user logged in FitOS (workouts, activities, water, meals, check-ins).
import { currentUserId, dayBounds, localDayKey, num, supabase, unwrap } from "@/lib/data/base";
import { SCORE_VERSION, type DailyScore } from "@/lib/logic/score";

export type WaterEntry = { id: string; logged_at: string; amount_ml: number };

export async function waterForDay(day: string): Promise<WaterEntry[]> {
  const userId = await currentUserId();
  const { start, end } = dayBounds(day);
  const rows = unwrap(await supabase.from("water_logs").select("id, logged_at, amount_ml").eq("user_id", userId).gte("logged_at", start).lt("logged_at", end).order("logged_at"));
  return ((rows ?? []) as WaterEntry[]).map((r) => ({ ...r, amount_ml: num(r.amount_ml) }));
}

export async function addWater(amountMl: number): Promise<void> {
  const userId = await currentUserId();
  unwrap(await supabase.from("water_logs").insert({ user_id: userId, amount_ml: Math.round(amountMl), source: "manual" }));
}

export async function deleteWater(id: string): Promise<void> {
  unwrap(await supabase.from("water_logs").delete().eq("id", id));
}

// Monday of the week containing `day`, as a local day key.
function weekStart(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return localDayKey(date);
}

export type Movement = { exerciseMin: number; activeDaysThisWeek: number };

// Minutes from completed workouts and recorded activities today, and distinct active days since Monday.
export async function movementForDay(day: string): Promise<Movement> {
  const userId = await currentUserId();
  const from = dayBounds(weekStart(day)).start;
  const to = dayBounds(day).end;
  const [workouts, activities] = await Promise.all([
    supabase.from("workouts").select("started_at, completed_at").eq("user_id", userId).not("completed_at", "is", null).gte("started_at", from).lt("started_at", to),
    supabase.from("activities").select("started_at, duration_s").eq("user_id", userId).gte("started_at", from).lt("started_at", to),
  ]);
  const sessions = [
    ...((unwrap(workouts) ?? []) as Array<{ started_at: string; completed_at: string }>).map((w) => ({ day: localDayKey(new Date(w.started_at)), min: Math.max(0, (Date.parse(w.completed_at) - Date.parse(w.started_at)) / 60000) })),
    ...((unwrap(activities) ?? []) as Array<{ started_at: string; duration_s: number | null }>).map((a) => ({ day: localDayKey(new Date(a.started_at)), min: num(a.duration_s) / 60 })),
  ];
  // Coach-logged workouts have no duration (start = end): count them as active, with no minutes.
  return {
    exerciseMin: Math.round(sessions.filter((s) => s.day === day).reduce((t, s) => t + Math.min(s.min, 300), 0)),
    activeDaysThisWeek: new Set(sessions.map((s) => s.day)).size,
  };
}

export async function saveDailyScore(day: string, result: DailyScore, inputs: Record<string, unknown>): Promise<void> {
  if (result.score === null) return;
  const userId = await currentUserId();
  const components = Object.fromEntries(result.factors.map((f) => [f.key, f.value]));
  unwrap(
    await supabase
      .from("daily_scores")
      .upsert({ user_id: userId, day, score: result.score, components, inputs, algorithm_version: SCORE_VERSION, updated_at: new Date().toISOString() }, { onConflict: "user_id,day,algorithm_version" }),
  );
}

export async function recentScores(days = 30): Promise<Array<{ day: string; score: number }>> {
  const userId = await currentUserId();
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = unwrap(await supabase.from("daily_scores").select("day, score").eq("user_id", userId).eq("algorithm_version", SCORE_VERSION).gte("day", localDayKey(since)).order("day"));
  return ((rows ?? []) as Array<{ day: string; score: number }>).map((r) => ({ day: r.day, score: num(r.score) }));
}
