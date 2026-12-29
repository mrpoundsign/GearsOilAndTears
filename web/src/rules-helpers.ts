import type {
  CardKind,
  CardView,
  ClientGameView,
  JammedRegisterView,
  PlayerPublicView,
  StepEventView,
} from "./types";

export interface MandatoryFaultStatus {
  required: number;
  slotted: number;
  missing: number;
}

export type PlaybackSpeed = 1 | 2 | 4;

export interface AnimationDurations {
  moveMs: number;
  turnMs: number;
  fxMs: number;
  fallMs: number;
}

export type RegisterSlots = [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];

export function clampStreamDelaySec(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(10, Math.round(raw)));
}

export function emptyRegisterSlots(): RegisterSlots {
  return [null, null, null, null, null];
}

function jammedIndexSet(jammedRegs: readonly JammedRegisterView[]): Set<number> {
  const set = new Set<number>();
  for (const j of jammedRegs) {
    if (j.register >= 1 && j.register <= 5) {
      set.add(j.register - 1);
    }
  }
  return set;
}

export function reconcileRegisterSlots(
  prev: ClientGameView | null,
  next: ClientGameView,
  slots: RegisterSlots,
): RegisterSlots {
  const self =
    next.self_id >= 0
      ? next.players.find((p) => p.id === next.self_id) ?? null
      : null;

  if (
    next.phase !== "programming" ||
    self?.locked === true ||
    (prev !== null &&
      (next.code !== prev.code ||
        next.round !== prev.round ||
        next.last_round_num !== prev.last_round_num ||
        next.phase !== prev.phase))
  ) {
    return emptyRegisterSlots();
  }

  const jammedIdx = jammedIndexSet(next.jammed_registers ?? []);
  const handIds = new Set<number>(next.hand.map((c) => c.id));
  const seen = new Set<number>();
  const out: RegisterSlots = [null, null, null, null, null];

  for (let i = 0; i < 5; i++) {
    if (jammedIdx.has(i)) continue;
    const cid = slots[i];
    if (cid !== null && handIds.has(cid) && !seen.has(cid)) {
      seen.add(cid);
      out[i] = cid;
    }
  }
  return out;
}

export function toggleHandCardInSlots(
  slots: RegisterSlots,
  cardId: number,
  jammedRegs: readonly JammedRegisterView[],
): RegisterSlots {
  const next: RegisterSlots = [...slots] as RegisterSlots;
  const jammedIdx = jammedIndexSet(jammedRegs);

  // Clear if already slotted
  for (let i = 0; i < 5; i++) {
    if (next[i] === cardId && !jammedIdx.has(i)) {
      next[i] = null;
      return next;
    }
  }

  // Place into first open non-jammed slot
  for (let i = 0; i < 5; i++) {
    if (!jammedIdx.has(i) && next[i] === null) {
      next[i] = cardId;
      return next;
    }
  }
  return next;
}

export function countSlottedHandCards(
  slots: RegisterSlots,
  jammedRegs: readonly JammedRegisterView[],
): number {
  const jammedIdx = jammedIndexSet(jammedRegs);
  let count = 0;
  for (let i = 0; i < 5; i++) {
    if (!jammedIdx.has(i) && slots[i] !== null) count += 1;
  }
  return count;
}

export function buildSubmissionCardIds(
  slots: RegisterSlots,
  jammedRegs: readonly JammedRegisterView[],
): number[] | null {
  const jammedByIdx = new Map<number, number>();
  for (const j of jammedRegs) {
    if (j.register >= 1 && j.register <= 5) {
      jammedByIdx.set(j.register - 1, j.card.id);
    }
  }

  const out: number[] = [];
  for (let i = 0; i < 5; i++) {
    const jammedId = jammedByIdx.get(i);
    if (jammedId !== undefined) {
      out.push(jammedId);
    } else if (slots[i] !== null) {
      out.push(slots[i]!);
    } else {
      return null;
    }
  }
  return out;
}

export function reconcileSelectedCardIds(
  prev: ClientGameView | null,
  next: ClientGameView,
  selectedIds: readonly number[],
): number[] {
  const self =
    next.self_id >= 0
      ? next.players.find((p) => p.id === next.self_id) ?? null
      : null;

  if (
    next.phase !== "programming" ||
    self?.locked === true ||
    (prev !== null &&
      (next.code !== prev.code ||
        next.round !== prev.round ||
        next.last_round_num !== prev.last_round_num ||
        next.phase !== prev.phase))
  ) {
    return [];
  }

  const handIds = new Set<number>(next.hand.map((c) => c.id));
  const seen = new Set<number>();
  const kept: number[] = [];
  for (const id of selectedIds) {
    if (handIds.has(id) && !seen.has(id)) {
      seen.add(id);
      kept.push(id);
      if (kept.length >= 5) break;
    }
  }
  return kept;
}

export function getPlaybackStepDelayMs(
  subStep: string | undefined,
  speed: PlaybackSpeed,
): number {
  let baseMs = 3400;
  if (subStep === "card_reveal") {
    baseMs = 4200;
  } else if (subStep === "fall_off") {
    baseMs = 3200;
  }
  return Math.round(baseMs / speed);
}

