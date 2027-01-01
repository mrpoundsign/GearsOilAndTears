import {
  WALL_EAST,
  WALL_NORTH,
  WALL_SOUTH,
  WALL_WEST,
  dirToDegrees,
  escapeHtml,
  getPlayerPalette,
  type BoardLaserView,
  type BoardSummaryView,
  type BoardView,
  type Dir,
  type LaserBeamView,
  type PlayerPublicView,
  type RobotSnapView,
  type TileKind,
  type TileTurn,
  type TileView,
} from "./types";

export const TILE_SIZE = 64;
export const BOARD_PAD = 22;

export interface RobotRenderState {
  id: number;
  name: string;
  color_id: number;
  is_bot: boolean;
  x: number;
  y: number;
  dir: Dir;
  energy: number;
  next_checkpoint: number;
  rebooting: boolean;
  shutdown: boolean;
  faults_count: number;
  turn_order: number;
}

export interface BoardRenderOptions {
  board: BoardView;
  players: readonly PlayerPublicView[];
  snapshot?: readonly RobotSnapView[] | null;
  beams?: readonly LaserBeamView[];
  activeActorId?: number;
  selfId?: number;
  showCoords?: boolean;
}

export function mergeRobotStates(
  players: readonly PlayerPublicView[],
  snapshot?: readonly RobotSnapView[] | null,
): RobotRenderState[] {
  const snapMap = new Map<number, RobotSnapView>();
  if (snapshot) {
    for (const s of snapshot) {
      snapMap.set(s.id, s);
    }
  }
  return players.map((p) => {
    const snap = snapMap.get(p.id);
    if (!snap) {
      return {
        id: p.id,
        name: p.name,
        color_id: p.color_id,
        is_bot: p.is_bot,
        x: p.x,
        y: p.y,
        dir: p.dir,
        energy: p.energy,
        next_checkpoint: p.next_checkpoint,
        rebooting: p.rebooting,
        shutdown: p.shutdown === true,
        faults_count: p.faults_count,
        turn_order: p.turn_order ?? 0,
      };
    }
    return {
      id: p.id,
      name: p.name,
      color_id: p.color_id,
      is_bot: p.is_bot,
      x: snap.x,
      y: snap.y,
      dir: snap.dir,
      energy: snap.energy,
      next_checkpoint: snap.next_checkpoint,
      rebooting: snap.rebooting,
      shutdown: snap.shutdown === true,
      faults_count: snap.faults_count,
      turn_order: snap.turn_order ?? p.turn_order ?? 0,
    };
  });
}

export interface ConveyorInlets {
  inS: boolean;
  inW: boolean;
  inE: boolean;
}

const DIR_INDEX: Record<Dir, number> = { N: 0, E: 1, S: 2, W: 3 };
const DIRS_CLOCKWISE: readonly Dir[] = ["N", "E", "S", "W"];
const DIR_VEC: Record<Dir, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};
const DIR_WALL: Record<Dir, number> = {
  N: WALL_NORTH,
  E: WALL_EAST,
  S: WALL_SOUTH,
  W: WALL_WEST,
};

function rotateDir(dir: Dir, quarterTurnsCw: number): Dir {
  return DIRS_CLOCKWISE[(DIR_INDEX[dir] + quarterTurnsCw) % 4];
}

function oppositeDir(dir: Dir): Dir {
  return rotateDir(dir, 2);
}

function getConveyorLocalInlets(
  tile: TileView,
  tileMap: ReadonlyMap<string, TileView>,
): ConveyorInlets {
  const checkSide = (quarterTurnsCw: number): boolean => {
    const worldSide = rotateDir(tile.dir, quarterTurnsCw);
    if ((tile.walls & DIR_WALL[worldSide]) !== 0) return false;
    const { dx, dy } = DIR_VEC[worldSide];
    const neighbor = tileMap.get(`${tile.x + dx},${tile.y + dy}`);
    if (!neighbor) return false;
    if (neighbor.kind !== "conveyor" && neighbor.kind !== "express_conveyor") return false;
    const intoThis = oppositeDir(worldSide);
    if ((neighbor.walls & DIR_WALL[intoThis]) !== 0) return false;
    return neighbor.dir === intoThis;
  };
  return {
    inE: checkSide(1),
    inS: checkSide(2),
    inW: checkSide(3),
  };
}

function renderArcChevron(t: number, color: string, express: boolean, opacity = 1): string {
  const theta = Math.PI / 2 + (Math.PI / 2) * t;
  const cx = 64 + 32 * Math.cos(theta);
  const cy = 32 * Math.sin(theta);
  const tx = -Math.sin(theta);
  const ty = Math.cos(theta);
  const rotDeg = (Math.atan2(tx, -ty) * 180) / Math.PI;
  const halfW = express ? 10 : 11;
  const h = express ? 7 : 8;
  return `<polygon points="0,${-h} ${halfW},${h} ${halfW * 0.5},${h} 0,${-h * 0.15} ${-halfW * 0.5},${h} ${-halfW},${h}" fill="${color}" opacity="${opacity}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${rotDeg.toFixed(1)})"/>`;
}

