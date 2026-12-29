import { describe, expect, it } from "vitest";
import { escapeHtml } from "./types";
import {
  TUTORIAL_SLIDES,
  TUTORIAL_SLIDE_COUNT,
  renderTutorialDialogHtml,
} from "./tutorial";

const FORBIDDEN_TERMS = [
  "sp" + "am",
  "mal" + "ware",
  "tro" + "jan",
  "wo" + "rm",
  "vi" + "rus",
];

describe("tutorial", () => {
  it("exports 5 visual tutorial slides with expected titles", () => {
    expect(TUTORIAL_SLIDE_COUNT).toBe(5);
    expect(TUTORIAL_SLIDES).toHaveLength(5);
    expect(TUTORIAL_SLIDES.map((s) => s.title)).toEqual([
      "Goal & Checkpoints",
      "Program 5 Registers",
      "Factory Round Order",
      "Faults, Reboots & Short Circuits",
      "Play Modes & Custom Maps",
    ]);
  });

  it("renders every slide cleanly with inline SVGs, active pip, and zero forbidden words", () => {
    for (let i = 0; i < TUTORIAL_SLIDE_COUNT; i++) {
      const html = renderTutorialDialogHtml(i);
      expect(html).toContain(`data-slide-index="${i}"`);
      expect(html).toContain(`Step ${i + 1} of 5`);
      expect(html).toContain(escapeHtml(TUTORIAL_SLIDES[i].title));
      expect(html).toContain("<svg ");
      expect(html).not.toContain("<img");

      // Active pip matches current step
      expect(html).toContain(
        `class="tutorial-pip is-active" data-action="tutorial-goto" data-step="${i}"`,
      );
      expect(html).toContain('aria-current="step"');
      expect(html).not.toContain('aria-label="Close tutorial"');

      // Navigation buttons
      if (i === 0) {
        expect(html).toMatch(/data-action="tutorial-prev" disabled/);
      } else {
        expect(html).not.toMatch(/data-action="tutorial-prev" disabled/);
      }
      if (i === TUTORIAL_SLIDE_COUNT - 1) {
        expect(html).toContain('data-action="tutorial-close">Done</button>');
        expect(html).not.toContain('data-action="tutorial-next"');
      } else {
        expect(html).toContain('data-action="tutorial-next"');
      }

      const lower = html.toLowerCase();
      for (const term of FORBIDDEN_TERMS) {
        expect(lower).not.toContain(term);
      }
    }
  });

  it("clamps out-of-range and non-finite slide indexes safely", () => {
    expect(renderTutorialDialogHtml(-5)).toContain('data-slide-index="0"');
    expect(renderTutorialDialogHtml(99)).toContain('data-slide-index="4"');
    expect(renderTutorialDialogHtml(Number.NaN)).toContain('data-slide-index="0"');
  });
});
