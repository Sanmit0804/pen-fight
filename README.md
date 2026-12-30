# Pen Fight — Last Bench Edition

A mobile-first 3D browser recreation of the classic Indian school-desk pen fighting game (*"the unofficial sport of the last bench"*), built with **React 19 + TypeScript + Three.js + Rapier3D WASM**.

## Quick Start

```bash
npm install && npm run dev
```

Open `http://localhost:5173` on desktop or your phone (same Wi-Fi network — Vite binds with `--host` and mounts the built-in WebSocket room relay at `/ws/rooms`).

## Game Modes

- **Local Pass-and-Play (2–6 players)**
  - **2P Duel**: standard wooden desk (`1.0m × 0.62m`), Best of 5 (first to 3), rotating opening turn & spawn sides.
  - **3P Desk**: standard desk, sequential *Last Pen Standing*, first to 3 wins.
  - **4–6P Party**: wider wooden desk (`1.35m × 0.80m`), *Last Pen Standing*, first to 2 wins, landscape/fullscreen friendly, cumulative **Series Standings** with **Save & Resume** in `localStorage`.
- **Private Online Friend Rooms (2–10 players + Watch Link)**
  - Generates both a live shareable URL (`/?room=XXXXXX`) **and** a 6-character manual Room Code (omits ambiguous `0`, `O`, `1`, `I`).
  - Optional read-only spectator watch link (`/?watch=XXXXXX`) with live reactions (`👏`, `😱`, `🔥`, `😅`).
  - Ready gating (switching pens resets Ready), `3-2-1` countdown + school bell, deterministic fixed-timestep playback (`SHOT_ACCEPTED`), host-authoritative transform reconciliation (`TURN_SETTLED`), 30s turn timer (skip on 1st timeout, forfeit on 2nd consecutive), 45s disconnect grace pause/recovery, and synchronized instant Rematch.

## Key Engineering Highlights

- **Fixed-timestep 3D Physics (`1/120` s + CCD)** via `@dimforge/rapier3d-compat` so flicks behave identically on 30fps phones and 120fps monitors without tunneling.
- **12 Distinct Indian School Pens** in a single-file registry (`src/data/pens.ts`, default `PEN_NAMING_MODE = 'LOOKALIKE'` with one-line flip to `'REAL'`):
  - **Tri-Max** uses an actual chamfered triangular prism convex hull collider so it sits flat and resists rolling.
  - **MegaTop** uses an actual compound two-part rigid body (lighter barrel + heavy oversized cap) shifting its real center of mass so center flicks naturally wobble and curve.
- **3-Channel Web Audio Mixer**: independent volume & mute for **Room** (ceiling fan hum & tone), **Game Sounds** (flick pop, plastic/steel pen clacks, wood slide, floor drop, chalk writing, brass school bell), and **Crowd** (cheers & spectator reactions).
- **Swappable `RoomTransport` (`src/modes/friend/transport.ts`)**:
  1. `SupabaseRealtimeTransport` (production cross-device internet rooms when env vars are set)
  2. `WsRelayTransport` (built-in dev/LAN WebSocket relay at `/ws/rooms` with optional open-desk network discovery)
  3. `BroadcastChannelTransport` (pure static cross-tab fallback)

## Environment Variables (Optional Production Setup)

Create `.env.local` for internet-wide Friend Rooms via **Supabase Realtime**:

```env
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-key>

# Optional standalone WebSocket relay override instead of Supabase:
# VITE_ROOM_WS_URL=wss://your-relay.example.com/ws/rooms
```

Optional bot protection on the Vercel serverless helper route (`api/room-code.ts`):

```env
TURNSTILE_SECRET_KEY=<your-cloudflare-turnstile-secret>
```

## Drop-In Real Assets (Optional)

- **Photographed pen barrel wraps**: see [public/pens/README.md](./public/pens/README.md) — drop PNG/JPG textures into `public/pens/` and set `photoTextureUrl` on the pen entry in `src/data/pens.ts`.
- **Recorded classroom audio**: see [public/audio/README.md](./public/audio/README.md) — drop `.mp3` clips into `public/audio/`; the engine auto-loads any file found and falls back to procedural Web Audio synthesis for the rest.

## Scripts

```bash
npm run dev        # Vite dev server + built-in /ws/rooms LAN relay
npm run relay      # Standalone WebSocket room relay (PORT=8787)
npm run typecheck  # Strict TypeScript check (tsc --noEmit)
npm test           # Vitest unit & Rapier3D physics suite
npm run build      # Typecheck + production bundle
```
