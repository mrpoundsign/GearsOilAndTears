import { getAnimationDurations, type PlaybackSpeed } from "./rules-helpers";
import { isWallBumpEvent } from "./sound";
import {
  BOARD_PAD,
  TILE_SIZE,
  mergeRobotStates,
  renderBoardStaticLayers,
  renderLaserBeamsMarkup,
  renderRobotBadgeCenter,
  renderRobotBodyMarkup,
  renderTurnOrderBadgeMarkup,
  type RobotRenderState,
} from "./svg-board";
import {
  dirToDegrees,
  escapeHtml,
  getPlayerPalette,
  type BoardView,
  type Dir,
  type PlayerPublicView,
  type RobotSnapView,
  type StepEventView,
} from "./types";

const SVG_NS = "http://www.w3.org/2000/svg";

export function computeShortestAngle(prevDeg: number, targetDir: Dir): number {
  const targetBase = dirToDegrees(targetDir);
  let diff = (((targetBase - prevDeg) % 360) + 540) % 360 - 180;
  // Prefer consistent CW (+180) rotation on U-Turns instead of -180
  if (diff === -180) diff = 180;
  return prevDeg + diff;
}

const CARD_LABEL_MAP: Record<string, string> = {
  move1: "Move 1",
  move2: "Move 2",
  move3: "Move 3",
  backup: "Back Up",
  turn_left: "Turn Left",
  turn_right: "Turn Right",
  u_turn: "U-Turn",
  power_up: "Power Up",
  again: "Again",
  glitch: "Glitch",
  short_circuit: "Short Circuit",
  reboot_fault: "Reboot Fault",
  feedback_loop: "Feedback Loop",
};

export function isOutOfBounds(x: number, y: number, width: number, height: number): boolean {
  return x < 0 || y < 0 || x >= width || y >= height;
}

export function formatActionTag(
  ev: StepEventView | null,
  robotMoved: boolean,
  robotTurned: boolean,
  justRebooted: boolean,
  robotFellOffBoard = false,
): string {
  if (ev?.sub_step === "fall_off") {
    const isPit = !robotFellOffBoard && ev.message.toLowerCase().includes("pit");
    return isPit ? "Pit!" : "Fell Off!";
  }
  if (justRebooted) return "Reboot!";
  if (!ev) return "";
  switch (ev.sub_step) {
    case "card_reveal":
    case "card": {
      if (ev.card_kind && CARD_LABEL_MAP[ev.card_kind]) {
        return CARD_LABEL_MAP[ev.card_kind];
      }
      if (robotMoved) return "Moved";
      if (robotTurned) return "Turned";
      return ev.sub_step === "card_reveal" ? "Revealing" : "Acting";
    }
    case "express_conveyor":
      return "Express Belt";
    case "all_conveyor":
      return "Conveyor";
    case "push_panel":
      return "Pushed";
    case "gear":
      return "Gear";
    case "board_laser":
    case "robot_laser":
      return "Hit!";
    case "energy_checkpoint": {
      const lower = ev.message.toLowerCase();
      if (lower.includes("checkpoint") || lower.includes("wins")) return "Checkpoint!";
      if (lower.includes("energy")) return "+Energy";
      return "Bonus";
    }
    case "priority":
      return "Turn Order";
    case "cleanup":
      return "Cleanup";
  }
}

export interface NameplatePosition {
  px: number;
  py: number;
  anchorY: number;
}

export function clampNameplatePosition(
  x: number,
  y: number,
  tileSize: number,
  pad: number,
  boardWidth: number,
  boardHeight: number,
  pillWidth: number,
): NameplatePosition {
  const viewW = boardWidth * tileSize + pad * 2;
  const viewH = boardHeight * tileSize + pad * 2;
  const halfW = pillWidth / 2;
  const margin = 4;

  // Clamp off-edge tile coordinates inside the board perimeter before placing nameplate
  const cx = Math.max(0, Math.min(boardWidth - 1, x));
  const cy = Math.max(0, Math.min(boardHeight - 1, y));

  const rawCenterX = pad + cx * tileSize + tileSize / 2;
  const px = Math.max(halfW + margin, Math.min(viewW - halfW - margin, rawCenterX));

  // Flip BELOW the robot on the top row (cy === 0) so the nameplate never clips above the SVG
  const placeBelow = cy <= 0;
  const rawY = placeBelow
    ? pad + (cy + 1) * tileSize + 8
    : pad + cy * tileSize - 10;
  const py = Math.max(12, Math.min(viewH - 12, rawY));
  const anchorY = placeBelow ? pad + (cy + 1) * tileSize : pad + cy * tileSize;

  return { px, py, anchorY };
}

export const FEEDBACK_LOOP_RADIUS = 3;

export interface DiamondTile {
  x: number;
  y: number;
  dist: number;
}

