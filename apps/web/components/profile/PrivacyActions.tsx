"use client";

import { useMutation } from "@tanstack/react-query";
import { MapPinOff, UserX } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { SectionCard } from "@/components/ui/SectionCard";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { clearAllRoutes } from "@/lib/data/activities";
import { deleteMyAccount } from "@/lib/data/auth";

// Privacy controls that act on everything at once: route maps, and the whole account.
export function PrivacyActions() {
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const routes = useMutation({
    mutationFn: clearAllRoutes,
    onSuccess: (count) => toast(count ? `Removed ${count} route map${count > 1 ? "s" : ""}` : "No route maps to remove", "success"),
    onError: (error) => toast(error.message, "error"),
  });
  const account = useMutation({
    mutationFn: deleteMyAccount,
    onSuccess: () => window.location.replace("/login/"),
    onError: (error) => toast(error.message, "error"),
  });
  return (
    <SectionCard title="Privacy and data">
      <div className="space-y-2">
        <button
          className="press flex min-h-[48px] w-full items-center gap-3 rounded-xl border border-line px-3 text-left text-sm text-fg"
          disabled={routes.isPending}
          onClick={() => window.confirm("Remove the route map from every activity? Distance, time and pace are kept. This can't be undone.") && routes.mutate()}
        >
          <MapPinOff size={16} className="shrink-0 text-muted" />
          <span className="flex-1">{routes.isPending ? "Removing…" : "Remove all GPS route maps"}</span>
        </button>
        <button className="press flex min-h-[48px] w-full items-center gap-3 rounded-xl border border-line px-3 text-left text-sm text-fg" onClick={() => setDeleting(true)}>
          <UserX size={16} className="shrink-0 text-muted" />
          <span className="flex-1">Delete account</span>
        </button>
      </div>
      <Sheet open={deleting} onClose={() => setDeleting(false)} title="Delete account">
        <div className="space-y-3 pb-2 text-sm text-fg">
          <p>This permanently deletes your profile, workouts, meals, activities, body data, photos, posts, messages and coach history. It can&apos;t be undone. Export your data first if you want a copy.</p>
          <label className="block text-xs text-muted">
            Type DELETE to confirm
            <input value={typed} onChange={(event) => setTyped(event.target.value)} autoCapitalize="characters" className="mt-1 w-full rounded-xl border border-line bg-transparent px-3 py-2.5 text-base text-fg outline-none" />
          </label>
          <Button className="w-full" disabled={typed !== "DELETE" || account.isPending} onClick={() => account.mutate()}>
            {account.isPending ? "Deleting…" : "Delete my account"}
          </Button>
        </div>
      </Sheet>
    </SectionCard>
  );
}
