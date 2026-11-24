"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { type ReportReason, reportContent } from "@/lib/data/social";

const REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: "spam", label: "Spam" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "misinformation", label: "Harmful health advice" },
  { value: "other", label: "Something else" },
];

// Saved to the reports table (one per user and item). The reported person isn't told who reported them.
export function ReportSheet({ target, onClose }: { target: { type: "post" | "comment" | "user"; id: string } | null; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const send = useMutation({
    mutationFn: () => reportContent(target!.type, target!.id, reason!, details),
    onSuccess: () => {
      toast("Thanks. We'll review it.", "success");
      setReason(null);
      setDetails("");
      onClose();
    },
    onError: (error) => toast(error.message, "error"),
  });
  return (
    <Sheet open={target !== null} onClose={onClose} title={`Report ${target?.type ?? ""}`}>
      <div className="space-y-2 pb-2">
        {REASONS.map((r) => (
          <button
            key={r.value}
            className={`press w-full rounded-xl border p-3 text-left text-sm ${reason === r.value ? "border-fg bg-surface-2 font-semibold text-fg" : "border-line text-fg"}`}
            aria-pressed={reason === r.value}
            onClick={() => setReason(r.value)}
          >
            {r.label}
          </button>
        ))}
        <textarea
          value={details}
          onChange={(event) => setDetails(event.target.value.slice(0, 500))}
          placeholder="Anything else we should know? (optional)"
          rows={2}
          className="w-full rounded-xl border border-line bg-transparent px-3 py-2 text-base text-fg outline-none placeholder:text-muted"
        />
        <Button className="w-full" disabled={!reason || send.isPending} onClick={() => send.mutate()}>
          {send.isPending ? "Sending…" : "Send report"}
        </Button>
      </div>
    </Sheet>
  );
}