export function getFeedbackLoopDiamondTiles(
  cx: number,
  cy: number,
  width: number,
  height: number,
  radius = FEEDBACK_LOOP_RADIUS,
): DiamondTile[] {
  const tiles: DiamondTile[] = [];
  for (let ty = cy - radius; ty <= cy + radius; ty++) {
    if (ty < 0 || ty >= height) continue;
    for (let tx = cx - radius; tx <= cx + radius; tx++) {
      if (tx < 0 || tx >= width) continue;
      const dist = Math.abs(tx - cx) + Math.abs(ty - cy);
      if (dist <= radius) {
        tiles.push({ x: tx, y: ty, dist });
      }
    }
  }
  return tiles;
}

function deterministicHash(seed: number, idx: number): number {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(idx + 1, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) / 0xffffffff;
}

export function buildLightningPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments: number,
  jitter: number,
  seed: number,
): string {
  const n = Math.max(1, Math.trunc(segments));
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let bx = x1 + dx * t;
    let by = y1 + dy * t;
    if (i > 0 && i < n && jitter > 0) {
      const r = deterministicHash(seed, i) * 2 - 1;
      const envelope = Math.sin(t * Math.PI);
      const offset = r * jitter * (0.45 + 0.55 * envelope);
      bx += nx * offset;
      by += ny * offset;
    }
    pts.push(`${bx.toFixed(1)},${by.toFixed(1)}`);
  }
  return pts.join(" ");
}

export function renderFeedbackLoopElectricMarkup(
  board: BoardView,
  robots: readonly RobotRenderState[],
  actor: RobotRenderState,
  pad: number,
  fxSeq: number,
): string {
  const gridW = board.width * TILE_SIZE;
  const gridH = board.height * TILE_SIZE;
  const clipId = `fx-fl-clip-${fxSeq}`;
  const actorCx = pad + actor.x * TILE_SIZE + TILE_SIZE / 2;
  const actorCy = pad + actor.y * TILE_SIZE + TILE_SIZE / 2;

  const tiles = getFeedbackLoopDiamondTiles(
    actor.x,
    actor.y,
    board.width,
    board.height,
    FEEDBACK_LOOP_RADIUS,
  );
  const tilesMarkup = tiles
    .map((t) => {
      const tx = pad + t.x * TILE_SIZE;
      const ty = pad + t.y * TILE_SIZE;
      return `<rect class="fx-electric-tile fx-electric-ring-${t.dist}" x="${tx + 1}" y="${ty + 1}" width="${TILE_SIZE - 2}" height="${TILE_SIZE - 2}" rx="4"/>`;
    })
    .join("");

  const outerSpan = (FEEDBACK_LOOP_RADIUS + 0.5) * TILE_SIZE;
  const innerSpan = (FEEDBACK_LOOP_RADIUS + 0.15) * TILE_SIZE;
  const outerDiamond = `${actorCx},${actorCy - outerSpan} ${actorCx + outerSpan},${actorCy} ${actorCx},${actorCy + outerSpan} ${actorCx - outerSpan},${actorCy}`;
  const innerDiamond = `${actorCx},${actorCy - innerSpan} ${actorCx + innerSpan},${actorCy} ${actorCx},${actorCy + innerSpan} ${actorCx - innerSpan},${actorCy}`;

  // 8 radiating jagged ambient arcs around emitter (cardinals 3.25 tiles, diagonals 2.15 tiles)
  const ambientArcs: string[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const isCardinal = i % 2 === 0;
    const reach = (isCardinal ? 3.25 : 2.15) * TILE_SIZE;
    const tx = actorCx + Math.cos(angle) * reach;
    const ty = actorCy + Math.sin(angle) * reach;
    const pts = buildLightningPoints(actorCx, actorCy, tx, ty, isCardinal ? 8 : 6, 12, fxSeq * 31 + i * 17);
    const delayMs = i * 34;
    const strokeGlow = isCardinal ? "#38bdf8" : "#c084fc";
    ambientArcs.push(
      `<polyline class="fx-lightning-glow" points="${pts}" fill="none" stroke="${strokeGlow}" style="animation-delay:${delayMs}ms"/>`,
      `<polyline class="fx-lightning-bolt" points="${pts}" fill="none" stroke="#f0f9ff" style="animation-delay:${delayMs}ms"/>`,
    );
  }

  // Targeted strikes for non-rebooting opponents within Manhattan distance <= 3
  const strikesMarkup: string[] = [];
  const popLabels: string[] = [];
  for (const r of robots) {
    if (r.id === actor.id || r.rebooting) continue;
    const dist = Math.abs(r.x - actor.x) + Math.abs(r.y - actor.y);
    if (dist > FEEDBACK_LOOP_RADIUS) continue;
    const targetCx = pad + r.x * TILE_SIZE + TILE_SIZE / 2;
    const targetCy = pad + r.y * TILE_SIZE + TILE_SIZE / 2;
    const strikePts = buildLightningPoints(
      actorCx,
      actorCy,
      targetCx,
      targetCy,
      Math.max(5, dist * 3),
      15,
      fxSeq * 101 + r.id * 43,
    );
    strikesMarkup.push(
      `<polyline class="fx-lightning-strike-glow" points="${strikePts}" fill="none" stroke="#f43f5e"/>`,
      `<polyline class="fx-lightning-strike-core" points="${strikePts}" fill="none" stroke="#ffffff"/>`,
      `<circle class="fx-shock-ring" cx="${targetCx}" cy="${targetCy}" r="26" fill="none" stroke="#e879f9" stroke-width="3.5"/>`,
      `<g class="fx-shock-spark" transform="translate(${targetCx} ${targetCy})">`,
      `<line x1="-18" y1="-18" x2="18" y2="18" stroke="#f0f9ff" stroke-width="2.2" stroke-linecap="round"/>`,
      `<line x1="18" y1="-18" x2="-18" y2="18" stroke="#f0f9ff" stroke-width="2.2" stroke-linecap="round"/>`,
      `</g>`,
    );

    const pillW = 68;
    const popPos = clampNameplatePosition(r.x, r.y, TILE_SIZE, pad, board.width, board.height, pillW);
    const popY = Math.max(14, popPos.py - 18);
    popLabels.push(
      `<g class="fx-glitch-pop" transform="translate(${popPos.px} ${popY})">`,
      `<rect x="${-pillW / 2}" y="-9.5" width="${pillW}" height="19" rx="9.5" fill="#4c0519" stroke="#f43f5e" stroke-width="1.6"/>`,
      `<text x="0" y="0.5" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="9" font-weight="900" fill="#fff1f2">+1 GLITCH</text>`,
      `</g>`,
    );
  }

  return [
    `<defs><clipPath id="${clipId}"><rect x="${pad}" y="${pad}" width="${gridW}" height="${gridH}"/></clipPath></defs>`,
    `<g class="fx-feedback-electric" clip-path="url(#${clipId})">`,
    tilesMarkup,
    `<polygon class="fx-electric-diamond" points="${outerDiamond}" fill="none"/>`,
    `<polygon class="fx-electric-diamond-inner" points="${innerDiamond}" fill="none"/>`,
    ambientArcs.join(""),
    strikesMarkup.join(""),
    `</g>`,
    popLabels.join(""),
  ].join("");
}

