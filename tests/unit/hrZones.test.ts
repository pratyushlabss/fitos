import { assertEquals } from "jsr:@std/assert@1";

import { hrZones } from "../../apps/web/lib/logic/hrZones.ts";

Deno.test("age estimate uses Tanaka and is labelled estimated", () => {
  const z = hrZones(null, false, 1994, new Date("2026-06-01"))!; // age 32 -> 208 - 22.4 = 185.6 -> 186
  assertEquals(z.max, 186);
  assertEquals(z.basis, "estimated");
  assertEquals(z.zones[1], { zone: 2, name: "Aerobic endurance", low: 112, high: 130 });
});

Deno.test("measured max wins and is labelled measured", () => {
  const z = hrZones(200, true, 1994)!;
  assertEquals([z.max, z.basis, z.zones[4].low], [200, "measured", 180]);
});

Deno.test("no max and no birth year gives no zones", () => {
  assertEquals(hrZones(null, false, null), null);
});
