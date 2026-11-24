import { AiError, chat, chatStream, type ChatMessage, type ToolDef } from "./ai.ts";
import { type ActionCard, type ActionKind, confirmAction, draftActivity, draftWeight, draftWorkout, linesFor } from "./coach_actions.ts";
import { COACH_PROMPT, TOOL_RULES } from "./coach_prompt.ts";
import { collectFacts, stripNumbers, tagEstimates, untracedNumbers } from "./grounding.ts";
import { embed, toVector } from "./embed.ts";
import { type Change, compute, explainFood, foodBreakdown, isEstimate, lookupFood, nutrientGaps, suggestSwaps, type SwapGoal, tweakDish, usualPortion } from "./coach_tools.ts";
import { analyzeText, confirmDraft, type Ctx, type Draft, type DraftItem, localDate, type MealType, macrosFor, type Per100, searchFoods } from "./pipeline.ts";

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required }) as ToolDef["parameters"];
const DATE = { type: "string", description: "YYYY-MM-DD" };
const DIET = { type: "string", enum: ["any", "veg", "nonveg"] };
const MEAL = { type: "string", enum: ["breakfast", "lunch", "dinner", "snacks"] };

export const TOOLS: ToolDef[] = [
  { name: "get_day_summary", description: "Exact totals, targets, remaining and logged items for one day.", parameters: obj({ date: DATE }) },
  { name: "get_history", description: "Daily totals between two dates (max 31 days).", parameters: obj({ from: DATE, to: DATE }, ["from", "to"]) },
  { name: "get_workouts", description: "Recent workouts with volume and duration, plus recent PRs.", parameters: obj({ limit: { type: "integer" } }) },
  { name: "get_weight_trend", description: "Weigh-ins over the last 30 days: latest, 7-day average, change per week.", parameters: obj({}) },
  { name: "get_targets", description: "Calorie and macro targets, estimated TDEE, and today's training bonus.", parameters: obj({}) },
  { name: "search_foods", description: "Foods in the database with per-100 g macros and servings.", parameters: obj({ q: { type: "string" } }, ["q"]) },
  { name: "draft_log", description: "Turn food the user ate into a draft. Nothing is saved until confirm_log.", parameters: obj({ text: { type: "string" }, meal_type: MEAL, date: DATE }, ["text"]) },
  { name: "confirm_log", description: "Save a draft after the user said yes in a later message.", parameters: obj({ draft_id: { type: "string" } }, ["draft_id"]) },
  { name: "suggest_meals", description: "3 meal options with exact macros that fit what's left today, from the user's own foods first.", parameters: obj({ meal_type: MEAL, diet: DIET, cuisine: { type: "string" }, kcal: { type: "number", description: "optional kcal budget for this meal" }, protein_g: { type: "number", description: "optional protein to cover" } }) },
  { name: "plan_day", description: "A full day of meals hitting targets within ±5% kcal and ±10 g protein, using foods the user eats.", parameters: obj({ diet: DIET, kcal: { type: "number" }, protein_g: { type: "number" } }) },
  { name: "weekly_review", description: "This week's averages vs targets, adherence, protein days, weight change, training, one win, one focus.", parameters: obj({}) },
  { name: "lookup_food", description: "Find a food: top 3 matches with tier, source and values for the user's usual portion. Use before quoting any food's numbers.", parameters: obj({ query: { type: "string" } }, ["query"]) },
  { name: "explain_food", description: "What a food is (regional names understood), typical portion, macros per portion, source and tier.", parameters: obj({ query: { type: "string" } }, ["query"]) },
  { name: "food_breakdown", description: "Full nutrients for a food_id at grams (default: usual portion), incl. fibre, sugar, sat fat, sodium, iron, calcium, potassium, vitamin C; recipe dishes list ingredients.", parameters: obj({ food_id: { type: "string" }, grams: { type: "number" } }, ["food_id"]) },
  {
    name: "tweak_dish",
    description: "Recompute a recipe dish with changes from its ingredients, e.g. half the ghee, add 50 g paneer, brown rice instead of rice. Returns before/after.",
    parameters: obj({
      food_id: { type: "string" },
      grams: { type: "number" },
      changes: { type: "array", items: { type: "object", properties: { ingredient: { type: "string" }, action: { type: "string", enum: ["scale", "remove", "add", "replace"] }, factor: { type: "number" }, grams: { type: "number" }, with: { type: "string" } }, required: ["ingredient", "action"] } },
    }, ["food_id", "changes"]),
  },
  { name: "suggest_swaps", description: "3 swaps from the database in the same category or cuisine that are better for a goal, with exact deltas.", parameters: obj({ food_id: { type: "string" }, goal: { type: "string", enum: ["more_protein", "less_fat", "more_fibre", "less_sodium", "fewer_kcal"] } }, ["food_id", "goal"]) },
  { name: "nutrient_gaps", description: "Average fibre, protein, iron, calcium, sodium and sugar over 7 or 14 days against reference targets; top 2 gaps with foods that close them.", parameters: obj({ days: { type: "integer", enum: [7, 14] } }) },
  { name: "plan_week", description: "Seven days of meals hitting targets, respecting veg days, dislikes and the user's usual foods. Saved for one-tap logging.", parameters: obj({ diet: DIET, kcal: { type: "number" }, protein_g: { type: "number" } }) },
  {
    name: "draft_workout",
    description: "Turn a strength workout the user did into a draft (exercises with sets of reps and kg). Nothing is saved until confirm_action.",
    parameters: obj({
      title: { type: "string" },
      date: DATE,
      exercises: { type: "array", items: { type: "object", properties: { name: { type: "string" }, sets: { type: "array", items: { type: "object", properties: { reps: { type: "integer" }, weight_kg: { type: "number" }, rpe: { type: "number" } } } } }, required: ["name", "sets"] } },
    }, ["exercises"]),
  },
  { name: "draft_weight", description: "Draft a body-weight weigh-in in kg. Nothing is saved until confirm_action.", parameters: obj({ weight_kg: { type: "number" }, date: DATE }, ["weight_kg"]) },
  { name: "draft_activity", description: "Draft a run, ride, walk or hike (distance in km and/or duration in minutes). Nothing is saved until confirm_action.", parameters: obj({ sport: { type: "string", enum: ["run", "ride", "walk", "hike", "other"] }, distance_km: { type: "number" }, duration_min: { type: "number" }, title: { type: "string" }, date: DATE }, ["sport"]) },
  { name: "confirm_action", description: "Save a workout, weigh-in or activity draft after the user said yes in a later message.", parameters: obj({ draft_id: { type: "string" } }, ["draft_id"]) },
  { name: "save_memory", description: "Store a lasting preference the user stated about themselves.", parameters: obj({ note: { type: "string" } }, ["note"]) },
];