function renderConveyorGlyph(
  dir: Dir,
  turn: TileTurn,
  express: boolean,
  inlets: ConveyorInlets = { inS: false, inW: false, inE: false },
): string {
  const deg = dirToDegrees(dir);
  const trackColor = express ? "#0f3a5d" : "#223044";
  const railColor = express ? "#38bdf8" : "#64748b";
  const arrowColor = express ? "#7dd3fc" : "#cbd5e1";

  const openS = turn === "" || inlets.inS;
  const openE = turn === "cw" || inlets.inE;
  const openW = turn === "ccw" || inlets.inW;

  const parts: string[] = [];
  let shape = "straight";

  if (!openE && !openW) {
    // Pure straight {N, S}
    shape = "straight";
    const chevrons = express
      ? [
          `<polygon points="32,8 46,24 38,24 32,17 26,24 18,24" fill="${arrowColor}"/>`,
          `<polygon points="32,26 46,42 38,42 32,35 26,42 18,42" fill="${arrowColor}"/>`,
          `<polygon points="32,44 46,56 38,56 32,51 26,56 18,56" fill="${arrowColor}" opacity="0.75"/>`,
        ].join("")
      : [
          `<polygon points="32,12 46,29 39,29 32,21 25,29 18,29" fill="${arrowColor}"/>`,
          `<polygon points="32,33 46,50 39,50 32,42 25,50 18,50" fill="${arrowColor}" opacity="0.8"/>`,
        ].join("");
    parts.push(
      `<rect x="13" y="0" width="38" height="64" fill="${trackColor}"/>`,
      `<line x1="13" y1="0" x2="13" y2="64" stroke="${railColor}" stroke-width="2"/>`,
      `<line x1="51" y1="0" x2="51" y2="64" stroke="${railColor}" stroke-width="2"/>`,
      chevrons,
    );
  } else if (!openS && openE && !openW) {
    // Pure quarter-circle CW curve {N, E} — flush [13..51] on both borders
    shape = "curve-cw";
    const chevrons = express
      ? [
          renderArcChevron(0.76, arrowColor, true, 1),
          renderArcChevron(0.49, arrowColor, true, 0.92),
          renderArcChevron(0.22, arrowColor, true, 0.78),
        ].join("")
      : [
          renderArcChevron(0.68, arrowColor, false, 1),
          renderArcChevron(0.32, arrowColor, false, 0.85),
        ].join("");
    parts.push(
      `<path d="M 13 0 H 51 A 13 13 0 0 0 64 13 V 51 A 51 51 0 0 1 13 0 Z" fill="${trackColor}"/>`,
      `<path d="M 64 32 A 32 32 0 0 1 32 0" fill="none" stroke="${railColor}" stroke-width="2" stroke-dasharray="5 5" opacity="0.45"/>`,
      `<path d="M 51 0 A 13 13 0 0 0 64 13" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      `<path d="M 64 51 A 51 51 0 0 1 13 0" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      chevrons,
    );
  } else if (!openS && !openE && openW) {
    // Pure quarter-circle CCW curve {N, W} — flush [13..51] on both borders
    shape = "curve-ccw";
    const chevrons = express
      ? [
          renderArcChevron(0.76, arrowColor, true, 1),
          renderArcChevron(0.49, arrowColor, true, 0.92),
          renderArcChevron(0.22, arrowColor, true, 0.78),
        ].join("")
      : [
          renderArcChevron(0.68, arrowColor, false, 1),
          renderArcChevron(0.32, arrowColor, false, 0.85),
        ].join("");
    parts.push(
      `<path d="M 13 0 H 51 A 51 51 0 0 1 0 51 V 13 A 13 13 0 0 0 13 0 Z" fill="${trackColor}"/>`,
      `<path d="M 0 32 A 32 32 0 0 0 32 0" fill="none" stroke="${railColor}" stroke-width="2" stroke-dasharray="5 5" opacity="0.45"/>`,
      `<path d="M 0 13 A 13 13 0 0 0 13 0" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      `<path d="M 51 0 A 51 51 0 0 1 0 51" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      `<g transform="translate(64 0) scale(-1 1)">${chevrons}</g>`,
    );
  } else {
    // Multi-inlet merged junction — flush [13..51] with r=13 fillet rails on every open edge
    if (openS && openE && !openW) {
      shape = "merge-nse";
      parts.push(
        `<path d="M 13 0 H 51 A 13 13 0 0 0 64 13 V 51 A 13 13 0 0 0 51 64 H 13 Z" fill="${trackColor}"/>`,
        `<path d="M 13 0 V 64" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 51 0 A 13 13 0 0 0 64 13" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 64 51 A 13 13 0 0 0 51 64" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      );
    } else if (openS && !openE && openW) {
      shape = "merge-nsw";
      parts.push(
        `<path d="M 13 0 H 51 V 64 H 13 A 13 13 0 0 0 0 51 V 13 A 13 13 0 0 0 13 0 Z" fill="${trackColor}"/>`,
        `<path d="M 51 0 V 64" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 0 13 A 13 13 0 0 0 13 0" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 13 64 A 13 13 0 0 0 0 51" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      );
    } else if (!openS && openE && openW) {
      shape = "merge-nwe";
      parts.push(
        `<path d="M 13 0 H 51 A 13 13 0 0 0 64 13 V 51 H 0 V 13 A 13 13 0 0 0 13 0 Z" fill="${trackColor}"/>`,
        `<path d="M 0 51 H 64" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 0 13 A 13 13 0 0 0 13 0" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 51 0 A 13 13 0 0 0 64 13" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      );
    } else {
      shape = "merge-nswe";
      parts.push(
        `<path d="M 13 0 H 51 A 13 13 0 0 0 64 13 V 51 A 13 13 0 0 0 51 64 H 13 A 13 13 0 0 0 0 51 V 13 A 13 13 0 0 0 13 0 Z" fill="${trackColor}"/>`,
        `<path d="M 0 13 A 13 13 0 0 0 13 0" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 51 0 A 13 13 0 0 0 64 13" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 64 51 A 13 13 0 0 0 51 64" fill="none" stroke="${railColor}" stroke-width="2"/>`,
        `<path d="M 13 64 A 13 13 0 0 0 0 51" fill="none" stroke="${railColor}" stroke-width="2"/>`,
      );
    }

    // Flow guides: keep curved branch unmistakable on turn tiles, plus straight/side inlet chevrons
    if (turn === "cw") {
      parts.push(
        `<path d="M 64 32 A 32 32 0 0 1 32 0" fill="none" stroke="${railColor}" stroke-width="2" stroke-dasharray="5 5" opacity="0.45"/>`,
        renderArcChevron(0.74, arrowColor, express, 1),
        renderArcChevron(0.32, arrowColor, express, 0.85),
      );
      if (inlets.inS) {
        parts.push(`<polygon points="32,42 41,53 36,53 32,48 28,53 23,53" fill="${arrowColor}" opacity="0.72"/>`);
      }
      if (inlets.inW) {
        parts.push(`<polygon points="20,32 9,23 9,28 14,32 9,36 9,41" fill="${arrowColor}" opacity="0.72"/>`);
      }
    } else if (turn === "ccw") {
      parts.push(
        `<path d="M 0 32 A 32 32 0 0 0 32 0" fill="none" stroke="${railColor}" stroke-width="2" stroke-dasharray="5 5" opacity="0.45"/>`,
        `<g transform="translate(64 0) scale(-1 1)">${renderArcChevron(0.74, arrowColor, express, 1)}${renderArcChevron(0.32, arrowColor, express, 0.85)}</g>`,
      );
      if (inlets.inS) {
        parts.push(`<polygon points="32,42 41,53 36,53 32,48 28,53 23,53" fill="${arrowColor}" opacity="0.72"/>`);
      }
      if (inlets.inE) {
        parts.push(`<polygon points="44,32 55,23 55,28 50,32 55,36 55,41" fill="${arrowColor}" opacity="0.72"/>`);
      }
    } else {
      // Straight belt receiving side merge(s)
      const mainChevrons = express
        ? [
            `<polygon points="32,8 46,24 38,24 32,17 26,24 18,24" fill="${arrowColor}"/>`,
            `<polygon points="32,26 46,42 38,42 32,35 26,42 18,42" fill="${arrowColor}"/>`,
            `<polygon points="32,44 46,56 38,56 32,51 26,56 18,56" fill="${arrowColor}" opacity="0.75"/>`,
          ].join("")
        : [
            `<polygon points="32,12 46,29 39,29 32,21 25,29 18,29" fill="${arrowColor}"/>`,
            `<polygon points="32,33 46,50 39,50 32,42 25,50 18,50" fill="${arrowColor}" opacity="0.8"/>`,
          ].join("");
      parts.push(mainChevrons);
      if (inlets.inE) {
        parts.push(`<polygon points="47,32 57,24 57,28.5 52,32 57,35.5 57,40" fill="${arrowColor}" opacity="0.68"/>`);
      }
      if (inlets.inW) {
        parts.push(`<polygon points="17,32 7,24 7,28.5 12,32 7,35.5 7,40" fill="${arrowColor}" opacity="0.68"/>`);
      }
    }
  }

  return `<g data-belt-shape="${shape}" transform="rotate(${deg} 32 32)">${parts.join("")}</g>`;
}

function renderGearGlyph(clockwise: boolean): string {
  const accent = clockwise ? "#f59e0b" : "#38bdf8";
  const teeth: string[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = i * 45;
    teeth.push(
      `<rect x="27" y="7" width="10" height="8" rx="1.5" fill="#475569" stroke="#94a3b8" stroke-width="1" transform="rotate(${angle} 32 32)"/>`,
    );
  }

  // Twin symmetric 120° curved arrows pointing strictly CLOCKWISE in SVG coords (y down).
  // Arc sweeps from (-145°) to (-25°) with sweep-flag=1 (CW); arrowhead points down-right along tangent.
  const oneCwArrow = [
    `<path d="M 21.8 24.8 A 12.5 12.5 0 0 1 43.3 26.7" fill="none" stroke="${accent}" stroke-width="3.2" stroke-linecap="round"/>`,
    `<polygon points="45.8,31.4 47.4,23.2 38.9,26.9" fill="${accent}"/>`,
  ].join("");

  const twinCwArrows = `<g class="gear-arrows">${oneCwArrow}<g transform="rotate(180 32 32)">${oneCwArrow}</g></g>`;
  const arrowsMarkup = clockwise
    ? twinCwArrows
    : `<g transform="translate(64 0) scale(-1 1)">${twinCwArrows}</g>`;

  return [
    teeth.join(""),
    `<circle cx="32" cy="32" r="19" fill="#1f2c3f" stroke="#64748b" stroke-width="2"/>`,
    `<circle cx="32" cy="32" r="14.5" fill="#0f172a" stroke="#334155" stroke-width="1.5"/>`,
    arrowsMarkup,
    `<circle cx="32" cy="32" r="3" fill="${accent}"/>`,
  ].join("");
}

function renderPushPanelGlyph(dir: Dir, registers: readonly number[]): string {
  const deg = dirToDegrees(dir);
  const regs = registers.length > 0 ? registers : [1, 3, 5];
  const count = regs.length;

  const pillMarkup: string[] = [];
  if (dir === "N" || dir === "S") {
    const pillW = Math.min(48, Math.max(20, count * 8 + 8));
    const pillX = 32 - pillW / 2;
    const pillY = dir === "N" ? 48 : 6;
    pillMarkup.push(
      `<rect class="push-panel-pill" data-orient="horizontal" x="${pillX}" y="${pillY}" width="${pillW}" height="10" rx="2.5" fill="#090e16" stroke="#f59e0b" stroke-width="1" opacity="0.94"/>`,
      `<text x="32" y="${pillY + 5.3}" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="8.6" font-weight="800" fill="#fde68a">${escapeHtml(regs.join(" "))}</text>`,
    );
  } else {
    const step = count >= 5 ? 9 : 10;
    const pillH = Math.min(50, Math.max(20, count * step + 6));
    const pillY = 32 - pillH / 2;
    const pillX = dir === "E" ? 6 : 48;
    pillMarkup.push(
      `<rect class="push-panel-pill" data-orient="vertical" x="${pillX}" y="${pillY}" width="10" height="${pillH}" rx="2.5" fill="#090e16" stroke="#f59e0b" stroke-width="1" opacity="0.94"/>`,
    );
    for (let i = 0; i < count; i++) {
      const y = 32 + (i - (count - 1) / 2) * step;
      pillMarkup.push(
        `<text x="${pillX + 5}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="8.4" font-weight="800" fill="#fde68a">${escapeHtml(String(regs[i]))}</text>`,
      );
    }
  }

  return [
    `<g transform="rotate(${deg} 32 32)">`,
    `<rect x="5" y="53" width="54" height="10" rx="2" fill="#3b2608" stroke="#f59e0b" stroke-width="1.6"/>`,
    `<line x1="12" y1="53" x2="18" y2="63" stroke="#f59e0b" stroke-width="2"/>`,
    `<line x1="28" y1="53" x2="34" y2="63" stroke="#f59e0b" stroke-width="2"/>`,
    `<line x1="44" y1="53" x2="50" y2="63" stroke="#f59e0b" stroke-width="2"/>`,
    `<rect x="9" y="48" width="46" height="5" rx="1.2" fill="#d97706" stroke="#fde68a" stroke-width="1"/>`,
    `<line x1="16" y1="48" x2="16" y2="53" stroke="#451a03" stroke-width="1.6"/>`,
    `<line x1="48" y1="48" x2="48" y2="53" stroke="#451a03" stroke-width="1.6"/>`,
    `<polygon points="32,31 39,39 34.5,39 34.5,44 29.5,44 29.5,39 25,39" fill="#fbbf24"/>`,
    `</g>`,
    ...pillMarkup,
  ].join("");
}

