"use client";

import type { CoachMessage, FoodDraft } from "@fitos/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Send, Sparkles } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { DraftReview } from "@/components/nutrition/DraftReview";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { localDayKey } from "@/lib/data/base";
import { addToPlan, type CoachActionCard, type CoachCard, coachHistory, coachStream, confirmCoachAction, confirmDraft, discardCoachAction, type FoodBreakdown, foodBreakdown } from "@/lib/data/nutrition";
import { defaultMealType } from "@/lib/logic/dashboard";
import { macrosFor, sumMacros } from "@/lib/logic/nutrition";

const QUICK_PROMPTS = ["What's left today?", "Log my breakfast", "I did 3x10 bench at 60 kg", "I ran 5 km in 28 min", "I weigh 77.5 kg today", "How was my week?"];

type Local = CoachMessage & { drafts?: FoodDraft[]; cards?: CoachCard[]; chips?: string[]; pending?: boolean; failed?: string };

export default function CoachPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [input, setInput] = useState("");
  const [local, setLocal] = useState<Local[]>([]);
  const [reviewing, setReviewing] = useState<FoodDraft | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const history = useQuery({ queryKey: ["coach-history"], queryFn: () => coachHistory() });
  const messages: Local[] = [...(history.data ?? []), ...local];

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end", behavior: messages.length > 1 ? "smooth" : "auto" });
  }, [messages.length]);

  // Prompts from the home screen arrive as ?q=: pre-fill only, nothing is sent until the user taps send.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setInput(q.slice(0, 1000));
  }, []);

  const invalidateLogs = () => {
    for (const key of ["meals", "nutrition-history", "workouts", "records", "exercise-history", "activities", "measurements", "progress", "recovery", "streak", "feed"]) void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const send = useMutation({
    mutationFn: (text: string) =>
      coachStream(text, (event) =>
        setLocal((current) =>
          current.map((m) =>
            m.pending ? (event.type === "tool" ? { ...m, chips: [...(m.chips ?? []), event.label] } : event.type === "reset" ? { ...m, content: "" } : { ...m, content: m.content + event.text }) : m,
          ),
        ),
      ),
    onMutate: (text) => {
      setInput("");
      setLocal((current) => [
        ...current,
        { id: `u-${Date.now()}`, role: "user", content: text, created_at: new Date().toISOString() },
        { id: `p-${Date.now()}`, role: "assistant", content: "", chips: [], created_at: new Date().toISOString(), pending: true },
      ]);
    },
    onSuccess: (result) => {
      setLocal((current) => {
        const chips = current.find((m) => m.pending)?.chips ?? [];
        return [
          ...current.filter((m) => !m.pending),
          { id: `a-${Date.now()}`, role: "assistant", content: result.reply, created_at: new Date().toISOString(), drafts: result.logged ? [] : result.drafts, cards: result.cards ?? [], chips },
        ];
      });
      if (result.logged) invalidateLogs();
      void queryClient.invalidateQueries({ queryKey: ["nutrition-history"] });
    },
    onError: (error, text) => {
      // Keep the question; the coach bubble says what went wrong and offers Retry.
      const busy = /busy|limit|429/i.test(error.message);
      const paused = /paused for today/i.test(error.message);
      setLocal((current) =>
        current.map((m) =>
          m.pending
            ? {
                ...m,
                pending: false,
                failed: text,
                content: paused
                  ? "You've used today's coach messages. They reset tomorrow; until then you can log food with search, barcode or manual entry."
                  : busy
                    ? "I'm getting a lot of requests right now (the free AI limit resets every minute). Tap Retry in a moment."
                    : `I couldn't answer that: ${error.message}`,
              }
            : m,
        ),
      );
    },
  });

  function submit(text: string) {
    const value = text.trim();
    if (value && !send.isPending) send.mutate(value);
  }

  // Retry a failed turn: drop the failed pair and send the same text again.
  function retry(text: string) {
    if (send.isPending) return;
    setLocal((current) => {
      const at = current.findIndex((m) => m.failed === text);
      return at > 0 ? current.filter((_, i) => i !== at && i !== at - 1) : current;
    });
    send.mutate(text);
  }

  return (
    <div className="flex flex-col pb-36">
      <div className="mb-4 flex items-center gap-3">
        <Link href="/" className="press flex h-11 w-11 items-center justify-center rounded-full text-muted" aria-label="Back to home">
          <ArrowLeft size={18} />
        </Link>
        <div>
          <p className="eyebrow">All-in-one</p>
          <h1 className="text-xl font-semibold text-fg">Coach</h1>
        </div>
      </div>

      <div className="flex-1 space-y-2.5">
        {history.isPending ? (
          <SkeletonList rows={4} height="h-12" />
        ) : history.isError ? (
          <ErrorState message={history.error.message} onRetry={() => void history.refetch()} />
        ) : messages.length === 0 ? (
          <EmptyState icon={<Sparkles size={20} />} title="Ask your coach anything" body="Food, training, runs or weight. Describe a meal, a workout, a run or a weigh-in and the coach drafts it. Nothing is saved until you tap Save." />
        ) : (
          messages.map((message) => {
            const mine = message.role === "user";
            return (
              <div key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[88%] rounded-[18px] px-3.5 py-2.5 ${mine ? "bg-max text-bg" : "border border-line bg-surface-1 text-fg"}`}>
                  {message.chips?.length ? (
                    <div className="mb-1.5 flex flex-wrap gap-1">
                      {message.chips.map((chip, i) => (
                        <span key={`${chip}${i}`} className="num rounded-full border border-line px-2 py-0.5 text-[10px] text-muted">
                          {chip}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {message.pending && !message.content ? (
                    <span className="inline-flex gap-1 py-1" aria-label="Coach is typing">
                      {[0, 1, 2].map((i) => (
                        <span key={i} className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-fg" style={{ animationDelay: `${i * 0.2}s` }} />
                      ))}
                    </span>
                  ) : (
                    <p className="selectable whitespace-pre-wrap text-sm leading-6">{richText(message.content)}</p>
                  )}
                  {message.failed ? (
                    <button className="press mt-2 inline-flex h-9 items-center rounded-full bg-max px-4 text-xs font-semibold text-bg" disabled={send.isPending} onClick={() => retry(message.failed!)}>
                      Retry
                    </button>
                  ) : null}
                  {(message.cards ?? []).map((card, i) => (
                    <CoachCardView key={i} card={card} onLogged={(text) => {
                      toast(text, "success");
                      invalidateLogs();
                    }} />
                  ))}
                  {(message.drafts ?? [])
                    .filter((draft) => draft.items.length)
                    .map((draft) => (
                      <MealDraftCard key={draft.analysis_id ?? draft.input_text} draft={draft} onReview={() => setReviewing(draft)} onLogged={() => invalidateLogs()} />
                    ))}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottom} />
      </div>

      {/* Pinned above the tab bar (fixed, not sticky: sticky floated mid-screen on short conversations). */}
      <div className="fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom))] z-20 mx-auto w-full max-w-phone space-y-2 px-3">
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {QUICK_PROMPTS.map((prompt) => (
            <button key={prompt} className="glass-chip press shrink-0 rounded-full px-3 py-1.5 text-xs text-fg" disabled={send.isPending} onClick={() => submit(prompt)}>
              {prompt}
            </button>
          ))}
        </div>
        <form
          className="glass flex gap-2 rounded-[26px] p-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            submit(input);
          }}
        >
          <input
            value={input}
            onChange={(event) => setInput(event.target.value.slice(0, 1000))}
            placeholder="Ask, or tell me what you ate, lifted or ran"
            enterKeyHint="send"
            className="min-w-0 flex-1 rounded-full bg-transparent px-3.5 py-2.5 text-base text-fg outline-none placeholder:text-muted"
          />
          <button type="submit" aria-label="Send" disabled={!input.trim() || send.isPending} className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-max text-bg transition-opacity disabled:opacity-30">
            <Send size={17} />
          </button>
        </form>
      </div>

      <Sheet open={reviewing !== null} onClose={() => setReviewing(null)} title="Review before saving">
        {reviewing ? (
          <DraftReview
            draft={reviewing}
            mealType={reviewing.meal_type ?? defaultMealType()}
            date={reviewing.date ?? localDayKey()}
            source="chat"
            onCancel={() => setReviewing(null)}
            onDone={(message) => {
              setReviewing(null);
              toast(message, "success");
              void queryClient.invalidateQueries({ queryKey: ["meals"] });
              void queryClient.invalidateQueries({ queryKey: ["nutrition-history"] });
            }}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

// Coach cards: meal options, plans, swaps, matches and breakdowns. Numbers are from the database; "Log this" saves them as shown.
function CoachCardView({ card, onLogged }: { card: CoachCard; onLogged: (message: string) => void }) {
  if (card.kind === "action") return <ActionCardView card={card} onLogged={onLogged} />;
  return <FoodCardView card={card} onLogged={onLogged} />;
}

// Workout, weigh-in and run drafts. Save writes them through the server (no AI call), so it works offline from the model.
function ActionCardView({ card, onLogged }: { card: CoachActionCard; onLogged: (message: string) => void }) {
  const toast = useToast();
  const [state, setState] = useState<"pending" | "saving" | "saved" | "discarded">("pending");
  const label = { workout: "Workout", weight: "Weigh-in", activity: "Activity" }[card.action.kind];
  async function save() {
    setState("saving");
    try {
      const result = await confirmCoachAction(card.action.id);
      if (!result.saved) throw new Error(result.error ?? "Couldn't save that.");
      setState("saved");
      onLogged(result.new_prs ? `${label} saved · ${result.new_prs} new PR${result.new_prs > 1 ? "s" : ""}` : `${label} saved`);
    } catch (error) {
      setState("pending");
      toast(error instanceof Error ? error.message : "Couldn't save that.", "error");
    }
  }
  return (
    <div className="mt-2 rounded-xl border border-line bg-bg/60 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">{label}</p>
        {state === "saved" ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-fg">
            <Check size={13} /> Saved
          </span>
        ) : state === "discarded" ? (
          <span className="text-[11px] text-muted">Discarded</span>
        ) : null}
      </div>
      <p className="mt-1 text-sm font-medium text-fg">{card.title}</p>
      <ul className="num mt-1 space-y-0.5 text-[11px] text-muted">
        {card.action.lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {state === "pending" || state === "saving" ? (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <Button variant="secondary" className="px-2 py-1.5 text-xs" disabled={state === "saving"} onClick={() => {
            setState("discarded");
            void discardCoachAction(card.action.id).catch(() => undefined);
          }}>
            Discard
          </Button>
          <Button className="px-2 py-1.5 text-xs" disabled={state === "saving"} onClick={() => void save()}>
            {state === "saving" ? "Saving…" : "Save"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function FoodCardView({ card, onLogged }: { card: Exclude<CoachCard, CoachActionCard>; onLogged: (message: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [breakdown, setBreakdown] = useState<FoodBreakdown | null>(null);
  async function run(key: string, task: () => Promise<string>) {
    setBusy(key);
    try {
      onLogged(await task());
    } catch (error) {
      onLogged(error instanceof Error ? error.message : "That didn't work.");
    } finally {
      setBusy(null);
    }
  }
  const log = (key: string, items: FoodDraft["items"], meal = defaultMealType()) =>
    run(key, async () => {
      const result = await confirmDraft({ analysis_id: null, meal_type: meal, date: localDayKey(), source: "chat", items });
      return `Logged ${result.logged} item${result.logged === 1 ? "" : "s"} to ${meal}`;
    });
  const plan = (key: string, title: string, items: FoodDraft["items"], meal = defaultMealType()) => run(key, async () => (await addToPlan(title, meal, items), "Added to your plan"));
  const showBreakdown = (key: string, foodId: string) => run(key, async () => (setBreakdown(await foodBreakdown(foodId)), "Breakdown ready"));
  const pill = "press min-h-[36px] rounded-full border border-line px-3 text-xs text-fg disabled:opacity-40";
  const primary = "press min-h-[36px] rounded-full bg-max px-3 text-xs font-semibold text-bg disabled:opacity-40";
  const totalsText = (t: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }) => `${t.kcal} kcal · P${t.protein_g} C${t.carbs_g} F${t.fat_g}`;

  if (card.kind === "review") {
    return (
      <div className="mt-2 rounded-[14px] border border-line p-3 text-xs leading-5 text-fg/90">
        <p className="eyebrow mb-1">{card.title}</p>
        {card.body}
      </div>
    );
  }
  if (card.kind === "breakdown" || breakdown) {
    const b = (breakdown ?? card.data) as FoodBreakdown;
    const micros = Object.entries(b.nutrients.micros ?? {}).filter(([k]) => !["sugar_g", "sat_fat_g"].includes(k));
    return (
      <div className="mt-2 rounded-[14px] border border-line bg-bg p-3 text-xs text-fg">
        <p className="text-sm font-semibold">{b.name}</p>
        <p className="text-muted">
          {b.portion} · {b.source ?? b.tier}
          {b.check_values ? " · check values" : ""}
        </p>
        <p className="num mt-1">{totalsText(b.nutrients)} · fibre {b.nutrients.fibre_g} g{b.nutrients.sugar_g != null ? ` · sugar ${b.nutrients.sugar_g} g` : ""}{b.nutrients.sat_fat_g != null ? ` · sat fat ${b.nutrients.sat_fat_g} g` : ""}</p>
        {micros.length ? <p className="num mt-1 text-muted">{micros.map(([k, v]) => `${k.replace(/_(mg|ug)$/, "")} ${v}${k.endsWith("_ug") ? " µg" : " mg"}`).join(" · ")}</p> : null}
        {b.ingredients?.length ? <p className="mt-1 text-muted">{b.ingredients.map((i) => `${i.name} ${i.grams} g`).join(", ")}</p> : null}
        {breakdown ? (
          <button className={`${pill} mt-2`} onClick={() => setBreakdown(null)}>
            Close
          </button>
        ) : null}
      </div>
    );
  }
  if (card.kind === "foods") {
    const foods = (card.data ?? []) as Array<{ food_id: string; name: string; portion: string; per_portion: { kcal: number; protein_g: number; carbs_g: number; fat_g: number } }>;
    return (
      <div className="mt-2 space-y-2">
        {foods.map((f) => (
          <div key={f.food_id} className="rounded-[14px] border border-line bg-bg p-3">
            <p className="text-sm font-semibold tracking-tight">{f.name}</p>
            <p className="num text-[11px] text-muted">
              {f.portion} · {totalsText(f.per_portion)}
            </p>
            <div className="mt-2 flex gap-2">
              <button className={pill} disabled={busy !== null} onClick={() => void showBreakdown(f.food_id, f.food_id)}>
                See breakdown
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (card.kind === "swaps") {
    const d = card.data as { food: { name: string; portion: string; nutrients: { kcal: number } }; swaps: Array<{ food_id: string; name: string; portion: string; nutrients: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }; delta: Record<string, number | null> }> };
    return (
      <div className="mt-2 space-y-2">
        {d.swaps.map((s) => (
          <div key={s.food_id} className="rounded-[14px] border border-line bg-bg p-3">
            <p className="text-sm font-semibold tracking-tight">{s.name}</p>
            <p className="num text-[11px] text-muted">
              {s.portion} · {totalsText(s.nutrients)}
            </p>
            <p className="num text-[11px] text-fg/80">
              vs {d.food.name}: {Object.entries(s.delta).filter(([, v]) => v !== null && v !== 0).map(([k, v]) => `${(v as number) > 0 ? "+" : ""}${v} ${k.replace(/_g$/, " g").replace(/_mg$/, " mg").replace("kcal", "kcal")}`).join(" · ")}
            </p>
            <div className="mt-2 flex gap-2">
              <button className={primary} disabled={busy !== null} onClick={() => void showBreakdown(s.food_id, s.food_id)}>
                Swap: see breakdown
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  }
  const rows =
    card.kind === "options"
      ? (card.options ?? []).map((o, i) => ({ key: `o${i}`, title: o.title, sub: o.why, items: o.items, totals: o.totals, meal: undefined as FoodDraft["meal_type"] | undefined }))
      : (card.plan?.meals ?? []).map((m) => ({ key: m.meal, title: m.meal, sub: m.items.map((i) => `${i.unit === "g" ? `${i.grams} g` : `${i.quantity} ${i.unit}`} ${i.name}`).join(" · "), items: m.items, totals: m.totals, meal: m.meal }));
  return (
    <div className="mt-2 space-y-2">
      {card.kind === "plan" && card.plan ? (
        <p className="num text-[11px] text-muted">
          {card.days?.length ? `Week plan saved · day 1: ` : "Day: "}
          {totalsText(card.plan.totals)}
        </p>
      ) : null}
      {rows.map((row) => (
        <div key={row.key} className="rounded-[14px] border border-line bg-bg p-3">
          <p className="text-sm font-semibold capitalize tracking-tight">{row.title}</p>
          <p className="mt-0.5 text-xs leading-5 text-muted">{row.sub}</p>
          <p className="num mt-1 text-[11px] text-fg/80">{totalsText(row.totals)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={primary} disabled={busy !== null || !row.items.length} onClick={() => void log(row.key, row.items, row.meal ?? undefined)}>
              {busy === row.key ? "Logging…" : "Log this"}
            </button>
            {card.kind === "options" ? (
              <button className={pill} disabled={busy !== null} onClick={() => void plan(`${row.key}p`, row.title, row.items)}>
                Add to plan
              </button>
            ) : null}
            {row.items[0]?.food_id ? (
              <button className={pill} disabled={busy !== null} onClick={() => void showBreakdown(`${row.key}b`, row.items[0].food_id!)}>
                See breakdown
              </button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

// Coach replies are plain text, but older ones (and the odd slip) contain **bold**: show it as bold, never as asterisks.
function richText(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part.replace(/\*\*/g, "")));
}

// A meal the coach drafted: log it exactly as shown in one tap, or open the full review to change portions.
function MealDraftCard({ draft, onReview, onLogged }: { draft: FoodDraft; onReview: () => void; onLogged: () => void }) {
  const toast = useToast();
  const [state, setState] = useState<"pending" | "saving" | "saved">("pending");
  const totals = sumMacros(draft.items.map(macrosFor));
  const meal = draft.meal_type ?? defaultMealType();
  async function log() {
    setState("saving");
    try {
      await confirmDraft({ analysis_id: draft.analysis_id, meal_type: meal, date: draft.date ?? localDayKey(), source: "chat", items: draft.items });
      setState("saved");
      toast(`Logged to ${meal}`, "success");
      onLogged();
    } catch (error) {
      setState("pending");
      toast(error instanceof Error ? error.message : "Couldn't log that.", "error");
    }
  }
  return (
    <div className="mt-2 rounded-xl border border-line bg-bg/60 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Meal · {meal}</p>
        {state === "saved" ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-fg">
            <Check size={13} /> Logged
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-sm font-medium text-fg">{draft.items.map((i) => i.name).join(", ")}</p>
      <p className="num mt-0.5 text-[11px] text-muted">
        {Math.round(totals.kcal)} kcal · {totals.protein_g} g protein · {Math.round(draft.items.reduce((t, i) => t + i.grams, 0))} g
      </p>
      {state !== "saved" ? (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <Button variant="secondary" className="px-2 py-1.5 text-xs" disabled={state === "saving"} onClick={onReview}>
            Review and edit
          </Button>
          <Button className="px-2 py-1.5 text-xs" disabled={state === "saving"} onClick={() => void log()}>
            {state === "saving" ? "Logging…" : "Log it"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
