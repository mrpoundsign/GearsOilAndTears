import { describe, expect, it } from "vitest";
import {
  FEEDBACK_LOOP_RADIUS,
  buildLightningPoints,
  clampNameplatePosition,
  computeBumpVector,
  computeShortestAngle,
  formatActionTag,
  getFeedbackLoopDiamondTiles,
  isOutOfBounds,
  renderCheckpointPopMarkup,
  renderFeedbackLoopElectricMarkup,
  renderPowerUpEnergyMarkup,
  renderWallBumpSparksMarkup,
  shouldTriggerFeedbackLoopElectric,
} from "./board-animator";
import type { RobotRenderState } from "./svg-board";
import type { BoardView, Dir, StepEventView } from "./types";

const DIRS: readonly Dir[] = ["N", "E", "S", "W"];
const BASE_DEG: Record<Dir, number> = { N: 0, E: 90, S: 180, W: 270 };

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

describe("board-animator helpers", () => {
  it("computes shortest rotation delta for all 16 Dir -> Dir transitions", () => {
    for (const from of DIRS) {
      for (const to of DIRS) {
        const next = computeShortestAngle(BASE_DEG[from], to);
        const delta = next - BASE_DEG[from];
        expect(Math.abs(delta)).toBeLessThanOrEqual(180);
        expect(((next % 360) + 360) % 360).toBe(BASE_DEG[to]);
      }
    }

    // Specific wrap-around cases: never spin 270° backwards!
    expect(computeShortestAngle(270, "N")).toBe(360); // W -> N Turn Right = +90
    expect(computeShortestAngle(0, "W")).toBe(-90); // N -> W Turn Left = -90
    expect(computeShortestAngle(360, "E")).toBe(450); // Accumulated full spin +90
    expect(computeShortestAngle(-90, "S")).toBe(-180); // W (-90) -> S (-180) = -90
    expect(computeShortestAngle(0, "S")).toBe(180); // Consistent CW U-Turn
    expect(computeShortestAngle(90, "E")).toBe(90); // No-op
  });

  it("formats crisp action tags for cards, hazards, and reboot states", () => {
    expect(formatActionTag(makeEvent({ sub_step: "card", card_kind: "move2" }), true, false, false)).toBe("Move 2");
    expect(formatActionTag(makeEvent({ sub_step: "card", card_kind: "turn_right" }), false, true, false)).toBe("Turn Right");
    expect(formatActionTag(makeEvent({ sub_step: "card", card_kind: "u_turn" }), false, true, false)).toBe("U-Turn");
    expect(formatActionTag(makeEvent({ sub_step: "card", card_kind: "glitch" }), false, false, false)).toBe("Glitch");
    expect(formatActionTag(makeEvent({ sub_step: "express_conveyor" }), true, false, false)).toBe("Express Belt");
    expect(formatActionTag(makeEvent({ sub_step: "all_conveyor" }), true, false, false)).toBe("Conveyor");
    expect(formatActionTag(makeEvent({ sub_step: "push_panel" }), true, false, false)).toBe("Pushed");
    expect(formatActionTag(makeEvent({ sub_step: "gear" }), false, true, false)).toBe("Gear");
    expect(formatActionTag(makeEvent({ sub_step: "board_laser" }), false, false, false)).toBe("Hit!");
    expect(formatActionTag(makeEvent({ sub_step: "energy_checkpoint", message: "Gained 1 energy" }), false, false, false)).toBe("+Energy");
    expect(formatActionTag(makeEvent({ sub_step: "energy_checkpoint", message: "Reached checkpoint 2" }), false, false, false)).toBe("Checkpoint!");
    expect(formatActionTag(makeEvent({ sub_step: "card_reveal", card_kind: "move3" }), false, false, false)).toBe("Move 3");
    expect(formatActionTag(makeEvent({ sub_step: "fall_off", message: "Fell off the board!" }), true, false, false, true)).toBe("Fell Off!");
    expect(formatActionTag(makeEvent({ sub_step: "fall_off", message: "Fell into a pit!" }), true, false, false, false)).toBe("Pit!");
    expect(formatActionTag(makeEvent({ sub_step: "card", card_kind: "move1" }), true, false, true)).toBe("Reboot!");
    expect(formatActionTag(null, false, false, false)).toBe("");
  });

  it("clamps off-edge fall coordinates inside the SVG perimeter", () => {
    expect(isOutOfBounds(-1, 4, 10, 10)).toBe(true);
    expect(isOutOfBounds(10, 4, 10, 10)).toBe(true);
    expect(isOutOfBounds(4, 10, 10, 10)).toBe(true);
    expect(isOutOfBounds(4, -1, 10, 10)).toBe(true);
    expect(isOutOfBounds(0, 0, 10, 10)).toBe(false);

    const tile = 64;
    const pad = 22;
    const pillW = 120;
    const offLeft = clampNameplatePosition(-1, 4, tile, pad, 10, 10, pillW);
    expect(offLeft.px).toBeGreaterThanOrEqual(pillW / 2 + 4);
    expect(offLeft.py).toBeGreaterThanOrEqual(12);

    const offTop = clampNameplatePosition(5, -1, tile, pad, 10, 10, pillW);
    expect(offTop.py).toBeGreaterThan(pad + tile);
  });

  it("clamps floating nameplates horizontally and flips below on top row", () => {
    const tile = 64;
    const pad = 22;
    const w = 10;
    const h = 10;
    const pillW = 110;

    // Top row (y=0) flips BELOW the robot tile so it never clips off the top edge
    const topPos = clampNameplatePosition(5, 0, tile, pad, w, h, pillW);
    expect(topPos.py).toBeGreaterThan(pad + tile);
    expect(topPos.anchorY).toBe(pad + tile);

    // Lower row places nameplate ABOVE the robot tile
    const midPos = clampNameplatePosition(5, 5, tile, pad, w, h, pillW);
    expect(midPos.py).toBeLessThan(pad + 5 * tile);

    // Left edge (x=0) clamps px >= halfW + margin
    const leftPos = clampNameplatePosition(0, 4, tile, pad, w, h, pillW);
    expect(leftPos.px).toBeGreaterThanOrEqual(pillW / 2 + 4);

    // Right edge (x=9) clamps px <= viewW - halfW - margin
    const viewW = w * tile + pad * 2;
    const rightPos = clampNameplatePosition(9, 4, tile, pad, w, h, pillW);
    expect(rightPos.px).toBeLessThanOrEqual(viewW - pillW / 2 - 4);
  });

  it("computes Feedback Loop 3-tile diamond tiles and deterministic lightning points", () => {
    expect(FEEDBACK_LOOP_RADIUS).toBe(3);

    const interior = getFeedbackLoopDiamondTiles(5, 5, 12, 10, 3);
    expect(interior).toHaveLength(25);
    for (const t of interior) {
      expect(Math.abs(t.x - 5) + Math.abs(t.y - 5)).toBeLessThanOrEqual(3);
      expect(t.dist).toBe(Math.abs(t.x - 5) + Math.abs(t.y - 5));
    }

    const corner = getFeedbackLoopDiamondTiles(0, 0, 12, 10, 3);
    expect(corner).toHaveLength(10); // 1 + 2 + 3 + 4 in-bounds tiles

    const ptsA = buildLightningPoints(10, 20, 150, 90, 6, 12, 42);
    const ptsB = buildLightningPoints(10, 20, 150, 90, 6, 12, 42);
    expect(ptsA).toBe(ptsB); // deterministic (no Math.random)
    const pairs = ptsA.split(" ");
    expect(pairs).toHaveLength(7); // segments + 1
    expect(pairs[0]).toBe("10.0,20.0");
    expect(pairs[6]).toBe("150.0,90.0");
  });

  it("renders Feedback Loop electric FX only on card execution and targets active robots within distance 3", () => {
    expect(shouldTriggerFeedbackLoopElectric(makeEvent({ sub_step: "card", card_kind: "feedback_loop" }))).toBe(true);
    expect(shouldTriggerFeedbackLoopElectric(makeEvent({ sub_step: "card_reveal", card_kind: "feedback_loop" }))).toBe(false);
    expect(shouldTriggerFeedbackLoopElectric(makeEvent({ sub_step: "card", card_kind: "glitch" }))).toBe(false);
    expect(shouldTriggerFeedbackLoopElectric(null)).toBe(false);

    const board: BoardView = {
      id: "test_arc",
      name: "Test Arc",
      difficulty: "Beginner",
      width: 12,
      height: 10,
      checkpoint_count: 3,
      description: "Test",
      tiles: [],
      lasers: [],
    };
    const actor: RobotRenderState = {
      id: 1, name: "Emitter", color_id: 0, is_bot: false, x: 5, y: 5, dir: "E",
      energy: 0, next_checkpoint: 1, rebooting: false, shutdown: false, faults_count: 0, turn_order: 1,
    };
    const nearHit: RobotRenderState = { ...actor, id: 2, name: "Near", x: 8, y: 5 }; // dist = 3 (HIT)
    const tooFar: RobotRenderState = { ...actor, id: 3, name: "Far", x: 9, y: 5 }; // dist = 4 (SAFE)
    const asleep: RobotRenderState = { ...actor, id: 4, name: "Asleep", x: 6, y: 5, rebooting: true }; // rebooting (SAFE)

    const markup = renderFeedbackLoopElectricMarkup(board, [actor, nearHit, tooFar, asleep], actor, 22, 7);
    expect(markup).toContain('class="fx-feedback-electric"');
    expect(markup).toContain('class="fx-electric-diamond"');
    expect((markup.match(/class="fx-electric-tile /g) ?? []).length).toBe(25);
    expect((markup.match(/class="fx-lightning-bolt"/g) ?? []).length).toBe(8);
    // Exactly 1 struck opponent (nearHit only)
    expect((markup.match(/class="fx-lightning-strike-core"/g) ?? []).length).toBe(1);
    expect((markup.match(/class="fx-glitch-pop"/g) ?? []).length).toBe(1);
    expect(markup).toContain("+1 GLITCH");
  });

  it("renders wall bump sparks, power-up energy motes, and checkpoint popups", () => {
    expect(computeBumpVector("N", "move1", "Nova tries Move 1 but is blocked.")).toEqual({ dx: 0, dy: -1 });
    expect(computeBumpVector("E", "backup", "Nova tries Back Up but is blocked.")).toEqual({ dx: -1, dy: 0 });
    expect(computeBumpVector("E", "short_circuit", "Nova backs up 1, hits wall.")).toEqual({ dx: -1, dy: 0 });

    const sparks = renderWallBumpSparksMarkup(100, 100, 1, 0);
    expect(sparks).toContain('class="fx-wall-spark"');
    expect((sparks.match(/<line /g) ?? []).length).toBe(3);

    const energy = renderPowerUpEnergyMarkup(120, 140);
    expect((energy.match(/class="fx-energy-mote"/g) ?? []).length).toBe(3);
    expect(energy).toContain('class="fx-energy-halo"');
    expect(energy).toContain('class="fx-energy-pop"');
    expect(energy).toContain("+1E");

    const cp = renderCheckpointPopMarkup(200, 180);
    expect(cp).toContain('class="fx-cp-pop"');
    expect(cp).toContain("CP ✓");
  });
});