function renderFloorBase(): string {
  return [
    `<rect x="0" y="0" width="64" height="64" fill="#162030"/>`,
    `<rect x="1" y="1" width="62" height="62" fill="none" stroke="#22324a" stroke-width="1"/>`,
    `<circle cx="6" cy="6" r="1.4" fill="#2c405c"/>`,
    `<circle cx="58" cy="6" r="1.4" fill="#2c405c"/>`,
    `<circle cx="6" cy="58" r="1.4" fill="#2c405c"/>`,
    `<circle cx="58" cy="58" r="1.4" fill="#2c405c"/>`,
  ].join("");
}

function renderTileBody(
  tile: TileView,
  tileMap?: ReadonlyMap<string, TileView>,
): string {
  switch (tile.kind) {
    case "floor":
      return renderFloorBase();
    case "pit":
      return [
        `<rect x="0" y="0" width="64" height="64" fill="#06090f"/>`,
        `<rect x="3" y="3" width="58" height="58" fill="#04060a" stroke="#eab308" stroke-width="2.5" stroke-dasharray="6 4"/>`,
        `<line x1="10" y1="54" x2="54" y2="10" stroke="#1e293b" stroke-width="3"/>`,
        `<line x1="10" y1="36" x2="36" y2="10" stroke="#1e293b" stroke-width="3"/>`,
        `<line x1="28" y1="54" x2="54" y2="28" stroke="#1e293b" stroke-width="3"/>`,
        `<rect x="12" y="12" width="40" height="40" fill="none" stroke="#0f172a" stroke-width="4"/>`,
        `<line x1="22" y1="22" x2="42" y2="42" stroke="#475569" stroke-width="2" stroke-linecap="round"/>`,
        `<line x1="42" y1="22" x2="22" y2="42" stroke="#475569" stroke-width="2" stroke-linecap="round"/>`,
      ].join("");
    case "conveyor": {
      const inlets = tileMap ? getConveyorLocalInlets(tile, tileMap) : undefined;
      return renderFloorBase() + renderConveyorGlyph(tile.dir, tile.turn, false, inlets);
    }
    case "express_conveyor": {
      const inlets = tileMap ? getConveyorLocalInlets(tile, tileMap) : undefined;
      return renderFloorBase() + renderConveyorGlyph(tile.dir, tile.turn, true, inlets);
    }
    case "gear_cw":
      return renderFloorBase() + renderGearGlyph(true);
    case "gear_ccw":
      return renderFloorBase() + renderGearGlyph(false);
    case "push_panel":
      return renderFloorBase() + renderPushPanelGlyph(tile.dir, tile.registers);
    case "energy":
      return [
        renderFloorBase(),
        `<polygon points="32,8 53,20 53,44 32,56 11,44 11,20" fill="#062c22" stroke="#10b981" stroke-width="2.4"/>`,
        `<polygon points="32,14 47,23 47,41 32,50 17,41 17,23" fill="#0b4636" stroke="#34d399" stroke-width="1" opacity="0.8"/>`,
        `<polygon points="35,17 22,35 31,35 28,47 42,29 33,29" fill="#6ee7b7" stroke="#064e3b" stroke-width="0.8"/>`,
      ].join("");
    case "reboot": {
      const deg = dirToDegrees(tile.dir);
      return [
        renderFloorBase(),
        `<rect x="4" y="4" width="56" height="56" rx="8" fill="#1c2331" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5 3"/>`,
        `<circle cx="32" cy="32" r="20" fill="#291e0b" stroke="#fbbf24" stroke-width="2"/>`,
        `<g transform="rotate(${deg} 32 32)">`,
        `<polygon points="32,13 42,27 36,27 36,41 28,41 28,27 22,27" fill="#fbbf24"/>`,
        `</g>`,
        `<text x="32" y="55" text-anchor="middle" font-family="ui-monospace, monospace" font-size="8" font-weight="800" fill="#fde68a">RBT</text>`,
      ].join("");
    }
    case "spawn": {
      const label = tile.param > 0 ? String(tile.param) : "";
      return [
        renderFloorBase(),
        `<rect x="7" y="7" width="50" height="50" rx="8" fill="#101c2d" stroke="#60a5fa" stroke-width="1.8" stroke-dasharray="6 3"/>`,
        `<circle cx="32" cy="32" r="15" fill="#162840" stroke="#38bdf8" stroke-width="1.4"/>`,
        `<text x="32" y="37" text-anchor="middle" font-family="ui-monospace, monospace" font-size="14" font-weight="800" fill="#bae6fd">${escapeHtml(label)}</text>`,
      ].join("");
    }
    case "checkpoint": {
      const label = tile.param > 0 ? String(tile.param) : "1";
      return [
        renderFloorBase(),
        `<circle cx="32" cy="32" r="26" fill="#2e2208" stroke="#f59e0b" stroke-width="2.5"/>`,
        `<circle cx="32" cy="32" r="20" fill="none" stroke="#fde68a" stroke-width="1.5" stroke-dasharray="5 3"/>`,
        `<polygon points="32,11 50,32 32,53 14,32" fill="#d97706" stroke="#fef3c7" stroke-width="1.8"/>`,
        `<text x="32" y="38" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" font-weight="900" fill="#0c121b">${escapeHtml(label)}</text>`,
      ].join("");
    }
  }
}

