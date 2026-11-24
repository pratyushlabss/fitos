import { assertEquals } from "jsr:@std/assert@1";
import type { WorkoutSet } from "@fitos/types";

import { recommendForSets } from "../../apps/web/lib/logic/progression.ts";

let i = 0;
const set = (weight_kg: number, reps: number, extra: Partial<WorkoutSet> = {}): WorkoutSet => ({ id: String(i++), set_index: i, weight_kg, reps, rpe: null, is_warmup: false, completed: true, ...extra });

Deno.test("comfortable sets add load", () => {
  const r = recommendForSets("Bench", [set(20, 10, { is_warmup: true }), set(60, 10, { rpe: 7 }), set(60, 10, { rpe: 8 })], null)!;
  assertEquals([r.recommended_weight_kg, r.recommended_reps], [62.5, 10]);
});

Deno.test("RIR 2+ counts as comfortable, RIR 0 and to-failure repeat the load", () => {
  assertEquals(recommendForSets("Squat", [set(100, 5, { rir: 2 })], null)!.recommended_weight_kg, 102.5);
  assertEquals(recommendForSets("Squat", [set(100, 5, { rir: 0 })], null)!.recommended_weight_kg, 100);
  assertEquals(recommendForSets("Squat", [set(100, 5, { set_type: "failure" })], null)!.recommended_weight_kg, 100);
});

Deno.test("low recovery keeps load and drops a set; no working sets gives nothing", () => {
  const r = recommendForSets("Row", [set(50, 10, { rpe: 7 })], 40)!;
  assertEquals([r.recommended_weight_kg, r.recommended_sets], [50, 2]);
  assertEquals(recommendForSets("Row", [set(50, 10, { completed: false })], null), null);
});
