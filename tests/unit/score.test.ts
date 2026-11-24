// Unit tests for the daily score rules. Run: npx deno test tests/unit/
import { assertEquals } from "jsr:@std/assert@1";

import { dailyScore, type ScoreInputs } from "../../apps/web/lib/logic/score.ts";

const base: ScoreInputs = {
  kcal: 2200, kcalTarget: 2200, protein: 140, proteinTarget: 140, mealsLogged: true,
  exerciseMin: 30, exerciseGoalMin: 30, activeDaysThisWeek: 1, activeDaysGoal: 4,
  waterMl: 2500, waterTargetMl: 2500, waterLogged: true, recoveryScore: 80,
};

Deno.test("everything on target with recovery 80", () => {
  // (100*35 + 100*25 + 100*15 + 80*25) / 100
  assertEquals(dailyScore(base).score, 95);
});

Deno.test("missing factors are left out, not counted as zero", () => {
  const r = dailyScore({ ...base, recoveryScore: null, waterLogged: false, waterMl: 0 });
  assertEquals(r.used, 2);
  assertEquals(r.score, 100);
});

Deno.test("training alone gives no score", () => {
  assertEquals(dailyScore({ ...base, mealsLogged: false, waterLogged: false, recoveryScore: null }).score, null);
});

Deno.test("rest day counts once the weekly active-days goal is met", () => {
  const rest = dailyScore({ ...base, exerciseMin: 0, activeDaysThisWeek: 4 });
  assertEquals(rest.factors.find((f) => f.key === "training")!.value, 100);
  const skipped = dailyScore({ ...base, exerciseMin: 0, activeDaysThisWeek: 1 });
  assertEquals(skipped.factors.find((f) => f.key === "training")!.value, 0);
});

Deno.test("calories within 10% score full marks, 50% off scores zero", () => {
  const near = dailyScore({ ...base, kcal: 2400 }); // 9% over
  assertEquals(near.factors[0].value, 100);
  const far = dailyScore({ ...base, kcal: 1100, protein: 0 }); // 50% under, no protein
  assertEquals(far.factors[0].value, 0);
});