function renderTileWalls(walls: number): string {
  if (walls === 0) return "";
  const parts: string[] = [];
  if (walls & WALL_NORTH) {
    parts.push(
      `<rect x="0" y="0" width="64" height="6" fill="#eab308" stroke="#1e293b" stroke-width="1"/>`,
      `<line x1="8" y1="0" x2="14" y2="6" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="26" y1="0" x2="32" y2="6" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="44" y1="0" x2="50" y2="6" stroke="#0f172a" stroke-width="2.5"/>`,
    );
  }
  if (walls & WALL_SOUTH) {
    parts.push(
      `<rect x="0" y="58" width="64" height="6" fill="#eab308" stroke="#1e293b" stroke-width="1"/>`,
      `<line x1="8" y1="58" x2="14" y2="64" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="26" y1="58" x2="32" y2="64" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="44" y1="58" x2="50" y2="64" stroke="#0f172a" stroke-width="2.5"/>`,
    );
  }
  if (walls & WALL_WEST) {
    parts.push(
      `<rect x="0" y="0" width="6" height="64" fill="#eab308" stroke="#1e293b" stroke-width="1"/>`,
      `<line x1="0" y1="8" x2="6" y2="14" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="0" y1="26" x2="6" y2="32" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="0" y1="44" x2="6" y2="50" stroke="#0f172a" stroke-width="2.5"/>`,
    );
  }
  if (walls & WALL_EAST) {
    parts.push(
      `<rect x="58" y="0" width="6" height="64" fill="#eab308" stroke="#1e293b" stroke-width="1"/>`,
      `<line x1="58" y1="8" x2="64" y2="14" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="58" y1="26" x2="64" y2="32" stroke="#0f172a" stroke-width="2.5"/>`,
      `<line x1="58" y1="44" x2="64" y2="50" stroke="#0f172a" stroke-width="2.5"/>`,
    );
  }
  return parts.join("");
}

