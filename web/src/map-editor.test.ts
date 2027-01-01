import { describe, expect, it } from "vitest";
import {
  LOCAL_MAPS_STORAGE_KEY,
  MAP_STRING_PREFIX,
  adjustExistingTileAt,
  applyEditorTool,
  boardViewToCustomMapPayload,
  createStarterCustomMap,
  decodeCustomMapString,
  deleteSavedLocalMap,
  dirToArrow,
  encodeCustomMapString,
  invertPushRegisters,
  isSavedLocalMapPlayable,
  loadSavedLocalMaps,
  payloadToBoardView,
  persistSavedLocalMaps,
  renderEditorGhostMarkup,
  renderMapsWorkshopHtml,
  resizeCustomMap,
  stepEditorWheel,
  upsertSavedLocalMap,
  validateCustomMap,
  type StorageLike,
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

    const badCp = {
      ...base,
      tiles: base.tiles.map((t) =>
        t.kind === "checkpoint" && t.param === 2 ? { ...t, param: 4 } : t,
      ),
    };
    expect(validateCustomMap(badCp).some((e) => e.includes("sequentially"))).toBe(true);

    // Legacy GOATMAP1 strings containing kind: "antenna" decode cleanly as floor and validate
    const legacyRaw = {
      ...base,
      tiles: [...base.tiles, { x: 0, y: 5, kind: "antenna", dir: "E" }],
    };
    const legacyB64 =
      MAP_STRING_PREFIX +
      btoa(JSON.stringify(legacyRaw))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
    const decodedLegacy = decodeCustomMapString(legacyB64);
    expect(decodedLegacy.tiles.find((t) => t.x === 0 && t.y === 5)?.kind).toBe("floor");
    expect(validateCustomMap(decodedLegacy)).toEqual([]);
  });

  it("applies tiles, walls, lasers, and erase immutably with replace semantics", () => {
    const start = createStarterCustomMap(10, 10);
    const snapshotJson = JSON.stringify(start);

    // Paint single wall tool with dir N + E on empty cell (2, 2)
    let next = applyEditorTool(start, 2, 2, "wall", "N");
    next = applyEditorTool(next, 2, 2, "wall", "E");
    const walledTile = next.tiles.find((t) => t.x === 2 && t.y === 2);
    expect(walledTile?.walls).toBe(WALL_NORTH | WALL_EAST);

    // Toggle wall N off leaves only wall E
    next = applyEditorTool(next, 2, 2, "wall", "N");
    expect(next.tiles.find((t) => t.x === 2 && t.y === 2)?.walls).toBe(WALL_EAST);

    // Painting energy over a walled cell REPLACES it (walls cleared!)
    next = applyEditorTool(next, 2, 2, "energy");
    const energyTile = next.tiles.find((t) => t.x === 2 && t.y === 2);
    expect(energyTile?.kind).toBe("energy");
    expect(energyTile?.walls).toBeUndefined();

    // Paint laser over energy removes the energy tile
    next = applyEditorTool(next, 2, 2, "laser", "W");
    expect(next.tiles.find((t) => t.x === 2 && t.y === 2)).toBeUndefined();
    expect(next.lasers.find((l) => l.x === 2 && l.y === 2)?.dir).toBe("W");

    // Painting laser with different dir rotates it; same dir toggles it off
    next = applyEditorTool(next, 2, 2, "laser", "S");
    expect(next.lasers.find((l) => l.x === 2 && l.y === 2)?.dir).toBe("S");
    next = applyEditorTool(next, 2, 2, "laser", "S");
    expect(next.lasers.find((l) => l.x === 2 && l.y === 2)).toBeUndefined();

    // Painting pit / floor / conveyor over a laser removes the laser
    next = applyEditorTool(next, 7, 7, "laser", "E");
    next = applyEditorTool(next, 7, 7, "pit");
    expect(next.lasers.find((l) => l.x === 7 && l.y === 7)).toBeUndefined();
    expect(next.tiles.find((t) => t.x === 7 && t.y === 7)?.kind).toBe("pit");

    next = applyEditorTool(next, 7, 7, "laser", "N");
    next = applyEditorTool(next, 7, 7, "floor");
    expect(next.lasers.find((l) => l.x === 7 && l.y === 7)).toBeUndefined();
    expect(next.tiles.find((t) => t.x === 7 && t.y === 7)).toBeUndefined();

    next = applyEditorTool(next, 7, 7, "laser", "W");
    next = applyEditorTool(next, 7, 7, "conveyor", "S");
    expect(next.lasers.find((l) => l.x === 7 && l.y === 7)).toBeUndefined();
    expect(next.tiles.find((t) => t.x === 7 && t.y === 7)?.kind).toBe("conveyor");

    // Moving unique items removes prior instance cleanly
    next = applyEditorTool(next, 6, 7, "reboot", "W");
    expect(next.tiles.filter((t) => t.kind === "reboot")).toHaveLength(1);
    expect(next.tiles.find((t) => t.kind === "reboot")).toMatchObject({ x: 6, y: 7, dir: "W" });

    next = applyEditorTool(next, 5, 5, "checkpoint", "N", 2);
    expect(next.tiles.filter((t) => t.kind === "checkpoint" && t.param === 2)).toHaveLength(1);
    expect(next.tiles.find((t) => t.kind === "checkpoint" && t.param === 2)).toMatchObject({ x: 5, y: 5 });

    next = applyEditorTool(next, 5, 6, "spawn", "N", 1);
    expect(next.tiles.filter((t) => t.kind === "spawn" && t.param === 1)).toHaveLength(1);
    expect(next.tiles.find((t) => t.kind === "spawn" && t.param === 1)).toMatchObject({ x: 5, y: 6 });

    // Paint push_panel with custom registers; clicking identical placed pusher inverts them!
    next = applyEditorTool(next, 2, 3, "push_panel", "E", 1, [2, 4]);
    expect(next.tiles.find((t) => t.x === 2 && t.y === 3)?.registers).toEqual([2, 4]);
    next = applyEditorTool(next, 2, 3, "push_panel", "E", 1, [2, 4]);
    expect(next.tiles.find((t) => t.x === 2 && t.y === 3)?.registers).toEqual([1, 3, 5]);

    // Erase removes tile and laser at cell
    next = applyEditorTool(next, 2, 3, "erase");
    expect(next.tiles.find((t) => t.x === 2 && t.y === 3)).toBeUndefined();

    // Original map was never mutated
    expect(JSON.stringify(start)).toBe(snapshotJson);

    // Resize trims out-of-bounds cleanly
    const shrunk = resizeCustomMap(start, 8, 8);
    expect(shrunk.tiles.every((t) => t.x < 8 && t.y < 8)).toBe(true);
    expect(shrunk.lasers.every((l) => l.x < 8 && l.y < 8)).toBe(true);
  });

  it("supports curved belts, arrow labels, wheel rotation/stepping, and push register inversion", () => {
    let map = createStarterCustomMap(10, 10);
    map = applyEditorTool(map, 3, 3, "conveyor_cw", "E");
    expect(map.tiles.find((t) => t.x === 3 && t.y === 3)).toMatchObject({ kind: "conveyor", dir: "E", turn: "cw" });
    map = applyEditorTool(map, 3, 3, "conveyor_ccw", "S");
    expect(map.tiles.find((t) => t.x === 3 && t.y === 3)).toMatchObject({ kind: "conveyor", dir: "S", turn: "ccw" });
    map = applyEditorTool(map, 3, 4, "express_conveyor_cw", "W");
    expect(map.tiles.find((t) => t.x === 3 && t.y === 4)).toMatchObject({ kind: "express_conveyor", dir: "W", turn: "cw" });
    map = applyEditorTool(map, 3, 5, "express_conveyor_ccw", "N");
    expect(map.tiles.find((t) => t.x === 3 && t.y === 5)).toMatchObject({ kind: "express_conveyor", dir: "N", turn: "ccw" });

    // Round-trip GOATMAP1 string preserves curved belts
    const decoded = decodeCustomMapString(encodeCustomMapString(map));
    expect(decoded.tiles.find((t) => t.x === 3 && t.y === 3)?.turn).toBe("ccw");
    expect(decoded.tiles.find((t) => t.x === 3 && t.y === 4)?.turn).toBe("cw");

    // Painting straight belt clears turn
    map = applyEditorTool(map, 3, 3, "conveyor", "N");
    expect(map.tiles.find((t) => t.x === 3 && t.y === 3)?.turn).toBeUndefined();

    // Direction arrows
    expect(dirToArrow("N")).toBe("↑");
    expect(dirToArrow("E")).toBe("→");
    expect(dirToArrow("S")).toBe("↓");
    expect(dirToArrow("W")).toBe("←");

    // Wheel stepping
    expect(stepEditorWheel("conveyor_cw", "N", 1, 100)).toEqual({ tool: "conveyor_cw", dir: "E", param: 1, changed: true });
    expect(stepEditorWheel("conveyor_cw", "N", 1, -100)).toEqual({ tool: "conveyor_cw", dir: "W", param: 1, changed: true });
    expect(stepEditorWheel("wall", "N", 1, 100)).toEqual({ tool: "wall", dir: "E", param: 1, changed: true });
    expect(stepEditorWheel("wall", "N", 1, -100)).toEqual({ tool: "wall", dir: "W", param: 1, changed: true });
    expect(stepEditorWheel("checkpoint", "E", 5, -100)).toEqual({ tool: "checkpoint", dir: "E", param: 1, changed: true });
    expect(stepEditorWheel("checkpoint", "E", 1, 100)).toEqual({ tool: "checkpoint", dir: "E", param: 5, changed: true });
    expect(stepEditorWheel("spawn", "E", 6, -100)).toEqual({ tool: "spawn", dir: "E", param: 1, changed: true });
    expect(stepEditorWheel("spawn", "E", 1, 100)).toEqual({ tool: "spawn", dir: "E", param: 6, changed: true });
    expect(stepEditorWheel("pit", "E", 1, 100).changed).toBe(false);

    // Push register inversion
    expect(invertPushRegisters([1, 3, 5])).toEqual([2, 4]);
    expect(invertPushRegisters([2, 4])).toEqual([1, 3, 5]);
    expect(invertPushRegisters([1, 5])).toEqual([2, 3, 4]);
    expect(invertPushRegisters([2, 3, 4])).toEqual([1, 5]);
    expect(invertPushRegisters([1, 2, 3, 4, 5])).toEqual([1, 2, 3, 4, 5]);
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
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="wall"');
    expect(editorHtml).not.toContain('data-tool="wall_n"');
    expect((editorHtml.match(/class="ed-tool-btn/g) ?? []).length).toBe(18);
    expect(editorHtml).toContain('id="editor-ghost-layer"');
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="laser"');
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="erase"');
    expect(editorHtml).not.toContain('data-tool="antenna"');
    expect(editorHtml).toContain('data-action="ed-tool" data-tool="conveyor_cw"');
    expect(editorHtml).toContain('data-action="ed-push-invert"');
    expect(editorHtml).toContain('data-action="ed-dir" data-dir="S" aria-label="South" title="South (↓)">↓</button>');
    expect(editorHtml).toContain('class="ed-brush-preview"');
    expect(editorHtml).toContain('data-action="ed-dir" data-dir="S"');
    expect(editorHtml).toContain('data-action="ed-cell" data-grid-x="0" data-grid-y="0"');
    expect(editorHtml).toContain('data-action="ed-export"');
    expect(editorHtml).toContain('data-action="ed-import"');
    expect(editorHtml).toContain('data-action="ed-publish"');
    expect(editorHtml).toContain("Ready to publish!");
    expect(editorHtml).toContain('data-action="ed-save-local"');
    expect(editorHtml).toContain("Save Locally");
    expect(editorHtml).not.toContain('data-action="ed-save-local-copy"');

    const editingLocalHtml = renderMapsWorkshopHtml({
      activeTab: "editor",
      maps: [],
      savedMaps: [],
      editorMap: starter,
      editorLocalId: "local_abc",
      editorTool: "conveyor",
      editorDir: "E",
      editorParam: 1,
      editorPushRegs: [1, 3, 5],
    });
    expect(editingLocalHtml).toContain("Update Local Save");
    expect(editingLocalHtml).toContain('data-action="ed-save-local-copy"');
  });

  it("persists, updates, deletes, and validates browser localStorage Saved Maps", () => {
    const store = new Map<string, string>();
    const fakeStorage: StorageLike = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v);
      },
    };
    const brokenStorage: StorageLike = {
      getItem: () => "{not-json",
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };

    const starter = createStarterCustomMap(10, 10);
    starter.name = "Local Arena";
    const first = upsertSavedLocalMap([], starter, null, 1000);
    expect(first.saved.id.startsWith("local_")).toBe(true);
    expect(isSavedLocalMapPlayable(first.saved)).toBe(true);

    // Incomplete WIP draft saves cleanly and is flagged as not playable
    const draft = { ...starter, name: "", tiles: [] };
    const withDraft = upsertSavedLocalMap(first.maps, draft, null, 2000);
    expect(withDraft.saved.name).toBe("Untitled Map");
    expect(isSavedLocalMapPlayable(withDraft.saved)).toBe(false);
    expect(withDraft.maps.map((m) => m.id)).toEqual([withDraft.saved.id, first.saved.id]);

    // Update-in-place preserves id and moves updated map to top
    const updated = upsertSavedLocalMap(withDraft.maps, { ...starter, name: "Local Arena v2" }, first.saved.id, 3000);
    expect(updated.saved.id).toBe(first.saved.id);
    expect(updated.saved.name).toBe("Local Arena v2");
    expect(updated.maps.map((m) => m.id)).toEqual([first.saved.id, withDraft.saved.id]);

    // Round-trip via localStorage (newest first)
    expect(persistSavedLocalMaps(updated.maps, fakeStorage)).toBe(true);
    expect(store.has(LOCAL_MAPS_STORAGE_KEY)).toBe(true);
    const loaded = loadSavedLocalMaps(fakeStorage);
    expect(loaded.map((m) => m.id)).toEqual([first.saved.id, withDraft.saved.id]);

    // Corrupt entries dropped & broken storage fails gracefully without throwing
    store.set(LOCAL_MAPS_STORAGE_KEY, JSON.stringify([{ id: "bad", export_string: "!!!" }, updated.maps[0]]));
    expect(loadSavedLocalMaps(fakeStorage).map((m) => m.id)).toEqual([first.saved.id]);
    expect(loadSavedLocalMaps(brokenStorage)).toEqual([]);
    expect(persistSavedLocalMaps(updated.maps, brokenStorage)).toBe(false);

    // Delete removes target entry
    const afterDelete = deleteSavedLocalMap(updated.maps, first.saved.id);
    expect(afterDelete.map((m) => m.id)).toEqual([withDraft.saved.id]);

    // UI tabs & badges
    const summary: CustomMapSummaryView = {
      id: "cm_1",
      name: "Server Map",
      author: "Host",
      description: "",
      difficulty: "Custom",
      width: 10,
      height: 10,
      checkpoint_count: 3,
      votes: 2,
      has_voted: false,
      plays: 4,
      export_string: encodeCustomMapString(starter),
      expires_in_hours: 96,
      board: payloadToBoardView(starter, "cm_1"),
    };
    const browseHtml = renderMapsWorkshopHtml({
      activeTab: "browse",
      maps: [summary],
      savedMaps: updated.maps,
      editorMap: starter,
      editorTool: "conveyor",
      editorDir: "E",
      editorParam: 1,
      editorPushRegs: [1, 3, 5],
    });
    expect(browseHtml).toContain("Saved Locally (2)");
    expect(browseHtml).toContain('data-action="maps-save-local" data-map-id="cm_1"');

    const savedHtml = renderMapsWorkshopHtml({
      activeTab: "saved",
      maps: [],
      savedMaps: updated.maps,
      editorMap: starter,
      editorTool: "conveyor",
      editorDir: "E",
      editorParam: 1,
      editorPushRegs: [1, 3, 5],
    });
    expect(savedHtml).toContain('id="local-import-input"');
    expect(savedHtml).toContain('data-action="local-import-string"');
    expect(savedHtml).toContain('data-action="local-new"');
    expect(savedHtml).toContain("map-local-badge");
    expect(savedHtml).toContain("map-draft-badge");
    expect(savedHtml).toContain(`data-action="local-edit" data-local-id="${first.saved.id}"`);
    expect(savedHtml).toContain(`data-action="local-copy-string" data-local-id="${first.saved.id}"`);
    expect(savedHtml).toContain(`data-action="local-play" data-local-id="${first.saved.id}"`);
    expect(savedHtml).toContain(`data-action="local-delete" data-local-id="${first.saved.id}"`);
    expect(savedHtml).toMatch(new RegExp(`data-action="local-play" data-local-id="${withDraft.saved.id}" disabled`));
  });

  it("renders placement ghost markup and rotates/renumbers matching tiles in-place with safe swap", () => {
    const ghost = renderEditorGhostMarkup(3, 4, "conveyor_cw", "E", 1, [1, 3, 5]);
    expect(ghost).toContain('data-ghost-x="3"');
    expect(ghost).toContain('data-ghost-y="4"');
    expect(ghost).toContain('pointer-events="none"');
    expect(ghost).toContain('stroke="#38bdf8"');
    expect(ghost).toContain("<path ");

    const eraseGhost = renderEditorGhostMarkup(1, 2, "erase", "N", 1, [1, 3, 5]);
    expect(eraseGhost).toContain('stroke="#f43f5e"');

    const wallGhost = renderEditorGhostMarkup(2, 2, "wall", "S", 1, [1, 3, 5]);
    expect(wallGhost).toContain('y="48"');

    // In-place rotation for matching directional tiles & lasers (immutable)
    let base = createStarterCustomMap(10, 10);
    base = applyEditorTool(base, 4, 4, "conveyor_cw", "E");
    base = applyEditorTool(base, 4, 5, "express_conveyor_ccw", "N");
    base = applyEditorTool(base, 4, 6, "push_panel", "W", 1, [2, 4]);
    base = applyEditorTool(base, 8, 8, "laser", "S");
    const snap = JSON.stringify(base);

    const rotConv = adjustExistingTileAt(base, 4, 4, "conveyor", 100);
    expect(rotConv.adjusted).toBe(true);
    expect(rotConv.dir).toBe("S");
    expect(rotConv.payload.tiles.find((t) => t.x === 4 && t.y === 4)).toMatchObject({ dir: "S", turn: "cw" });
    expect(JSON.stringify(base)).toBe(snap);

    const rotExpr = adjustExistingTileAt(base, 4, 5, "express_conveyor", -100);
    expect(rotExpr.adjusted).toBe(true);
    expect(rotExpr.dir).toBe("W");
    expect(rotExpr.payload.tiles.find((t) => t.x === 4 && t.y === 5)).toMatchObject({ dir: "W", turn: "ccw" });

    const rotPush = adjustExistingTileAt(base, 4, 6, "push_panel", 100);
    expect(rotPush.adjusted).toBe(true);
    expect(rotPush.dir).toBe("N");
    expect(rotPush.payload.tiles.find((t) => t.x === 4 && t.y === 6)?.registers).toEqual([2, 4]);

    const rotLaser = adjustExistingTileAt(base, 8, 8, "laser", -100);
    expect(rotLaser.adjusted).toBe(true);
    expect(rotLaser.dir).toBe("E");
    expect(rotLaser.payload.lasers.find((l) => l.x === 8 && l.y === 8)?.dir).toBe("E");

    const rebootTile = base.tiles.find((t) => t.kind === "reboot")!;
    const rotReboot = adjustExistingTileAt(base, rebootTile.x, rebootTile.y, "reboot", 100);
    expect(rotReboot.adjusted).toBe(true);
    expect(rotReboot.dir).toBe("S");

    // Non-matching tile or empty cell returns adjusted: false
    expect(adjustExistingTileAt(base, 4, 4, "pit", 100).adjusted).toBe(false);
    expect(adjustExistingTileAt(base, 4, 4, "laser", 100).adjusted).toBe(false);
    expect(adjustExistingTileAt(base, 7, 7, "conveyor", 100).adjusted).toBe(false);

    // Safe swap on numbered tiles (checkpoint 1..5 & spawn 1..6)
    const cp1 = base.tiles.find((t) => t.kind === "checkpoint" && t.param === 1)!;
    const cp2 = base.tiles.find((t) => t.kind === "checkpoint" && t.param === 2)!;
    const swappedCp = adjustExistingTileAt(base, cp1.x, cp1.y, "checkpoint", -100);
    expect(swappedCp.adjusted).toBe(true);
    expect(swappedCp.param).toBe(2);
    expect(swappedCp.payload.tiles.find((t) => t.x === cp1.x && t.y === cp1.y)?.param).toBe(2);
    expect(swappedCp.payload.tiles.find((t) => t.x === cp2.x && t.y === cp2.y)?.param).toBe(1);

    const sp1 = base.tiles.find((t) => t.kind === "spawn" && t.param === 1)!;
    const sp6 = base.tiles.find((t) => t.kind === "spawn" && t.param === 6)!;
    const swappedSp = adjustExistingTileAt(base, sp1.x, sp1.y, "spawn", 100);
    expect(swappedSp.adjusted).toBe(true);
    expect(swappedSp.param).toBe(6);
    expect(swappedSp.payload.tiles.find((t) => t.x === sp1.x && t.y === sp1.y)?.param).toBe(6);
    expect(swappedSp.payload.tiles.find((t) => t.x === sp6.x && t.y === sp6.y)?.param).toBe(1);
  });

  it("converts stock BoardView into a valid editable CustomMapPayload and renders stock remix controls", () => {
    const starter = createStarterCustomMap(10, 10);
    const board = payloadToBoardView(starter, "assembly_line");
    board.name = "Assembly Line";
    board.difficulty = "Beginner";
    const remixed = boardViewToCustomMapPayload(board);
    expect(remixed.name).toBe("Assembly Line Remix");
    expect(remixed.width).toBe(10);
    expect(remixed.height).toBe(10);
    expect(remixed.tiles.some((t) => t.kind === "floor" && !t.walls)).toBe(false);
    expect(validateCustomMap(remixed)).toEqual([]);

    const roundTripped = decodeCustomMapString(encodeCustomMapString(remixed));
    expect(roundTripped.name).toBe("Assembly Line Remix");
    expect(roundTripped.lasers.length).toBe(board.lasers.length);

    const stockSummary = {
      id: "assembly_line",
      name: "Assembly Line",
      difficulty: "Beginner",
      width: 10,
      height: 10,
      checkpoint_count: 3,
      description: "Beginner arena",
    };
    const browseHtml = renderMapsWorkshopHtml({
      activeTab: "browse",
      maps: [],
      stockBoards: [stockSummary],
      editorMap: starter,
      editorTool: "conveyor",
      editorDir: "E",
      editorParam: 1,
      editorPushRegs: [1, 3, 5],
    });
    expect(browseHtml).toContain('data-action="stock-remix" data-board-id="assembly_line"');

    const editorHtml = renderMapsWorkshopHtml({
      activeTab: "editor",
      maps: [],
      stockBoards: [stockSummary],
      editorMap: starter,
      editorTool: "conveyor",
      editorDir: "E",
      editorParam: 1,
      editorPushRegs: [1, 3, 5],
    });
    expect(editorHtml).toContain("Remix Stock Arena");
    expect(editorHtml).toContain('data-action="stock-remix" data-board-id="assembly_line"');
  });
});
