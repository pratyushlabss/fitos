import { assertEquals } from "jsr:@std/assert@1";

import { HealthAggregator, parseHealthCsv, scanRecords } from "../../apps/web/lib/logic/healthImport.ts";

const xml = `<HealthData>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Pratyush's iPhone" unit="count" startDate="2025-01-02 08:00:00 +0530" endDate="2025-01-02 08:10:00 +0530" value="4000"/>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Pratyush's iPhone" unit="count" startDate="2025-01-02 18:00:00 +0530" endDate="2025-01-02 18:10:00 +0530" value="2000"/>
<Record type="HKQuantityTypeIdentifierStepCount" sourceName="Apple Watch" unit="count" startDate="2025-01-02 08:00:00 +0530" endDate="2025-01-02 18:10:00 +0530" value="6500"/>
<Record type="HKQuantityTypeIdentifierActiveEnergyBurned" sourceName="Apple Watch" unit="kJ" startDate="2025-01-02 08:00:00 +0530" endDate="2025-01-02 09:00:00 +0530" value="418.4"/>
<Record type="HKQuantityTypeIdentifierDistanceWalkingRunning" sourceName="Apple Watch" unit="km" startDate="2025-01-02 08:00:00 +0530" endDate="2025-01-02 09:00:00 +0530" value="4.25"/>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Apple Watch" unit="count/min" startDate="2025-01-02 06:00:00 +0530" endDate="2025-01-02 06:00:00 +0530" value="58"/>
<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Apple Watch" unit="count/min" startDate="2025-01-02 07:00:00 +0530" endDate="2025-01-02 07:00:00 +0530" value="60"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2025-01-01 23:30:00 +0530" endDate="2025-01-02 03:30:00 +0530" value="HKCategoryValueSleepAnalysisAsleepCore"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2025-01-02 03:30:00 +0530" endDate="2025-01-02 04:00:00 +0530" value="HKCategoryValueSleepAnalysisAwake"/>
<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Apple Watch" startDate="2025-01-02 04:00:00 +0530" endDate="2025-01-02 06:30:00 +0530" value="HKCategoryValueSleepAnalysisAsleepREM"/>
<Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="kg" startDate="2025-01-02 07:00:00 +0530" endDate="2025-01-02 07:00:00 +0530" value="77"/>
</HealthData>`;

Deno.test("aggregates a day: best single source, units, sleep excludes awake", () => {
  const agg = new HealthAggregator();
  // Feed in awkward chunks to prove tags split across chunks still parse.
  let tail = "";
  for (let i = 0; i < xml.length; i += 97) tail = scanRecords(tail + xml.slice(i, i + 97), (a) => agg.add(a));
  const [d] = agg.finish();
  assertEquals(d, { day: "2025-01-02", steps: 6500, active_calories: 100, distance_m: 4250, sleep_hours: 6.5, resting_hr: 59, hrv_ms: null });
});

Deno.test("CSV import", () => {
  const rows = parseHealthCsv("day,steps,sleep_hours,distance_km\n2025-01-03,8000,7.25,5.5\nbad,1,1,1\n");
  assertEquals(rows, [{ day: "2025-01-03", steps: 8000, active_calories: null, distance_m: 5500, sleep_hours: 7.25, resting_hr: null, hrv_ms: null }]);
});