function renderLaserEmitter(laser: BoardLaserView, ox: number, oy: number): string {
  const cx = ox + laser.x * TILE_SIZE;
  const cy = oy + laser.y * TILE_SIZE;
  const deg = dirToDegrees(laser.dir);
  const strength = Math.max(1, Math.min(3, laser.strength));
  const pips: string[] = [];
  for (let i = 0; i < strength; i++) {
    const px = 32 + (i - (strength - 1) / 2) * 8;
    pips.push(`<circle cx="${px}" cy="58" r="2.2" fill="#fca5a5"/>`);
  }
  return [
    `<g transform="translate(${cx} ${cy}) rotate(${deg} 32 32)">`,
    `<rect x="19" y="51" width="26" height="12" rx="3" fill="#450a0a" stroke="#ef4444" stroke-width="2"/>`,
    `<polygon points="27,51 32,41 37,51" fill="#ef4444"/>`,
    pips.join(""),
    `</g>`,
  ].join("");
}

function renderRobotChassis(shape: string, fill: string, stroke: string): string {
  switch (shape) {
    case "hex":
      return `<polygon points="32,16 48,24 48,44 32,52 16,44 16,24" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>`;
    case "diamond":
      return `<polygon points="32,14 51,34 32,53 13,34" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>`;
    case "triangle":
      return `<polygon points="32,14 50,50 14,50" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>`;
    case "octagon":
      return `<polygon points="24,16 40,16 50,26 50,42 40,51 24,51 14,42 14,26" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>`;
    case "square":
      return `<rect x="15" y="17" width="34" height="33" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>`;
    case "cross":
    default:
      return `<path d="M24,15 H40 V26 H51 V41 H40 V52 H24 V41 H13 V26 H24 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.2"/>`;
  }
}