// Tool definitions are ~2,100 of the ~2,300 tokens in every model call. Sending only the groups a message needs
// keeps each call small, so a conversation stays inside the provider's tokens-per-minute limit.
const TOOL_GROUPS: Array<{ tools: string[]; match: RegExp | null }> = [
  { tools: ["get_day_summary", "get_targets", "lookup_food", "save_memory", "confirm_log", "confirm_action"], match: null },
  { tools: ["draft_workout", "get_workouts"], match: /\b(workout|bench|squat|deadlift|press|curl|row|pull ?ups?|push ?ups?|lunges?|sets?|reps?|\d+\s*x\s*\d+|lift(ed|ing)?|gym|train(ed|ing)?|pr|exercise|muscle)\b/i },
  { tools: ["draft_activity"], match: /\b(ran|run|running|jog(ged)?|walk(ed)?|ride|rode|cycl(ed|ing)|bike|hike|hiked|km|kms|mile|miles|steps|cardio)\b/i },
  { tools: ["draft_weight", "get_weight_trend"], match: /\b(weigh(ed|t|ing)?|scale|body ?fat|lost|gain(ed)?)\b/i },
  { tools: ["plan_day", "plan_week", "weekly_review", "get_history"], match: /\b(plan|week|weekly|tomorrow|review|yesterday|history|progress|trend|month|last \w+day|since)\b/i },
  {
    tools: ["search_foods", "draft_log", "explain_food", "food_breakdown", "tweak_dish", "suggest_swaps", "suggest_meals", "nutrient_gaps"],
    match: /\b(ate|eat|eating|had|food|meal|breakfast|lunch|dinner|snack|protein|calorie|kcal|carb|carbs|fat|fibre|fiber|sugar|sodium|iron|calcium|vitamin|cook|recipe|dish|swap|healthier|lighter|log|what is|katori|roti|dal|rice|paneer|egg|chicken)\b/i,
  },
];

export function toolsFor(texts: string[]): ToolDef[] {
  const joined = texts.join(" \n ");
  const names = new Set(TOOL_GROUPS[0].tools);
  let matched = false;
  for (const group of TOOL_GROUPS.slice(1)) {
    if (group.match && group.match.test(joined)) {
      group.tools.forEach((t) => names.add(t));
      matched = true;
    }
  }
  // Nothing specific: food is the coach's main job.
  if (!matched) TOOL_GROUPS[TOOL_GROUPS.length - 1].tools.forEach((t) => names.add(t));
  return TOOLS.filter((t) => names.has(t.name));
}

export const TOOL_LABELS: Record<string, string> = {
  draft_workout: "drafted your workout",
  draft_weight: "drafted your weigh-in",
  draft_activity: "drafted your activity",
  confirm_action: "saved it",
  get_day_summary: "checked today's log",
  get_history: "looked at your history",
  get_workouts: "checked your workouts",
  get_weight_trend: "checked your weight trend",
  get_targets: "checked your targets",
  search_foods: "searched foods",
  draft_log: "drafted a log",
  confirm_log: "logged it",
  suggest_meals: "picked meal options",
  plan_day: "planned a day",
  plan_week: "planned a week",
  lookup_food: "looked up the food",
  explain_food: "looked up the food",
  food_breakdown: "checked the breakdown",
  tweak_dish: "recalculated the dish",
  suggest_swaps: "found swaps",
  nutrient_gaps: "checked nutrient gaps",
  weekly_review: "reviewed your week",
  save_memory: "saved a note",
};

// ---------- deterministic helpers ----------

const r1 = (x: number) => Math.round(x * 10) / 10;
const num = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const at = (per100: Per100, grams: number): Per100 => ({
  kcal: (per100.kcal * grams) / 100,
  protein_g: (per100.protein_g * grams) / 100,
  carbs_g: (per100.carbs_g * grams) / 100,
  fat_g: (per100.fat_g * grams) / 100,
  fibre_g: (per100.fibre_g * grams) / 100,
});
const sum = (list: Per100[]): Per100 => list.reduce((a, b) => ({ kcal: a.kcal + b.kcal, protein_g: a.protein_g + b.protein_g, carbs_g: a.carbs_g + b.carbs_g, fat_g: a.fat_g + b.fat_g, fibre_g: a.fibre_g + b.fibre_g }), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 });
const rounded = (m: Per100) => ({ kcal: Math.round(m.kcal), protein_g: r1(m.protein_g), carbs_g: r1(m.carbs_g), fat_g: r1(m.fat_g), fibre_g: r1(m.fibre_g) });

type Profile = { calorie_target: number; protein_target_g: number; carbs_target_g: number; fat_target_g: number; goal: string | null; sex: string | null; birth_year: number | null; tdee_estimate: number | null; height_cm: number | null; timezone: string | null };

async function profileOf(ctx: Ctx): Promise<Profile> {
  const { data } = await ctx.user.from("profiles").select("calorie_target, protein_target_g, carbs_target_g, fat_target_g, goal, sex, birth_year, tdee_estimate, height_cm, timezone").eq("id", ctx.userId!).single();
  return data as Profile;
}

async function trainedMinutesToday(ctx: Ctx, today: string): Promise<number> {
  const { data } = await ctx.user.from("workouts").select("started_at, completed_at").eq("user_id", ctx.userId!).not("completed_at", "is", null).gte("started_at", `${today}T00:00:00`).limit(5);
  return ((data ?? []) as Array<{ started_at: string; completed_at: string }>).reduce((s, w) => s + Math.max(0, (Date.parse(w.completed_at) - Date.parse(w.started_at)) / 60000), 0);
}

async function targets(ctx: Ctx, today: string) {
  const p = await profileOf(ctx);
  const bonus = Math.min(60, Math.round(await trainedMinutesToday(ctx, today)));
  return { kcal: p.calorie_target + bonus * 4, protein_g: p.protein_target_g, carbs_g: p.carbs_target_g + bonus, fat_g: p.fat_target_g, training_bonus_carbs_g: bonus, tdee_estimate: p.tdee_estimate, goal: p.goal };
}

async function daySummary(ctx: Ctx, date: string) {
  const [daily, meals, t] = await Promise.all([
    ctx.user.from("nutrition_daily").select("kcal, protein_g, carbs_g, fat_g, fibre_g").eq("user_id", ctx.userId!).eq("log_date", date).maybeSingle(),
    ctx.user.from("meals").select("meal_type, meal_items(name, amount_grams, calories, protein_g)").eq("user_id", ctx.userId!).eq("log_date", date),
    targets(ctx, date),
  ]);
  const totals = (daily.data ?? { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 }) as Record<string, number>;
  const eaten = { kcal: Math.round(num(totals.kcal)), protein_g: r1(num(totals.protein_g)), carbs_g: r1(num(totals.carbs_g)), fat_g: r1(num(totals.fat_g)), fibre_g: r1(num(totals.fibre_g)) };
  return {
    date,
    eaten,
    targets: { kcal: t.kcal, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g },
    remaining: { kcal: t.kcal - eaten.kcal, protein_g: r1(t.protein_g - eaten.protein_g), carbs_g: r1(t.carbs_g - eaten.carbs_g), fat_g: r1(t.fat_g - eaten.fat_g) },
    meals: ((meals.data ?? []) as Array<{ meal_type: string; meal_items: Array<{ name: string; amount_grams: number; calories: number; protein_g: number }> }>).map((m) => ({
      meal: m.meal_type,
      items: m.meal_items.map((i) => `${i.name} ${Math.round(num(i.amount_grams))}g ${Math.round(num(i.calories))}kcal ${r1(num(i.protein_g))}gP`),
    })),
  };
}

