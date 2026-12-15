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