export function renderPlayerBadgeSvg(colorId: number, size = 26): string {
  const pal = getPlayerPalette(colorId);
  return [
    `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">`,
    renderRobotChassis(pal.shape, pal.fill, pal.stroke),
    `<polygon points="32,5 41,20 32,16 23,20" fill="#ffffff" stroke="${pal.accent}" stroke-width="1.2"/>`,
    `<rect x="25" y="47" width="14" height="5" rx="1.5" fill="${pal.accent}"/>`,
    `</svg>`,
  ].join("");
}

export function renderRobotBodyMarkup(colorId: number, rebooting: boolean): string {
  const pal = getPlayerPalette(colorId);
  return [
    `<g class="robot-chassis" opacity="${rebooting ? "0.72" : "1"}">`,
    `<circle cx="32" cy="35" r="18" fill="rgba(0,0,0,0.42)"/>`,
    renderRobotChassis(pal.shape, pal.fill, pal.stroke),
    // Bold directional front nose/visor pointer extending clearly to the front rim
    `<polygon class="robot-nose" points="32,4 42,20 32,16 22,20" fill="#ffffff" stroke="${pal.accent}" stroke-width="1.4"/>`,
    // Rear exhaust strip for unmistakable front/back contrast
    `<rect x="24" y="47" width="16" height="5" rx="1.5" fill="${pal.accent}" stroke="${pal.stroke}" stroke-width="0.9"/>`,
    `<line x1="28" y1="49.5" x2="36" y2="49.5" stroke="#f59e0b" stroke-width="1.4" stroke-linecap="round"/>`,
    `</g>`,
  ].join("");
}

export function renderRobotBadgeCenter(name: string, colorId: number): string {
  const pal = getPlayerPalette(colorId);
  const initials = name.trim().slice(0, 1).toUpperCase() || "?";
  return [
    `<circle cx="32" cy="34" r="8.2" fill="${pal.accent}" stroke="${pal.stroke}" stroke-width="1.2"/>`,
    `<text x="32" y="38" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10.5" font-weight="900" fill="#ffffff">${escapeHtml(initials)}</text>`,
  ].join("");
}

export function renderTurnOrderBadgeMarkup(turnOrder: number, prominent = true): string {
  if (!turnOrder || turnOrder <= 0) return "";
  const isFirst = turnOrder === 1;
  const fill = isFirst ? "#f59e0b" : "#1e3a5f";
  const stroke = isFirst ? "#fef3c7" : "#7dd3fc";
  const textFill = isFirst ? "#140b00" : "#e0f2fe";
  const r = prominent ? 10 : 8.5;
  const fontSize = prominent ? "11" : "9.5";
  const opacity = prominent ? "1" : "0.86";
  return [
    `<g class="turn-order-badge${isFirst ? " is-first" : ""}" data-turn-order="${turnOrder}" opacity="${opacity}">`,
    `<circle cx="52" cy="12" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`,
    `<text x="52" y="12.5" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="${fontSize}" font-weight="900" fill="${textFill}">${turnOrder}</text>`,
    `</g>`,
  ].join("");
}