// ---------- food pool for suggestions and plans: the user's foods first, then verified staples ----------

type PoolFood = { food_id: string | null; name: string; per100: Per100; unit: string; unitGrams: number; uses: number; own: boolean; tier: string | null };
const MEAT = /\b(chicken|mutton|lamb|beef|pork|fish|prawn|shrimp|egg|tuna|salmon|bacon|ham|sausage|keema)\b/i;
const STAPLE = /\b(rice|roti|chapati|phulka|paratha|bread|oats|poha|upma|idli|dosa|potato|quinoa|millet|banana|apple|pasta|noodle)\b/i;

async function memoryNotes(ctx: Ctx): Promise<string[]> {
  const { data } = await ctx.user.from("coach_memory").select("note").eq("user_id", ctx.userId!).order("created_at", { ascending: false }).limit(20);
  return ((data ?? []) as Array<{ note: string }>).map((m) => m.note);
}

function dislikes(notes: string[]): RegExp | null {
  const words = notes.flatMap((n) => [...n.matchAll(/\b(?:hate|hates|dislike|dislikes|allergic to|avoid|don't eat|dont eat)\s+([a-z ]{3,20})/gi)].map((m) => m[1].trim().split(" ")[0]));
  const clean = words.map((w) => w.replace(/[^a-z]/gi, "")).filter(Boolean);
  return clean.length ? new RegExp(`\\b(${clean.join("|")})`, "i") : null;
}


export function vegOnDay(notes: string[], weekday: string): boolean {
  return notes.some((n) => /\bvegetarian|vegan|\bveg\b/i.test(n) && (!/\bon\s+\w+days?\b/i.test(n) || new RegExp(weekday, "i").test(n)));
}

const LOGGABLE_UNITS = ["roti", "katori", "ladle", "piece", "plate", "cup", "tbsp", "serving"];
const UNIT_RANK = ["piece", "roti", "katori", "plate", "cup", "glass", "ladle", "tbsp", "scoop", "serving"];

// The user's frequent foods first, then recipe_calculated dishes, then lab_verified foods. Each carries a real unit.
async function foodPool(ctx: Ctx, diet: string, cuisine: string | null, weekday?: string): Promise<PoolFood[]> {
  const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const [mine, verified, notes, profile] = await Promise.all([
    ctx.user.from("meal_items").select("name, food_id, amount_grams, calories, protein_g, carbs_g, fat_g, fibre_g, meals!inner(user_id, log_date)").eq("meals.user_id", ctx.userId!).gte("meals.log_date", since).gt("amount_grams", 0).limit(500),
    ctx.user.from("foods").select("id, name, cuisine, tier, food_nutrition(calories, protein_g, carbs_g, fat_g, fiber_g), food_servings(unit, grams)").is("owner_id", null).in("tier", ["recipe_calculated", "lab_verified"]).limit(600),
    memoryNotes(ctx),
    profileOf(ctx),
  ]);
  const byName = new Map<string, { food_id: string | null; name: string; uses: number; g: number; m: Per100 }>();
  for (const row of (mine.data ?? []) as Array<Record<string, unknown>>) {
    const key = String(row.name).toLowerCase();
    if (/^(oil|ghee|butter) for /.test(key)) continue;
    const e = byName.get(key) ?? { food_id: (row.food_id as string) ?? null, name: String(row.name), uses: 0, g: 0, m: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fibre_g: 0 } };
    e.uses += 1;
    e.g += num(row.amount_grams);
    e.m = sum([e.m, { kcal: num(row.calories), protein_g: num(row.protein_g), carbs_g: num(row.carbs_g), fat_g: num(row.fat_g), fibre_g: num(row.fibre_g) }]);
    byName.set(key, e);
  }
  const ownIds = [...byName.values()].map((e) => e.food_id).filter((x): x is string => Boolean(x));
  const { data: ownServings } = ownIds.length ? await ctx.user.from("food_servings").select("food_id, unit, grams").in("food_id", ownIds) : { data: [] };
  const unitFor = (servings: Array<{ unit: string; grams: number }>, fallback: number) => {
    const s = servings.filter((x) => x.unit !== "g" && num(x.grams) > 0).sort((a, b) => UNIT_RANK.indexOf(a.unit) - UNIT_RANK.indexOf(b.unit))[0];
    return s ? { unit: s.unit, unitGrams: num(s.grams) } : { unit: "serving", unitGrams: Math.max(20, Math.round(fallback)) };
  };
  const pool: PoolFood[] = [...byName.values()].filter((e) => e.g > 0).map((e) => ({
    food_id: e.food_id,
    name: e.name,
    per100: at(e.m, 10000 / e.g),
    ...unitFor(((ownServings ?? []) as Array<{ food_id: string; unit: string; grams: number }>).filter((x) => x.food_id === e.food_id), e.g / e.uses),
    uses: e.uses,
    own: true,
    tier: "user",
  }));
  const rows = (verified.data ?? []) as Array<{ id: string; name: string; cuisine: string | null; tier: string; food_nutrition: Array<Record<string, number>> | Record<string, number>; food_servings: Array<{ unit: string; grams: number }> }>;
  rows.sort((a, b) => (a.tier === b.tier ? 0 : a.tier === "recipe_calculated" ? -1 : 1));
  for (const f of rows) {
    if (byName.has(f.name.toLowerCase())) continue;
    const n = Array.isArray(f.food_nutrition) ? f.food_nutrition[0] : f.food_nutrition;
    if (!n || !num(n.calories)) continue;
    if (cuisine && f.cuisine && /indian/i.test(cuisine) !== /indian/i.test(f.cuisine) && !/western|other/i.test(f.cuisine)) continue;
    pool.push({ food_id: f.id, name: f.name, per100: { kcal: num(n.calories), protein_g: num(n.protein_g), carbs_g: num(n.carbs_g), fat_g: num(n.fat_g), fibre_g: num(n.fiber_g) }, ...unitFor(f.food_servings ?? [], 100), uses: 0, own: false, tier: f.tier });
  }
  const day = weekday ?? new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: profile?.timezone ?? "UTC" }).format(new Date());
  const veg = diet === "veg" || (diet !== "nonveg" && vegOnDay(notes, day));
  const avoid = dislikes(notes);
  return pool.filter((f) => f.per100.kcal > 0 && (!veg || !MEAT.test(f.name)) && (!avoid || !avoid.test(f.name)));
}

export type Option = { title: string; why: string; items: DraftItem[]; totals: ReturnType<typeof rounded> };

const half = (x: number) => Math.round(x * 2) / 2;
const isProtein = (f: { per100: Per100 }) => (f.per100.protein_g * 4) / Math.max(f.per100.kcal, 1) >= 0.22;
const unitWord = (qty: number, unit: string) => (unit === "piece" || unit === "serving" ? "" : ` ${unit}${qty === 1 ? "" : "s"}`);

function asItem(f: PoolFood, qty: number, key: string): DraftItem {
  const grams = Math.round(qty * f.unitGrams * 10) / 10;
  const loggable = LOGGABLE_UNITS.includes(f.unit);
  return {
    key, food_id: f.food_id, name: f.name, is_dish: false, cuisine: null,
    quantity: loggable ? qty : grams, unit: (loggable ? f.unit : "g") as DraftItem["unit"], grams,
    per100: f.per100, source: f.own ? "user" : "verified", own: f.own, confidence: 0.9, match_score: 1, ingredients: [],
    servings: loggable ? [{ unit: f.unit as DraftItem["unit"], grams: f.unitGrams, label: null, specific: true }] : [], tier: f.tier,
  } as DraftItem;
}
const itemText = (f: PoolFood, qty: number) => `${qty}${unitWord(qty, f.unit)} ${f.name.split(",")[0]}`;

function optionTotals(items: DraftItem[]) {
  return rounded(sum(items.map((i) => at(i.per100, i.grams))));
}

// Portions solved in real units: protein first (main protein, then a topper), then a staple for kcal within ±5%.
export function buildOptions(pool: PoolFood[], kcal: number, protein: number, count = 3, avoid: Set<string> = new Set()): Option[] {
  const rank = (a: PoolFood, b: PoolFood) => Number(b.own) - Number(a.own) || b.uses - a.uses || Number(b.tier === "recipe_calculated") - Number(a.tier === "recipe_calculated");
  const proteins = pool.filter((f) => isProtein(f) && !avoid.has(f.name)).sort((a, b) => rank(a, b) || b.per100.protein_g / b.per100.kcal - a.per100.protein_g / a.per100.kcal);
  const staples = pool.filter((f) => STAPLE.test(f.name) && !isProtein(f) && !avoid.has(f.name)).sort(rank);
  const perUnit = (f: PoolFood) => at(f.per100, f.unitGrams);
  const options: Option[] = [];
  for (const p of proteins) {
    if (options.length >= count) break;
    const parts: Array<{ f: PoolFood; qty: number }> = [];
    const qP = Math.min(4, Math.max(0.5, half((protein * 0.7) / Math.max(perUnit(p).protein_g, 0.5))), Math.max(0.5, half((kcal * 0.7) / Math.max(perUnit(p).kcal, 1))));
    parts.push({ f: p, qty: qP });
    const s = staples.find((x) => !options.some((o) => o.items.some((i) => i.name === x.name))) ?? staples[0];
    const kcalOf = () => parts.reduce((t, x) => t + perUnit(x.f).kcal * x.qty, 0);
    const proteinOf = () => parts.reduce((t, x) => t + perUnit(x.f).protein_g * x.qty, 0);
    if (s && kcal - kcalOf() > 60) parts.push({ f: s, qty: Math.min(4, Math.max(0.5, half((kcal - kcalOf()) / Math.max(perUnit(s).kcal, 1)))) });
    const gap = protein - proteinOf();
    const topper = proteins.find((x) => x.name !== p.name && perUnit(x).kcal <= 200 && !avoid.has(x.name));
    if (topper && gap > 6) parts.push({ f: topper, qty: Math.min(3, Math.max(0.5, half(gap / Math.max(perUnit(topper).protein_g, 0.5)))) });
    // Fine-tune the staple in half units toward kcal within 5%.
    const staple = parts.find((x) => x.f === s);
    for (let i = 0; i < 8 && staple && Math.abs(kcalOf() - kcal) / kcal > 0.05; i += 1) {
      const step = kcalOf() > kcal ? -0.5 : 0.5;
      if (staple.qty + step < 0.5 || staple.qty + step > 5) break;
      staple.qty += step;
    }
    const items = parts.map((x, i) => asItem(x.f, x.qty, `o${options.length}${i}`));
    const totals = optionTotals(items);
    options.push({
      title: parts.map((x) => itemText(x.f, x.qty)).join(" + "),
      why: `${p.own ? `You eat ${p.name.split(",")[0]} often` : `${p.name.split(",")[0]} is protein-dense`}; ${totals.protein_g} g protein, ${totals.kcal} kcal.`,
      items,
      totals,
    });
  }
  return options;
}

const MEAL_SHARE: Record<MealType, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snacks: 0.1 };

