# MyGym TV

A home gym web dashboard designed for a **55-inch Samsung 4K OLED Smart TV** viewed from 15 feet away, built with React, TypeScript, Vite, and deployed on **Cloudflare Workers**.

## Features

- **5-Day Flexible Rolling Routine (`87 kg → 75 kg` Fat Loss & Muscle Recomp)**:
  - Structured 5-day sequence (`Upper Push`, `Legs & Glutes`, `Back & Arms`, `Cardio & HIIT`, `Full Body`) using strictly home equipment: **Treadmill**, **Weight Bench**, **Dumbbells**, and **Barbell + Weights**.
  - **Rolling Pace & Skip/Rest Logging**: Log a skipped or rest day for one user or the entire household without breaking the 5-day sequence, or jump to any day in the rolling strip.
- **Multi-User Profiles & Conflict-Free Partner Mode**:
  - Supports multiple household profiles (preconfigured with **Me** `87 → 75 kg` and **Wife** custom fitness goal, plus profile editing and creation).
  - Prompts on session start for **Together** vs **Solo**.
  - In **Together** mode, pairs exercises targeting the **same muscle group** with **zero equipment overlap** (e.g., Barbell Overhead Press + Seated Dumbbell Press, Treadmill Incline Walk + Dumbbell Thrusters).
- **Workout Execution & Visual Movement Guides**:
  - **Photo**, **60fps Looping Canvas Demo**, and **Inline Video** (with optional YouTube form tutorial) per exercise.
  - Separate **Active Work** and **Relax / Rest** countdown timers with `+15s / -15s` adjustments, Start/Pause, Reset, Next Exercise, and optional Web Audio timer tones.
- **Split-Screen Media & Entertainment Hub**:
  - Quick tiles and playback for **YouTube**, **YouTube Music**, **Spotify**, and **Netflix**, including inline YouTube & Spotify embeds and custom URL loading.
- **OLED TV & Remote UX**:
  - Deep OLED-safe dark surfaces (`#090709`), optional subtle OLED pixel-shift protection, high-contrast focus rings, and 2D spatial D-Pad arrow navigation (`← ↑ ↓ →`, `Enter`, `Escape`, `Space`).

## Local Development

```bash
npm install
npm run dev
```

## Testing & Verification

```bash
npm run typecheck
npm test
npm run build
npm run deploy:dry-run
```

## Deploy to Cloudflare Workers

1. Authenticate Wrangler once:
   ```bash
   npx wrangler login
   ```
2. Build and deploy:
   ```bash
   npm run deploy
   ```
3. For GitHub Actions CI/CD, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to your GitHub repository secrets.

## Agent API (Muse integration)

All endpoints require `Authorization: Bearer <AGENT_TOKEN>`. Voice control is
through Muse (phone/chat voice -> agent API), not a TV mic: writes broadcast
over the existing WebSocket so the TV UI updates in realtime (existing
state handling, no UI change).

- `GET /api/agent/summary` — v2 summary: streaks, calories 7/28d, total
  workouts, consistency %, last feeling, personal records, achievements,
  weigh-in trend, and a next-workout preview (exercises, sets/reps).
- `GET /api/agent/coach` — deterministic insights `{code,severity,message}`
  plus ONE recommendation (missed days, stale weigh-in, plateau, deload hint,
  exercise gaps, inactive profile).
- `POST /api/agent/weigh-in` `{profileId, weightKg, dateISO?}` — appends a
  weigh-in (30-250 kg), updates current weight if latest. Broadcasts realtime.
- `POST /api/agent/log-exercise` `{profileId, exerciseName, weightUsed?,
  setsCompleted?, ...}` — voice set logging via the existing exercise-log
  path. Broadcasts realtime.
- `POST /api/agent/command` `{action, seconds?}` — voice workout control
  within the current day: `next-exercise` / `prev-exercise` /
  `skip-exercise` (clamped to the day's exercise count, set resets to 1),
  `set-done` (completes the current set and starts rest, or moves to the
  next exercise when the final set completes), `start-set` (ends rest now
  so the next set starts; no-op outside rest), `pause-timer` /
  `resume-timer`, `add-rest-seconds` (default +15), `start-rest` (default:
  current rest duration). Set semantics mirror the TV: during rest,
  `currentSet` is the last completed set, and rest-end starts
  `currentSet + 1` — so `set-done` does not increment the set. Broadcasts full state
  over WebSocket; TV applies exercise/set/phase/rest realtime. Note: TV
  does not currently apply `timerRunning` from cloud state, so pause/
  resume persist server-side but may not flip the on-screen timer until
  a UI change applies it.
- `POST /api/agent/adjust` `{action:'rest-day'|'skip-day'|'set-next-day',
  profileId?, dayIndex?}` — rest/skip recorded in history (note "via Muse"),
  cursor moves are reversible via `set-next-day`. Broadcasts realtime.
- `POST /api/agent/complete-workout` `{profileIds, dayIndex?, dateISO?,
  feeling?, note?}` — records a completed workout in each profile's history
  (same entry shape and calorie estimate as the TV completion flow),
  replacing any same-date entry, and advances each program cursor to the
  next day. `dayIndex` defaults to the current program index, `dateISO` to
  today (America/Denver). Idempotent: re-posting the same date/day does not
  duplicate history or move the cursor again, and a backfill whose cursor
  already advanced leaves the cursor put. Broadcasts realtime.

Responses never include Spotify/media config or tokens.

The endpoint is protected by a Bearer token from the `AGENT_TOKEN` Worker
secret. If the secret is not set, it returns
`503 {"error":"agent api not configured"}`; a missing/wrong token returns
`401`.

Set the secret once (pick a long random value; do not commit it):

```bash
npx wrangler secret put AGENT_TOKEN
```

Then call it with that token:

```bash
curl -H "Authorization: Bearer <AGENT_TOKEN>" \
  https://mygym.teppala.com/api/agent/summary
```

> Note: the pre-existing `/api/state`, `/api/checkpoint`, `/api/exercise-log`
> and `/api/spotify/*` routes are **not** locked yet — the TV UI calls them
> without credentials, and embedding a token in frontend JS would not be
> security. Locking them is a follow-up via Cloudflare Access or a PIN flow,
> which requires a UI change.