export function nextPlaybackSpeed(speed: PlaybackSpeed): PlaybackSpeed {
  switch (speed) {
    case 1:
      return 2;
    case 2:
      return 4;
    case 4:
    default:
      return 1;
  }
}

export function getAnimationDurations(speed: PlaybackSpeed): AnimationDurations {
  switch (speed) {
    case 4:
      return { moveMs: 280, turnMs: 230, fxMs: 420, fallMs: 600 };
    case 2:
      return { moveMs: 550, turnMs: 450, fxMs: 700, fallMs: 900 };
    case 1:
    default:
      return { moveMs: 1100, turnMs: 900, fxMs: 1400, fallMs: 1800 };
  }
}

export function getMandatoryFaultStatus(
  hand: readonly CardView[],
  slotsOrIds: readonly (number | null)[],
  jammedRegs: readonly JammedRegisterView[] = [],
): MandatoryFaultStatus {
  const faultIds = new Set<number>();
  for (const card of hand) {
    if (card.is_fault) {
      faultIds.add(card.id);
    }
  }
  const openSlots = Math.max(0, 5 - jammedRegs.length);
  const required = Math.min(openSlots, faultIds.size);
  const selectedSet = new Set<number>();
  for (const id of slotsOrIds) {
    if (id !== null) selectedSet.add(id);
  }
  let slotted = 0;
  for (const id of selectedSet) {
    if (faultIds.has(id)) {
      slotted += 1;
    }
  }
  const missing = Math.max(0, required - slotted);
  return { required, slotted, missing };
}

export function shouldRevealWinner(
  game: ClientGameView,
  playbackActive: boolean,
  playbackIndex: number,
  playbackCountdownSec: number,
): boolean {
  if (game.phase !== "finished") return false;
  if (playbackCountdownSec > 0) return false;
  if (!playbackActive || game.last_round_events.length === 0) return true;
  let winIdx = -1;
  for (let i = 0; i < game.last_round_events.length; i++) {
    const ev = game.last_round_events[i];
    if (
      (ev.sub_step === "energy_checkpoint" && ev.message.toUpperCase().includes("WINS")) ||
      ev.sub_step === "cleanup"
    ) {
      winIdx = i;
      break;
    }
  }
  if (winIdx < 0) {
    return playbackIndex >= game.last_round_events.length - 1;
  }
  return playbackIndex >= winIdx;
}

export function getVisibleNarrationEvents(
  game: ClientGameView,
  playbackActive: boolean,
  playbackIndex: number,
): StepEventView[] {
  if (!playbackActive) return game.last_round_events;
  if (game.last_round_events.length === 0) return [];
  const end = Math.max(0, Math.min(game.last_round_events.length, playbackIndex + 1));
  return game.last_round_events.slice(0, end);
}

export function formatTurnOrderText(turnOrder: number | undefined): string {
  if (!turnOrder || turnOrder <= 0) return "—";
  return turnOrder === 1 ? "#1 FIRST" : `#${turnOrder}`;
}

export function sortPlayersByTurnOrder(
  players: readonly PlayerPublicView[],
  curEv: StepEventView | null,
): PlayerPublicView[] {
  const rankMap = new Map<number, number>();
  if (curEv) {
    for (const snap of curEv.robots) {
      if (snap.turn_order !== undefined) {
        rankMap.set(snap.id, snap.turn_order);
      }
    }
  }
  return players
    .map((player, index) => ({
      player,
      index,
      rank: rankMap.get(player.id) ?? player.turn_order ?? 0,
    }))
    .sort((a, b) => {
      const aPos = a.rank > 0;
      const bPos = b.rank > 0;
      if (aPos && bPos) {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.index - b.index;
      }
      if (aPos) return -1;
      if (bPos) return 1;
      return a.index - b.index;
    })
    .map((entry) => entry.player);
}

export function buildPreviewCardFromKind(kind: string, id = 0): CardView | null {
  const map: Record<string, { kind: CardKind; name: string; isFault: boolean }> = {
    move1: { kind: "move1", name: "Move 1", isFault: false },
    move2: { kind: "move2", name: "Move 2", isFault: false },
    move3: { kind: "move3", name: "Move 3", isFault: false },
    backup: { kind: "backup", name: "Back Up", isFault: false },
    turn_left: { kind: "turn_left", name: "Turn Left", isFault: false },
    turn_right: { kind: "turn_right", name: "Turn Right", isFault: false },
    u_turn: { kind: "u_turn", name: "U-Turn", isFault: false },
    power_up: { kind: "power_up", name: "Power Up", isFault: false },
    again: { kind: "again", name: "Again", isFault: false },
    glitch: { kind: "glitch", name: "Glitch", isFault: true },
    short_circuit: { kind: "short_circuit", name: "Short Circuit", isFault: true },
    reboot_fault: { kind: "reboot_fault", name: "Reboot Fault", isFault: true },
    feedback_loop: { kind: "feedback_loop", name: "Feedback Loop", isFault: true },
  };
  const info = map[kind];
  if (!info) return null;
  return {
    id,
    kind: info.kind,
    name: info.name,
    priority: 0,
    is_fault: info.isFault,
  };
}
