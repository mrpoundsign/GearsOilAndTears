import { describe, expect, it } from "vitest";
import {
  renderBoardPreviewSvg,
  renderBoardSvg,
  renderPlayerBadgeSvg,
  renderTileLegendSvg,
} from "./svg-board";
import {
  WALL_EAST,
  WALL_NORTH,
  WALL_SOUTH,
  WALL_WEST,
  type BoardView,
  type PlayerPublicView,
  type TileKind,
} from "./types";

const ALL_TILE_KINDS: TileKind[] = [
  "floor",
  "pit",
  "conveyor",
  "express_conveyor",
  "gear_cw",
  "gear_ccw",
  "push_panel",
  "energy",
  "reboot",
  "spawn",
  "checkpoint",
];

function makeSampleBoard(): BoardView {
  return {
    id: "test_foundry",
    name: "Test Foundry",
    difficulty: "Intermediate",
    width: 4,
    height: 3,
    checkpoint_count: 2,
    description: "Compact test arena covering every tile type.",
    tiles: [...ALL_TILE_KINDS, "floor" as TileKind].map((kind, i) => ({
      x: i % 4,
      y: Math.floor(i / 4),
      kind,
      dir: kind === "conveyor" ? "E" : kind === "express_conveyor" ? "S" : "N",
      turn: kind === "conveyor" ? "cw" : kind === "express_conveyor" ? "ccw" : "",
      walls:
        i === 0
          ? WALL_NORTH | WALL_WEST
          : i === 3
            ? WALL_EAST | WALL_SOUTH
            : 0,
      registers: kind === "push_panel" ? [2, 4] : [],
      param: kind === "checkpoint" ? 2 : kind === "spawn" ? 3 : 0,
    })),
    lasers: [
      { x: 0, y: 1, dir: "E", strength: 2 },
      { x: 3, y: 0, dir: "S", strength: 1 },
    ],
  };
}

function makeSamplePlayers(): PlayerPublicView[] {
  return [
    {
      id: 1,
      name: "Alice",
      color_id: 0,
      is_bot: false,
      x: 0,
      y: 0,
      dir: "E",
      energy: 3,
      next_checkpoint: 1,
      rebooting: false,
      locked: false,
      hand_count: 9,
      deck_count: 11,
      discard_count: 0,
      faults_count: 0,
      turn_order: 1,
    },
    {
      id: 2,
      name: "Bot-7",
      color_id: 1,
      is_bot: true,
      x: 2,
      y: 1,
      dir: "W",
      energy: 1,
      next_checkpoint: 2,
      rebooting: true,
      locked: true,
      hand_count: 9,
      deck_count: 8,
      discard_count: 3,
      faults_count: 2,
      turn_order: 2,
    },
  ];
}

