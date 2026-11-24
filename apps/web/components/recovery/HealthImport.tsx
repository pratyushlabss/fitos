"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { SectionCard } from "@/components/ui/SectionCard";
import { useToast } from "@/components/ui/Toast";
import { deleteImportedHealth, importAppleHealth, importHealthCsv, recentHealthDays } from "@/lib/data/health";

const SOURCE: Record<string, string> = { apple_health_export: "Apple Health file", csv: "CSV", manual: "Manual" };

// Health data from files: the web can't read HealthKit live, but it can read the export the user makes.
export function HealthImport() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const appleInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const days = useQuery({ queryKey: ["health-days"], queryFn: () => recentHealthDays(14) });
  const done = (message: string) => {
    setProgress(null);
    toast(message, "success");
    void queryClient.invalidateQueries({ queryKey: ["health-days"] });
  };
  const apple = useMutation({
    mutationFn: (file: File) => importAppleHealth(file, (f) => setProgress(f)),
    onSuccess: (r) => done(`Imported ${r.days} days from ${r.records.toLocaleString()} records`),
    onError: (error) => {
      setProgress(null);
      toast(error.message, "error");
    },
  });
  const csv = useMutation({ mutationFn: importHealthCsv, onSuccess: (r) => done(`Imported ${r.days} days`), onError: (error) => toast(error.message, "error") });
  const clear = useMutation({ mutationFn: deleteImportedHealth, onSuccess: () => done("Imported health data removed"), onError: (error) => toast(error.message, "error") });
  const busy = apple.isPending || csv.isPending;

  return (
    <SectionCard title="Health data">
      <p className="text-xs leading-5 text-muted">
        Import steps, sleep, resting heart rate and HRV from your Apple Health export (Health app → your picture → Export All Health Data → export.zip) or a CSV. The file is read on this phone; only one summary row per day is saved.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" className="gap-2 text-xs" disabled={busy} onClick={() => appleInput.current?.click()}>
          <FileUp size={15} /> Apple Health
        </Button>
        <Button variant="secondary" className="gap-2 text-xs" disabled={busy} onClick={() => csvInput.current?.click()}>
          <FileUp size={15} /> CSV
        </Button>
      </div>
      <input ref={appleInput} type="file" accept=".zip,.xml,application/zip,text/xml" className="hidden" onChange={(e) => e.target.files?.[0] && apple.mutate(e.target.files[0])} />
      <input ref={csvInput} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && csv.mutate(e.target.files[0])} />
      {progress !== null ? (
        <div className="mt-3" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Reading export">
          <div className="h-1.5 rounded-full bg-surface-3">
            <div className="h-full rounded-full bg-max transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <p className="num mt-1 text-[11px] text-muted">Reading… {Math.round(progress * 100)}%</p>
        </div>
      ) : null}
      <p className="mt-2 text-[11px] text-muted">CSV columns: day (YYYY-MM-DD), steps, active_calories, distance_km, sleep_hours, resting_hr, hrv_ms.</p>

      {days.data?.length ? (
        <>
          <div className="mt-4 overflow-x-auto">
            <table className="num w-full text-left text-[11px]">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 font-normal">Day</th>
                  <th className="py-1 text-right font-normal">Steps</th>
                  <th className="py-1 text-right font-normal">Sleep</th>
                  <th className="py-1 text-right font-normal">RHR</th>
                  <th className="py-1 text-right font-normal">HRV</th>
                </tr>
              </thead>
              <tbody className="text-fg">
                {days.data.map((d) => (
                  <tr key={d.day} className="border-t border-line">
                    <td className="py-1.5">
                      {d.day.slice(5)} <span className="text-muted">· {SOURCE[d.source] ?? d.source}</span>
                    </td>
                    <td className="py-1.5 text-right">{d.steps?.toLocaleString() ?? "–"}</td>
                    <td className="py-1.5 text-right">{d.sleep_hours != null ? `${d.sleep_hours}h` : "–"}</td>
                    <td className="py-1.5 text-right">{d.resting_hr ?? "–"}</td>
                    <td className="py-1.5 text-right">{d.hrv_ms != null ? `${d.hrv_ms} ms` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-muted">HRV is Apple Watch SDNN; don&apos;t compare it with RMSSD from other devices.</p>
          <button className="press mt-2 inline-flex min-h-[36px] items-center gap-1.5 text-[11px] text-muted" disabled={clear.isPending} onClick={() => window.confirm("Remove all imported health data?") && clear.mutate()}>
            <Trash2 size={12} /> Remove imported data
          </button>
        </>
      ) : null}
    </SectionCard>
  );
}