export function planDay(pool: PoolFood[], kcal: number, protein: number, used: Set<string> = new Set()) {
  const meals = (Object.keys(MEAL_SHARE) as MealType[]).map((meal) => {
    const option = buildOptions(pool, kcal * MEAL_SHARE[meal], protein * MEAL_SHARE[meal], 1, used)[0];
    option?.items.forEach((i) => used.add(i.name));
    return { meal, items: option?.items ?? [] };
  });
  // Whole-day tuning in half units: protein within 10 g, then kcal within 5%.
  const all = () => meals.flatMap((m) => m.items);
  const total = () => sum(all().map((i) => at(i.per100, i.grams)));
  const bump = (item: DraftItem, step: number) => {
    const unitGrams = item.unit === "g" ? 0 : item.grams / Math.max(item.quantity, 0.5);
    if (unitGrams) {
      const q = item.quantity + step;
      if (q < 0.5 || q > 5) return false;
      item.quantity = q;
      item.grams = Math.round(q * unitGrams * 10) / 10;
    } else {
      const g = item.grams + step * 50;
      if (g < 20) return false;
      item.grams = item.quantity = g;
    }
    return true;
  };
  for (let i = 0; i < 24; i += 1) {
    const t = total();
    if (Math.abs(t.protein_g - protein) > 10) {
      const p = all().filter((x) => isProtein(x)).sort((a, b) => b.per100.protein_g - a.per100.protein_g)[0];
      if (p && bump(p, t.protein_g < protein ? 0.5 : -0.5)) continue;
    }
    if (Math.abs(t.kcal - kcal) / kcal > 0.05) {
      const s = all().filter((x) => !isProtein(x)).sort((a, b) => at(b.per100, b.grams).kcal - at(a.per100, a.grams).kcal)[0];
      if (s && bump(s, t.kcal < kcal ? 0.5 : -0.5)) continue;
    }
    break;
  }
  const totals = optionTotals(all());
  return { meals: meals.map((m) => ({ ...m, totals: optionTotals(m.items) })), totals, within: { kcal: Math.abs(totals.kcal - kcal) / kcal <= 0.05, protein: Math.abs(totals.protein_g - protein) <= 10 } };
}

