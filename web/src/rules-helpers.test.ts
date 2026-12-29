import { describe, expect, it } from "vitest";
import {
  buildPreviewCardFromKind,
  buildSubmissionCardIds,
  clampStreamDelaySec,
  countSlottedHandCards,
  emptyRegisterSlots,
  formatTurnOrderText,
  getAnimationDurations,
  getMandatoryFaultStatus,
  getPlaybackStepDelayMs,
  getVisibleNarrationEvents,
  nextPlaybackSpeed,
  reconcileRegisterSlots,
  reconcileSelectedCardIds,
  shouldRevealWinner,
  sortPlayersByTurnOrder,
  toggleHandCardInSlots,
} from "./rules-helpers";
import type { CardView, ClientGameView, JammedRegisterView, StepEventView } from "./types";

function makeCard(id: number, kind: CardView["kind"], isFault: boolean): CardView {
  return {
    id,
    kind,
    name: kind,
    priority: isFault ? 0 : 100 + id * 10,
    is_fault: isFault,
  };
}

function makeGameView(partial: Partial<ClientGameView> = {}): ClientGameView {
  return {
    code: "GOAT1",
    version: 1,
    phase: "programming",
    round: 1,
    board: {
      id: "assembly_line",
      name: "Assembly Line",
      difficulty: "Beginner",
      width: 10,
      height: 10,
      checkpoint_count: 3,
      description: "Test",
      tiles: [],
      lasers: [],
    },
    available_boards: [],
    self_id: 1,
    host_id: 1,
    winner_id: -1,
    winner_name: "",
    players: [
      {
        id: 1,
        name: "Nova",
        color_id: 0,
        is_bot: false,
        x: 2,
        y: 9,
        dir: "N",
        energy: 3,
        next_checkpoint: 1,
        rebooting: false,
        locked: false,
        hand_count: 9,
        deck_count: 11,
        discard_count: 0,
        faults_count: 0,
      },
    ],
    hand: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => makeCard(id, "move1", false)),
    locked_program: [],
    last_round_num: 0,
    last_round_events: [],
    ...partial,
  };
}

