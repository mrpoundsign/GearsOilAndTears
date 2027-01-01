import { describe, expect, it } from "vitest";
import {
  ACTIVATION_SUB_STEPS,
  ROUND_LEGEND_STEPS,
  getSubStepLabel,
  mapSubStepToRailId,
  renderRoundOrderLegendHtml,
  renderRoundRailHtml,
  renderRulesDialogBodyHtml,
} from "./round-guide";
import type { SubStepKind } from "./types";

const FORBIDDEN_TERMS = [
  "sp" + "am",
  "mal" + "ware",
  "tro" + "jan",
  "wo" + "rm",
  "vi" + "rus",
];

describe("round-guide", () => {
  it("maps every backend sub_step kind to a progression rail step", () => {
    const mapping: Record<SubStepKind, string> = {
      priority: "priority",
      card_reveal: "card",
      card: "card",
      fall_off: "card",
      express_conveyor: "conveyor",
      all_conveyor: "conveyor",
      push_panel: "push_panel",
      gear: "gear",
      board_laser: "laser",
      robot_laser: "laser",
      energy_checkpoint: "energy_checkpoint",
      cleanup: "cleanup",
    };

    for (const [subStep, expected] of Object.entries(mapping) as Array<[SubStepKind, string]>) {
      expect(mapSubStepToRailId(subStep)).toBe(expected);
      expect(getSubStepLabel(subStep).length).toBeGreaterThan(3);
    }
    expect(getSubStepLabel("card_reveal")).toBe("2.2 Reveal Card");
    expect(getSubStepLabel("fall_off")).toBe("Hazard Fall");
  });

  it("highlights active phase, register, and sub-step on the progression rail", () => {
    expect(ACTIVATION_SUB_STEPS).toHaveLength(7);

    const programmingRail = renderRoundRailHtml({ phase: "programming", isPlayingBack: false });
    expect(programmingRail).toContain('rail-phase active">1. Programming');
    expect(programmingRail).toContain("2.1 Turn Order");
    expect(programmingRail).toContain("2.7 Checkpoints");
    expect(programmingRail).toContain("3. Cleanup");

    const laserRail = renderRoundRailHtml({
      phase: "programming",
      isPlayingBack: true,
      activeRegister: 3,
      activeSubStep: "board_laser",
    });
    expect(laserRail).toContain('rail-step active"');
    expect(laserRail).toContain("2.6 Lasers");
    expect(laserRail).toContain('reg-pip active" aria-label="Register 3"');

    const cleanupRail = renderRoundRailHtml({
      phase: "programming",
      isPlayingBack: true,
      activeRegister: 5,
      activeSubStep: "cleanup",
    });
    expect(cleanupRail).toContain("active-amber");
  });

  it("renders full rules dialog content with zero forbidden terms", () => {
    const html = renderRulesDialogBodyHtml();
    expect(html).toContain("Phase 1 — Programming");
    expect(html).toContain("Phase 2 — Activation");
    expect(html).toContain("Phase 3 — Cleanup");
    expect(html).toContain("Rotating Turn Order");
    expect(html).toContain("Shutdown (Power Down)");
    expect(html).toContain("Reboot Rules");
    expect(html).toContain("Purge Fault");
    expect(html).toContain("Overclock Draw");
    expect(html).toContain("45-Card Mixed Fault Supply");
    expect(html).toContain("30 Glitch");
    expect(html).toContain("Sabotage Mode");
    expect(html).toContain("Fault Cards");
    expect(html).toContain("Glitch");
    expect(html).toContain("Short Circuit");
    expect(html).toContain("Reboot Fault");
    expect(html).toContain("Feedback Loop");
    expect(html).toContain("<svg");
    expect(html).not.toContain("<img");

    // Inline icons on every Round Order step (Phase 1, 2.1..2.7 including dual belt/laser icons, Phase 3)
    const stepIconMatches = html.match(/class="rules-step-icon"/g) ?? [];
    expect(stepIconMatches.length).toBe(9);

    // Inline icon badges on all 6 Key Systems cards (incl. Shutdown)
    const cardIconMatches = html.match(/class="rules-card-icon"/g) ?? [];
    expect(cardIconMatches.length).toBe(6);

    // Mini pure-SVG card thumbnails for all 4 Fault cards
    const faultThumbMatches = html.match(/class="rules-fault-thumb"><svg /g) ?? [];
    expect(faultThumbMatches.length).toBe(4);
    expect(html).toContain('aria-label="Glitch card (Fault)"');
    expect(html).toContain('aria-label="Short Circuit card (Fault)"');
    expect(html).toContain('aria-label="Reboot Fault card (Fault)"');
    expect(html).toContain('aria-label="Feedback Loop card (Fault)"');

    // Arena Tile Legend has all 11 tiles + Wall + Board Laser = 13 swatches
    const swatchMatches = html.match(/class="legend-swatch"><svg /g) ?? [];
    expect(swatchMatches.length).toBe(13);
    expect(html).toContain("<strong>Wall</strong>");
    expect(html).toContain("<strong>Board Laser</strong>");

    const lower = html.toLowerCase();
    for (const term of FORBIDDEN_TERMS) {
      expect(lower).not.toContain(term);
    }
  });

  it("renders left-side round order legend with 11 icon steps and exact sub-step highlights", () => {
    expect(ROUND_LEGEND_STEPS).toHaveLength(11);

    const expressHtml = renderRoundOrderLegendHtml({
      phase: "programming",
      isPlayingBack: true,
      activeRegister: 2,
      activeSubStep: "express_conveyor",
    });
    expect(expressHtml).toContain("Activation");
    expect(expressHtml).toContain('class="legend-reg-bar"');
    expect(expressHtml.indexOf("legend-reg-bar")).toBeLessThan(expressHtml.indexOf("round-legend-list"));
    expect(expressHtml).toContain('class="legend-reg-pip is-done" aria-label="Register 1">R1</span>');
    expect(expressHtml).toContain('class="legend-reg-pip is-active" aria-label="Register 2">R2</span>');
    expect(expressHtml).toContain('class="legend-reg-pip" aria-label="Register 3">R3</span>');
    expect((expressHtml.match(/<svg /g) ?? []).length).toBe(11);
    expect(expressHtml).toContain('is-active">\n      <div class="round-legend-icon">');
    expect(expressHtml).toMatch(/is-active"[\s\S]*?2\.3a[\s\S]*?Express Belts/);
    expect(expressHtml).toMatch(/is-done"[\s\S]*?2\.2[\s\S]*?Cards/);

    const allBeltHtml = renderRoundOrderLegendHtml({
      phase: "programming",
      isPlayingBack: true,
      activeRegister: 2,
      activeSubStep: "all_conveyor",
    });
    expect(allBeltHtml).toMatch(/is-active"[\s\S]*?2\.3b[\s\S]*?All Belts/);

    const boardLaserHtml = renderRoundOrderLegendHtml({
      phase: "programming",
      isPlayingBack: true,
      activeRegister: 4,
      activeSubStep: "board_laser",
    });
    expect(boardLaserHtml).toMatch(/is-active"[\s\S]*?2\.6a[\s\S]*?Board Lasers/);

    const robotLaserHtml = renderRoundOrderLegendHtml({
      phase: "programming",
      isPlayingBack: true,
      activeRegister: 4,
      activeSubStep: "robot_laser",
    });
    expect(robotLaserHtml).toMatch(/is-active"[\s\S]*?2\.6b[\s\S]*?Robot Lasers/);

    const cleanupHtml = renderRoundOrderLegendHtml({
      phase: "programming",
      isPlayingBack: true,
      activeRegister: 5,
      activeSubStep: "cleanup",
    });
    expect(cleanupHtml).toContain("Cleanup");
    expect((cleanupHtml.match(/legend-reg-pip is-done/g) ?? []).length).toBe(5);
    expect(cleanupHtml).toMatch(/is-active"[\s\S]*?3<\/span>[\s\S]*?Cleanup/);
  });
});