// ---------- tools ----------

export type Card = ActionCard | {
  kind: "options" | "plan" | "review" | "swaps" | "breakdown" | "foods";
  title: string;
  options?: Option[];
  plan?: ReturnType<typeof planDay>;
  plan_id?: string;
  days?: Array<{ date: string; plan: ReturnType<typeof planDay> }>;
  body?: string;
  data?: unknown;
};
type ToolOutput = { result: unknown; draft?: Draft; card?: Card };

function defaultMeal(timezone: string): MealType {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: timezone }).format(new Date()));
  return hour < 11 ? "breakfast" : hour < 15 ? "lunch" : hour < 18 ? "snacks" : "dinner";
}

async function weightTrend(ctx: Ctx) {
  const { data } = await ctx.user.from("body_measurements").select("measured_at, weight_kg").eq("user_id", ctx.userId!).not("weight_kg", "is", null).gte("measured_at", new Date(Date.now() - 30 * 86400000).toISOString()).order("measured_at");
  const rows = ((data ?? []) as Array<{ measured_at: string; weight_kg: number }>).map((r) => ({ t: Date.parse(r.measured_at) / 86400000, w: num(r.weight_kg) }));
  if (!rows.length) return { weigh_ins: 0, latest_kg: null, avg_7d_kg: null, change_kg_per_week: null };
  const last7 = rows.filter((r) => r.t >= rows[rows.length - 1].t - 7);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  let slope = 0;
  if (rows.length >= 2) {
    const mt = mean(rows.map((r) => r.t));
    const mw = mean(rows.map((r) => r.w));
    slope = rows.reduce((s, r) => s + (r.t - mt) * (r.w - mw), 0) / Math.max(rows.reduce((s, r) => s + (r.t - mt) ** 2, 0), 1e-9);
  }
  return { weigh_ins: rows.length, latest_kg: rows[rows.length - 1].w, avg_7d_kg: r1(mean(last7.map((r) => r.w))), change_kg_per_week: Math.round(slope * 7 * 100) / 100 };
}

