# G.O.A.T. — Gears, Oil And Tears

A multiplayer, web-based RoboRally-inspired factory-floor programming game built with a **Blood** backend and a **pure-SVG TypeScript** frontend.

Program five moves in secret, lock in your sequence, and watch every robot clash across conveyor belts, gears, push panels, pits, and laser corridors in deterministic step-by-step playback.

## Arenas

1. **Assembly Line** (`10x10`, Beginner, 3 Checkpoints) — Twin conveyor lanes, gentle turns, and light laser coverage.
2. **Crossfire Foundry** (`12x10`, Intermediate, 3 Checkpoints) — Dual-strength laser corridors, criss-crossing express belts, and timed push panels.
3. **Pitfall Gauntlet** (`12x10`, Advanced, 4 Checkpoints) — Deep pits, express chutes, aggressive push panels, and 4 checkpoints.

## Round Order Progression

Each round executes 5 registers (`1` through `5`) in strict deterministic order:

1. **Turn Order** — Starts with a random pilot order and rotates who goes `#1 FIRST` each round.
2. **Card** — Resolve each active robot's programmed register card in priority order.
3. **Express Conveyor** — Move robots on express belts 1 space (then resolve belt rotations).
4. **All Conveyor** — Move robots on both express and standard belts 1 space (then resolve belt rotations).
5. **Push Panel** — Activate push panels scheduled for the current register.
6. **Gear** — Rotate robots on CW/CCW gears by 90 degrees.
7. **Board Laser** — Fire wall-mounted factory lasers across open corridors.
8. **Robot Laser** — Active robots fire forward along their facing line.
9. **Energy & Checkpoint** — Collect energy on charging pads and advance checkpoint progress when standing on your next numbered checkpoint.
10. **Cleanup** — Discard played cards, reset reboot flags for the next round, and deal fresh hands.

## Fault Cards & Mixed Fault Supply

Taking laser damage or factory hazards draws from a shared, shuffled **45-card Mixed Fault Supply** (`30 Glitch · 8 Short Circuit · 4 Feedback Loop · 3 Reboot Fault`) into your discard pile:

- **Glitch** (`glitch`): Return to the Fault supply, reveal the top card of your programming deck, and execute it immediately instead.
- **Short Circuit** (`short_circuit`): A class of 8 chaotic multi-step faults (`Runaway Surge: Fwd 5`, `Stutter Step: Fwd 3 → Right → Back 1`, `Transmission Failure: Back 4`, `Wild Swerve: Left → Fwd 3 → Right`, `Spinout: Right → Back 2 → U-Turn`, `Overrev: Fwd 4 → Left`, `Gyro Lock: U-Turn → Fwd 3 → Right`, `Reverse Jolt: Back 2 → Left → Fwd 2`) that jam face-up into Register `R` for the next round so you can plan around them. Purgeable for 1E, and cleared back to the Fault supply after running once.
- **Reboot Fault** (`reboot_fault`): Return to the Fault supply and immediately Reboot your robot (clear remaining registers this round, move to the Reboot Pad, draw 2 Faults from the Mixed Fault Supply).
- **Feedback Loop** (`feedback_loop`): Every other active robot within a 3-tile diamond (Manhattan distance ≤ 3) takes 1 Glitch card into discard; return to the Fault supply and execute the top card of your programming deck.

Any Fault card in your hand must be programmed (up to 5) unless you spend Energy on **Purge Fault (1E)** to return it to the Fault supply.

- **Shutdown (Power Down)**: Instead of programming 5 cards, power down your robot for the round to skip card actions and **clear all Fault cards and jammed Short Circuits** back into the Fault supply.

### Optional Sabotage Mode

Hosts (and VIP phone players) can toggle **Sabotage Mode** in the lobby (`POST /api/games/{code}/options` with `{ token, sabotage_enabled }`). When enabled, players can spend Energy during Programming to inject a Fault card directly into an opponent's discard pile:

- **Short Circuit (`2E`)**
- **Feedback Loop (`2E`)**
- **Reboot Fault (`3E`)**

## Big Screen / Stream Mode & Phone Controller Mode (Jackbox-Style)

G.O.A.T. supports a shared Big Screen / Stream display paired with private Phone / Second-Screen controllers:

- **Big Screen / Stream Mode (`mode: "stream"`)**: Launch a host display with no pilot slot required. The display shows a cinema-scale **5-character Join Code**, a scannable **pure-SVG QR Code**, live pilot lock-in status (without exposing private hands), and automatic round playback with laser beams and narration. Supports a configurable **`0–10s` Couch / Stream Delay** (`stream_delay_sec`) so players can look up from their phones before execution starts. The first human pilot to join becomes the **VIP** (`host_id`) and can start the match, manage bots, or trigger a rematch right from their phone.
- **Phone Controller Mode**: A touch-friendly controller layout tailored for phones and tablets with large robot telemetry, 5 tappable register slots (`R1`–`R5`), card hand selection, Energy actions, lock-in confirmation, and a **Peek Board** dialog to inspect the arena at any time. You can toggle between `Controller` and `Full Board` views from the header.
- **URL Parameters & Route Aliases**:
  - `/?code=CODE` or `/join?code=CODE` — Pre-fill the join code and focus Callsign to join on a phone or browser.
  - `/?stream=CODE` or `/stream?code=CODE` — Open a room directly in Big Screen spectator mode.
  - `/?stream=CODE&obs=1` — Clean OBS Browser Source layout hiding leave/navigation chrome while keeping the join code, Round Order Rail, SVG board, lock-in status, and live feed.

## Interactive Tutorial & Custom Maps

- **Interactive Tutorial**: Open the 5-step pure-SVG visual tutorial from the header or Home page covering checkpoints, 5-register programming, Factory Round Order, Faults & jammed Short Circuits, and play modes.
- **Custom Maps & Visual Editor (`/maps`)**: Design, validate, vote on, search, sort, and play community arenas:
  - Portable **`GOATMAP1:`** export/import strings (URL-safe base64 JSON).
  - Upvoting, play counts, and case-insensitive search across name, author, and description.
  - Community maps are retained automatically and expire after **5 days without activity** (votes or plays refresh the TTL).

## Sound Effects & Licenses

G.O.A.T. bundles 15 compact **Ogg Vorbis** (`.ogg`, `158.1 KB` total) sound effects sourced from **Kenney** packs under **CC0 1.0 Universal** (Public Domain). All arena, robot, card, and QR graphics are original procedural SVGs.

- Machine-readable catalog: [`web/public/sfx/credits.json`](web/public/sfx/credits.json)
- Full pack sources, license links, and file mapping: [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md)

## License

G.O.A.T. source code, rules engine, and original SVG graphics are licensed under the **Apache License, Version 2.0** — see [`LICENSE`](LICENSE). Third-party CC0 sound effects are documented in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md).

## Build & Run

```bash
# Build the TypeScript pure-SVG frontend
cd web && npm install && npm run build

# Check, lint, test, and build the Blood server binary
cd ..
blood check && blood lint
blood test
blood build -o ./goat

# Start the server
./goat
```

For container builds (see [`Containerfile`](Containerfile)), build a release Linux binary with `blood build --release -o ./goat-linux`.
