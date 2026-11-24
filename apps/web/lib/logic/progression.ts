import type { Workout, WorkoutSet } from "@fitos/types";

export type ProgressionInput = {
  exercise: string;
  previous_weight_kg: number;
  previous_reps: number;
  previous_rpe: number | null;
  target_reps: number;
  recovery_score: number | null;
  previous_rir?: number | null;
  previous_failure?: boolean;
};

export type ProgressionRecommendation = {
  exercise: string;
  recommended_weight_kg: number;
  recommended_reps: number;
  recommended_sets: number;
  reason: string;
  confidence: number;
};

const fmt = (value: number) => `${Number(value.toFixed(2))}`;

export function recommend(input: ProgressionInput): ProgressionRecommendation {
  const { previous_weight_kg: weight, previous_reps: reps, previous_rpe: rpe, recovery_score: recovery } = input;
  // RIR and to-failure sets mean the same as RPE: 0 reps left = RPE 10, 1 left = 9, 2+ left = 8 or easier.
  const rir = input.previous_rir ?? null;
  const atLimit = input.previous_failure || rir === 0;
  const effort = atLimit ? 10 : rpe ?? (rir === null ? null : rir >= 2 ? 8 : 9);
  let increment = 0;
  let sets = 3;
  let reason: string;
  let confidence: number;
  if (recovery !== null && recovery < 50) {
    sets = 2;
    reason = `Recovery is ${recovery}/100, so load stays at last session's level with less volume.`;
    confidence = 0.78;
  } else if (effort !== null && effort >= 9) {
    reason = atLimit
      ? `Last session was ${fmt(weight)} kg × ${reps} with no reps left. Repeat it until it feels easier.`
      : `Last session was ${fmt(weight)} kg × ${reps} at ${rpe !== null ? `RPE ${fmt(rpe)}` : `${rir} rep in reserve`}. Repeat it until it feels easier.`;
    confidence = 0.8;
  } else if (reps >= input.target_reps && (effort === null || effort <= 8)) {
    increment = weight >= 40 ? 2.5 : 1.25;
    reason = `Last session was ${fmt(weight)} kg × ${reps}. You hit the target reps without grinding, so add a little load.`;
    confidence = 0.82;
  } else {
    reason = `Last session was ${fmt(weight)} kg × ${reps}. Build reps before adding load.`;
    confidence = 0.74;
  }
  return {
    exercise: input.exercise,
    recommended_weight_kg: Math.round((weight + increment) * 100) / 100,
    recommended_reps: input.target_reps,
    recommended_sets: sets,
    reason,
    confidence,
  };
}

export function recommendFromHistory(workouts: Workout[], recoveryScore: number | null, max = 3): ProgressionRecommendation[] {
  const seen = new Set<string>();
  const results: ProgressionRecommendation[] = [];
  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      const key = exercise.exercise_name.toLowerCase();
      if (seen.has(key)) continue;
      const working = exercise.sets.filter((set) => set.completed && !set.is_warmup && set.reps > 0);
      if (working.length === 0) continue;
      seen.add(key);
      const top = working.reduce((best, set) => (set.weight_kg > best.weight_kg || (set.weight_kg === best.weight_kg && set.reps > best.reps) ? set : best));
      results.push(
        recommend({
          exercise: exercise.exercise_name,
          previous_weight_kg: top.weight_kg,
          previous_reps: top.reps,
          previous_rpe: top.rpe,
          target_reps: top.reps <= 6 ? 5 : top.reps <= 10 ? 8 : 12,
          recovery_score: recoveryScore,
        }),
      );
      if (results.length >= max) return results;
    }
  }
  return results;
}

// One exercise's last session (the logger's hint): its top working set, aiming to repeat the same reps.
export function recommendForSets(exercise: string, sets: WorkoutSet[], recoveryScore: number | null): ProgressionRecommendation | null {
  const working = sets.filter((set) => set.completed && !set.is_warmup && set.set_type !== "warmup" && set.reps > 0);
  if (!working.length) return null;
  const top = [...working].sort((a, b) => b.weight_kg - a.weight_kg || b.reps - a.reps)[0];
  const atTop = working.filter((set) => set.weight_kg === top.weight_kg);
  const reps = Math.min(...atTop.map((set) => set.reps));
  const rpes = atTop.map((set) => set.rpe).filter((x): x is number => x !== null);
  const rirs = atTop.map((set) => set.rir).filter((x): x is number => x !== null && x !== undefined);
  return recommend({
    exercise,
    previous_weight_kg: top.weight_kg,
    previous_reps: reps,
    previous_rpe: rpes.length ? Math.max(...rpes) : null,
    previous_rir: rirs.length ? Math.min(...rirs) : null,
    previous_failure: atTop.some((set) => set.set_type === "failure"),
    target_reps: reps,
    recovery_score: recoveryScore,
  });
}