async function runTool(ctx: Ctx, name: string, args: Record<string, unknown>, today: string): Promise<ToolOutput> {
  const user = ctx.user;
  const uid = ctx.userId!;
  const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : today);
  switch (name) {
    case "get_day_summary":
      return { result: await daySummary(ctx, date(args.date)) };
    case "get_history": {
      const { data } = await user.from("nutrition_daily").select("log_date, kcal, protein_g").eq("user_id", uid).gte("log_date", date(args.from)).lte("log_date", date(args.to)).order("log_date").limit(31);
      return { result: (data ?? []).map((d: Record<string, unknown>) => ({ date: d.log_date, kcal: Math.round(num(d.kcal)), protein_g: r1(num(d.protein_g)) })) };
    }
    case "get_workouts": {
      const [w, prs] = await Promise.all([
        user.from("workouts").select("title, started_at, completed_at, total_volume_kg").eq("user_id", uid).not("completed_at", "is", null).order("started_at", { ascending: false }).limit(Math.min(10, num(args.limit) || 5)),
        user.from("personal_records").select("exercise_name, record_type, value, achieved_at").eq("user_id", uid).order("achieved_at", { ascending: false }).limit(5),
      ]);
      return { result: { workouts: (w.data ?? []).map((x: Record<string, unknown>) => ({ title: x.title, date: String(x.started_at).slice(0, 10), minutes: Math.round((Date.parse(String(x.completed_at)) - Date.parse(String(x.started_at))) / 60000), volume_kg: Math.round(num(x.total_volume_kg)) })), recent_prs: prs.data ?? [] } };
    }
    case "get_weight_trend":
      return { result: await weightTrend(ctx) };
    case "get_targets":
      return { result: await targets(ctx, today) };
    case "search_foods": {
      const results = await searchFoods(ctx, String(args.q ?? ""), null, 5);
      return { result: results.map((r) => ({ name: r.name, per100g: { kcal: r.kcal, protein_g: r.protein_g, carbs_g: r.carbs_g, fat_g: r.fat_g }, source: r.source })) };
    }
    case "draft_log": {
      const mealType = (["breakfast", "lunch", "dinner", "snacks"].includes(String(args.meal_type)) ? args.meal_type : defaultMeal(ctx.timezone)) as MealType;
      const draft = await analyzeText(ctx, String(args.text ?? ""), { meal_type: mealType, date: date(args.date) });
      if (draft.status === "clarify") return { result: { status: "clarify", question: draft.question, options: draft.options } };
      if (draft.status === "no_match") return { result: { status: "unknown_food", message: draft.message, offer: "manual entry or describe the ingredients" } };
      const items = draft.items.map((item) => ({ name: item.name, grams: Math.round(item.grams), ...rounded(macrosFor(item)) }));
      return { result: { draft_id: draft.analysis_id, meal_type: mealType, items, total: rounded(sum(draft.items.map(macrosFor))), question: draft.question ?? draft.quick_question?.text ?? null }, draft };
    }
    case "confirm_log": {
      const { data } = await user.from("food_analyses").select("id, draft, status").eq("id", String(args.draft_id ?? "")).eq("user_id", uid).maybeSingle();
      if (!data) return { result: { error: "Draft not found." } };
      if (data.status !== "pending") return { result: { error: "That draft was already saved or discarded." } };
      const draft = data.draft as Draft;
      const saved = await confirmDraft(ctx, { analysis_id: String(data.id), meal_type: draft.meal_type ?? "snacks", date: draft.date ?? today, source: "chat", items: draft.items });
      return { result: { saved: saved.logged, meal_type: draft.meal_type, date: draft.date } };
    }
    case "draft_workout":
      return await draftWorkout(ctx, args, today);
    case "draft_weight":
      return await draftWeight(ctx, args, today);
    case "draft_activity":
      return await draftActivity(ctx, args, today);
    case "confirm_action":
      return { result: await confirmAction(ctx, String(args.draft_id ?? "")) };
    case "suggest_meals": {
      const summary = await daySummary(ctx, today);
      const meal = (["breakfast", "lunch", "dinner", "snacks"].includes(String(args.meal_type)) ? args.meal_type : defaultMeal(ctx.timezone)) as MealType;
      const kcal = num(args.kcal) || Math.max(200, Math.min(summary.remaining.kcal, summary.targets.kcal * MEAL_SHARE[meal] * 1.3));
      const protein = num(args.protein_g) || Math.max(10, Math.min(summary.remaining.protein_g, 50));
      const options = buildOptions(await foodPool(ctx, String(args.diet ?? "any"), (args.cuisine as string) ?? null), kcal, protein);
      return { result: { meal_type: meal, budget: { kcal: Math.round(kcal), protein_g: Math.round(protein) }, options: options.map((o) => ({ title: o.title + (o.items.some((i) => isEstimate(i.tier)) ? " (estimate)" : ""), why: o.why, items: o.items.map((i) => `${i.name} ${i.grams}g`), totals: o.totals })) }, card: { kind: "options", title: `Options for ${meal}`, options } };
    }
    case "plan_day": {
      const t = await targets(ctx, today);
      const kcal = num(args.kcal) || t.kcal;
      const protein = num(args.protein_g) || t.protein_g;
      const plan = planDay(await foodPool(ctx, String(args.diet ?? "any"), null), kcal, protein);
      const { data: saved } = await user.from("meal_plans").insert({ user_id: uid, kind: "day", title: "Day plan", days: [{ date: today, plan }] }).select("id").single();
      return {
        result: { target: { kcal, protein_g: protein }, totals: plan.totals, within_targets: plan.within, meals: plan.meals.map((m) => ({ meal: m.meal, items: m.items.map((i) => `${i.name} ${i.grams}g`), totals: m.totals })) },
        card: { kind: "plan", title: "Day plan", plan, plan_id: saved?.id },
      };
    }
    case "plan_week": {
      const t = await targets(ctx, today);
      const kcal = num(args.kcal) || t.kcal;
      const protein = num(args.protein_g) || t.protein_g;
      const days: Array<{ date: string; plan: ReturnType<typeof planDay> }> = [];
      const recent = new Set<string>();
      for (let d = 1; d <= 7; d += 1) {
        const date = new Date(Date.parse(today) + d * 86400000);
        const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(date);
        const plan = planDay(await foodPool(ctx, String(args.diet ?? "any"), null, weekday), kcal, protein, new Set(recent));
        plan.meals.flatMap((m) => m.items).forEach((i) => recent.add(i.name));
        if (recent.size > 12) recent.clear();
        days.push({ date: date.toISOString().slice(0, 10), plan });
      }
      const { data: saved } = await user.from("meal_plans").insert({ user_id: uid, kind: "week", title: "Week plan", days }).select("id").single();
      return {
        result: { target: { kcal, protein_g: protein }, days: days.map((d) => ({ date: d.date, totals: d.plan.totals, within_targets: d.plan.within, meals: d.plan.meals.map((m) => `${m.meal}: ${m.items.map((i) => i.name).join(", ")}`) })) },
        card: { kind: "plan", title: "Week plan", plan: days[0].plan, days, plan_id: saved?.id },
      };
    }
    case "lookup_food": {
      const out = await lookupFood(ctx, String(args.query ?? ""));
      return { result: out, card: out.status === "ok" ? { kind: "foods", title: "Matches", data: out.foods } : undefined };
    }
    case "explain_food":
      return { result: await explainFood(ctx, String(args.query ?? "")) };
    case "food_breakdown": {
      const out = await foodBreakdown(ctx, String(args.food_id ?? ""), num(args.grams) || null);
      return { result: out, card: out.status === "ok" ? { kind: "breakdown", title: String(out.name), data: out } : undefined };
    }
    case "tweak_dish":
      return { result: await tweakDish(ctx, String(args.food_id ?? ""), (args.changes ?? []) as Change[], num(args.grams) || null) };
    case "suggest_swaps": {
      const out = await suggestSwaps(ctx, String(args.food_id ?? ""), (String(args.goal ?? "more_protein") as SwapGoal));
      return { result: out, card: out.status === "ok" ? { kind: "swaps", title: `Swaps for ${out.food?.name}`, data: out } : undefined };
    }
    case "nutrient_gaps": {
      const p = await profileOf(ctx);
      return { result: await nutrientGaps(ctx, num(args.days) === 14 ? 14 : 7, p.protein_target_g, p.sex) };
    }
    case "weekly_review": {
      const { data } = await user.rpc("my_weekly_review");
      const review = ((data ?? []) as Array<{ body: string; data: unknown }>)[0];
      return review ? { result: { review: review.body, data: review.data }, card: { kind: "review", title: "Your week", body: review.body } } : { result: { review: null, note: "No logged days this week yet." } };
    }
    case "save_memory": {
      const note = String(args.note ?? "").trim().slice(0, 280);
      if (!note) return { result: { error: "Empty note." } };
      await user.from("coach_memory").insert({ user_id: uid, note, embedding: toVector(await embed(note)) });
      return { result: { saved: note } };
    }
    default:
      return { result: { error: `Unknown tool ${name}` } };
  }
}

// ---------- compact context (well under ~1,500 tokens) ----------