function renderRobot(
  robot: RobotRenderState,
  ox: number,
  oy: number,
  isActor: boolean,
  isSelf: boolean,
): string {
  const tx = ox + robot.x * TILE_SIZE;
  const ty = oy + robot.y * TILE_SIZE;
  const deg = dirToDegrees(robot.dir);

  const halos: string[] = [];
  if (isSelf) {
    halos.push(`<circle cx="32" cy="32" r="28" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="5 3" opacity="0.85"/>`);
  }
  if (isActor) {
    halos.push(`<circle cx="32" cy="32" r="30.5" fill="none" stroke="#fef08a" stroke-width="2.8"/>`);
  }
  if (robot.rebooting) {
    halos.push(`<circle cx="32" cy="32" r="26" fill="rgba(244,63,94,0.18)" stroke="#f43f5e" stroke-width="2.4" stroke-dasharray="4 3"/>`);
  } else if (robot.shutdown) {
    halos.push(`<circle cx="32" cy="32" r="26" fill="rgba(56,189,248,0.10)" stroke="#64748b" stroke-width="2.2" stroke-dasharray="4 3"/>`);
  }

  const cls = ["robot-token"];
  if (robot.shutdown && !robot.rebooting) cls.push("is-shutdown");

  return [
    `<g transform="translate(${tx} ${ty})" class="${cls.join(" ")}" data-robot-id="${robot.id}">`,
    `<title>${escapeHtml(robot.name)}${robot.is_bot ? " (Bot)" : ""} — CP ${robot.next_checkpoint}, Energy ${robot.energy}, Faults ${robot.faults_count}${robot.shutdown ? ", Powered Down" : robot.turn_order > 0 ? `, Move #${robot.turn_order}` : ""}</title>`,
    halos.join(""),
    `<g class="robot-body" transform="rotate(${deg} 32 32)">${renderRobotBodyMarkup(robot.color_id, robot.rebooting)}</g>`,
    renderRobotBadgeCenter(robot.name, robot.color_id),
    renderTurnOrderBadgeMarkup(robot.turn_order, true),
    robot.rebooting
      ? `<text x="32" y="59" text-anchor="middle" font-family="ui-monospace, monospace" font-size="7.5" font-weight="900" fill="#fda4af">REBOOT</text>`
      : robot.shutdown
        ? `<text x="32" y="59" text-anchor="middle" font-family="ui-monospace, monospace" font-size="7.2" font-weight="900" fill="#93c5fd">PWR OFF</text>`
        : "",
    `</g>`,
  ].join("");
}

export function renderLaserBeamsMarkup(beams: readonly LaserBeamView[], ox: number, oy: number): string {
  if (beams.length === 0) return "";
  return beams
    .map((beam) => {
      const x1 = ox + beam.x1 * TILE_SIZE + TILE_SIZE / 2;
      const y1 = oy + beam.y1 * TILE_SIZE + TILE_SIZE / 2;
      const x2 = ox + beam.x2 * TILE_SIZE + TILE_SIZE / 2;
      const y2 = oy + beam.y2 * TILE_SIZE + TILE_SIZE / 2;
      const isBoard = beam.kind === "board";
      const halo = isBoard ? "#ef4444" : "#38bdf8";
      const core = isBoard ? "#fef2f2" : "#f0f9ff";
      return [
        `<g class="laser-beam" data-kind="${beam.kind}">`,
        `<line class="beam-halo" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${halo}" stroke-width="${isBoard ? 9 : 7}" stroke-linecap="round" opacity="0.45"/>`,
        `<line class="beam-mid" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${halo}" stroke-width="${isBoard ? 4.5 : 3.5}" stroke-linecap="round"/>`,
        `<line class="beam-core" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${core}" stroke-width="1.8" stroke-linecap="round"/>`,
        `<circle class="beam-impact-ring" cx="${x2}" cy="${y2}" r="${isBoard ? 9 : 7}" fill="${halo}" opacity="0.65"/>`,
        `<circle class="beam-impact-core" cx="${x2}" cy="${y2}" r="${isBoard ? 3.8 : 2.8}" fill="${core}"/>`,
        `</g>`,
      ].join("");
    })
    .join("");
}

export function renderBoardStaticLayers(board: BoardView, showCoords: boolean): {
  pad: number;
  viewW: number;
  viewH: number;
  coordsMarkup: string;
  tilesMarkup: string;
  emittersMarkup: string;
} {
  const pad = showCoords ? BOARD_PAD : 4;
  const gridW = board.width * TILE_SIZE;
  const gridH = board.height * TILE_SIZE;
  const viewW = gridW + pad * 2;
  const viewH = gridH + pad * 2;

  const tileMap = new Map<string, TileView>();
  for (const t of board.tiles) {
    tileMap.set(`${t.x},${t.y}`, t);
  }

  const tilesMarkup = board.tiles
    .map((tile) => {
      const tx = pad + tile.x * TILE_SIZE;
      const ty = pad + tile.y * TILE_SIZE;
      return `<g transform="translate(${tx} ${ty})">${renderTileBody(tile, tileMap)}${renderTileWalls(tile.walls)}</g>`;
    })
    .join("");

  const emittersMarkup = board.lasers.map((l) => renderLaserEmitter(l, pad, pad)).join("");

  let coordsMarkup = "";
  if (showCoords) {
    const colLabels: string[] = [];
    for (let x = 0; x < board.width; x++) {
      const lx = pad + x * TILE_SIZE + TILE_SIZE / 2;
      colLabels.push(
        `<text x="${lx}" y="${pad - 7}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#64748b">${x}</text>`,
      );
    }
    const rowLabels: string[] = [];
    for (let y = 0; y < board.height; y++) {
      const ly = pad + y * TILE_SIZE + TILE_SIZE / 2 + 3.5;
      rowLabels.push(
        `<text x="${pad - 10}" y="${ly}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" fill="#64748b">${y}</text>`,
      );
    }
    coordsMarkup = colLabels.join("") + rowLabels.join("");
  }

  return { pad, viewW, viewH, coordsMarkup, tilesMarkup, emittersMarkup };
}