export function computeBumpVector(
  dir: Dir,
  cardKind: string,
  message: string,
): { dx: number; dy: number } {
  let dx = 0;
  let dy = 0;
  if (dir === "N") dy = -1;
  else if (dir === "S") dy = 1;
  else if (dir === "E") dx = 1;
  else if (dir === "W") dx = -1;
  const reverse = cardKind === "backup" || message.toLowerCase().includes("backs up");
  return reverse
    ? { dx: dx === 0 ? 0 : -dx, dy: dy === 0 ? 0 : -dy }
    : { dx, dy };
}

export function renderWallBumpSparksMarkup(
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): string {
  const ix = cx + dx * 28;
  const iy = cy + dy * 28;
  const px = -dy;
  const py = dx;
  return [
    `<g transform="translate(${ix} ${iy})">`,
    `<g class="fx-wall-spark">`,
    `<circle cx="0" cy="0" r="8" fill="none" stroke="#fde68a" stroke-width="2.2" opacity="0.9"/>`,
    `<line x1="${(-dx * 3).toFixed(1)}" y1="${(-dy * 3).toFixed(1)}" x2="${(-dx * 15).toFixed(1)}" y2="${(-dy * 15).toFixed(1)}" stroke="#fef3c7" stroke-width="2.4" stroke-linecap="round"/>`,
    `<line x1="${(px * 4).toFixed(1)}" y1="${(py * 4).toFixed(1)}" x2="${(px * 13 - dx * 10).toFixed(1)}" y2="${(py * 13 - dy * 10).toFixed(1)}" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"/>`,
    `<line x1="${(-px * 4).toFixed(1)}" y1="${(-py * 4).toFixed(1)}" x2="${(-px * 13 - dx * 10).toFixed(1)}" y2="${(-py * 13 - dy * 10).toFixed(1)}" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"/>`,
    `</g>`,
    `</g>`,
  ].join("");
}

export function renderPowerUpEnergyMarkup(cx: number, cy: number): string {
  const offsets: ReadonlyArray<[number, number, number]> = [
    [-26, -18, 0],
    [28, -14, 70],
    [0, -32, 140],
  ];
  const motes = offsets
    .map(
      ([ox, oy, delay]) =>
        `<circle class="fx-energy-mote" cx="${cx}" cy="${cy}" r="5.2" fill="#6ee7b7" stroke="#10b981" stroke-width="1.6" style="--mote-ox:${ox}px;--mote-oy:${oy}px;animation-delay:${delay}ms"/>`,
    )
    .join("");
  return [
    `<g class="fx-energy-burst">`,
    `<circle class="fx-energy-halo" cx="${cx}" cy="${cy}" r="25" fill="rgba(16,185,129,0.16)" stroke="#10b981" stroke-width="3.2"/>`,
    motes,
    `<g transform="translate(${cx} ${Math.max(16, cy - 34)})">`,
    `<g class="fx-energy-pop">`,
    `<rect x="-22" y="-10" width="44" height="20" rx="10" fill="#064e3b" stroke="#6ee7b7" stroke-width="1.6"/>`,
    `<text x="0" y="0.5" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="10" font-weight="900" fill="#ecfdf5">+1E</text>`,
    `</g>`,
    `</g>`,
    `</g>`,
  ].join("");
}

