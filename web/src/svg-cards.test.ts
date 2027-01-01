import { describe, expect, it } from "vitest";
import { renderCardSvg } from "./svg-cards";
import { FAULT_CARDS_INFO, type CardKind, type CardView } from "./types";

const FORBIDDEN_TERMS = [
  "sp" + "am",
  "mal" + "ware",
  "tro" + "jan",
  "wo" + "rm",
  "vi" + "rus",
];

const ALL_CARDS: CardView[] = [
  { id: 1, kind: "move1", name: "Move 1", priority: 500, is_fault: false },
  { id: 2, kind: "move2", name: "Move 2", priority: 700, is_fault: false },
  { id: 3, kind: "move3", name: "Move 3", priority: 840, is_fault: false },
  { id: 4, kind: "backup", name: "Back Up", priority: 430, is_fault: false },
  { id: 5, kind: "turn_left", name: "Turn Left", priority: 120, is_fault: false },
  { id: 6, kind: "turn_right", name: "Turn Right", priority: 240, is_fault: false },
  { id: 7, kind: "u_turn", name: "U-Turn", priority: 60, is_fault: false },
  { id: 8, kind: "power_up", name: "Power Up", priority: 350, is_fault: false },
  { id: 9, kind: "again", name: "Again", priority: 900, is_fault: false },
  { id: 10, kind: "glitch", name: "Glitch", priority: 0, is_fault: true },
  { id: 11, kind: "short_circuit", name: "Short Circuit", priority: 0, is_fault: true },
  { id: 12, kind: "reboot_fault", name: "Reboot Fault", priority: 0, is_fault: true },
  { id: 13, kind: "feedback_loop", name: "Feedback Loop", priority: 0, is_fault: true },
];

describe("svg-cards", () => {
  it("renders unique crisp SVG markup for all 13 card kinds", () => {
    const rendered = new Set<CardKind>();
    for (const card of ALL_CARDS) {
      const svg = renderCardSvg(card);
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg).toContain(card.name);
      if (card.is_fault) {
        expect(svg).toContain("FAULT");
      } else {
        expect(svg).toContain(String(card.priority));
      }
      rendered.add(card.kind);
      const lower = svg.toLowerCase();
      for (const term of FORBIDDEN_TERMS) {
        expect(lower).not.toContain(term);
      }
    }
    expect(rendered.size).toBe(13);
  });

  it("includes slot indicator when rendered inside a register and hides priority when requested", () => {
    const svg = renderCardSvg(ALL_CARDS[0], { slotIndex: 2, compact: true });
    expect(svg).toContain("R3");

    const preview = renderCardSvg(
      { id: 99, kind: "move2", name: "Move 2", priority: 0, is_fault: false },
      { compact: true, hidePriority: true },
    );
    expect(preview).not.toContain(">0</text>");
  });

  it("renders short_circuit class maneuver steps, card name, and JAM badge when jammed", () => {
    const sc: CardView = {
      id: 42,
      kind: "short_circuit",
      name: "Stutter Step",
      priority: 0,
      is_fault: true,
      variant: 2,
      detail: "Fwd 3 → Right → Back 1",
    };
    const svg = renderCardSvg(sc, { slotIndex: 1, compact: true, jammed: true });
    expect(svg).toContain("JAM");
    expect(svg).toContain("Stutter Step");
    expect(svg).toContain("SHORT CIRCUIT");
    expect(svg).toContain("FWD 3");
    expect(svg).toContain("→ RIGHT");
    expect(svg).toContain("→ BACK 1");
    expect(svg).toContain("ERR");
    expect(svg).not.toContain(">R2</text>");
  });

  it("renders single-step short_circuit maneuver prominently", () => {
    const sc: CardView = {
      id: 43,
      kind: "short_circuit",
      name: "Transmission Failure",
      priority: 0,
      is_fault: true,
      variant: 3,
      detail: "Back 4",
    };
    const svg = renderCardSvg(sc);
    expect(svg).toContain("Transmission Failure");
    expect(svg).toContain("BACK 4");
    expect(svg).toContain("SHORT CIRCUIT");
    expect(svg).toContain("Transmission Failure — Short Circuit: Back 4");
  });

  it("exposes all 4 renamed Fault cards with clean terminology", () => {
    const names = FAULT_CARDS_INFO.map((f) => f.name);
    expect(names).toEqual(["Glitch", "Short Circuit", "Reboot Fault", "Feedback Loop"]);
    const blob = JSON.stringify(FAULT_CARDS_INFO).toLowerCase();
    for (const term of FORBIDDEN_TERMS) {
      expect(blob).not.toContain(term);
    }
  });
});