export function renderBoardSvg(opts: BoardRenderOptions): string {
  const { board, players, snapshot, beams = [], activeActorId = -1, selfId = -1, showCoords = true } = opts;
  const { pad, viewW, viewH, coordsMarkup, tilesMarkup, emittersMarkup } = renderBoardStaticLayers(board, showCoords);
  const gridW = board.width * TILE_SIZE;
  const gridH = board.height * TILE_SIZE;

  const robots = mergeRobotStates(players, snapshot);
  const robotsMarkup = robots
    .filter((r) => r.x >= 0 && r.y >= 0 && r.x < board.width && r.y < board.height)
    .map((r) => renderRobot(r, pad, pad, r.id === activeActorId, r.id === selfId))
    .join("");

  const beamsMarkup = renderLaserBeamsMarkup(beams, pad, pad);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" class="arena-svg" data-board-id="${escapeHtml(board.id)}" viewBox="0 0 ${viewW} ${viewH}" role="img" aria-label="${escapeHtml(board.name)} factory arena (${board.width} by ${board.height})">`,
    `<rect x="0" y="0" width="${viewW}" height="${viewH}" rx="10" fill="#090e16"/>`,
    `<g class="layer-coords">${coordsMarkup}</g>`,
    `<rect x="${pad - 2}" y="${pad - 2}" width="${gridW + 4}" height="${gridH + 4}" fill="none" stroke="#334a6b" stroke-width="2"/>`,
    `<g class="layer-tiles">${tilesMarkup}</g>`,
    `<g class="layer-emitters">${emittersMarkup}</g>`,
    `<g class="layer-effects">${beamsMarkup}</g>`,
    `<g class="layer-robots">${robotsMarkup}</g>`,
    `<g class="layer-labels"></g>`,
    `</svg>`,
  ].join("");
}

export function renderBoardPreviewSvg(summary: BoardSummaryView, boardData?: BoardView | null): string {
  if (boardData && boardData.id === summary.id) {
    return renderBoardSvg({ board: boardData, players: [], showCoords: false });
  }
  const w = summary.width;
  const h = summary.height;
  const cell = 12;
  const vw = w * cell + 8;
  const vh = h * cell + 8;
  const cells: string[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      cells.push(
        `<rect x="${4 + x * cell}" y="${4 + y * cell}" width="${cell - 1}" height="${cell - 1}" fill="#172233"/>`,
      );
    }
  }
  const isAdv = summary.difficulty.toLowerCase().includes("adv");
  const isInt = summary.difficulty.toLowerCase().includes("int");
  const accent = isAdv ? "#f43f5e" : isInt ? "#f59e0b" : "#38bdf8";

  const schematic: string[] = [
    `<rect x="${4 + 1 * cell}" y="${4 + Math.floor(h / 2) * cell}" width="${(w - 2) * cell}" height="${cell - 1}" fill="${accent}" opacity="0.28"/>`,
  ];
  for (let i = 0; i < summary.checkpoint_count; i++) {
    const cx = 4 + (Math.floor(((i + 1) * (w - 2)) / (summary.checkpoint_count + 1)) + 1) * cell + cell / 2;
    const cy = 4 + (i % 2 === 0 ? 2 : h - 3) * cell + cell / 2;
    schematic.push(`<circle cx="${cx}" cy="${cy}" r="4.5" fill="#f59e0b" stroke="#fef3c7" stroke-width="1"/>`);
  }
  schematic.push(`<circle cx="${4 + cell + 6}" cy="${4 + Math.floor(h / 2) * cell + 6}" r="4.5" fill="#38bdf8"/>`);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" role="img" aria-label="${escapeHtml(summary.name)} preview">`,
    `<rect x="0" y="0" width="${vw}" height="${vh}" rx="4" fill="#090e16"/>`,
    cells.join(""),
    schematic.join(""),
    `<rect x="2" y="2" width="${vw - 4}" height="${vh - 4}" rx="4" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.7"/>`,
    `</svg>`,
  ].join("");
}

export function renderTileLegendSvg(
  kind: TileKind,
  size = 40,
  turn: TileTurn = "",
  dir?: Dir,
  param?: number,
  registers?: readonly number[],
): string {
  const sample: TileView = {
    x: 0,
    y: 0,
    kind,
    dir: dir ?? (kind === "push_panel" ? "N" : "E"),
    turn,
    walls: 0,
    registers: registers ? [...registers] : kind === "push_panel" ? [1, 3, 5] : [],
    param: param ?? (kind === "checkpoint" || kind === "spawn" ? 1 : 0),
  };
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">`,
    renderTileBody(sample),
    `</svg>`,
  ].join("");
}