export function renderCheckpointPopMarkup(cx: number, cy: number): string {
  return [
    `<g class="fx-cp-burst">`,
    `<circle class="fx-ring-expand" cx="${cx}" cy="${cy}" r="24" fill="none" stroke="#f59e0b" stroke-width="4.2"/>`,
    `<g transform="translate(${cx} ${Math.max(16, cy - 34)})">`,
    `<g class="fx-cp-pop">`,
    `<rect x="-24" y="-10" width="48" height="20" rx="10" fill="#451a03" stroke="#fde68a" stroke-width="1.6"/>`,
    `<text x="0" y="0.5" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="9.8" font-weight="900" fill="#fef3c7">CP ✓</text>`,
    `</g>`,
    `</g>`,
    `</g>`,
  ].join("");
}

export function shouldTriggerFeedbackLoopElectric(ev: StepEventView | null): boolean {
  return ev !== null && ev.sub_step === "card" && ev.card_kind === "feedback_loop";
}

function isFaultCardKind(kind: string): boolean {
  return (
    kind === "glitch" ||
    kind === "short_circuit" ||
    kind === "reboot_fault" ||
    kind === "feedback_loop"
  );
}

export interface BoardAnimatorUpdateOptions {
  board: BoardView;
  players: readonly PlayerPublicView[];
  snapshot?: readonly RobotSnapView[] | null;
  event?: StepEventView | null;
  eventKey?: string;
  selfId?: number;
  speed?: PlaybackSpeed;
  showCoords?: boolean;
}

interface TrackedRobot {
  x: number;
  y: number;
  dir: Dir;
  deg: number;
  rebooting: boolean;
  wasFalling: boolean;
  wasOutOfBounds: boolean;
  energy: number;
  nextCheckpoint: number;
  colorId: number;
  name: string;
  turnOrder: number;
}

function createSvgEl<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, tag);
}