describe("rules-helpers", () => {
  it("computes mandatory fault requirements cleanly (0, partial, full, >5 capped)", () => {
    const cleanHand = [
      makeCard(1, "move1", false),
      makeCard(2, "move2", false),
      makeCard(3, "turn_left", false),
    ];
    expect(getMandatoryFaultStatus(cleanHand, [1, 2])).toEqual({
      required: 0,
      slotted: 0,
      missing: 0,
    });

    const handWith2Faults = [
      makeCard(1, "move1", false),
      makeCard(2, "glitch", true),
      makeCard(3, "short_circuit", true),
      makeCard(4, "turn_right", false),
    ];
    expect(getMandatoryFaultStatus(handWith2Faults, [1, 4])).toEqual({
      required: 2,
      slotted: 0,
      missing: 2,
    });
    expect(getMandatoryFaultStatus(handWith2Faults, [1, 2, 4])).toEqual({
      required: 2,
      slotted: 1,
      missing: 1,
    });
    expect(getMandatoryFaultStatus(handWith2Faults, [1, 2, 3, 4])).toEqual({
      required: 2,
      slotted: 2,
      missing: 0,
    });
    // Duplicate IDs cannot double-count a single fault card
    expect(getMandatoryFaultStatus(handWith2Faults, [2, 2])).toEqual({
      required: 2,
      slotted: 1,
      missing: 1,
    });

    const sixFaultHand = [
      makeCard(10, "glitch", true),
      makeCard(11, "glitch", true),
      makeCard(12, "short_circuit", true),
      makeCard(13, "reboot_fault", true),
      makeCard(14, "feedback_loop", true),
      makeCard(15, "glitch", true),
    ];
    expect(getMandatoryFaultStatus(sixFaultHand, [10, 11, 12])).toEqual({
      required: 5,
      slotted: 3,
      missing: 2,
    });
  });

  it("formats turn order labels and builds preview cards", () => {
    expect(formatTurnOrderText(1)).toBe("#1 FIRST");
    expect(formatTurnOrderText(2)).toBe("#2");
    expect(formatTurnOrderText(0)).toBe("—");
    expect(formatTurnOrderText(undefined)).toBe("—");

    expect(buildPreviewCardFromKind("move2", 99)).toMatchObject({
      id: 99,
      kind: "move2",
      name: "Move 2",
      is_fault: false,
    });
    expect(buildPreviewCardFromKind("feedback_loop", 101)).toMatchObject({
      kind: "feedback_loop",
      name: "Feedback Loop",
      is_fault: true,
    });
    expect(buildPreviewCardFromKind("unknown")).toBeNull();
  });

  it("clears ghost register selections across rounds, locks, phase changes, and rematches", () => {
    const round1 = makeGameView({ round: 1, last_round_num: 0, phase: "programming" });
    // Regression: atomic round resolution reshuffles same card IDs into Round 2 hand with locked=false
    const round2 = makeGameView({
      round: 2,
      last_round_num: 1,
      phase: "programming",
      hand: [1, 3, 6, 7, 8, 9, 10, 11, 12].map((id) => makeCard(id, "move1", false)),
    });
    expect(reconcileSelectedCardIds(round1, round2, [1, 2, 3, 4, 5])).toEqual([]);

    // Same-round overclock_draw keeps existing selection
    const afterOverclock = makeGameView({
      round: 1,
      last_round_num: 0,
      hand: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((id) => makeCard(id, "move1", false)),
    });
    expect(reconcileSelectedCardIds(round1, afterOverclock, [1, 2, 3])).toEqual([1, 2, 3]);

    // Same-round purge_fault removes purged card ID while preserving remaining picks
    const afterPurge = makeGameView({
      round: 1,
      last_round_num: 0,
      hand: [1, 3, 4, 5, 6, 7, 8, 9].map((id) => makeCard(id, "move1", false)),
    });
    expect(reconcileSelectedCardIds(round1, afterPurge, [1, 2, 3])).toEqual([1, 3]);

    // Same-round lock-program clears selectedIds immediately
    const locked = makeGameView({
      round: 1,
      last_round_num: 0,
      players: [{ ...round1.players[0], locked: true }],
    });
    expect(reconcileSelectedCardIds(round1, locked, [1, 2, 3, 4, 5])).toEqual([]);

    // Rematch (finished -> programming, round resets to 1, last_round_num resets to 0)
    const finished = makeGameView({ round: 4, last_round_num: 4, phase: "finished" });
    const rematch = makeGameView({ round: 1, last_round_num: 0, phase: "programming" });
    expect(reconcileSelectedCardIds(finished, rematch, [1, 2, 3])).toEqual([]);
  });

  it("scales playback step delays, cycles speed 1x->2x->4x->1x, and returns proportional animation durations", () => {
    expect(getPlaybackStepDelayMs("card", 1)).toBe(3400);
    expect(getPlaybackStepDelayMs("card_reveal", 1)).toBe(4200);
    expect(getPlaybackStepDelayMs("fall_off", 1)).toBe(3200);
    expect(getPlaybackStepDelayMs(undefined, 1)).toBe(3400);

    expect(getPlaybackStepDelayMs("card", 2)).toBe(1700);
    expect(getPlaybackStepDelayMs("card_reveal", 2)).toBe(2100);
    expect(getPlaybackStepDelayMs("fall_off", 2)).toBe(1600);

    expect(getPlaybackStepDelayMs("card", 4)).toBe(850);
    expect(getPlaybackStepDelayMs("card_reveal", 4)).toBe(1050);
    expect(getPlaybackStepDelayMs("fall_off", 4)).toBe(800);

    expect(nextPlaybackSpeed(1)).toBe(2);
    expect(nextPlaybackSpeed(2)).toBe(4);
    expect(nextPlaybackSpeed(4)).toBe(1);

    expect(getAnimationDurations(1)).toEqual({ moveMs: 1100, turnMs: 900, fxMs: 1400, fallMs: 1800 });
    expect(getAnimationDurations(2)).toEqual({ moveMs: 550, turnMs: 450, fxMs: 700, fallMs: 900 });
    expect(getAnimationDurations(4)).toEqual({ moveMs: 280, turnMs: 230, fxMs: 420, fallMs: 600 });
  });

  it("sorts active players by live turn_order with snapshot overrides and unranked players last", () => {
    const base = makeGameView().players[0];
    const p1 = { ...base, id: 1, name: "Alpha", turn_order: 2 };
    const p2 = { ...base, id: 2, name: "Beta", turn_order: 1 };
    const p3 = { ...base, id: 3, name: "Gamma", turn_order: 0, rebooting: true };
    const p4 = { ...base, id: 4, name: "Delta", turn_order: 3 };
    const p5 = { ...base, id: 5, name: "Epsilon", turn_order: 0 };

    // Static ordering: 1 -> 2, 2 -> 4, 3 -> 3, unranked preserve original order (Gamma before Epsilon)
    const p4Tie = { ...p4, turn_order: 2 };
    const staticSorted = sortPlayersByTurnOrder([p1, p2, p3, p4Tie, p5], null);
    expect(staticSorted.map((p) => p.name)).toEqual(["Beta", "Alpha", "Delta", "Gamma", "Epsilon"]);

    // Snapshot overrides static turn_order: Alpha moves to 1, Beta drops to 0 (rebooting), Delta is 2
    const ev: StepEventView = {
      register: 2,
      sub_step: "priority",
      actor_id: -1,
      card_kind: "",
      message: "Priority order",
      beams: [],
      robots: [
        { id: 1, x: 2, y: 8, dir: "N", energy: 0, next_checkpoint: 1, rebooting: false, faults_count: 0, turn_order: 1 },
        { id: 2, x: 0, y: 9, dir: "N", energy: 0, next_checkpoint: 1, rebooting: true, faults_count: 2, turn_order: 0 },
        { id: 4, x: 4, y: 8, dir: "N", energy: 0, next_checkpoint: 1, rebooting: false, faults_count: 0, turn_order: 2 },
      ],
    };
    const snapSorted = sortPlayersByTurnOrder([p1, p2, p3, p4, p5], ev);
    expect(snapSorted.map((p) => p.name)).toEqual(["Alpha", "Delta", "Beta", "Gamma", "Epsilon"]);
  });

  it("clamps stream delay seconds to [0, 10]", () => {
    expect(clampStreamDelaySec(-3)).toBe(0);
    expect(clampStreamDelaySec(0)).toBe(0);
    expect(clampStreamDelaySec(4.6)).toBe(5);
    expect(clampStreamDelaySec(15)).toBe(10);
    expect(clampStreamDelaySec(Number.NaN)).toBe(0);
  });

  it("manages slot-aware jammed registers, submission IDs, and mandatory fault counts", () => {
    const jammed: JammedRegisterView[] = [
      {
        register: 2,
        card: {
          id: 901,
          kind: "short_circuit",
          name: "Short Circuit",
          priority: 0,
          is_fault: true,
          variant: 1,
          detail: "Move 2 → Turn Left",
        },
      },
      {
        register: 4,
        card: {
          id: 902,
          kind: "short_circuit",
          name: "Short Circuit",
          priority: 0,
          is_fault: true,
          variant: 2,
          detail: "Back 3 → Turn Right",
        },
      },
    ];

    let slots = emptyRegisterSlots();
    slots = toggleHandCardInSlots(slots, 11, jammed);
    expect(slots).toEqual([11, null, null, null, null]);
    slots = toggleHandCardInSlots(slots, 12, jammed);
    // Skips jammed register 2 (index 1)
    expect(slots).toEqual([11, null, 12, null, null]);
    expect(countSlottedHandCards(slots, jammed)).toBe(2);
    expect(buildSubmissionCardIds(slots, jammed)).toBeNull();

    slots = toggleHandCardInSlots(slots, 13, jammed);
    // Skips jammed register 4 (index 3)
    expect(slots).toEqual([11, null, 12, null, 13]);
    expect(countSlottedHandCards(slots, jammed)).toBe(3);
    expect(buildSubmissionCardIds(slots, jammed)).toEqual([11, 901, 12, 902, 13]);

    // Toggling an already-slotted card removes it cleanly
    slots = toggleHandCardInSlots(slots, 12, jammed);
    expect(slots).toEqual([11, null, null, null, 13]);

    // Attempting to fill past open slots is a no-op
    slots = toggleHandCardInSlots(slots, 14, jammed);
    slots = toggleHandCardInSlots(slots, 15, jammed);
    expect(slots).toEqual([11, null, 14, null, 13]);

    // Mandatory fault cap accounts for jammed registers (5 - 2 = 3 open slots)
    const handWith4Faults = [
      makeCard(11, "glitch", true),
      makeCard(12, "glitch", true),
      makeCard(13, "feedback_loop", true),
      makeCard(14, "reboot_fault", true),
    ];
    expect(getMandatoryFaultStatus(handWith4Faults, [11, null, 14, null, null], jammed)).toEqual({
      required: 3,
      slotted: 2,
      missing: 1,
    });

    // reconcileRegisterSlots strips any slot that became jammed or left hand, and clears across rounds
    const r1 = makeGameView({
      round: 1,
      hand: [11, 12, 13, 14].map((id) => makeCard(id, "move1", false)),
      jammed_registers: [],
    });
    const r1Purged = makeGameView({
      round: 1,
      hand: [11, 13, 14].map((id) => makeCard(id, "move1", false)),
      jammed_registers: jammed,
    });
    expect(reconcileRegisterSlots(r1, r1Purged, [11, 12, 13, 14, null])).toEqual([
      11,
      null,
      13,
      null,
      null,
    ]);

    const r2 = makeGameView({
      round: 2,
      last_round_num: 1,
      hand: [11, 12, 13, 14].map((id) => makeCard(id, "move1", false)),
      jammed_registers: jammed,
    });
    expect(reconcileRegisterSlots(r1Purged, r2, [11, null, 13, null, null])).toEqual(
      emptyRegisterSlots(),
    );
  });

  it("gates winner reveal and narration feed behind active playback progress", () => {
    const events: StepEventView[] = [
      { register: 1, sub_step: "card_reveal", actor_id: 1, card_kind: "move1", message: "Nova reveals Move 1", robots: [], beams: [] },
      { register: 1, sub_step: "card", actor_id: 1, card_kind: "move1", message: "Nova moves 1", robots: [], beams: [] },
      { register: 1, sub_step: "energy_checkpoint", actor_id: 1, card_kind: "", message: "Nova WINS the arena!", robots: [], beams: [] },
      { register: 0, sub_step: "cleanup", actor_id: -1, card_kind: "", message: "Cleanup", robots: [], beams: [] },
    ];
    const finished = makeGameView({ phase: "finished", last_round_events: events });
    const playing = makeGameView({ phase: "programming", last_round_events: events });

    expect(shouldRevealWinner(playing, false, 3, 0)).toBe(false);
    expect(shouldRevealWinner(finished, true, 0, 2)).toBe(false);
    expect(shouldRevealWinner(finished, true, 0, 0)).toBe(false);
    expect(shouldRevealWinner(finished, true, 1, 0)).toBe(false);
    expect(shouldRevealWinner(finished, true, 2, 0)).toBe(true);
    expect(shouldRevealWinner(finished, true, 3, 0)).toBe(true);
    expect(shouldRevealWinner(finished, false, 0, 0)).toBe(true);

    expect(getVisibleNarrationEvents(finished, true, 0).map((e) => e.message)).toEqual([
      "Nova reveals Move 1",
    ]);
    expect(getVisibleNarrationEvents(finished, true, 2)).toHaveLength(3);
    expect(getVisibleNarrationEvents(finished, false, 0)).toHaveLength(4);
  });
});
