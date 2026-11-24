# FitOS feature matrix

Audit date: 2026-11-25. Platform decision: **web / PWA only**. Health data comes from manual entry and file import; GPS records only while the screen is on; anything the web can't do shows an honest "not available on web" state.

Status key:
- **Verified**: tested end to end on the live site (https://fitos-3ka.pages.dev) this session.
- **Implemented**: UI, backend and database are wired, but not re-tested in this audit.
- **Partial**: works, but is missing parts the brief asks for.
- **Missing**: not built.
- **Web-unavailable**: needs a native app; show an honest state instead.

## Schema audit

- **68 public tables. Row-level security is on for all 68**, and every one has at least one policy.
- **Storage buckets**: `avatars` is public; `post-media`, `progress-photos` and `food-photos` are private. All have a 1 MB limit and accept only webp, jpeg and png.
- **Realtime** is enabled for `posts`, `comments`, `post_reactions` and `messages`.
- **Unused tables.** These are created by a migration but no app code, server function or SQL function reads them: `activity_posts`, `activity_reactions`, `audit_logs`, `canonical_daily_metrics`, `coach_context_snapshots`, `coach_sessions`, `consent_records`, `daily_data_status`, `daily_fitness_features`, `daily_scores`, `daily_snapshots`, `fitness_events`, `food_densities`, `jobs`, `ml_feature_snapshots`, `recommendation_feedback`, `recovery_scores`, `health_daily`, `products`, `product_nutrition`, `user_feedback`, `mutes`.
  - None will be deleted. Where a feature needs one of these, reuse it instead of creating a new table.
- **Overlaps to settle before adding tables:**
  - Recovery: `recovery_daily` is used; `recovery_scores` and `daily_scores` aren't.
  - Daily health data: `health_daily`, `canonical_daily_metrics` and `daily_snapshots` are all unused.
  - Posts: `posts` is used; `activity_posts` isn't.
  - Barcode products: `products` and `product_nutrition` are unused, and barcode lookups save into `foods`.

## Matrix

| Area | Feature | Screen | Backend / tables | Status | Gap or next step |
|---|---|---|---|---|---|
| Design | Liquid-glass tab bar, sheets, chat header and message boxes | shell | n/a | Verified | Glass header on the other screens |
| Design | Light and dark tokens, monochrome system | globals.css | n/a | Implemented | Brief asks for semantic colours (recovery, heart rate, macros, sleep); add them as tokens |
| Design | Smoothness: SVG home ring, no full-screen blur or blend layers | home, shell | n/a | Verified | Measure on a real iPhone |
| Home | Calories ring, streak, macros, insight, coach card | `/` | meals, coach_insights | Verified | |
| Home | Daily FitOS score (0–100, transparent factors) | none | `daily_scores` (unused) | Missing | Build from logged data only; leave out factors with no data |
| Home | Activity rings (move, exercise, consistency) | none | none | Missing | Web: from workouts and activities logged in FitOS only |
| Home | Daily overview: weight, water, steps, sleep, resting HR | partly | measurements, recovery_daily | Partial | Water and steps don't exist; show a source and time on every value |
| Workout | Live logger: sets, reps, kg, RPE, rest timer | `/workout/session` | workouts, workout_exercises, workout_sets | Implemented | Add RIR, drop-set, superset and failure flags (columns don't exist yet) |
| Workout | Exercise catalog, custom exercises | `/workout/exercise` | exercises (58 global) | Implemented | Add secondary muscles, instructions and alternatives (columns) |
| Workout | Routines | `/workout/routine` | routines, routine_exercises | Implemented | |
| Workout | PRs, estimated 1RM, exercise history | `/workout/exercise` | personal_records | Implemented | Coach-logged workouts don't create PRs yet |
| Workout | Volume charts (weekly, monthly, by muscle) | partly | workouts | Partial | Add per-muscle weekly volume |
| Workout | Progressive overload suggestions | none | none | Missing | Rule-based from recent sets and RPE; the user confirms |
| Workout | Interrupted-session recovery | `/workout` | active workout query | Implemented | |
| Nutrition | Search, barcode, text, photo, manual, favourites, copy meal | `/nutrition` | foods (15k), meals, meal_items, food_analyses | Verified (search, text, log, delete, barcode fallback) | |
| Nutrition | No-hallucination gate, CLARIFY, NO_MATCH | pipeline | foods, food_vocabulary_words | Verified (smoke); search eval FAIL on CLARIFY (80%) | Fix "unicorn roti"; typos and regional names are weak |
| Nutrition | Recipe dishes, oil chip, AI-estimate badges | draft review | dish_ingredients | Verified | |
| Nutrition | Targets from profile (TDEE) | onboarding, profile | profiles | Implemented | Explain the calculation on screen |
| Nutrition | Water tracking | none | none | Missing | Needs a table or `nutrition_daily` column, a quick-add and a target |
| Nutrition | Pre- and post-workout meal types | none | meal_type enum | Missing | Enum change; additive |
| Recovery | Daily check-in: sleep, stress, soreness, resting HR, HRV, score with confidence | `/recovery` | recovery_checkins, recovery_daily | Implemented | Manual entries must be labelled "manual" |
| Recovery | Heart-rate zones | none | none | Missing | Configurable max HR (measured or age-estimated, labelled) |
| Recovery | Sleep stages, live HR, HRV from devices | none | none | Web-unavailable | Show "Needs Apple Health (native app)"; manual and file import only |
| Recovery | Strain and training load | partly | training_load | Partial | Based on logged workouts and activities |
| Health import | Apple Health export (`export.zip`) or CSV import | none | `health_daily` (unused) | Missing | Web-feasible: parse the user's export file in the browser |
| GPS | Live tracking: accuracy filter (35 m), pause/resume, wake lock, local save | `/activity` | activities.polyline | Implemented | Real-iPhone test pending; GPS stops when the screen locks (web limit, state it) |
| GPS | GPX import | `/activity` | activities | Implemented | |
| GPS | FIT import | none | none | Missing | Needs a FIT parser |
| GPS | Map with tiles | `RouteMap` draws SVG only | n/a | Partial | Tiles need a provider (OpenStreetMap-based providers have usage limits) |
| GPS | Hide start/end of a shared route | none | none | Missing | Privacy trim before sharing |
| GPS | Manual run or walk via coach | coach | activities (`manual` source) | Verified (save path) | |
| Body | Weight and measurements, progress photos (private bucket) | `/profile/body` | body_measurements, progress_photos | Implemented | Add goal weight and weekly-average chart |
| Social | Feed, posts, likes, saves, comments, leaderboard, discover | `/social` | posts, post_reactions, post_saves, comments | Implemented | |
| Social | Follow, unfollow, private-profile requests | profile, discover | follows, follow_user() | Verified (follow fixed today) | |
| Social | Block | profile | blocks | Implemented | |
| Social | Comment replies, edit comment | none | comments has no parent_id | Missing | Additive column |
| Social | Hashtags, mentions | none | none | Missing | |
| Social | Report content | none | none | Missing | New table, insert-only for the user |
| Social | In-app notifications | bell sheet | get_notifications() | Implemented | Not realtime; no notifications table |
| Social | Push notifications | none | none | Missing | Web Push (iOS 16.4+ when installed to the Home Screen); needs VAPID keys and a sender function |
| Chat | 1:1 messages, realtime, unread counts | `/chat` | conversations, messages | Implemented, UI redone | |
| Coach | All-in-one coach: meals, workouts, weight, runs, plans, swaps | `/coach` | coach_messages, coach_actions, coach_memory | Verified (save path); AI path untested (Groq daily limit) | Run the coach eval in resumable batches |
| Coach | Memory review and delete | profile | coach_memory | Implemented | |
| Privacy | Data export | profile | exportMyData | Implemented | |
| Privacy | Account deletion | none | none | Missing | Needs a server function using the service key (deletes auth user, cascades) |
| Privacy | Health / GPS history deletion | per item | activities, measurements | Partial | Add a bulk "delete all GPS history" |
| QA | iPhone live smoke test (12 checks) | tests/live-smoke | n/a | Verified (12/12 pass) | Extend as features land |
| QA | Food search eval (447 queries) | scripts | n/a | FAIL (CLARIFY 80% vs 100%) | |

## Proposed order (web-only)

1. **Fix what's failing**: food search eval (CLARIFY, typos, regional names); real-iPhone GPS walk test.
2. **Honest states**: "not available on web" for device heart rate, HRV and sleep stages. Label every manual value as manual.
3. **Workout depth**: RIR, drop-set, superset and failure flags; per-muscle volume; progressive overload suggestions; PRs for coach-logged workouts.
4. **Daily score, activity rings, water**: built only from data FitOS stores.
5. **Health import**: Apple Health export and CSV files into the existing `health_daily` table, with source and time on every value.
6. **Social depth**: replies, reports, hashtags and mentions, a notifications table with realtime.
7. **Privacy**: account deletion, bulk GPS delete, hiding a shared route's start and end.
8. **Push notifications**: Web Push for the installed app.
9. **Map tiles**: once a provider is chosen.

## Progress, 2026-11-25

Built, deployed to https://fitos-3ka.pages.dev and checked by the 14-step live iPhone smoke test (all passing):

| Area | Now | How it was checked |
|---|---|---|
| Food search gate | Coverage uses every food word ("unicorn roti" → CLARIFY); 3-letter typos; exact-match and full-name tiebreaks (migration 021) | Spot checks; full eval not re-run (on request) |
| Daily FitOS score | Nutrition, training, hydration, recovery; missing data re-weighted; saved to `daily_scores`; yesterday and 7-day average | Unit tests + live smoke |
| Activity rings | Exercise minutes, protein, active days this week | Live smoke |
| Water | `water_logs`, +250/+500, undo, personal target | Live smoke |
| Goals | Water, exercise minutes, active days, goal weight, max heart rate (measured or estimated) | Typecheck; manual |
| Heart-rate zones | 5 zones from measured max or Tanaka estimate, labelled | Unit tests |
| Honest states | Recovery screen says watch data needs a native app; manual values labelled | Live smoke |
| Workouts | Set types (warm-up, drop, failure), RIR, next-set hint from the existing progression engine (now RIR- and failure-aware), per-muscle weekly volume | Unit tests + live smoke |
| Coach workouts | PRs recorded with the logger's formula | Live server test (baseline, then 3 new PRs) |
| Comments | One level of replies (same post, enforced), edit with marker | Live server test |
| Reports | `reports` table, report posts and comments; users can't change status | Live server test |
| Account deletion | `account` function: confirm DELETE, removes files, deletes auth user, data cascades | Live end-to-end test with a throwaway account |
| GPS privacy | Remove all route maps (keeps distance and time) | Typecheck; manual |
| Health import | Apple Health export.zip / CSV → `health_daily` per day with source; best single source per metric, no double counting (migration 023: unknown is null, not zero) | Unit tests + live smoke with a fixture export |

Still open:

- **Push notifications**: needs a VAPID key pair and a cron secret set in Supabase (the owner sets these). Code not written yet.
- **embed-worker cron**: the cron call returns 401 every 5 minutes (the vault key doesn't match the function's key), so foods created in the app don't get embeddings automatically. The fix needs the same cron secret.
- **Map tiles**: needs a tile provider choice.
- **Coach AI path** for workouts, weight and runs: the save path is verified; the AI drafting is untested while Groq's daily limit is used up.
- **Food search eval**: not re-run after the gate fixes.