function truncateLabel(text: string, maxLen = 14): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1)}…`;
}

export class BoardAnimator {
  private svg: SVGSVGElement | null = null;
  private mountedBoardId = "";
  private mountedContainer: HTMLElement | null = null;
  private tracked = new Map<number, TrackedRobot>();
  private lastEventKey = "";
  private effectSeq = 0;

  public reset(): void {
    this.svg = null;
    this.mountedBoardId = "";
    this.mountedContainer = null;
    this.tracked.clear();
    this.lastEventKey = "";
  }

  private ensureMounted(container: HTMLElement, board: BoardView, showCoords: boolean): { svg: SVGSVGElement; pad: number } {
    const pad = showCoords ? BOARD_PAD : 4;
    if (
      this.svg &&
      this.mountedContainer === container &&
      this.mountedBoardId === board.id &&
      container.contains(this.svg)
    ) {
      return { svg: this.svg, pad };
    }

    const staticLayers = renderBoardStaticLayers(board, showCoords);
    const gridW = board.width * TILE_SIZE;
    const gridH = board.height * TILE_SIZE;

    const markup = [
      `<svg xmlns="${SVG_NS}" class="arena-svg" data-board-id="${escapeHtml(board.id)}" viewBox="0 0 ${staticLayers.viewW} ${staticLayers.viewH}" role="img" aria-label="${escapeHtml(board.name)} factory arena (${board.width} by ${board.height})">`,
      `<rect x="0" y="0" width="${staticLayers.viewW}" height="${staticLayers.viewH}" rx="10" fill="#090e16"/>`,
      `<g class="layer-coords">${staticLayers.coordsMarkup}</g>`,
      `<rect x="${staticLayers.pad - 2}" y="${staticLayers.pad - 2}" width="${gridW + 4}" height="${gridH + 4}" fill="none" stroke="#334a6b" stroke-width="2"/>`,
      `<g class="layer-tiles">${staticLayers.tilesMarkup}</g>`,
      `<g class="layer-emitters">${staticLayers.emittersMarkup}</g>`,
      `<g class="layer-effects"></g>`,
      `<g class="layer-robots"></g>`,
      `<g class="layer-labels"></g>`,
      `</svg>`,
    ].join("");

    container.innerHTML = markup;
    const svg = container.querySelector<SVGSVGElement>("svg.arena-svg");
    if (!svg) throw new Error("Failed to mount arena SVG");

    this.svg = svg;
    this.mountedContainer = container;
    this.mountedBoardId = board.id;
    this.tracked.clear();
    this.lastEventKey = "";
    return { svg, pad: staticLayers.pad };
  }

  private renderEffectsMarkup(
    board: BoardView,
    robots: readonly RobotRenderState[],
    ev: StepEventView | null,
    pad: number,
    changedIds: Set<number>,
    rebootedIds: Set<number>,
    fallingIds: Set<number>,
    gainedEnergyIds: Set<number>,
    advancedCpIds: Set<number>,
  ): string {
    if (!ev) return "";
    const parts: string[] = [];

    if (ev.beams.length > 0) {
      parts.push(renderLaserBeamsMarkup(ev.beams, pad, pad));
    }

    if (ev.sub_step === "card_reveal") {
      for (const r of robots) {
        if (r.id !== ev.actor_id) continue;
        const cx = pad + r.x * TILE_SIZE + TILE_SIZE / 2;
        const cy = pad + r.y * TILE_SIZE + TILE_SIZE / 2;
        parts.push(
          `<circle class="fx-reveal-spotlight" cx="${cx}" cy="${cy}" r="34" fill="none" stroke="#fef08a" stroke-width="4" stroke-dasharray="10 6"/>`,
        );
      }
    }

    if (ev.sub_step === "fall_off") {
      for (const r of robots) {
        if (!fallingIds.has(r.id)) continue;
        const clampedX = Math.max(-0.35, Math.min(board.width - 0.65, r.x));
        const clampedY = Math.max(-0.35, Math.min(board.height - 0.65, r.y));
        const cx = pad + clampedX * TILE_SIZE + TILE_SIZE / 2;
        const cy = pad + clampedY * TILE_SIZE + TILE_SIZE / 2;
        parts.push(
          `<circle class="fx-hazard-splash" cx="${cx}" cy="${cy}" r="28" fill="none" stroke="#f43f5e" stroke-width="5"/>`,
        );
      }
    }

    if (ev.sub_step === "express_conveyor" || ev.sub_step === "all_conveyor") {
      const wantStd = ev.sub_step === "all_conveyor";
      for (const tile of board.tiles) {
        if (tile.kind === "express_conveyor" || (wantStd && tile.kind === "conveyor")) {
          const tx = pad + tile.x * TILE_SIZE;
          const ty = pad + tile.y * TILE_SIZE;
          const color = tile.kind === "express_conveyor" ? "#38bdf8" : "#94a3b8";
          parts.push(
            `<rect class="fx-conveyor-pulse" x="${tx + 4}" y="${ty + 4}" width="${TILE_SIZE - 8}" height="${TILE_SIZE - 8}" rx="4" fill="${color}"/>`,
          );
        }
      }
    }

    if (ev.sub_step === "gear") {
      for (const tile of board.tiles) {
        if (tile.kind === "gear_cw" || tile.kind === "gear_ccw") {
          const cx = pad + tile.x * TILE_SIZE + TILE_SIZE / 2;
          const cy = pad + tile.y * TILE_SIZE + TILE_SIZE / 2;
          const color = tile.kind === "gear_cw" ? "#f59e0b" : "#38bdf8";
          parts.push(
            `<circle class="fx-gear-pulse" cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${color}" stroke-width="3"/>`,
          );
        }
      }
    }

    if (ev.sub_step === "push_panel") {
      for (const tile of board.tiles) {
        if (tile.kind === "push_panel" && tile.registers.includes(ev.register)) {
          const tx = pad + tile.x * TILE_SIZE;
          const ty = pad + tile.y * TILE_SIZE;
          parts.push(
            `<rect class="fx-push-flash" x="${tx + 2}" y="${ty + 2}" width="${TILE_SIZE - 4}" height="${TILE_SIZE - 4}" rx="4" fill="#f59e0b"/>`,
          );
        }
      }
    }

    if (ev.sub_step === "energy_checkpoint") {
      for (const r of robots) {
        const cx = pad + r.x * TILE_SIZE + TILE_SIZE / 2;
        const cy = pad + r.y * TILE_SIZE + TILE_SIZE / 2;
        if (gainedEnergyIds.has(r.id)) {
          parts.push(renderPowerUpEnergyMarkup(cx, cy));
        }
        if (advancedCpIds.has(r.id)) {
          parts.push(renderCheckpointPopMarkup(cx, cy));
        }
      }
    }

    if (ev.sub_step === "card" && ev.card_kind === "power_up") {
      const actor = robots.find((r) => r.id === ev.actor_id);
      if (actor) {
        const cx = pad + actor.x * TILE_SIZE + TILE_SIZE / 2;
        const cy = pad + actor.y * TILE_SIZE + TILE_SIZE / 2;
        parts.push(renderPowerUpEnergyMarkup(cx, cy));
      }
    }

    if (isWallBumpEvent(ev)) {
      const actor = robots.find((r) => r.id === ev.actor_id);
      if (actor) {
        const cx = pad + actor.x * TILE_SIZE + TILE_SIZE / 2;
        const cy = pad + actor.y * TILE_SIZE + TILE_SIZE / 2;
        const vec = computeBumpVector(actor.dir, ev.card_kind, ev.message);
        parts.push(renderWallBumpSparksMarkup(cx, cy, vec.dx, vec.dy));
      }
    }

    if (ev.sub_step === "card") {
      const actor = robots.find((r) => r.id === ev.actor_id);
      if (actor) {
        const prev = this.tracked.get(actor.id);
        if (prev && Math.abs(actor.x - prev.x) + Math.abs(actor.y - prev.y) >= 2) {
          const x1 = pad + prev.x * TILE_SIZE + TILE_SIZE / 2;
          const y1 = pad + prev.y * TILE_SIZE + TILE_SIZE / 2;
          const x2 = pad + actor.x * TILE_SIZE + TILE_SIZE / 2;
          const y2 = pad + actor.y * TILE_SIZE + TILE_SIZE / 2;
          parts.push(
            `<line class="fx-move-trail" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#38bdf8" stroke-width="10" stroke-linecap="round" stroke-dasharray="10 10"/>`,
          );
        }
      }
      if (changedIds.size > 1) {
        for (const r of robots) {
          if (r.id === ev.actor_id || !changedIds.has(r.id)) continue;
          const prev = this.tracked.get(r.id);
          if (prev && (prev.x !== r.x || prev.y !== r.y)) {
            const cx = pad + r.x * TILE_SIZE + TILE_SIZE / 2;
            const cy = pad + r.y * TILE_SIZE + TILE_SIZE / 2;
            parts.push(
              `<circle class="fx-push-ripple" cx="${cx}" cy="${cy}" r="22" fill="none" stroke="#94a3b8" stroke-width="3"/>`,
            );
          }
        }
      }
    }

    if (shouldTriggerFeedbackLoopElectric(ev)) {
      const actor = robots.find((r) => r.id === ev.actor_id);
      if (actor) {
        this.effectSeq += 1;
        parts.push(renderFeedbackLoopElectricMarkup(board, robots, actor, pad, this.effectSeq));
      }
    }

    const faultActive =
      (isFaultCardKind(ev.card_kind) && ev.card_kind !== "feedback_loop") ||
      (ev.sub_step === "card" && ev.source_card_kind === "glitch");
    if (faultActive || rebootedIds.size > 0) {
      for (const r of robots) {
        const isFaultActor = faultActive && (r.id === ev.actor_id || changedIds.has(r.id));
        if (!rebootedIds.has(r.id) && !isFaultActor) continue;
        const cx = pad + r.x * TILE_SIZE + TILE_SIZE / 2;
        const cy = pad + r.y * TILE_SIZE + TILE_SIZE / 2;
        parts.push(
          `<circle class="fx-warning-pulse" cx="${cx}" cy="${cy}" r="26" fill="none" stroke="#f43f5e" stroke-width="4"/>`,
        );
      }
    }

    if (parts.length === 0) return "";
    this.effectSeq += 1;
    return `<g class="fx-batch" data-fx-seq="${this.effectSeq}">${parts.join("")}</g>`;
  }

  public update(container: HTMLElement, opts: BoardAnimatorUpdateOptions): void {
    const {
      board,
      players,
      snapshot = null,
      event = null,
      eventKey = "",
      selfId = -1,
      speed = 1,
      showCoords = true,
    } = opts;

    const { svg, pad } = this.ensureMounted(container, board, showCoords);

    const { moveMs, turnMs, fxMs, fallMs } = getAnimationDurations(speed);
    svg.style.setProperty("--anim-move-ms", `${moveMs}ms`);
    svg.style.setProperty("--anim-turn-ms", `${turnMs}ms`);
    svg.style.setProperty("--anim-fx-ms", `${fxMs}ms`);
    svg.style.setProperty("--anim-fall-ms", `${fallMs}ms`);

    const robotsLayer = svg.querySelector<SVGGElement>("g.layer-robots");
    const effectsLayer = svg.querySelector<SVGGElement>("g.layer-effects");
    const labelsLayer = svg.querySelector<SVGGElement>("g.layer-labels");
    if (!robotsLayer || !effectsLayer || !labelsLayer) return;

    const robots = mergeRobotStates(players, snapshot);
    const activeIds = new Set<number>();

    const movedIds = new Set<number>();
    const turnedIds = new Set<number>();
    const rebootedIds = new Set<number>();
    const fallingIds = new Set<number>();
    const oobIds = new Set<number>();
    const gainedEnergyIds = new Set<number>();
    const advancedCpIds = new Set<number>();
    const changedIds = new Set<number>();

    const isFallStep = event?.sub_step === "fall_off";
    const prominentTurnOrder =
      event === null || event.sub_step === "priority" || event.sub_step === "cleanup";

    for (const r of robots) {
      // Keep out-of-bounds robots rendered so fall-off animations are clearly visible!
      activeIds.add(r.id);

      const prev = this.tracked.get(r.id);
      const oob = isOutOfBounds(r.x, r.y, board.width, board.height);
      const isFalling = isFallStep && (r.id === event?.actor_id || oob);
      const nextDeg = prev ? computeShortestAngle(prev.deg, r.dir) : dirToDegrees(r.dir);
      const moved = prev !== undefined && (prev.x !== r.x || prev.y !== r.y);
      const turned = prev !== undefined && prev.dir !== r.dir;
      const justRebooted = prev !== undefined && !prev.rebooting && r.rebooting;
      const warpToReboot =
        prev !== undefined &&
        !oob &&
        (prev.wasFalling || prev.wasOutOfBounds || (justRebooted && moved));
      const gainedEnergy = prev !== undefined && r.energy > prev.energy;
      const advancedCp = prev !== undefined && r.next_checkpoint > prev.nextCheckpoint;

      if (oob) oobIds.add(r.id);
      if (isFalling) fallingIds.add(r.id);
      if (moved) movedIds.add(r.id);
      if (turned) turnedIds.add(r.id);
      if (justRebooted) rebootedIds.add(r.id);
      if (gainedEnergy) gainedEnergyIds.add(r.id);
      if (advancedCp) advancedCpIds.add(r.id);
      if (moved || turned || justRebooted || isFalling) changedIds.add(r.id);

      let token = robotsLayer.querySelector<SVGGElement>(`g.robot-token[data-robot-id="${r.id}"]`);
      if (!token) {
        token = createSvgEl("g");
        token.setAttribute("class", "robot-token robot-token-animated");
        token.setAttribute("data-robot-id", String(r.id));
        token.innerHTML = [
          `<title></title>`,
          `<circle class="halo-self" cx="32" cy="32" r="28" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="5 3" opacity="0.85"/>`,
          `<circle class="halo-actor" cx="32" cy="32" r="30.5" fill="none" stroke="#fef08a" stroke-width="2.8"/>`,
          `<circle class="halo-reboot" cx="32" cy="32" r="26" fill="rgba(244,63,94,0.18)" stroke="#f43f5e" stroke-width="2.4" stroke-dasharray="4 3"/>`,
          `<circle class="halo-shutdown" cx="32" cy="32" r="26" fill="rgba(100,116,139,0.14)" stroke="#64748b" stroke-width="2.2" stroke-dasharray="4 3"/>`,
          `<g class="robot-bump-wrap">`,
          `<g class="robot-body robot-body-animated">${renderRobotBodyMarkup(r.color_id, r.rebooting)}</g>`,
          `<g class="robot-center-badge">${renderRobotBadgeCenter(r.name, r.color_id)}</g>`,
          `<g class="robot-order-slot">${renderTurnOrderBadgeMarkup(r.turn_order, prominentTurnOrder)}</g>`,
          `</g>`,
          `<text class="reboot-tag" x="32" y="59" text-anchor="middle" font-family="ui-monospace, monospace" font-size="7.5" font-weight="900" fill="#fda4af">REBOOT</text>`,
          `<text class="shutdown-tag" x="32" y="59" text-anchor="middle" font-family="ui-monospace, monospace" font-size="7.2" font-weight="900" fill="#93c5fd">PWR OFF</text>`,
        ].join("");
        robotsLayer.appendChild(token);
      }

      const tx = pad + r.x * TILE_SIZE;
      const ty = pad + r.y * TILE_SIZE;

      if (warpToReboot) {
        // Suppress slide transition so a fallen robot warps directly to the Reboot Pad
        token.style.transition = "none";
        token.style.transform = `translate(${tx}px, ${ty}px)`;
        void token.getBoundingClientRect();
        token.style.transition = "";
      } else {
        token.style.transform = `translate(${tx}px, ${ty}px)`;
      }

      const titleEl = token.querySelector("title");
      if (titleEl) {
        titleEl.textContent = `${r.name}${r.is_bot ? " (Bot)" : ""} — CP ${r.next_checkpoint}, Energy ${r.energy}, Faults ${r.faults_count}${r.shutdown ? ", Powered Down" : r.turn_order > 0 ? `, Move #${r.turn_order}` : ""}`;
      }

      const isActor = event !== null && event.actor_id === r.id;
      const isRevealActor = event?.sub_step === "card_reveal" && isActor;
      const isBumping = isWallBumpEvent(event) && isActor;
      token.classList.toggle("is-self", r.id === selfId);
      token.classList.toggle("is-actor", isActor);
      token.classList.toggle("is-reveal-actor", isRevealActor);
      token.classList.toggle("is-rebooting", r.rebooting);
      token.classList.toggle("is-shutdown", r.shutdown && !r.rebooting);
      token.classList.toggle("is-falling", isFalling);

      if (isBumping && event) {
        const vec = computeBumpVector(r.dir, event.card_kind, event.message);
        token.style.setProperty("--bump-dx", `${vec.dx * 10}px`);
        token.style.setProperty("--bump-dy", `${vec.dy * 10}px`);
        if (eventKey !== this.lastEventKey) {
          token.classList.remove("is-bumping");
          void token.getBoundingClientRect();
          token.classList.add("is-bumping");
        }
      } else if (eventKey !== this.lastEventKey) {
        token.classList.remove("is-bumping");
      }

      if (warpToReboot) {
        token.classList.remove("is-reboot-warp");
        void token.getBoundingClientRect();
        token.classList.add("is-reboot-warp");
      } else if (eventKey !== this.lastEventKey) {
        token.classList.remove("is-reboot-warp");
      }

      const body = token.querySelector<SVGGElement>("g.robot-body");
      if (body) {
        if (warpToReboot) {
          body.style.transition = "none";
          body.style.transform = `rotate(${nextDeg}deg)`;
          void body.getBoundingClientRect();
          body.style.transition = "";
        } else {
          body.style.transform = `rotate(${nextDeg}deg)`;
        }
        if (prev && prev.rebooting !== r.rebooting) {
          body.innerHTML = renderRobotBodyMarkup(r.color_id, r.rebooting);
        }
      }

      if (prev && (prev.name !== r.name || prev.colorId !== r.color_id)) {
        const badge = token.querySelector<SVGGElement>("g.robot-center-badge");
        if (badge) badge.innerHTML = renderRobotBadgeCenter(r.name, r.color_id);
      }

      const orderSlot = token.querySelector<SVGGElement>("g.robot-order-slot");
      if (orderSlot) {
        orderSlot.innerHTML = renderTurnOrderBadgeMarkup(r.turn_order, prominentTurnOrder);
      }

      this.tracked.set(r.id, {
        x: r.x,
        y: r.y,
        dir: r.dir,
        deg: nextDeg,
        rebooting: r.rebooting,
        wasFalling: isFalling,
        wasOutOfBounds: oob,
        energy: r.energy,
        nextCheckpoint: r.next_checkpoint,
        colorId: r.color_id,
        name: r.name,
        turnOrder: r.turn_order,
      });
    }

    // Remove departed robots and their nameplates
    for (const el of Array.from(robotsLayer.querySelectorAll<SVGGElement>("g.robot-token"))) {
      const id = Number(el.dataset.robotId);
      if (!activeIds.has(id)) {
        el.remove();
        this.tracked.delete(id);
      }
    }
    for (const el of Array.from(labelsLayer.querySelectorAll<SVGGElement>("g.nameplate-token"))) {
      const id = Number(el.dataset.robotId);
      if (!activeIds.has(id)) {
        el.remove();
      }
    }

    // Update persistent floating nameplates (elevating active mover / reveal / fall actor)
    for (const r of robots) {
      if (!activeIds.has(r.id)) continue;
      const pal = getPlayerPalette(r.color_id);
      const isActor = event !== null && event.actor_id === r.id;
      const moved = movedIds.has(r.id);
      const turned = turnedIds.has(r.id);
      const justRebooted = rebootedIds.has(r.id);
      const falling = fallingIds.has(r.id);
      const fellOff = oobIds.has(r.id);
      const highlight =
        event !== null &&
        (isActor || moved || turned || justRebooted || falling || advancedCpIds.has(r.id));

      const shortName = truncateLabel(r.name, highlight ? 14 : 11);
      const actionTag = highlight
        ? formatActionTag(event, moved, turned, justRebooted, fellOff)
        : "";
      const fullLabel = actionTag ? `${shortName} · ${actionTag}` : shortName;
      const pillW = Math.max(highlight ? 86 : 52, fullLabel.length * (highlight ? 6.6 : 5.6) + 16);
      const pillH = highlight ? 20 : 15;
      const pos = clampNameplatePosition(r.x, r.y, TILE_SIZE, pad, board.width, board.height, pillW);
      // Nudge elevated active mover callout slightly higher so adjacent labels stay readable
      const maxY = board.height * TILE_SIZE + pad * 2 - 12;
      const plateY = highlight ? Math.max(12, Math.min(maxY, pos.py - 6)) : pos.py;

      let plate = labelsLayer.querySelector<SVGGElement>(`g.nameplate-token[data-robot-id="${r.id}"]`);
      if (!plate) {
        plate = createSvgEl("g");
        plate.setAttribute("class", "nameplate-token");
        plate.setAttribute("data-robot-id", String(r.id));
        plate.innerHTML = `<g class="nameplate-inner"><rect class="nameplate-bg" rx="9" ry="9"/><text class="nameplate-text" text-anchor="middle" dominant-baseline="central" font-family="ui-sans-serif, system-ui, sans-serif" font-weight="800"></text></g>`;
        labelsLayer.appendChild(plate);
      }

      plate.style.transform = `translate(${pos.px}px, ${plateY}px)`;
      plate.classList.toggle("is-active", highlight);

      const bg = plate.querySelector<SVGRectElement>("rect.nameplate-bg");
      const txt = plate.querySelector<SVGTextElement>("text.nameplate-text");
      if (bg && txt) {
        bg.setAttribute("x", String(-pillW / 2));
        bg.setAttribute("y", String(-pillH / 2));
        bg.setAttribute("width", String(pillW));
        bg.setAttribute("height", String(pillH));
        const activeFill = falling ? "#f43f5e" : pal.fill;
        bg.setAttribute("fill", highlight ? activeFill : "rgba(9, 14, 22, 0.86)");
        bg.setAttribute("stroke", highlight ? "#ffffff" : pal.fill);
        bg.setAttribute("stroke-width", highlight ? "1.6" : "1.1");

        txt.textContent = fullLabel;
        txt.setAttribute("font-size", highlight ? "10" : "8.6");
        txt.setAttribute("fill", highlight ? (falling ? "#ffffff" : "#06101b") : "#edf2f7");
      }

      if (highlight) {
        labelsLayer.appendChild(plate);
        const inner = plate.querySelector<SVGGElement>("g.nameplate-inner");
        if (inner && eventKey !== this.lastEventKey) {
          inner.classList.remove("nameplate-pop");
          void inner.getBoundingClientRect();
          inner.classList.add("nameplate-pop");
        }
      }
    }

    if (eventKey !== this.lastEventKey) {
      effectsLayer.innerHTML = this.renderEffectsMarkup(
        board,
        robots,
        event,
        pad,
        changedIds,
        rebootedIds,
        fallingIds,
        gainedEnergyIds,
        advancedCpIds,
      );
      this.lastEventKey = eventKey;
    }
  }
}