describe("svg-board", () => {
  it("renders all 12 tile kinds, layer groups, walls, emitters, robots, and laser beams", () => {
    const svg = renderBoardSvg({
      board: makeSampleBoard(),
      players: makeSamplePlayers(),
      snapshot: [
        {
          id: 1,
          x: 1,
          y: 0,
          dir: "S",
          energy: 4,
          next_checkpoint: 2,
          rebooting: false,
          faults_count: 1,
        },
      ],
      beams: [
        { x1: 0, y1: 1, x2: 2, y2: 1, kind: "board", shooter_id: -1 },
        { x1: 1, y1: 0, x2: 1, y2: 2, kind: "robot", shooter_id: 1 },
      ],
      activeActorId: 1,
      selfId: 1,
      showCoords: true,
    });

    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain('class="arena-svg"');
    expect(svg).toContain('data-board-id="test_foundry"');
    expect(svg).toContain('class="layer-coords"');
    expect(svg).toContain('class="layer-tiles"');
    expect(svg).toContain('class="layer-emitters"');
    expect(svg).toContain('class="layer-effects"');
    expect(svg).toContain('class="layer-robots"');
    expect(svg).toContain('class="layer-labels"');
    expect(svg).toContain('aria-label="Test Foundry factory arena (4 by 3)"');
    // Flush quarter-circle curved conveyor geometry (cw enters E, exits N; ccw enters W, exits N)
    expect(svg).toContain('data-belt-shape="curve-cw"');
    expect(svg).toContain("M 13 0 H 51 A 13 13 0 0 0 64 13 V 51 A 51 51 0 0 1 13 0 Z");
    expect(svg).toContain("M 51 0 A 13 13 0 0 0 64 13");
    expect(svg).toContain("M 64 51 A 51 51 0 0 1 13 0");
    // In makeSampleBoard, (2,0) dir=E feeds into (3,0) dir=S turn=ccw -> merges as merge-nwe!
    expect(svg).toContain('data-belt-shape="merge-nwe"');
    const standaloneCcw = renderTileLegendSvg("express_conveyor", 64, "ccw", "S");
    expect(standaloneCcw).toContain('data-belt-shape="curve-ccw"');
    expect(standaloneCcw).toContain("M 13 0 H 51 A 51 51 0 0 1 0 51 V 13 A 13 13 0 0 0 13 0 Z");
    expect(standaloneCcw).toContain("M 0 13 A 13 13 0 0 0 13 0");
    expect(standaloneCcw).toContain("M 51 0 A 51 51 0 0 1 0 51");
    // Gears: twin symmetric CW arrows and mirrored CCW arrows
    expect(svg).toContain('class="gear-arrows"');
    expect(svg).toContain('transform="translate(64 0) scale(-1 1)"');
    // Bold directional robot nose
    expect(svg).toContain('class="robot-nose"');
    expect(svg).toContain('points="32,4 42,20 32,16 22,20"');
    // Push panel registers label
    expect(svg).toContain("2 4");
    // Reboot marker on rebooting bot
    expect(svg).toContain("REBOOT");
    // Turn order badges (#1 gold, #2)
    expect(svg).toContain('class="turn-order-badge is-first" data-turn-order="1"');
    expect(svg).toContain('class="turn-order-badge" data-turn-order="2"');
    // Both board and robot laser beams present
    expect(svg).toContain('data-kind="board"');
    expect(svg).toContain('data-kind="robot"');
    expect(svg).toContain('data-robot-id="1"');
    // No external URLs or raster images (standard SVG xmlns namespace allowed)
    const withoutXmlns = svg.replaceAll('xmlns="http://www.w3.org/2000/svg"', "");
    expect(withoutXmlns).not.toContain("<image");
    expect(withoutXmlns).not.toContain("http://");
    expect(withoutXmlns).not.toContain("https://");
  });

  it("renders board preview SVG both with and without full tile data", () => {
    const board = makeSampleBoard();
    const schematic = renderBoardPreviewSvg({
      id: board.id,
      name: board.name,
      difficulty: board.difficulty,
      width: board.width,
      height: board.height,
      checkpoint_count: board.checkpoint_count,
      description: board.description,
    });
    expect(schematic).toContain("<svg");
    expect(schematic).toContain('aria-label="Test Foundry preview"');

    const fullPreview = renderBoardPreviewSvg(board, board);
    expect(fullPreview).toContain('aria-label="Test Foundry factory arena (4 by 3)"');
  });

  it("renders distinct badge SVGs and legend icons for every tile kind", () => {
    const badge0 = renderPlayerBadgeSvg(0, 28);
    const badge1 = renderPlayerBadgeSvg(1, 28);
    expect(badge0).not.toEqual(badge1);
    expect(badge0).toContain("polygon");

    for (const kind of ALL_TILE_KINDS) {
      const icon = renderTileLegendSvg(kind, 32);
      expect(icon).toContain("<svg");
      expect(icon).toContain("</svg>");
    }
  });

  it("renders slimmer push panels with upright register pills clear of 6px walls in all 4 directions", () => {
    for (const regs of [
      [2, 4],
      [1, 3, 5],
      [1, 2, 3, 4, 5],
    ]) {
      // Horizontal: N (y=48) and S (y=6)
      for (const dir of ["N", "S"] as const) {
        const svg = renderTileLegendSvg("push_panel", 64, "", dir, 0, regs);
        // Closed housing + bumper occupies y=48..63 (15px deep)
        expect(svg).toContain('x="5" y="53" width="54" height="10"');
        expect(svg).toContain('x="9" y="48" width="46" height="5"');
        const expectedY = dir === "N" ? 48 : 6;
        expect(svg).toContain(`class="push-panel-pill" data-orient="horizontal"`);
        expect(svg).toContain(`y="${expectedY}"`);
        expect(svg).toContain(`height="10"`);
        expect(svg).toContain(`>${regs.join(" ")}</text>`);
        // Zero rotation transforms on text elements
        expect(svg).not.toMatch(/<text[^>]*transform=/);
        // Pill bounds stay inside [6..58]
        const m = svg.match(/class="push-panel-pill"[^>]*x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/);
        expect(m).not.toBeNull();
        const [px, py, pw, ph] = m!.slice(1).map(Number);
        expect(px).toBeGreaterThanOrEqual(6);
        expect(px + pw).toBeLessThanOrEqual(58);
        expect(py).toBeGreaterThanOrEqual(6);
        expect(py + ph).toBeLessThanOrEqual(58);
      }

      // Vertical: E (x=6, text x=11) and W (x=48, text x=53)
      for (const dir of ["E", "W"] as const) {
        const svg = renderTileLegendSvg("push_panel", 64, "", dir, 0, regs);
        const expectedX = dir === "E" ? 6 : 48;
        const expectedTextX = dir === "E" ? 11 : 53;
        expect(svg).toContain(`class="push-panel-pill" data-orient="vertical"`);
        expect(svg).toContain(`x="${expectedX}"`);
        expect(svg).toContain(`width="10"`);
        expect(svg).not.toMatch(/<text[^>]*transform=/);
        const texts = svg.match(/<text x="(\d+)"[^>]*>(\d)<\/text>/g) ?? [];
        expect(texts.length).toBe(regs.length);
        for (let i = 0; i < regs.length; i++) {
          expect(texts[i]).toContain(`x="${expectedTextX}"`);
          expect(texts[i]).toContain(`>${regs[i]}</text>`);
        }
        const m = svg.match(/class="push-panel-pill"[^>]*x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/);
        expect(m).not.toBeNull();
        const [px, py, pw, ph] = m!.slice(1).map(Number);
        expect(px).toBeGreaterThanOrEqual(6);
        expect(px + pw).toBeLessThanOrEqual(58);
        expect(py).toBeGreaterThanOrEqual(6);
        expect(py + ph).toBeLessThanOrEqual(58);
      }
    }
  });

  it("renders merging T-junctions when conveyors feed non-curve inputs and respects walls", () => {
    // Matches the screenshot: straight E belt (0,0) + straight N belt (1,1) feeding into curved dir=E turn=cw (1,0)
    const mergeBoard: BoardView = {
      id: "merge_test",
      name: "Merge Test",
      difficulty: "Custom",
      width: 3,
      height: 2,
      checkpoint_count: 0,
      description: "",
      lasers: [],
      tiles: [
        { x: 0, y: 0, kind: "express_conveyor", dir: "E", turn: "", walls: 0, registers: [], param: 0 },
        { x: 1, y: 0, kind: "express_conveyor", dir: "E", turn: "cw", walls: 0, registers: [], param: 0 },
        { x: 2, y: 0, kind: "express_conveyor", dir: "E", turn: "", walls: 0, registers: [], param: 0 },
        { x: 0, y: 1, kind: "floor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
        { x: 1, y: 1, kind: "express_conveyor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
        { x: 2, y: 1, kind: "floor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
      ],
    };
    const svg = renderBoardSvg({ board: mergeBoard, players: [], showCoords: false });
    expect(svg).toContain('data-belt-shape="merge-nse"');
    expect(svg).toContain("M 13 0 H 51 A 13 13 0 0 0 64 13 V 51 A 13 13 0 0 0 51 64 H 13 Z");

    // Wall between (0,0) and (1,0) blocks the straight-in merge -> stays pure curve-cw
    const walledBoard: BoardView = {
      ...mergeBoard,
      tiles: mergeBoard.tiles.map((t) =>
        t.x === 1 && t.y === 0 ? { ...t, walls: WALL_WEST } : t,
      ),
    };
    const walledSvg = renderBoardSvg({ board: walledBoard, players: [], showCoords: false });
    expect(walledSvg).toContain('data-belt-shape="curve-cw"');
    expect(walledSvg).not.toContain('data-belt-shape="merge-nse"');

    // Straight belt receiving side merge from East (in local coords) renders merge-nse
    const sideMergeBoard: BoardView = {
      ...mergeBoard,
      tiles: [
        { x: 0, y: 0, kind: "floor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
        { x: 1, y: 0, kind: "conveyor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
        { x: 2, y: 0, kind: "conveyor", dir: "W", turn: "", walls: 0, registers: [], param: 0 },
        { x: 0, y: 1, kind: "floor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
        { x: 1, y: 1, kind: "floor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
        { x: 2, y: 1, kind: "floor", dir: "N", turn: "", walls: 0, registers: [], param: 0 },
      ],
    };
    const sideSvg = renderBoardSvg({ board: sideMergeBoard, players: [], showCoords: false });
    expect(sideSvg).toContain('data-belt-shape="merge-nse"');
  });
});
