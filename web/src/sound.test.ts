import { describe, expect, it } from "vitest";
import {
  AUDIO_STORAGE_KEY,
  clampVolume,
  isWallBumpEvent,
  loadAudioPrefs,
  renderCreditsDialogHtml,
  saveAudioPrefs,
  soundCueForEvent,
  type SfxCreditsManifest,
} from "./sound";
import type { StepEventView } from "./types";

function makeEvent(partial: Partial<StepEventView>): StepEventView {
  return {
    register: 1,
    sub_step: "card",
    actor_id: 1,
    card_kind: "",
    message: "",
    robots: [],
    beams: [],
    ...partial,
  };
}

describe("sound helpers", () => {
  it("maps every StepEvent sub_step and card_kind to the right SoundCue", () => {
    expect(soundCueForEvent(null)).toBeNull();
    expect(soundCueForEvent(makeEvent({ sub_step: "priority" }))).toBeNull();
    expect(soundCueForEvent(makeEvent({ sub_step: "cleanup" }))).toBeNull();
    expect(soundCueForEvent(makeEvent({ sub_step: "card_reveal", card_kind: "move1" }))).toBe("card_reveal");
    expect(
      soundCueForEvent(
        makeEvent({ sub_step: "card_reveal", source_card_kind: "glitch", card_kind: "turn_left" }),
      ),
    ).toBe("fault");

    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "move1", message: "Nova tries Move 1 but is blocked." }))).toBe("wall_bump");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "move2", message: "Nova executes Move 2 (moved 1, hits wall)." }))).toBe("wall_bump");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "move2", message: "Nova executes Move 2 (moved 2)." }))).toBe("robot_move");
    expect(isWallBumpEvent(makeEvent({ sub_step: "card", card_kind: "backup", message: "Nova tries Back Up but is blocked." }))).toBe(true);
    expect(isWallBumpEvent(makeEvent({ sub_step: "card_reveal", card_kind: "move1", message: "blocked" }))).toBe(false);
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "move1" }))).toBe("robot_move");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "move2" }))).toBe("robot_move");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "move3" }))).toBe("robot_move");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "backup" }))).toBe("robot_move");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "turn_left" }))).toBe("robot_turn");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "turn_right" }))).toBe("robot_turn");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "u_turn" }))).toBe("robot_turn");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "power_up" }))).toBe("energy");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "glitch" }))).toBe("fault");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "short_circuit" }))).toBe("fault");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "reboot_fault" }))).toBe("fault");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "feedback_loop" }))).toBe("fault");
    expect(soundCueForEvent(makeEvent({ sub_step: "card", card_kind: "again" }))).toBeNull();

    expect(soundCueForEvent(makeEvent({ sub_step: "express_conveyor" }))).toBe("conveyor");
    expect(soundCueForEvent(makeEvent({ sub_step: "all_conveyor" }))).toBe("conveyor");
    expect(soundCueForEvent(makeEvent({ sub_step: "gear" }))).toBe("gear");
    expect(soundCueForEvent(makeEvent({ sub_step: "push_panel" }))).toBe("push_panel");
    expect(soundCueForEvent(makeEvent({ sub_step: "board_laser" }))).toBe("laser");
    expect(soundCueForEvent(makeEvent({ sub_step: "robot_laser" }))).toBe("laser");
    expect(soundCueForEvent(makeEvent({ sub_step: "fall_off" }))).toBe("fall_reboot");

    expect(soundCueForEvent(makeEvent({ sub_step: "energy_checkpoint", message: "Gained +1 Energy" }))).toBe("energy");
    expect(soundCueForEvent(makeEvent({ sub_step: "energy_checkpoint", message: "Reached checkpoint 2!" }))).toBe("checkpoint");
    expect(soundCueForEvent(makeEvent({ sub_step: "energy_checkpoint", message: "Alice WINS the arena!" }))).toBe("win");
  });

  it("clamps volume and persists audio preferences cleanly", () => {
    expect(clampVolume(-0.4)).toBe(0);
    expect(clampVolume(1.9)).toBe(1);
    expect(clampVolume(0.42)).toBe(0.42);
    expect(clampVolume(Number.NaN)).toBe(0.55);

    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    expect(loadAudioPrefs(fakeStorage)).toEqual({ muted: false, volume: 0.55 });
    saveAudioPrefs(fakeStorage, { muted: true, volume: 2.5 });
    expect(JSON.parse(store.get(AUDIO_STORAGE_KEY) ?? "{}")).toEqual({ muted: true, volume: 1 });
    expect(loadAudioPrefs(fakeStorage)).toEqual({ muted: true, volume: 1 });
  });

  it("escapes credits manifest HTML and blocks unsafe URLs", () => {
    const manifest: SfxCreditsManifest = {
      updated: "2026-12-28",
      format: "ogg",
      packs: [
        {
          id: "kenney-test",
          name: "Sci-Fi <Sounds>",
          author: "Kenney",
          license: "CC0 1.0 Universal",
          spdx: "CC0-1.0",
          license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
          source_url: "javascript:alert(1)",
          notes: "Verified CC0",
        },
      ],
      cues: [
        {
          id: "laser",
          file: "laser.ogg",
          label: "Laser <Beam>",
          pack_id: "kenney-test",
          original_file: "laserSmall_000.ogg",
          bytes: 4096,
        },
      ],
      original_assets: [
        { name: "Procedural SVGs", author: "G.O.A.T. (Gears, Oil And Tears)" },
      ],
    };

    const html = renderCreditsDialogHtml(manifest, true);
    expect(html).toContain("Sci-Fi &lt;Sounds&gt;");
    expect(html).toContain("Laser &lt;Beam&gt;");
    expect(html).toContain("CC0-1.0");
    expect(html).toContain("4.0 KB");
    expect(html).toContain("data-action=\"preview-sfx\"");
    expect(html).toContain("/THIRD_PARTY_LICENSES.md");
    expect(html).toContain("currently muted");
    expect(html).not.toContain("javascript:");
  });
});