// Unsaved drafts from the last 2 hours, newest first. Past messages only carry text, so the coach needs these ids
// to act on "yes" / "log it".
type Pending = { tool: "confirm_action" | "confirm_log"; id: string; at: string; text: string };
async function pendingDrafts(ctx: Ctx): Promise<Pending[]> {
  const uid = ctx.userId!;
  const since2h = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const [actions, meals] = await Promise.all([
    ctx.user.from("coach_actions").select("id, kind, payload, created_at").eq("user_id", uid).eq("status", "pending").gte("created_at", since2h).order("created_at", { ascending: false }).limit(3),
    ctx.user.from("food_analyses").select("id, draft, created_at").eq("user_id", uid).eq("status", "pending").gte("created_at", since2h).order("created_at", { ascending: false }).limit(3),
  ]);
  return [
    ...((actions.data ?? []) as Array<{ id: string; kind: ActionKind; payload: unknown; created_at: string }>).map((a) => ({ tool: "confirm_action" as const, id: a.id, at: a.created_at, text: `${a.kind}: ${linesFor(a.kind, a.payload).join("; ")}` })),
    ...((meals.data ?? []) as Array<{ id: string; draft: Draft | null; created_at: string }>)
      .filter((m) => m.draft?.items?.length)
      .map((m) => ({ tool: "confirm_log" as const, id: m.id, at: m.created_at, text: `meal: ${m.draft!.items.map((i) => `${i.name} ${Math.round(i.grams)}g`).join(", ")}` })),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

// "yes" / "log it" with an unsaved draft: save the newest one directly. No model call, so it's instant and can't
// hit a rate limit.
const CONFIRM = /^\s*(yes|yep|yeah|yup|y|ok|okay|sure|save|save it|log|log it|add|add it|done|confirm|do it|please do|go ahead)[\s.!]*$/i;

async function contextBlock(ctx: Ctx, message: string, today: string): Promise<string> {
  const uid = ctx.userId!;
  const vector = await embed(message);
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const [p, summary, days, workouts, weight, streak, memory, foods, favourites] = await Promise.all([
    profileOf(ctx),
    daySummary(ctx, today),
    ctx.user.from("nutrition_daily").select("log_date, kcal, protein_g").eq("user_id", uid).gte("log_date", weekAgo).lt("log_date", today).order("log_date"),
    ctx.user.from("workouts").select("title, started_at, total_volume_kg").eq("user_id", uid).not("completed_at", "is", null).order("started_at", { ascending: false }).limit(5),
    weightTrend(ctx),
    ctx.user.rpc("get_streak", { p_user: uid }),
    ctx.user.rpc("match_coach_memory", { query_embedding: toVector(vector), k: 5 }),
    searchFoods(ctx, message, null, 5).catch(() => []),
    ctx.user.from("favourite_meals").select("name").eq("user_id", uid).limit(5),
  ]);
  const age = p.birth_year ? new Date().getFullYear() - p.birth_year : null;
  const lines = [
    `Today ${today}. Goal ${p.goal ?? "general"}${p.sex ? `, ${p.sex}` : ""}${age ? `, ${age}y` : ""}${weight.weigh_ins ? `, ${weight.latest_kg} kg (${weight.change_kg_per_week} kg/week)` : ""}.`,
    `Targets: ${summary.targets.kcal} kcal, P${summary.targets.protein_g} C${summary.targets.carbs_g} F${summary.targets.fat_g}${p.tdee_estimate ? `; estimated TDEE ${p.tdee_estimate}` : ""}.`,
    `Today so far: ${summary.eaten.kcal} kcal, P${summary.eaten.protein_g}. Left: ${summary.remaining.kcal} kcal, P${summary.remaining.protein_g}.`,
  ];
  const week = (days.data ?? []) as Array<{ log_date: string; kcal: number; protein_g: number }>;
  if (week.length) lines.push(`Last 7 days: ${week.map((d) => `${d.log_date.slice(5)} ${Math.round(num(d.kcal))}/${Math.round(num(d.protein_g))}P`).join(", ")}.`);
  const w = (workouts.data ?? []) as Array<{ title: string; started_at: string; total_volume_kg: number }>;
  if (w.length) lines.push(`Recent workouts: ${w.map((x) => `${x.started_at.slice(5, 10)} ${x.title} ${Math.round(num(x.total_volume_kg))}kg`).join("; ")}.`);
  lines.push(`Streak: ${num(streak.data)} days.`);
  const notes = ((memory.data ?? []) as Array<{ note: string }>).map((m) => m.note);
  if (notes.length) lines.push(`About the user: ${notes.join("; ")}.`);
  const favs = ((favourites.data ?? []) as Array<{ name: string }>).map((f) => f.name);
  if (favs.length) lines.push(`Favourite meals: ${favs.join(", ")}.`);
  // Usual foods (ids for tools), cuisine mix, oil habits and the latest nutrient gaps. Details come from tools.
  const since60 = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const since14 = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  const [usual, mix] = await Promise.all([
    ctx.user.from("meal_items").select("name, food_id, amount_grams, oil_level, meals!inner(user_id, log_date)").eq("meals.user_id", uid).gte("meals.log_date", since60).not("food_id", "is", null).limit(600),
    ctx.user.from("meal_items").select("calories, foods(cuisine), meals!inner(user_id, log_date)").eq("meals.user_id", uid).gte("meals.log_date", since14).limit(600),
  ]);
  const freq = new Map<string, { name: string; id: string; n: number; g: number }>();
  const oilCount: Record<string, number> = {};
  for (const r of (usual.data ?? []) as Array<{ name: string; food_id: string; amount_grams: number; oil_level: string | null }>) {
    if (/^(oil|ghee|butter) for /i.test(r.name)) {
      if (r.oil_level) oilCount[r.oil_level] = (oilCount[r.oil_level] ?? 0) + 1;
      continue;
    }
    const e = freq.get(r.food_id) ?? { name: r.name, id: r.food_id, n: 0, g: 0 };
    e.n += 1;
    e.g += num(r.amount_grams);
    freq.set(r.food_id, e);
  }
  const top = [...freq.values()].sort((a, b) => b.n - a.n).slice(0, 20);
  if (top.length) lines.push(`Usual foods (food_id: name, usual g, times): ${top.map((f) => `${f.id}: ${f.name.split(",")[0]} ${Math.round(f.g / f.n)}g ×${f.n}`).join("; ")}.`);
  const cuisines: Record<string, number> = {};
  let kcalAll = 0;
  for (const r of (mix.data ?? []) as unknown as Array<{ calories: number; foods: { cuisine: string | null } | null }>) {
    const c = r.foods?.cuisine ?? "other";
    cuisines[c] = (cuisines[c] ?? 0) + num(r.calories);
    kcalAll += num(r.calories);
  }
  if (kcalAll > 0) lines.push(`Cuisine mix (14 days, by kcal): ${Object.entries(cuisines).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, k]) => `${c.replace("_", " ")} ${Math.round((k / kcalAll) * 100)}%`).join(", ")}.`);
  if (Object.keys(oilCount).length) lines.push(`Oil level usually: ${Object.entries(oilCount).sort((a, b) => b[1] - a[1])[0][0]}.`);
  const gapInfo = await nutrientGaps(ctx, 7, p.protein_target_g, p.sex).catch(() => null);
  if (gapInfo && "gaps" in gapInfo && gapInfo.gaps?.length) lines.push(`Nutrient gaps (7 days): ${gapInfo.gaps.map((g) => `${g.nutrient} avg ${g.average} vs ${"target" in g ? `${g.target}` : `<${(g as { limit: number }).limit}`}`).join("; ")}.`);
  if (foods.length) lines.push(`Foods matching the message: ${foods.map((f) => `${f.name} ${Math.round(num(f.kcal))}kcal/100g`).join(", ")}.`);
  const pending = await pendingDrafts(ctx);
  if (pending.length) lines.push(`Unsaved drafts, newest first (tool and draft_id): ${pending.map((d) => `${d.tool} ${d.id} (${d.text})`).join("; ")}.`);
  return lines.join("\n");
}

// ---------- the loop ----------

export type CoachEvent = { type: "tool"; name: string; label: string } | { type: "delta"; text: string } | { type: "reset" };
export type CoachResult = { reply: string; drafts: Draft[]; cards: Card[]; tools_used: string[]; logged: number; facts: number[] };

export async function coachReply(ctx: Ctx, message: string, onEvent?: (event: CoachEvent) => void): Promise<CoachResult> {
  const uid = ctx.userId!;
  const text = message.trim().slice(0, 1000);
  const today = localDate(ctx.timezone);
  if (CONFIRM.test(text)) {
    const [latest] = await pendingDrafts(ctx);
    if (latest) {
      const output = await runTool(ctx, latest.tool, { draft_id: latest.id }, today);
      const result = output.result as { saved?: number | boolean; error?: string; new_prs?: number };
      const ok = Boolean(result.saved) && !result.error;
      const reply = ok ? `Saved: ${latest.text.replace(/^(\w+): /, "$1, ")}.${result.new_prs ? ` ${result.new_prs} new PR${result.new_prs > 1 ? "s" : ""}!` : ""}` : `I couldn't save that: ${result.error ?? "try the button on the card"}.`;
      await ctx.user.from("coach_messages").insert([
        { user_id: uid, role: "user", content: text },
        { user_id: uid, role: "assistant", content: reply, tool_calls: [latest.tool] },
      ]);
      return { reply, drafts: [], cards: [], tools_used: [latest.tool], logged: ok ? 1 : 0, facts: [] };
    }
  }
  const { data: history } = await ctx.user.from("coach_messages").select("role, content").eq("user_id", uid).in("role", ["user", "assistant"]).order("created_at", { ascending: false }).limit(6);
  // Only finished exchanges: a user message whose turn failed (no reply saved) would otherwise look unanswered and
  // the model would act on it again, re-drafting things that were already saved.
  const ordered = ((history ?? []) as Array<{ role: "user" | "assistant"; content: string }>).reverse();
  const past: ChatMessage[] = ordered
    .filter((m, i) => (m.role === "user" ? ordered[i + 1]?.role === "assistant" : ordered[i - 1]?.role === "user"))
    .map((m) => ({ role: m.role, content: m.content }) as ChatMessage);
  const system = `${COACH_PROMPT}\n\n${TOOL_RULES}\n\nContext:\n${await contextBlock(ctx, text, today)}`;

  const messages: ChatMessage[] = [...past, { role: "user", content: text }];
  const lastUser = [...past].reverse().find((m) => m.role === "user")?.content ?? "";
  const tools = toolsFor([text, lastUser]);
  const drafts: Draft[] = [];
  const cards: Card[] = [];
  const toolsUsed: string[] = [];
  const facts: number[] = [];
  const estimates = new Set<string>();
  let logged = 0;

  let nudged = false;
  const runLoop = async (rounds: number): Promise<string> => {
    for (let round = 0; round < rounds; round += 1) {
      const result = onEvent ? await chatStream(system, messages, tools, ctx.guard, (delta) => onEvent({ type: "delta", text: delta })) : await chat(system, messages, tools, ctx.guard);
      // The model sometimes returns nothing at all (no text, no tool call): ask once more before giving up.
      if (!result.toolCalls.length && !result.text && !nudged) {
        nudged = true;
        messages.push({ role: "user", content: "Answer my last message now. Use a tool if it needs one." });
        continue;
      }
      if (!result.toolCalls.length) return result.text;
      messages.push({ role: "assistant", content: result.text, toolCalls: result.toolCalls, raw: result.raw });
      for (const call of result.toolCalls) {
        toolsUsed.push(call.name);
        onEvent?.({ type: "tool", name: call.name, label: TOOL_LABELS[call.name] ?? call.name });
        let output: ToolOutput;
        try {
          output = await runTool(ctx, call.name, call.args, today);
        } catch (error) {
          output = { result: { error: error instanceof Error ? error.message : "Tool failed" } };
        }
        collectFacts(output.result, facts, estimates);
        if (output.draft) drafts.push(output.draft);
        if (output.card) cards.push(output.card);
        if (call.name === "confirm_log") logged += num((output.result as { saved?: number }).saved);
        if (call.name === "confirm_action" && (output.result as { saved?: boolean }).saved) logged += 1;
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: JSON.stringify(output.result).slice(0, 2500) });
      }
    }
    return "";
  };

  let reply: string;
  try {
    reply = await runLoop(5);
  } catch (error) {
    // A rate limit after something was already drafted or saved: say what happened instead of "AI busy".
    if (!(error instanceof AiError) || (!logged && !drafts.length && !cards.length)) throw error;
    reply = logged ? "Saved to your log." : "Here's the draft. Use the button on the card to save it.";
  }
  // Grounding: numbers next to nutrition units must come from this turn's tool results.
  let untraced = untracedNumbers(reply, facts, text);
  if (untraced.length) {
    await ctx.user.from("coach_grounding_log").insert({ user_id: uid, message: text, reply, untraced, action: "regenerated" });
    console.warn("coach grounding: regenerating", untraced);
    onEvent?.({ type: "reset" });
    messages.push({ role: "assistant", content: reply });
    messages.push({ role: "user", content: "Check: use tools for every number. Only quote numbers that came from tool results in this turn, then rewrite your answer." });
    reply = await runLoop(3);
    untraced = untracedNumbers(reply, facts, text);
    if (untraced.length) {
      await ctx.user.from("coach_grounding_log").insert({ user_id: uid, message: text, reply, untraced, action: "stripped" });
      console.warn("coach grounding: stripped", untraced);
      reply = stripNumbers(reply, untraced);
    }
  }
  // A turn that only drafted things: the reply is written from the drafts themselves, so it can't say "logged" for
  // something unsaved or wander off topic. Questions and advice keep the model's wording.
  const drafted = toolsUsed.some((t) => t.startsWith("draft_")) && !logged;
  if (drafted && (drafts.some((d) => d.items.length) || cards.some((c) => c.kind === "action"))) {
    const parts: string[] = [];
    for (const c of cards) if (c.kind === "action") parts.push(`${c.title}: ${c.action.lines.join(" · ")}`);
    for (const d of drafts) {
      if (!d.items.length) continue;
      const t = sum(d.items.map(macrosFor));
      parts.push(`${d.items.map((i) => i.name).join(", ")} (${Math.round(t.kcal)} kcal, ${Math.round(t.protein_g * 10) / 10} g protein)`);
    }
    const buttons = [cards.some((c) => c.kind === "action") ? "Save" : null, drafts.some((d) => d.items.length) ? "Log it" : null].filter(Boolean).join(" or ");
    const question = drafts.find((d) => d.question)?.question ?? null;
    reply = `Drafted ${parts.join("; ")}. Tap ${buttons}, or reply "yes".${question ? `\n${question}` : ""}`;
  }
  reply = tagEstimates(reply, estimates);
  if (!reply) reply = drafts.length ? "Here's the draft. Log this?" : "Sorry, I couldn't finish that. Try asking again.";
  await ctx.user.from("coach_messages").insert([
    { user_id: uid, role: "user", content: text },
    { user_id: uid, role: "assistant", content: reply, tool_calls: toolsUsed.length ? toolsUsed : null },
  ]);
  return { reply, drafts, cards, tools_used: toolsUsed, logged, facts: [...new Set(facts.map((f) => Math.round(f * 100) / 100))].slice(0, 300) };
}
