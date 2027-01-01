# Third-Party Licenses & Asset Credits

All bundled sound effects in `web/public/sfx/` are **CC0 1.0 Universal (Public Domain)** audio assets created by **Kenney**. Attribution is not legally required under CC0-1.0, and is provided here for transparency and appreciation.

## Audio Packs

| Pack ID | Pack Name | Author | License | Source URL | License URL | Verification |
|---|---|---|---|---|---|---|
| `kenney-interface-sounds` | Interface Sounds | Kenney | CC0 1.0 Universal (`CC0-1.0`) | https://kenney.nl/assets/interface-sounds | https://creativecommons.org/publicdomain/zero/1.0/ | Verified from included `License.txt` |
| `kenney-digital-audio` | Digital Audio | Kenney | CC0 1.0 Universal (`CC0-1.0`) | https://kenney.nl/assets/digital-audio | https://creativecommons.org/publicdomain/zero/1.0/ | Verified from included `License.txt` |
| `kenney-impact-sounds` | Impact Sounds | Kenney | CC0 1.0 Universal (`CC0-1.0`) | https://kenney.nl/assets/impact-sounds | https://creativecommons.org/publicdomain/zero/1.0/ | Verified from included `License.txt` |
| `kenney-sci-fi-sounds` | Sci-Fi Sounds | Kenney | CC0 1.0 Universal (`CC0-1.0`) | https://kenney.nl/assets/sci-fi-sounds | https://creativecommons.org/publicdomain/zero/1.0/ | Verified from CC0-1.0 `LICENSE` in mirror of Kenney's official pack (`Boyquotes/kenney-sci-fi-sounds-for-godot`) |

*(Note: Official `kenney.nl` download pages returned HTTP 403 to non-browser automated requests; packs were fetched from public GitHub mirrors containing the original unmodified Ogg Vorbis files and verified CC0 license files.)*

## Bundled Sound Effect Mapping

Format: **Ogg Vorbis** (`.ogg`, MIME type `audio/ogg`), 15 cues, **158.1 KB** total (161,878 bytes). Machine-readable catalog: [`web/public/sfx/credits.json`](web/public/sfx/credits.json).

| Cue ID | Label | Bundled File | Bytes | Pack ID | Original File |
|---|---|---|---:|---|---|
| `ui_click` | UI Click | `ui_click.ogg` | 4,275 | `kenney-interface-sounds` | `click_002.ogg` |
| `card_lock` | Card Lock-In | `card_lock.ogg` | 8,968 | `kenney-interface-sounds` | `confirmation_001.ogg` |
| `card_reveal` | Card Reveal Flash | `card_reveal.ogg` | 12,111 | `kenney-interface-sounds` | `maximize_001.ogg` |
| `robot_move` | Robot Move | `robot_move.ogg` | 19,616 | `kenney-sci-fi-sounds` | `door_open_000.ogg` |
| `robot_turn` | Robot Turn | `robot_turn.ogg` | 7,248 | `kenney-interface-sounds` | `switch_004.ogg` |
| `conveyor` | Conveyor Belt | `conveyor.ogg` | 20,369 | `kenney-sci-fi-sounds` | `door_close_000.ogg` |
| `gear` | Rotating Gear | `gear.ogg` | 7,651 | `kenney-impact-sounds` | `impactMetal_light_000.ogg` |
| `push_panel` | Push Panel | `push_panel.ogg` | 11,617 | `kenney-impact-sounds` | `impactPunch_heavy_000.ogg` |
| `laser` | Laser Beam | `laser.ogg` | 7,286 | `kenney-sci-fi-sounds` | `laser_small_000.ogg` |
| `fault` | Fault / Sabotage | `fault.ogg` | 9,847 | `kenney-digital-audio` | `zapTwoTone.ogg` |
| `fall_reboot` | Fall & Reboot | `fall_reboot.ogg` | 14,317 | `kenney-sci-fi-sounds` | `low_frequency_explosion_000.ogg` |
| `energy` | Energy / Purge | `energy.ogg` | 9,043 | `kenney-digital-audio` | `powerUp3.ogg` |
| `checkpoint` | Checkpoint | `checkpoint.ogg` | 8,082 | `kenney-digital-audio` | `threeTone2.ogg` |
| `win` | Match Winner | `win.ogg` | 14,169 | `kenney-interface-sounds` | `confirmation_002.ogg` |
| `wall_bump` | Wall Bump Clunk | `wall_bump.ogg` | 7,279 | `kenney-impact-sounds` | `impactMetal_heavy_001.ogg` |

## Original Project Assets

All original G.O.A.T. source code, rules engine, and procedural SVG graphics are licensed under the **Apache License, Version 2.0** ([`LICENSE`](LICENSE)).

- **Arena, Robot, Card & QR SVGs** — *G.O.A.T. (Gears, Oil And Tears)* (procedural geometric vector graphics, zero external images; Apache-2.0).
- **Round Order & Rules Engine** — *G.O.A.T. (Gears, Oil And Tears)* (written in Blood and TypeScript; Apache-2.0).
