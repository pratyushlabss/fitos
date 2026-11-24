// Health data import (web): Apple Health export.zip / export.xml, or a simple CSV. Parsed on the device, streamed in
// chunks so a multi-hundred-MB export never sits in memory; only one row per day is saved (health_daily), each
// tagged with its source. The web can't read HealthKit directly.
import { Unzip, UnzipInflate } from "fflate";

import { currentUserId, supabase, unwrap } from "@/lib/data/base";
import { HealthAggregator, type HealthDay, parseHealthCsv, scanRecords } from "@/lib/logic/healthImport";

export type HealthRow = HealthDay & { source: string; imported_at: string | null };

async function saveDays(days: HealthDay[], source: "apple_health_export" | "csv"): Promise<number> {
  const userId = await currentUserId();
  const now = new Date().toISOString();
  for (let i = 0; i < days.length; i += 200) {
    const rows = days.slice(i, i + 200).map((d) => ({
      user_id: userId,
      day: d.day,
      steps: d.steps,
      active_calories: d.active_calories,
      distance_m: d.distance_m,
      sleep_hours: d.sleep_hours,
      resting_hr: d.resting_hr,
      hrv_ms: d.hrv_ms,
      source,
      source_version: source === "csv" ? "csv-v1" : "apple-export-v1",
      confidence: source === "csv" ? 0.8 : 0.9,
      imported_at: now,
      updated_at: now,
    }));
    unwrap(await supabase.from("health_daily").upsert(rows, { onConflict: "user_id,day" }));
  }
  return days.length;
}

// Streams the file through the unzipper (or straight through for a bare .xml) and the record scanner.
export async function importAppleHealth(file: File, onProgress: (fraction: number) => void): Promise<{ days: number; records: number }> {
  const agg = new HealthAggregator();
  const decoder = new TextDecoder();
  let tail = "";
  let found = false;
  const feed = (bytes: Uint8Array, final: boolean) => {
    tail = scanRecords(tail + decoder.decode(bytes, { stream: !final }), (attrs) => agg.add(attrs));
  };

  const reader = file.stream().getReader();
  let read = 0;
  if (file.name.toLowerCase().endsWith(".xml")) {
    found = true;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.length;
      feed(value, false);
      onProgress(read / file.size);
    }
    feed(new Uint8Array(), true);
  } else {
    const unzip = new Unzip((entry) => {
      // export.xml only; skip export_cda.xml, workout routes and ECGs.
      if (!/(^|\/)export\.xml$/.test(entry.name)) return;
      found = true;
      entry.ondata = (error, chunk, final) => {
        if (error) throw error;
        feed(chunk, final);
      };
      entry.start();
    });
    unzip.register(UnzipInflate);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        unzip.push(new Uint8Array(), true);
        break;
      }
      read += value.length;
      unzip.push(value);
      onProgress(read / file.size);
      // Let the UI breathe between chunks.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  if (!found) throw new Error("No export.xml in that file. In the Health app: profile picture → Export All Health Data, then pick export.zip.");
  const days = agg.finish();
  if (!days.length) throw new Error("No steps, sleep, heart rate or HRV found in that export.");
  await saveDays(days, "apple_health_export");
  return { days: days.length, records: agg.records };
}

export async function importHealthCsv(file: File): Promise<{ days: number }> {
  const days = parseHealthCsv(await file.text());
  if (!days.length) throw new Error("No rows with a YYYY-MM-DD day found.");
  return { days: await saveDays(days, "csv") };
}

export async function recentHealthDays(limit = 14): Promise<HealthRow[]> {
  const userId = await currentUserId();
  const rows = unwrap(
    await supabase.from("health_daily").select("day, steps, active_calories, distance_m, sleep_hours, resting_hr, hrv_ms, source, imported_at").eq("user_id", userId).order("day", { ascending: false }).limit(limit),
  );
  return (rows ?? []) as HealthRow[];
}

export async function deleteImportedHealth(): Promise<void> {
  const userId = await currentUserId();
  unwrap(await supabase.from("health_daily").delete().eq("user_id", userId).neq("source", "manual"));
}
