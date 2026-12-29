import { describe, expect, it } from "vitest";
import {
  MAP_STRING_PREFIX,
  applyEditorTool,
  createStarterCustomMap,
  decodeCustomMapString,
  encodeCustomMapString,
  payloadToBoardView,
  renderMapsWorkshopHtml,
  resizeCustomMap,
  validateCustomMap,
} from "./map-editor";
import { WALL_EAST, WALL_NORTH, type CustomMapSummaryView } from "./types";

describe("map-editor", () => {
  it("creates valid starter custom maps across all supported dimensions", () => {
    for (const [w, h] of [
      [8, 8],
      [10, 10],
      [14, 12],
    ]) {
      const map = createStarterCustomMap(w, h);
      expect(map.width).toBe(w);
      expect(map.height).toBe(h);
      expect(validateCustomMap(map)).toEqual([]);
    }
  });

  it("round-trips GOATMAP1 URL-safe base64 strings with UTF-8 text", () => {
    const map = createStarterCustomMap(10, 10);
    map.name = "Iron Gauntlet ⚡";
    map.author = "Piløt";
    map.description = "Sharp turns → bold moves!";

    const encoded = encodeCustomMapString(map);
    expect(encoded.startsWith(MAP_STRING_PREFIX)).toBe(true);
    expect(encoded.slice(MAP_STRING_PREFIX.length)).not.toMatch(/[+/=]/);

    const decoded = decodeCustomMapString(encoded);
    expect(decoded.name).toBe(map.name);
    expect(decoded.author).toBe(map.author);
    expect(decoded.description).toBe(map.description);
    expect(decoded.width).toBe(10);
    expect(decoded.height).toBe(10);
    expect(decoded.tiles.length).toBe(map.tiles.length);
    expect(decoded.lasers.length).toBe(map.lasers.length);
    expect(validateCustomMap(decoded)).toEqual([]);

    // Also accepts standard base64 with padding
    const standardB64 =
      MAP_STRING_PREFIX +
      encoded
        .slice(MAP_STRING_PREFIX.length)
        .replace(/-/g, "+")
        .replace(/_/g, "/");
    expect(decodeCustomMapString(standardB64).name).toBe(map.name);
  });

  it("rejects invalid payloads and forbidden terms in validateCustomMap", () => {
    const base = createStarterCustomMap(10, 10);
    expect(validateCustomMap({ ...base, width: 7 })).toContain(
      "Width must be between 8 and 14 tiles.",
    );
    expect(validateCustomMap({ ...base, name: "x" })).toContain(
      "Map name must be between 2 and 40 characters.",
    );
    expect(
      validateCustomMap({ ...base, name: "Total " + "sp" + "am arena" }),
    ).toContain("Map metadata contains a disallowed word.");

    const noAntenna = {
      ...base,
      tiles: base.tiles.filter((t) => t.kind !== "antenna"),
    };
    expect(validateCustomMap(noAntenna)).toEqual([]);

    const twoAntennas = {
      ...base,
      tiles: [
        ...base.tiles.filter((t) => !(t.x === 3 && t.y === 3)),
        { x: 3, y: 3, kind: "antenna" as const, dir: "N" as const },
      ],
    };
    expect(validateCustomMap(twoAntennas).some((e) => e.includes("at most 1 Priority Antenna"))).toBe(
      true,
    );

    const badCp = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.kind === "checkpoint" && t.param === 2 ? { ...t, param: 4 } : t,
      ),
    };
    expect(validateCustomMap(badCp).some((e) => e.includes("sequentially"))).toBe(true);
  });

  it("applies tiles, walls, lasers, and erase immutably via applyEditorTool", () => {
    const start = createStarterCustomMap(10, 10);
    const snapshotJson = JSON.stringify(start);

    // Paint wall_n + wall_e on empty cell (2, 2)
    let next = applyEditorTool(start, 2, 2, "wall_n");
    next = applyEditorTool(next, 2, 2, "wall_e");
    const walledTile = next.tiles.find((t) => t.x === 2 && t.y === 2);
    expect(walledTile?.walls).toBe(WALL_NORTH | WALL_EAST);

    // Painting energy preserves existing walls
    next = applyEditorTool(next, 2, 2, "energy");
    const energyTile = next.tiles.find((t) => t.x === 2 && t.y === 2);
    expect(energyTile?.kind).toBe("energy");
    expect(energyTile?.walls).toBe(WALL_NORTH | WALL_EAST);

    // Toggle wall_n off leaves only wall_e
    next = applyEditorTool(next, 2, 2, "wall_n");
    expect(next.tiles.find((t) => t.x === 2 && t.y === 2)?.walls).toBe(WALL_EAST);

    // Add laser, change dir, then toggle off
    next = applyEditorTool(next, 7, 7, "laser", "W");
    expect(next.lasers.find((l) => l.x === 7 && l.y === 7)?.dir).toBe("W");
    next = applyEditorTool(next, 7, 7, "laser", "S");
    expect(next.lasers.find((l) => l.x === 7 && l.y === 7)?.dir).toBe("S");
    next = applyEditorTool(next, 7, 7, "laser", "S");
    expect(next.lasers.find((l) => l.x === 7 && l.y === 7)).toBeUndefined();

    // Paint push_panel with custom registers
    next = applyEditorTool(next, 2, 3, "push_panel", "E", 1, [2, 4]);
    const pushTile = next.tiles.find((t) => t.x === 2 && t.y === 3);
    expect(pushTile?.kind).toBe("push_panel");
    expect(pushTile?.dir).toBe("E");
    expect(pushTile?.registers).toEqual([2, 4]);

    // Erase removes tile and laser at cell
    next = applyEditorTool(next, 2, 2, "laser", "N");
    next = applyEditorTool(next, 2, 2, "erase");
    expect(next.tiles.find((t) => t.x === 2 && t.y === 2)).toBeUndefined();
    expect(next.lasers.find((l) => l.x === 2 && l.y === 2)).toBeUndefined();

    // Original map was never mutated
    expect(JSON.stringify(start)).toBe(snapshotJson);

    // Resize trims out-of-bounds cleanly
    const shrunk = resizeCustomMap(start, 8, 8);
    expect(shrunk.tiles.every((t) => t.x < 8 && t.y < 8)).toBe(true);
    expect(shrunk.lasers.every((l) => l.x < 8 && l.y < 8)).toBe(true);
  });

  it("renders both Community Maps browse tab and Map Editor tab cleanly", () => {
    const starter = createStarterCustomMap(10, 10);
    const summary: CustomMapSummaryView = {
      id: "abc123",
      name: starter.name,
      author: starter.author,
      description: starter.description,
      difficulty: "Custom",
      width: starter.width,
      height: starter.height,
      checkpoint_count: 3,
      votes: 7,
      has_voted: false,
      plays: 19,
      export_string: encodeCustomMapString(starter),
      expires_in_hours: 110,
      board: payloadToBoardView(starter, "abc123"),
    };

    const browseHtml = renderMapsWorkshopHtml({
      activeTab: "browse",
      maps: [summary],
      searchQuery: "work",
      sort: "plays",
      editorMap: starter,
      editorTool: "conveyor",
      editorDir: "E",
      editorParam: 1,
      editorPushRegs: [1, 3, 5],
    });
    expect(browseHtml).toContain('data-action="maps-tab" data-tab="browse"');
    expect(browseHtml).toContain('data-action="maps-tab" data-tab="editor"');
    expect(browseHtml).toContain('id="maps-search-input"');
    expect(browseHtml).toContain('id="maps-sort-select"');
    expect(browseHtml).toContain('id="maps-import-input"');
    expect(browseHtml).toContain('data-action="maps-import-string"');
    expect(browseHtml).toContain('data-action="maps-vote" data-map-id="abc123"');
    expect(browseHtml).toContain('data-action="maps-copy-string" data-map-id="abc123"');
    expect(browseHtml).toContain('data-action="maps-remix" data-map-id="abc123"');
    expect(browseHtml).toContain('data-action="maps-play" data-map-id="abc123"');
    expect(browseHtml).toContain("4d 14h left");
    expect(browseHtml).toContain("<svg ");

    const editorHtml = renderMapsWorkshopHtml({
      activeTab: "editor",
      maps: [],
      editorMap: starter,
      editorTool: "checkpoint",
      editorDir: "S",
      editorParam: 2,
      editorPushRegs: [1, 3, 5],
    });
    expect(editorHtml).toContain('id="ed-name"');
    expect(editorHtml).toContain('id="ed-author"');
    expect(editorHtml).toContain('id="ed-desc"');
    expect(editorHtml).toContain('id="ed-width"');
    expect(editorHtml).toContain('id="ed-height"');
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="checkpoint"');
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="wall_n"');
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="laser"');
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="erase"');
    expect(editorHtml).toContain('data-action="ed-dir" data-dir="S"');
    expect(editorHtml).toContain('data-action="ed-cell" data-grid-x="0" data-grid-y="0"');
    expect(editorHtml).toContain('data-action="ed-export"');
    expect(editorHtml).toContain('data-action="ed-import"');
    expect(editorHtml).toContain('data-action="ed-publish"');
    expect(editorHtml).toContain("Ready to publish!");
  });
});
