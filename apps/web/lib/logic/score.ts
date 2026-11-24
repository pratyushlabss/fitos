// FitOS daily score (0-100). Not a medical measure: a transparent mix of what the user logged today.
// A factor with no data is left out and the others are re-weighted, so missing data never lowers the score.
// Version bump = new rows in daily_scores (unique per user, day and version).
export const SCORE_VERSION = "fitos-score-v1";

export type ScoreInputs = {
  kcal: number;
  kcalTarget: number;
  protein: number;
  proteinTarget: number;
  mealsLogged: boolean;
  exerciseMin: number;
  exerciseGoalMin: number;
  activeDaysThisWeek: number;
  activeDaysGoal: number;
  waterMl: number;
  waterTargetMl: number;
  waterLogged: boolean;
  recoveryScore: number | null;
};

export type ScoreFactor = { key: "nutrition" | "training" | "hydration" | "recovery"; label: string; weight: number; value: number | null; detail: string };
export type DailyScore = { score: number | null; factors: ScoreFactor[]; used: number };

const clamp = (x: number) => Math.max(0, Math.min(100, x));

export function dailyScore(i: ScoreInputs): DailyScore {
  // Calories within 10% of target score full marks, falling to 0 at 50% off. Protein is capped at the target.
  const kcalOff = i.kcalTarget > 0 ? Math.abs(i.kcal - i.kcalTarget) / i.kcalTarget : 1;
  const kcalPart = clamp(100 - Math.max(0, kcalOff - 0.1) * 250);
  const proteinPart = i.proteinTarget > 0 ? clamp((i.protein / i.proteinTarget) * 100) : 0;
  // A rest day is fine once the week's active-days goal is met.
  const restOk = i.exerciseMin === 0 && i.activeDaysThisWeek >= i.activeDaysGoal;
  const training = restOk ? 100 : clamp((i.exerciseMin / Math.max(1, i.exerciseGoalMin)) * 100);
  const factors: ScoreFactor[] = [
    {
      key: "nutrition",
      label: "Nutrition",
      weight: 35,
      value: i.mealsLogged ? Math.round(kcalPart * 0.5 + proteinPart * 0.5) : null,
      detail: i.mealsLogged ? `${Math.round(i.kcal)} of ${i.kcalTarget} kcal · ${Math.round(i.protein)} of ${i.proteinTarget} g protein` : "No meals logged today",
    },
    {
      key: "training",
      label: "Training",
      weight: 25,
      value: Math.round(training),
      detail: restOk ? `Rest day · ${i.activeDaysThisWeek} of ${i.activeDaysGoal} active days done this week` : `${Math.round(i.exerciseMin)} of ${i.exerciseGoalMin} min`,
    },
    {
      key: "hydration",
      label: "Hydration",
      weight: 15,
      value: i.waterLogged ? Math.round(clamp((i.waterMl / Math.max(1, i.waterTargetMl)) * 100)) : null,
      detail: i.waterLogged ? `${i.waterMl} of ${i.waterTargetMl} ml` : "No water logged today",
    },
    {
      key: "recovery",
      label: "Recovery",
      weight: 25,
      value: i.recoveryScore,
      detail: i.recoveryScore === null ? "No recovery check-in today" : `Check-in score ${i.recoveryScore}`,
    },
  ];
  const present = factors.filter((f) => f.value !== null);
  // Training alone isn't enough for a meaningful day score.
  if (present.length < 2) return { score: null, factors, used: present.length };
  const weight = present.reduce((t, f) => t + f.weight, 0);
  const score = Math.round(present.reduce((t, f) => t + (f.value as number) * f.weight, 0) / weight);
  return { score, factors, used: present.length };
}

// Ring progress (0..1, can exceed 1) for the three activity rings.
export function rings(i: Pick<ScoreInputs, "exerciseMin" | "exerciseGoalMin" | "protein" | "proteinTarget" | "activeDaysThisWeek" | "activeDaysGoal">) {
  return {
    exercise: i.exerciseMin / Math.max(1, i.exerciseGoalMin),
    protein: i.proteinTarget > 0 ? i.protein / i.proteinTarget : 0,
    consistency: i.activeDaysThisWeek / Math.max(1, i.activeDaysGoal),
  };
}
