import { assertEquals } from "jsr:@std/assert@1";
import type { GeoPoint } from "@fitos/types";

import { kmSplits } from "../../apps/web/lib/logic/geo.ts";

// ~100.1 m north per point (0.0009 deg latitude), every 30 s => about 5:00/km.
const track = (n: number, start = Date.parse("2025-01-01T06:00:00Z"), gapAt = -1): GeoPoint[] =>
  Array.from({ length: n }, (_, i) => ({ lat: 12 + i * 0.0009, lng: 77, elevation_m: null, recorded_at: new Date(start + i * 30_000 + (gapAt >= 0 && i >= gapAt ? 600_000 : 0)).toISOString() }));

Deno.test("two full kilometres at 5:00/km", () => {
  assertEquals(kmSplits(track(21)), [300, 300]);
});

Deno.test("a 10-minute pause doesn't inflate the split (the paused step is skipped)", () => {
  assertEquals(kmSplits(track(22, undefined, 5)), [300, 300]);
});
