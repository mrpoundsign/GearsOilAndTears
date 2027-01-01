import { BOARD_PAD, TILE_SIZE, renderBoardSvg, renderTileLegendSvg } from "./svg-board";
import {
  WALL_EAST,
  WALL_NORTH,
  WALL_SOUTH,
  WALL_WEST,
  escapeHtml,
  type BoardLaserView,
  type BoardSummaryView,
  type BoardView,
  type CustomMapPayload,
  type CustomMapSummaryView,
  type CustomMapTileDto,
  type Dir,
  type TileKind,
  type TileTurn,
  type TileView,
} from "./types";

export const MAP_STRING_PREFIX = "GOATMAP1:";
export const LOCAL_MAPS_STORAGE_KEY = "goat.saved_maps.v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SavedLocalMap {
  id: string;
  name: string;
  author: string;
  description: string;
  width: number;
  height: number;
  checkpoint_count: number;
  export_string: string;
  saved_at: number;
}

export type EditorTool =
  | TileKind
  | "conveyor_cw"
  | "conveyor_ccw"
  | "express_conveyor_cw"
  | "express_conveyor_ccw"
  | "wall"
  | "laser"
  | "erase";

const DIR_CYCLE: readonly Dir[] = ["N", "E", "S", "W"];
const DIRECTIONAL_TOOLS = new Set<EditorTool>([
  "conveyor",
  "conveyor_cw",
  "conveyor_ccw",
  "express_conveyor",
  "express_conveyor_cw",
  "express_conveyor_ccw",
  "push_panel",
  "wall",
  "laser",
  "reboot",
]);

export function dirToArrow(dir: Dir): string {
  switch (dir) {
    case "N":
      return "↑";
    case "E":
      return "→";
    case "S":
      return "↓";
    case "W":
      return "←";
  }
}

export function dirLabel(dir: Dir): string {
  switch (dir) {
    case "N":
      return "North";
    case "E":
      return "East";
    case "S":
      return "South";
    case "W":
      return "West";
  }
}

function normalizePushRegisters(regs: readonly number[]): number[] {
  const norm = Array.from(
    new Set(regs.map((r) => Math.trunc(r)).filter((r) => r >= 1 && r <= 5)),
  ).sort((a, b) => a - b);
  return norm.length > 0 ? norm : [1, 3, 5];
}

export function invertPushRegisters(regs: readonly number[]): number[] {
  const norm = normalizePushRegisters(regs);
  const inverted = [1, 2, 3, 4, 5].filter((r) => !norm.includes(r));
  return inverted.length === 0 ? [1, 2, 3, 4, 5] : inverted;
}

export function stepEditorWheel(
  tool: EditorTool,
  dir: Dir,
  param: number,
  deltaY: number,
): { tool: EditorTool; dir: Dir; param: number; changed: boolean } {
  if (deltaY === 0) {
    return { tool, dir, param, changed: false };
  }

  if (DIRECTIONAL_TOOLS.has(tool)) {
    const idx = DIR_CYCLE.indexOf(dir);
    const step = deltaY > 0 ? 1 : -1;
    const nextDir = DIR_CYCLE[(idx + step + DIR_CYCLE.length) % DIR_CYCLE.length];
    return { tool, dir: nextDir, param, changed: nextDir !== dir };
  }

  if (tool === "checkpoint" || tool === "spawn") {
    const max = tool === "checkpoint" ? 5 : 6;
    const cur = Math.max(1, Math.min(max, Math.trunc(param) || 1));
    // Scroll up (deltaY < 0) increments; scroll down (deltaY > 0) decrements
    const nextParam =
      deltaY < 0
        ? (cur % max) + 1
        : ((cur - 2 + max) % max) + 1;
    return { tool, dir, param: nextParam, changed: nextParam !== param };
  }

  return { tool, dir, param, changed: false };
}

export function adjustExistingTileAt(
  payload: CustomMapPayload,
  x: number,
  y: number,
  tool: EditorTool,
  deltaY: number,
): { payload: CustomMapPayload; dir?: Dir; param?: number; adjusted: boolean } {
  if (
    deltaY === 0 ||
    x < 0 ||
    y < 0 ||
    x >= payload.width ||
    y >= payload.height
  ) {
    return { payload, adjusted: false };
  }

  // Laser in-place rotation
  if (tool === "laser") {
    const lIdx = payload.lasers.findIndex((l) => l.x === x && l.y === y);
    if (lIdx < 0) return { payload, adjusted: false };
    const step = deltaY > 0 ? 1 : -1;
    const curDir = payload.lasers[lIdx].dir;
    const nextDir = DIR_CYCLE[(DIR_CYCLE.indexOf(curDir) + step + 4) % 4];
    const nextLasers = payload.lasers.map((l, i) => (i === lIdx ? { ...l, dir: nextDir } : { ...l }));
    return {
      payload: { ...payload, tiles: payload.tiles.map((t) => ({ ...t })), lasers: nextLasers },
      dir: nextDir,
      adjusted: true,
    };
  }

  const tIdx = payload.tiles.findIndex((t) => t.x === x && t.y === y);
  if (tIdx < 0) return { payload, adjusted: false };
  const tile = payload.tiles[tIdx];

  // Numbered tiles (checkpoint 1..5, spawn 1..6) — safe swap with existing holder
  if (
    (tool === "checkpoint" && tile.kind === "checkpoint") ||
    (tool === "spawn" && tile.kind === "spawn")
  ) {
    const max = tool === "checkpoint" ? 5 : 6;
    const oldParam = Math.max(1, Math.min(max, Math.trunc(tile.param ?? 1) || 1));
    const nextParam =
      deltaY < 0
        ? (oldParam % max) + 1
        : ((oldParam - 2 + max) % max) + 1;
    const nextTiles = payload.tiles.map((t, i) => {
      const copy: CustomMapTileDto = { ...t, registers: t.registers ? [...t.registers] : undefined };
      if (i === tIdx) {
        copy.param = nextParam;
      } else if (t.kind === tile.kind && Math.trunc(t.param ?? 0) === nextParam) {
        copy.param = oldParam;
      }
      return copy;
    });
    return {
      payload: { ...payload, tiles: nextTiles, lasers: payload.lasers.map((l) => ({ ...l })) },
      param: nextParam,
      adjusted: true,
    };
  }

  // Directional tiles matching active brush
  const isMatch =
    ((tool === "conveyor" || tool === "conveyor_cw" || tool === "conveyor_ccw") && tile.kind === "conveyor") ||
    ((tool === "express_conveyor" || tool === "express_conveyor_cw" || tool === "express_conveyor_ccw") && tile.kind === "express_conveyor") ||
    (tool === "push_panel" && tile.kind === "push_panel") ||
    (tool === "reboot" && tile.kind === "reboot");
  if (!isMatch) return { payload, adjusted: false };

  const curDir: Dir = tile.dir ?? "N";
  const step = deltaY > 0 ? 1 : -1;
  const nextDir = DIR_CYCLE[(DIR_CYCLE.indexOf(curDir) + step + 4) % 4];
  const nextTiles = payload.tiles.map((t, i) => {
    const copy: CustomMapTileDto = { ...t, registers: t.registers ? [...t.registers] : undefined };
    if (i === tIdx) copy.dir = nextDir;
    return copy;
  });
  return {
    payload: { ...payload, tiles: nextTiles, lasers: payload.lasers.map((l) => ({ ...l })) },
    dir: nextDir,
    adjusted: true,
  };
}

export type MapsTab = "browse" | "saved" | "editor";
export type MapsSortMode = "votes" | "plays" | "newest";

export interface MapsWorkshopOptions {
  activeTab: MapsTab;
  maps: readonly CustomMapSummaryView[];
  stockBoards?: readonly BoardSummaryView[];
  savedMaps?: readonly SavedLocalMap[];
  loading?: boolean;
  error?: string;
  notice?: string;
  searchQuery?: string;
  sort?: MapsSortMode;
  editorMap: CustomMapPayload;
  editorLocalId?: string | null;
  editorHoverCell?: { x: number; y: number } | null;
  editorTool: EditorTool;
  editorDir: Dir;
  editorParam: number;
  editorPushRegs: readonly number[];
  editorString?: string;
  editorBusy?: boolean;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

export function savedLocalMapToPayload(saved: SavedLocalMap): CustomMapPayload | null {
  try {
    return decodeCustomMapString(saved.export_string);
  } catch {
    return null;
  }
}

export function savedLocalMapToBoardView(saved: SavedLocalMap): BoardView | null {
  const payload = savedLocalMapToPayload(saved);
  if (!payload) return null;
  return payloadToBoardView(payload, saved.id);
}

export function isSavedLocalMapPlayable(saved: SavedLocalMap): boolean {
  const payload = savedLocalMapToPayload(saved);
  return payload !== null && validateCustomMap(payload).length === 0;
}

export function loadSavedLocalMaps(storage?: StorageLike | null): SavedLocalMap[] {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(LOCAL_MAPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: SavedLocalMap[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === "string" ? obj.id.trim() : "";
      const exportStr = typeof obj.export_string === "string" ? obj.export_string.trim() : "";
      if (!id || !exportStr) continue;
      let decoded: CustomMapPayload;
      try {
        decoded = decodeCustomMapString(exportStr);
      } catch {
        continue;
      }
      const cpCount = decoded.tiles.filter((t) => t.kind === "checkpoint").length;
      out.push({
        id,
        name: typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : decoded.name || "Untitled Map",
        author: typeof obj.author === "string" && obj.author.trim() ? obj.author.trim() : decoded.author || "Pilot",
        description: typeof obj.description === "string" ? obj.description : decoded.description || "",
        width: decoded.width,
        height: decoded.height,
        checkpoint_count: cpCount,
        export_string: exportStr,
        saved_at: typeof obj.saved_at === "number" && Number.isFinite(obj.saved_at) ? obj.saved_at : 0,
      });
    }
    return out.sort((a, b) => b.saved_at - a.saved_at);
  } catch {
    return [];
  }
}

export function persistSavedLocalMaps(
  maps: readonly SavedLocalMap[],
  storage?: StorageLike | null,
): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return false;
  try {
    store.setItem(LOCAL_MAPS_STORAGE_KEY, JSON.stringify(maps));
    return true;
  } catch {
    return false;
  }
}

export function upsertSavedLocalMap(
  maps: readonly SavedLocalMap[],
  payload: CustomMapPayload,
  existingId?: string | null,
  nowMs = Date.now(),
): { maps: SavedLocalMap[]; saved: SavedLocalMap } {
  const cleanName = String(payload.name ?? "").trim() || "Untitled Map";
  const cleanAuthor = String(payload.author ?? "").trim() || "Pilot";
  const cleanDesc = String(payload.description ?? "");
  const normalized: CustomMapPayload = {
    v: 1,
    name: cleanName,
    author: cleanAuthor,
    description: cleanDesc,
    width: Math.trunc(payload.width),
    height: Math.trunc(payload.height),
    tiles: payload.tiles.map((t) => ({ ...t, registers: t.registers ? [...t.registers] : undefined })),
    lasers: payload.lasers.map((l) => ({ ...l })),
  };
  const exportStr = encodeCustomMapString(normalized);
  const cpCount = normalized.tiles.filter((t) => t.kind === "checkpoint").length;
  const matched = existingId ? maps.find((m) => m.id === existingId) : undefined;
  const id = matched
    ? matched.id
    : `local_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const saved: SavedLocalMap = {
    id,
    name: cleanName,
    author: cleanAuthor,
    description: cleanDesc,
    width: normalized.width,
    height: normalized.height,
    checkpoint_count: cpCount,
    export_string: exportStr,
    saved_at: nowMs,
  };
  const rest = maps.filter((m) => m.id !== id);
  return { maps: [saved, ...rest], saved };
}

export function deleteSavedLocalMap(
  maps: readonly SavedLocalMap[],
  id: string,
): SavedLocalMap[] {
  return maps.filter((m) => m.id !== id);
}

const VALID_TILE_KINDS = new Set<TileKind>([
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
]);

const VALID_DIRS = new Set<Dir>(["N", "E", "S", "W"]);

const FORBIDDEN_TERMS: readonly string[] = [
  "sp" + "am",
  "mal" + "ware",
  "tro" + "jan",
  "wo" + "rm",
  "vi" + "rus",
];

function containsForbiddenTerm(text: string): boolean {
  const lower = text.toLowerCase();
  return FORBIDDEN_TERMS.some((term) => lower.includes(term));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64ToBytes(raw: string): Uint8Array {
  const normalized = raw.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
  if (!normalized || !/^[A-Za-z0-9+/=]+$/.test(normalized)) {
    throw new Error("Map string contains invalid base64 characters.");
  }
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("Map string could not be base64-decoded.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function normalizeTileDto(raw: unknown): CustomMapTileDto {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid tile entry in map payload.");
  }
  const obj = raw as Record<string, unknown>;
  const x = Number(obj.x);
  const y = Number(obj.y);
  const kind = obj.kind;
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new Error("Tile coordinates must be integers.");
  }
  if (kind === "antenna") {
    const legacy: CustomMapTileDto = { x, y, kind: "floor" };
    if (typeof obj.walls === "number" && Number.isFinite(obj.walls)) {
      const w = Math.trunc(obj.walls) & 15;
      if (w !== 0) legacy.walls = w;
    }
    return legacy;
  }
  if (typeof kind !== "string" || !VALID_TILE_KINDS.has(kind as TileKind)) {
    throw new Error(`Unsupported tile kind: ${String(kind)}`);
  }
  const dto: CustomMapTileDto = { x, y, kind: kind as TileKind };
  if (typeof obj.dir === "string" && VALID_DIRS.has(obj.dir as Dir)) {
    dto.dir = obj.dir as Dir;
  }
  if (obj.turn === "cw" || obj.turn === "ccw" || obj.turn === "") {
    if (obj.turn !== "") dto.turn = obj.turn as TileTurn;
  }
  if (typeof obj.walls === "number" && Number.isFinite(obj.walls)) {
    const w = Math.trunc(obj.walls) & 15;
    if (w !== 0) dto.walls = w;
  }
  if (Array.isArray(obj.registers)) {
    const regs = Array.from(
      new Set(
        obj.registers
          .map((r) => Math.trunc(Number(r)))
          .filter((r) => Number.isInteger(r) && r >= 1 && r <= 5),
      ),
    ).sort((a, b) => a - b);
    if (regs.length > 0) dto.registers = regs;
  }
  if (typeof obj.param === "number" && Number.isFinite(obj.param)) {
    const p = Math.trunc(obj.param);
    if (p > 0) dto.param = p;
  }
  return dto;
}

function normalizeLaserDto(raw: unknown): BoardLaserView {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid laser entry in map payload.");
  }
  const obj = raw as Record<string, unknown>;
  const x = Number(obj.x);
  const y = Number(obj.y);
  const dir = obj.dir;
  const strength = obj.strength === undefined ? 1 : Number(obj.strength);
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new Error("Laser coordinates must be integers.");
  }
  if (typeof dir !== "string" || !VALID_DIRS.has(dir as Dir)) {
    throw new Error(`Invalid laser direction: ${String(dir)}`);
  }
  return {
    x,
    y,
    dir: dir as Dir,
    strength: Number.isFinite(strength) ? Math.max(1, Math.min(3, Math.trunc(strength))) : 1,
  };
}

export function encodeCustomMapString(payload: CustomMapPayload): string {
  const clean: CustomMapPayload = {
    v: 1,
    name: String(payload.name ?? ""),
    author: String(payload.author ?? "Pilot"),
    description: String(payload.description ?? ""),
    width: Math.trunc(payload.width),
    height: Math.trunc(payload.height),
    tiles: payload.tiles.map((t) => normalizeTileDto(t)),
    lasers: payload.lasers.map((l) => normalizeLaserDto(l)),
  };
  const json = JSON.stringify(clean);
  const bytes = new TextEncoder().encode(json);
  return `${MAP_STRING_PREFIX}${bytesToBase64Url(bytes)}`;
}

export function decodeCustomMapString(rawStr: string): CustomMapPayload {
  const trimmed = rawStr.trim();
  if (!trimmed) {
    throw new Error("Paste a GOATMAP1: map string first.");
  }
  const body = trimmed.startsWith(MAP_STRING_PREFIX)
    ? trimmed.slice(MAP_STRING_PREFIX.length)
    : trimmed;
  if (!body) {
    throw new Error("Map string is empty after GOATMAP1: prefix.");
  }
  const bytes = base64ToBytes(body);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("Map string is not valid UTF-8 data.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Map string JSON could not be parsed.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Map payload must be a JSON object.");
  }
  const obj = parsed as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name : "";
  const author = typeof obj.author === "string" ? obj.author : "Pilot";
  const description = typeof obj.description === "string" ? obj.description : "";
  const width = Number(obj.width);
  const height = Number(obj.height);
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error("Map width and height must be integers.");
  }
  if (!Array.isArray(obj.tiles)) {
    throw new Error("Map payload is missing tiles array.");
  }
  if (!Array.isArray(obj.lasers)) {
    throw new Error("Map payload is missing lasers array.");
  }

  return {
    v: typeof obj.v === "number" && Number.isFinite(obj.v) ? Math.trunc(obj.v) : 1,
    name,
    author,
    description,
    width,
    height,
    tiles: obj.tiles.map((t) => normalizeTileDto(t)),
    lasers: obj.lasers.map((l) => normalizeLaserDto(l)),
  };
}

export function createStarterCustomMap(width = 10, height = 10): CustomMapPayload {
  const w = Math.max(8, Math.min(14, Math.trunc(width)));
  const h = Math.max(8, Math.min(12, Math.trunc(height)));
  const midY = Math.floor(h / 2);

  const tiles: CustomMapTileDto[] = [
    { x: 0, y: 1, kind: "reboot", dir: "E" },
    // 6 unique spawn bays along column 1 (fits height >= 8)
    { x: 1, y: 1, kind: "spawn", param: 1 },
    { x: 1, y: 2, kind: "spawn", param: 2 },
    { x: 1, y: 3, kind: "spawn", param: 3 },
    { x: 1, y: 4, kind: "spawn", param: 4 },
    { x: 1, y: 5, kind: "spawn", param: 5 },
    { x: 1, y: 6, kind: "spawn", param: 6 },
    // Express belt lane running east
    { x: 3, y: midY, kind: "express_conveyor", dir: "E" },
    { x: 4, y: midY, kind: "express_conveyor", dir: "E" },
    { x: 5, y: midY, kind: "gear_cw" },
    // Energy & Push panel hazards
    { x: 3, y: 1, kind: "energy" },
    { x: 4, y: h - 2, kind: "energy" },
    { x: 5, y: 2, kind: "pit" },
    { x: 5, y: h - 3, kind: "pit" },
    { x: 6, y: midY - 1, kind: "conveyor", dir: "N" },
    { x: 6, y: midY + 1, kind: "gear_ccw" },
    { x: Math.min(w - 3, 6), y: 1, kind: "push_panel", dir: "S", registers: [1, 3, 5] },
    // Tactical wall
    { x: 4, y: 2, kind: "floor", walls: WALL_EAST },
    // Sequential checkpoints 1..3
    { x: Math.min(w - 2, 4), y: Math.max(1, midY - 2), kind: "checkpoint", param: 1 },
    { x: w - 2, y: Math.min(h - 2, midY + 2), kind: "checkpoint", param: 2 },
    { x: w - 2, y: 1, kind: "checkpoint", param: 3 },
  ];

  // Deduplicate by coordinate (in case compact width causes overlap)
  const byKey = new Map<string, CustomMapTileDto>();
  for (const t of tiles) {
    if (t.x >= 0 && t.x < w && t.y >= 0 && t.y < h) {
      byKey.set(`${t.x},${t.y}`, t);
    }
  }

  const lasers: BoardLaserView[] = [
    { x: 3, y: h - 1, dir: "N", strength: 1 },
    { x: w - 1, y: midY, dir: "W", strength: 1 },
  ];

  return {
    v: 1,
    name: "Workshop Run",
    author: "Pilot",
    description: "Express midline sprint with twin gears, energy corners, and three checkpoints.",
    width: w,
    height: h,
    tiles: Array.from(byKey.values()),
    lasers,
  };
}

export function validateCustomMap(payload: CustomMapPayload): string[] {
  const errors: string[] = [];

  if (!Number.isInteger(payload.width) || payload.width < 8 || payload.width > 14) {
    errors.push("Width must be between 8 and 14 tiles.");
  }
  if (!Number.isInteger(payload.height) || payload.height < 8 || payload.height > 12) {
    errors.push("Height must be between 8 and 12 tiles.");
  }

  const name = payload.name.trim();
  if (name.length < 2 || name.length > 40) {
    errors.push("Map name must be between 2 and 40 characters.");
  }
  const desc = payload.description.trim();
  if (desc.length > 140) {
    errors.push("Description must be 140 characters or fewer.");
  }
  const author = payload.author.trim();
  if (author.length > 24) {
    errors.push("Author name must be 24 characters or fewer.");
  }

  if (
    containsForbiddenTerm(name) ||
    containsForbiddenTerm(author) ||
    containsForbiddenTerm(desc)
  ) {
    errors.push("Map metadata contains a disallowed word.");
  }

  let reboots = 0;
  const spawns: number[] = [];
  const checkpoints: number[] = [];
  const seenCoords = new Set<string>();
  let outOfBoundsTile = false;

  for (const tile of payload.tiles) {
    if (
      !Number.isInteger(tile.x) ||
      !Number.isInteger(tile.y) ||
      tile.x < 0 ||
      tile.y < 0 ||
      tile.x >= payload.width ||
      tile.y >= payload.height
    ) {
      outOfBoundsTile = true;
      continue;
    }
    const key = `${tile.x},${tile.y}`;
    if (seenCoords.has(key)) {
      errors.push(`Duplicate tile definition at (${tile.x}, ${tile.y}).`);
      continue;
    }
    seenCoords.add(key);

    switch (tile.kind) {
      case "reboot":
        reboots += 1;
        break;
      case "spawn":
        spawns.push(Math.trunc(tile.param ?? 0));
        break;
      case "checkpoint":
        checkpoints.push(Math.trunc(tile.param ?? 0));
        break;
      default:
        break;
    }
  }

  if (outOfBoundsTile) {
    errors.push("One or more tiles are outside the arena bounds.");
  }
  if (reboots !== 1) {
    errors.push(`Place exactly 1 Reboot Pad (currently ${reboots}).`);
  }

  if (spawns.length < 2 || spawns.length > 6) {
    errors.push(`Place 2 to 6 Spawn Bays (currently ${spawns.length}).`);
  } else {
    const uniqueSpawns = new Set(spawns);
    const allInRange = spawns.every((s) => s >= 1 && s <= 6);
    if (!allInRange) {
      errors.push("Spawn Bay numbers must be between 1 and 6.");
    }
    if (uniqueSpawns.size !== spawns.length) {
      errors.push("Spawn Bay numbers must be unique.");
    }
  }

  if (checkpoints.length < 2 || checkpoints.length > 5) {
    errors.push(`Place 2 to 5 Checkpoints (currently ${checkpoints.length}).`);
  } else {
    const sorted = [...checkpoints].sort((a, b) => a - b);
    const sequential = sorted.every((cp, idx) => cp === idx + 1);
    if (!sequential) {
      errors.push(`Checkpoints must be numbered sequentially 1 through ${checkpoints.length}.`);
    }
  }

  if (payload.lasers.length > 24) {
    errors.push(`Maximum 24 board lasers allowed (currently ${payload.lasers.length}).`);
  }
  for (const laser of payload.lasers) {
    if (
      !Number.isInteger(laser.x) ||
      !Number.isInteger(laser.y) ||
      laser.x < 0 ||
      laser.y < 0 ||
      laser.x >= payload.width ||
      laser.y >= payload.height
    ) {
      errors.push(`Board laser at (${laser.x}, ${laser.y}) is outside the arena bounds.`);
      break;
    }
  }

  return errors;
}

export function resizeCustomMap(
  payload: CustomMapPayload,
  width: number,
  height: number,
): CustomMapPayload {
  const w = Math.max(8, Math.min(14, Math.trunc(width)));
  const h = Math.max(8, Math.min(12, Math.trunc(height)));
  return {
    ...payload,
    width: w,
    height: h,
    tiles: payload.tiles
      .filter((t) => t.x >= 0 && t.x < w && t.y >= 0 && t.y < h)
      .map((t) => ({ ...t, registers: t.registers ? [...t.registers] : undefined })),
    lasers: payload.lasers
      .filter((l) => l.x >= 0 && l.x < w && l.y >= 0 && l.y < h)
      .map((l) => ({ ...l })),
  };
}

export function applyEditorTool(
  payload: CustomMapPayload,
  x: number,
  y: number,
  tool: EditorTool,
  dir: Dir = "E",
  param = 1,
  pushRegs: readonly number[] = [1, 3, 5],
): CustomMapPayload {
  if (x < 0 || y < 0 || x >= payload.width || y >= payload.height) {
    return {
      ...payload,
      tiles: payload.tiles.map((t) => ({ ...t })),
      lasers: payload.lasers.map((l) => ({ ...l })),
    };
  }

  const nextTiles: CustomMapTileDto[] = payload.tiles.map((t) => ({
    ...t,
    registers: t.registers ? [...t.registers] : undefined,
  }));
  const nextLasers = payload.lasers.map((l) => ({ ...l }));

  const tileIdx = nextTiles.findIndex((t) => t.x === x && t.y === y);
  const existing = tileIdx >= 0 ? nextTiles[tileIdx] : null;
  const existingWalls = (existing?.walls ?? 0) & 15;

  if (tool === "wall") {
    const bit =
      dir === "N"
        ? WALL_NORTH
        : dir === "E"
          ? WALL_EAST
          : dir === "S"
            ? WALL_SOUTH
            : WALL_WEST;
    const nextWalls = existingWalls ^ bit;
    if (existing) {
      if (existing.kind === "floor" && nextWalls === 0) {
        nextTiles.splice(tileIdx, 1);
      } else {
        nextTiles[tileIdx] = { ...existing, walls: nextWalls || undefined };
      }
    } else if (nextWalls !== 0) {
      nextTiles.push({ x, y, kind: "floor", walls: nextWalls });
    }
    return { ...payload, tiles: nextTiles, lasers: nextLasers };
  }

  if (tool === "laser") {
    // Replace any existing tile/walls so a laser never stacks on top of another item
    if (tileIdx >= 0) nextTiles.splice(tileIdx, 1);
    const lIdx = nextLasers.findIndex((l) => l.x === x && l.y === y);
    if (lIdx >= 0) {
      if (nextLasers[lIdx].dir === dir) {
        nextLasers.splice(lIdx, 1);
      } else {
        nextLasers[lIdx] = { ...nextLasers[lIdx], dir };
      }
    } else if (nextLasers.length < 24) {
      nextLasers.push({ x, y, dir, strength: 1 });
    }
    return { ...payload, tiles: nextTiles, lasers: nextLasers };
  }

  if (tool === "erase") {
    if (tileIdx >= 0) nextTiles.splice(tileIdx, 1);
    const filteredLasers = nextLasers.filter((l) => !(l.x === x && l.y === y));
    return { ...payload, tiles: nextTiles, lasers: filteredLasers };
  }

  // Painting any non-wall tile replaces whatever was on (x, y) — clear laser & walls!
  const cleanedLasers = nextLasers.filter((l) => !(l.x === x && l.y === y));

  if (tool === "floor") {
    if (tileIdx >= 0) nextTiles.splice(tileIdx, 1);
    return { ...payload, tiles: nextTiles, lasers: cleanedLasers };
  }

  const baseKind: TileKind =
    tool === "conveyor_cw" || tool === "conveyor_ccw"
      ? "conveyor"
      : tool === "express_conveyor_cw" || tool === "express_conveyor_ccw"
        ? "express_conveyor"
        : tool;

  const nextTile: CustomMapTileDto = { x, y, kind: baseKind };

  switch (tool) {
    case "conveyor":
    case "express_conveyor":
      nextTile.dir = dir;
      break;
    case "conveyor_cw":
    case "express_conveyor_cw":
      nextTile.dir = dir;
      nextTile.turn = "cw";
      break;
    case "conveyor_ccw":
    case "express_conveyor_ccw":
      nextTile.dir = dir;
      nextTile.turn = "ccw";
      break;
    case "reboot":
      nextTile.dir = dir;
      break;
    case "push_panel": {
      nextTile.dir = dir;
      const desiredRegs = normalizePushRegisters(pushRegs);
      if (existing && existing.kind === "push_panel" && existing.dir === dir) {
        const existingRegs = normalizePushRegisters(existing.registers ?? []);
        const sameRegs =
          existingRegs.length === desiredRegs.length &&
          existingRegs.every((r, idx) => r === desiredRegs[idx]);
        nextTile.registers = sameRegs ? invertPushRegisters(existingRegs) : desiredRegs;
      } else {
        nextTile.registers = desiredRegs;
      }
      break;
    }
    case "spawn":
      nextTile.param = Math.max(1, Math.min(6, Math.trunc(param) || 1));
      break;
    case "checkpoint":
      nextTile.param = Math.max(1, Math.min(5, Math.trunc(param) || 1));
      break;
    default:
      break;
  }

  // Move unique items cleanly: remove any prior instance elsewhere on the board
  const dedupedTiles = nextTiles.filter((t) => {
    if (t.x === x && t.y === y) return false;
    if (baseKind === "reboot" && t.kind === "reboot") return false;
    if (baseKind === "spawn" && t.kind === "spawn" && Math.trunc(t.param ?? 0) === nextTile.param) {
      return false;
    }
    if (
      baseKind === "checkpoint" &&
      t.kind === "checkpoint" &&
      Math.trunc(t.param ?? 0) === nextTile.param
    ) {
      return false;
    }
    return true;
  });
  dedupedTiles.push(nextTile);

  return { ...payload, tiles: dedupedTiles, lasers: cleanedLasers };
}

export function boardViewToCustomMapPayload(
  board: BoardView,
  nameSuffix = " Remix",
): CustomMapPayload {
  const maxBase = Math.max(1, 40 - nameSuffix.length);
  const rawName = (board.name || "Stock Arena").trim();
  const name = `${rawName.slice(0, maxBase).trim()}${nameSuffix}`;
  const tiles: CustomMapTileDto[] = [];
  for (const t of board.tiles) {
    const walls = Math.trunc(t.walls ?? 0) & 15;
    if (t.kind === "floor" && walls === 0) continue;
    const dto: CustomMapTileDto = { x: t.x, y: t.y, kind: t.kind };
    if (t.dir && (t.kind !== "floor" || t.dir !== "N")) dto.dir = t.dir;
    if (t.turn === "cw" || t.turn === "ccw") dto.turn = t.turn;
    if (walls !== 0) dto.walls = walls;
    if (t.registers && t.registers.length > 0) dto.registers = [...t.registers];
    if (t.param > 0) dto.param = t.param;
    tiles.push(dto);
  }
  return {
    v: 1,
    name,
    author: "Pilot",
    description: (board.description || "").slice(0, 140),
    width: board.width,
    height: board.height,
    tiles,
    lasers: board.lasers.map((l) => ({
      x: l.x,
      y: l.y,
      dir: l.dir,
      strength: Math.max(1, Math.min(3, Math.trunc(l.strength || 1))),
    })),
  };
}

export function payloadToBoardView(payload: CustomMapPayload, id = "editor-preview"): BoardView {
  const byKey = new Map<string, CustomMapTileDto>();
  let checkpointCount = 0;
  for (const t of payload.tiles) {
    byKey.set(`${t.x},${t.y}`, t);
    if (t.kind === "checkpoint") checkpointCount += 1;
  }

  const tiles: TileView[] = [];
  for (let y = 0; y < payload.height; y++) {
    for (let x = 0; x < payload.width; x++) {
      const dto = byKey.get(`${x},${y}`);
      if (dto) {
        tiles.push({
          x,
          y,
          kind: dto.kind,
          dir: dto.dir ?? "N",
          turn: dto.turn ?? "",
          walls: dto.walls ?? 0,
          registers: dto.registers ? [...dto.registers] : [],
          param: dto.param ?? 0,
        });
      } else {
        tiles.push({
          x,
          y,
          kind: "floor",
          dir: "N",
          turn: "",
          walls: 0,
          registers: [],
          param: 0,
        });
      }
    }
  }

  return {
    id,
    name: payload.name || "Untitled Map",
    difficulty: "Custom",
    width: payload.width,
    height: payload.height,
    checkpoint_count: checkpointCount,
    description: payload.description || "",
    tiles,
    lasers: payload.lasers.map((l) => ({ ...l })),
  };
}

function formatTtlBadge(hours: number): string {
  const h = Math.max(0, Math.round(hours));
  if (h >= 24) {
    const days = Math.floor(h / 24);
    const rem = h % 24;
    return rem > 0 ? `${days}d ${rem}h left` : `${days}d left`;
  }
  return `${h}h left`;
}

interface PaletteToolDef {
  id: EditorTool;
  label: string;
  iconSvg: string;
}

function renderWallToolSvg(side: "N" | "E" | "S" | "W"): string {
  const rect =
    side === "N"
      ? `<rect x="4" y="4" width="56" height="12" fill="#eab308" stroke="#0f172a" stroke-width="2"/>`
      : side === "S"
        ? `<rect x="4" y="48" width="56" height="12" fill="#eab308" stroke="#0f172a" stroke-width="2"/>`
        : side === "W"
          ? `<rect x="4" y="4" width="12" height="56" fill="#eab308" stroke="#0f172a" stroke-width="2"/>`
          : `<rect x="48" y="4" width="12" height="56" fill="#eab308" stroke="#0f172a" stroke-width="2"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="24" height="24" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="4" fill="#162030" stroke="#334155" stroke-width="2"/>
    ${rect}
  </svg>`;
}

function renderLaserToolSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="24" height="24" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="4" fill="#1a1016" stroke="#ef4444" stroke-width="2"/>
    <rect x="4" y="20" width="14" height="24" fill="#450a0a" stroke="#ef4444" stroke-width="2"/>
    <line x1="18" y1="32" x2="58" y2="32" stroke="#ef4444" stroke-width="7" stroke-linecap="round" opacity="0.5"/>
    <line x1="18" y1="32" x2="58" y2="32" stroke="#fef2f2" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`;
}

function renderEraseToolSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="24" height="24" aria-hidden="true">
    <rect x="4" y="4" width="56" height="56" rx="4" fill="#1b1520" stroke="#94a3b8" stroke-width="2" stroke-dasharray="5 4"/>
    <line x1="18" y1="18" x2="46" y2="46" stroke="#f43f5e" stroke-width="6" stroke-linecap="round"/>
    <line x1="46" y1="18" x2="18" y2="46" stroke="#f43f5e" stroke-width="6" stroke-linecap="round"/>
  </svg>`;
}

const EDITOR_PALETTE_TOOLS: readonly PaletteToolDef[] = [
  { id: "floor", label: "Floor", iconSvg: renderTileLegendSvg("floor", 24) },
  { id: "pit", label: "Pit", iconSvg: renderTileLegendSvg("pit", 24) },
  { id: "energy", label: "Energy", iconSvg: renderTileLegendSvg("energy", 24) },
  { id: "conveyor", label: "Belt", iconSvg: renderTileLegendSvg("conveyor", 24) },
  { id: "conveyor_cw", label: "Belt ↻", iconSvg: renderTileLegendSvg("conveyor", 24, "cw") },
  { id: "conveyor_ccw", label: "Belt ↺", iconSvg: renderTileLegendSvg("conveyor", 24, "ccw") },
  { id: "express_conveyor", label: "Express", iconSvg: renderTileLegendSvg("express_conveyor", 24) },
  { id: "express_conveyor_cw", label: "Expr ↻", iconSvg: renderTileLegendSvg("express_conveyor", 24, "cw") },
  { id: "express_conveyor_ccw", label: "Expr ↺", iconSvg: renderTileLegendSvg("express_conveyor", 24, "ccw") },
  { id: "gear_cw", label: "CW Gear", iconSvg: renderTileLegendSvg("gear_cw", 24) },
  { id: "gear_ccw", label: "CCW Gear", iconSvg: renderTileLegendSvg("gear_ccw", 24) },
  { id: "push_panel", label: "Pusher", iconSvg: renderTileLegendSvg("push_panel", 24) },
  { id: "spawn", label: "Spawn", iconSvg: renderTileLegendSvg("spawn", 24) },
  { id: "checkpoint", label: "Checkpt", iconSvg: renderTileLegendSvg("checkpoint", 24) },
  { id: "reboot", label: "Reboot", iconSvg: renderTileLegendSvg("reboot", 24) },
  { id: "laser", label: "Laser", iconSvg: renderLaserToolSvg() },
  { id: "wall", label: "Wall", iconSvg: renderWallToolSvg("N") },
  { id: "erase", label: "Erase", iconSvg: renderEraseToolSvg() },
];

function renderActiveBrushPreviewSvg(
  tool: EditorTool,
  dir: Dir,
  param: number,
  pushRegs: readonly number[],
): string {
  switch (tool) {
    case "conveyor":
      return renderTileLegendSvg("conveyor", 28, "", dir);
    case "conveyor_cw":
      return renderTileLegendSvg("conveyor", 28, "cw", dir);
    case "conveyor_ccw":
      return renderTileLegendSvg("conveyor", 28, "ccw", dir);
    case "express_conveyor":
      return renderTileLegendSvg("express_conveyor", 28, "", dir);
    case "express_conveyor_cw":
      return renderTileLegendSvg("express_conveyor", 28, "cw", dir);
    case "express_conveyor_ccw":
      return renderTileLegendSvg("express_conveyor", 28, "ccw", dir);
    case "push_panel":
      return renderTileLegendSvg("push_panel", 28, "", dir, 0, normalizePushRegisters(pushRegs));
    case "checkpoint":
      return renderTileLegendSvg("checkpoint", 28, "", "N", Math.max(1, Math.min(5, param)));
    case "spawn":
      return renderTileLegendSvg("spawn", 28, "", "N", Math.max(1, Math.min(6, param)));
    case "reboot":
      return renderTileLegendSvg(tool, 28, "", dir);
    case "wall":
      return renderWallToolSvg(dir).replace(/width="24" height="24"/, 'width="28" height="28"');
    case "laser":
      return renderLaserToolSvg().replace(/width="24" height="24"/, 'width="28" height="28"');
    case "erase":
      return renderEraseToolSvg().replace(/width="24" height="24"/, 'width="28" height="28"');
    default:
      return renderTileLegendSvg(tool, 28);
  }
}

function formatActiveBrushHint(
  tool: EditorTool,
  dir: Dir,
  param: number,
  pushRegs: readonly number[],
): string {
  const def = EDITOR_PALETTE_TOOLS.find((t) => t.id === tool);
  const label = def ? def.label : tool;
  if (tool === "push_panel") {
    return `${label} ${dirToArrow(dir)} [R${normalizePushRegisters(pushRegs).join(",")}] · Scroll to rotate · Shift+Scroll to invert`;
  }
  if (DIRECTIONAL_TOOLS.has(tool)) {
    return `${label} ${dirToArrow(dir)} · Scroll wheel to rotate`;
  }
  if (tool === "checkpoint") {
    return `${label} #${Math.max(1, Math.min(5, param))} · Scroll wheel to change #`;
  }
  if (tool === "spawn") {
    return `${label} #${Math.max(1, Math.min(6, param))} · Scroll wheel to change #`;
  }
  return `Click any tile to place ${label}`;
}

export function renderEditorGhostMarkup(
  x: number,
  y: number,
  tool: EditorTool,
  dir: Dir,
  param: number,
  pushRegs: readonly number[],
): string {
  const tx = BOARD_PAD + x * TILE_SIZE;
  const ty = BOARD_PAD + y * TILE_SIZE;
  const stroke = tool === "erase" ? "#f43f5e" : "#38bdf8";
  const brushSvg = renderActiveBrushPreviewSvg(tool, dir, param, pushRegs)
    .replace(/width="28" height="28"/, `x="${tx}" y="${ty}" width="${TILE_SIZE}" height="${TILE_SIZE}"`);
  return [
    `<g class="ed-ghost" data-ghost-x="${x}" data-ghost-y="${y}" pointer-events="none">`,
    `<g opacity="0.62">${brushSvg}</g>`,
    `<rect x="${tx + 1.5}" y="${ty + 1.5}" width="${TILE_SIZE - 3}" height="${TILE_SIZE - 3}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-dasharray="5 3"/>`,
    `</g>`,
  ].join("");
}

function renderEditorGridSvg(
  payload: CustomMapPayload,
  opts?: {
    hoverCell?: { x: number; y: number } | null;
    tool: EditorTool;
    dir: Dir;
    param: number;
    pushRegs: readonly number[];
  },
): string {
  const board = payloadToBoardView(payload, "editor-preview");
  const baseSvg = renderBoardSvg({ board, players: [], showCoords: true });
  const hitRects: string[] = [];
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const tx = BOARD_PAD + x * TILE_SIZE;
      const ty = BOARD_PAD + y * TILE_SIZE;
      hitRects.push(
        `<rect class="ed-hit-cell" x="${tx}" y="${ty}" width="${TILE_SIZE}" height="${TILE_SIZE}" fill="transparent" data-action="ed-cell" data-grid-x="${x}" data-grid-y="${y}"><title>(${x}, ${y}) — Click to apply tool</title></rect>`,
      );
    }
  }
  const hover = opts?.hoverCell ?? null;
  const ghostMarkup =
    opts &&
    hover &&
    hover.x >= 0 &&
    hover.y >= 0 &&
    hover.x < board.width &&
    hover.y < board.height
      ? renderEditorGhostMarkup(hover.x, hover.y, opts.tool, opts.dir, opts.param, opts.pushRegs)
      : "";
  return baseSvg.replace(
    "</svg>",
    `<g class="layer-editor-ghost" id="editor-ghost-layer" pointer-events="none">${ghostMarkup}</g><g class="layer-editor-hit">${hitRects.join("")}</g></svg>`,
  );
}

function renderBrowseTabHtml(opts: MapsWorkshopOptions): string {
  const search = opts.searchQuery ?? "";
  const sort = opts.sort ?? "votes";

  const cardsHtml = opts.loading
    ? `<div class="maps-empty panel">Loading community maps…</div>`
    : opts.maps.length === 0
      ? `<div class="maps-empty panel">No community maps match yet. Switch to <strong>Map Editor</strong> to build and publish the first arena, or paste a <code>GOATMAP1:</code> string above!</div>`
      : `<div class="maps-grid">${opts.maps
          .map((m) => {
            const preview = renderBoardSvg({
              board: m.board,
              players: [],
              showCoords: false,
            });
            return `<article class="map-card panel" data-map-id="${escapeHtml(m.id)}">
              <div class="map-card-preview">${preview}</div>
              <div class="map-card-body">
                <div class="map-card-head">
                  <h3 class="map-card-title">${escapeHtml(m.name)}</h3>
                  <span class="tag map-ttl-badge">${escapeHtml(formatTtlBadge(m.expires_in_hours))}</span>
                </div>
                <div class="map-card-meta">
                  <span>by <strong>${escapeHtml(m.author)}</strong></span>
                  <span>${m.width}×${m.height} · ${m.checkpoint_count} CP · ${m.plays} plays</span>
                </div>
                ${m.description ? `<p class="map-card-desc">${escapeHtml(m.description)}</p>` : ""}
                <div class="map-card-actions">
                  <button type="button" class="btn btn-sm ${m.has_voted ? "btn-primary" : "btn-secondary"}" data-action="maps-vote" data-map-id="${escapeHtml(m.id)}">▲ Vote (${m.votes})</button>
                  <button type="button" class="btn btn-sm btn-secondary" data-action="maps-save-local" data-map-id="${escapeHtml(m.id)}">Save Local</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="maps-copy-string" data-map-id="${escapeHtml(m.id)}">Copy String</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="maps-remix" data-map-id="${escapeHtml(m.id)}">Remix</button>
                  <button type="button" class="btn btn-sm btn-primary" data-action="maps-play" data-map-id="${escapeHtml(m.id)}">Play This Map</button>
                </div>
              </div>
            </article>`;
          })
          .join("")}</div>`;

  const stockBoards = opts.stockBoards ?? [];
  const stockBarHtml =
    stockBoards.length > 0
      ? `<div class="maps-stock-bar panel">
          <span class="ed-section-label" style="margin:0;">Remix Stock Arena:</span>
          <div class="maps-stock-btns">
            ${stockBoards
              .map(
                (sb) =>
                  `<button type="button" class="btn btn-sm btn-secondary" data-action="stock-remix" data-board-id="${escapeHtml(sb.id)}" title="${escapeHtml(sb.description)}">${escapeHtml(sb.name)} (${sb.width}×${sb.height})</button>`,
              )
              .join("")}
          </div>
        </div>`
      : "";

  return `<div class="maps-browse">
    ${stockBarHtml}
    <div class="maps-toolbar panel">
      <div class="maps-search-group">
        <input id="maps-search-input" class="input" type="search" placeholder="Search maps by name, author, or theme…" value="${escapeHtml(search)}" aria-label="Search community maps" />
        <select id="maps-sort-select" class="input maps-sort-select" aria-label="Sort maps">
          <option value="votes"${sort === "votes" ? " selected" : ""}>Most Voted</option>
          <option value="plays"${sort === "plays" ? " selected" : ""}>Most Played</option>
          <option value="newest"${sort === "newest" ? " selected" : ""}>Newest</option>
        </select>
      </div>
      <div class="maps-import-group">
        <input id="maps-import-input" class="input" type="text" placeholder="Paste GOATMAP1:… share string to import" aria-label="Import GOATMAP1 string" />
        <button type="button" class="btn btn-secondary" data-action="maps-import-string">Import String</button>
      </div>
    </div>
    ${cardsHtml}
  </div>`;
}

function renderSavedTabHtml(opts: MapsWorkshopOptions): string {
  const savedMaps = opts.savedMaps ?? [];

  const cardsHtml =
    savedMaps.length === 0
      ? `<div class="maps-empty panel">No maps saved in this browser yet. Click <strong>Save Locally</strong> in the Map Editor, click <strong>Save Local</strong> on a community map, or paste a <code>GOATMAP1:</code> string above!</div>`
      : `<div class="maps-grid">${savedMaps
          .map((s) => {
            const board = savedLocalMapToBoardView(s);
            const playable = isSavedLocalMapPlayable(s);
            const preview = board
              ? renderBoardSvg({ board, players: [], showCoords: false })
              : `<div class="maps-empty">Preview unavailable</div>`;
            const badge = playable
              ? `<span class="tag map-local-badge">Saved Locally</span>`
              : `<span class="tag map-draft-badge">Draft</span>`;
            return `<article class="map-card panel" data-local-id="${escapeHtml(s.id)}">
              <div class="map-card-preview">${preview}</div>
              <div class="map-card-body">
                <div class="map-card-head">
                  <h3 class="map-card-title">${escapeHtml(s.name)}</h3>
                  ${badge}
                </div>
                <div class="map-card-meta">
                  <span>by <strong>${escapeHtml(s.author)}</strong></span>
                  <span>${s.width}×${s.height} · ${s.checkpoint_count} CP</span>
                </div>
                ${s.description ? `<p class="map-card-desc">${escapeHtml(s.description)}</p>` : ""}
                <div class="map-card-actions">
                  <button type="button" class="btn btn-sm btn-secondary" data-action="local-edit" data-local-id="${escapeHtml(s.id)}">Edit</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="local-copy-string" data-local-id="${escapeHtml(s.id)}">Copy String</button>
                  <button type="button" class="btn btn-sm btn-primary" data-action="local-play" data-local-id="${escapeHtml(s.id)}"${playable ? "" : ' disabled title="Finish fixing validation errors in the editor before playing this draft"'}>Play This Map</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="local-delete" data-local-id="${escapeHtml(s.id)}">Delete</button>
                </div>
              </div>
            </article>`;
          })
          .join("")}</div>`;

  const stockBoards = opts.stockBoards ?? [];
  const stockBarHtml =
    stockBoards.length > 0
      ? `<div class="maps-stock-bar panel">
          <span class="ed-section-label" style="margin:0;">Remix Stock Arena:</span>
          <div class="maps-stock-btns">
            ${stockBoards
              .map(
                (sb) =>
                  `<button type="button" class="btn btn-sm btn-secondary" data-action="stock-remix" data-board-id="${escapeHtml(sb.id)}" title="${escapeHtml(sb.description)}">${escapeHtml(sb.name)} (${sb.width}×${sb.height})</button>`,
              )
              .join("")}
          </div>
        </div>`
      : "";

  return `<div class="maps-browse">
    ${stockBarHtml}
    <div class="maps-toolbar panel">
      <div class="maps-import-group">
        <input id="local-import-input" class="input" type="text" placeholder="Paste GOATMAP1:… string to save locally" aria-label="Save GOATMAP1 string locally" />
        <button type="button" class="btn btn-secondary" data-action="local-import-string">Save String Locally</button>
      </div>
      <button type="button" class="btn btn-primary" data-action="local-new">New Map</button>
    </div>
    <p class="maps-subtitle" style="margin:0;">Stored in this browser's <code>localStorage</code> — saved maps and WIP drafts never expire.</p>
    ${cardsHtml}
  </div>`;
}

function renderEditorTabHtml(opts: MapsWorkshopOptions): string {
  const map = opts.editorMap;
  const errors = validateCustomMap(map);
  const isValid = errors.length === 0;

  const widthOptions = [8, 9, 10, 11, 12, 13, 14]
    .map((w) => `<option value="${w}"${map.width === w ? " selected" : ""}>${w}</option>`)
    .join("");
  const heightOptions = [8, 9, 10, 11, 12]
    .map((h) => `<option value="${h}"${map.height === h ? " selected" : ""}>${h}</option>`)
    .join("");

  const paletteHtml = EDITOR_PALETTE_TOOLS.map(
    (t) => `<button type="button" class="ed-tool-btn${opts.editorTool === t.id ? " is-active" : ""}" data-action="ed-tool" data-tool="${t.id}" title="${escapeHtml(t.label)}">
      ${t.iconSvg}
      <span>${escapeHtml(t.label)}</span>
    </button>`,
  ).join("");

  const dirHtml = (["N", "E", "S", "W"] as const)
    .map(
      (d) =>
        `<button type="button" class="btn btn-sm ed-dir-btn${opts.editorDir === d ? " btn-primary" : " btn-secondary"}" data-action="ed-dir" data-dir="${d}" aria-label="${dirLabel(d)}" title="${dirLabel(d)} (${dirToArrow(d)})">${dirToArrow(d)}</button>`,
    )
    .join("");

  const paramHtml = [1, 2, 3, 4, 5, 6]
    .map(
      (n) =>
        `<button type="button" class="btn btn-sm${opts.editorParam === n ? " btn-primary" : " btn-ghost"}" data-action="ed-param" data-param="${n}">${n}</button>`,
    )
    .join("");

  const normPush = normalizePushRegisters(opts.editorPushRegs);
  const allPushSelected = normPush.length === 5;
  const pushRegsHtml =
    [1, 2, 3, 4, 5]
      .map((r) => {
        const active = normPush.includes(r);
        return `<button type="button" class="btn btn-sm${active ? " btn-primary" : " btn-ghost"}" data-action="ed-push-reg" data-reg="${r}">R${r}</button>`;
      })
      .join("") +
    `<button type="button" class="btn btn-sm btn-secondary ed-invert-btn" data-action="ed-push-invert" title="Invert active registers (e.g. 1,3,5 ↔ 2,4)"${allPushSelected ? " disabled" : ""}>⇄ Invert</button>`;

  const stockBoards = opts.stockBoards ?? [];
  const stockRemixEditorHtml =
    stockBoards.length > 0
      ? `<div class="ed-section">
          <span class="ed-section-label">Remix Stock Arena</span>
          <div class="ed-btn-row">
            ${stockBoards
              .map(
                (sb) =>
                  `<button type="button" class="btn btn-sm btn-ghost" data-action="stock-remix" data-board-id="${escapeHtml(sb.id)}" title="Load ${escapeHtml(sb.name)} into the editor">${escapeHtml(sb.name)}</button>`,
              )
              .join("")}
          </div>
        </div>`
      : "";

  const checklistHtml = isValid
    ? `<div class="ed-valid-ok">✓ Ready to publish! All arena checks passed (${map.width}×${map.height}, ${map.lasers.length}/24 lasers).</div>`
    : `<ul class="ed-valid-errors">${errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul>`;

  return `<div class="maps-editor-layout">
    <aside class="maps-editor-sidebar panel">
      <div class="ed-field-grid">
        <label class="ed-field">
          <span>Map Name</span>
          <input id="ed-name" class="input" type="text" maxlength="40" value="${escapeHtml(map.name)}" placeholder="Workshop Run" />
        </label>
        <label class="ed-field">
          <span>Author</span>
          <input id="ed-author" class="input" type="text" maxlength="24" value="${escapeHtml(map.author)}" placeholder="Pilot" />
        </label>
      </div>
      <label class="ed-field">
        <span>Description</span>
        <input id="ed-desc" class="input" type="text" maxlength="140" value="${escapeHtml(map.description)}" placeholder="Short pitch for players…" />
      </label>
      <div class="ed-dim-row">
        <label class="ed-field">
          <span>Width</span>
          <select id="ed-width" class="input">${widthOptions}</select>
        </label>
        <label class="ed-field">
          <span>Height</span>
          <select id="ed-height" class="input">${heightOptions}</select>
        </label>
        <button type="button" class="btn btn-sm btn-ghost ed-reset-btn" data-action="ed-reset">Reset</button>
      </div>

      <div class="ed-section">
        <span class="ed-section-label">Tile &amp; Hazard Palette</span>
        <div class="ed-palette">${paletteHtml}</div>
      </div>

      <div class="ed-section">
        <span class="ed-section-label">Direction (Belts / Pusher / Wall / Laser / Reboot)</span>
        <div class="ed-btn-row">${dirHtml}</div>
      </div>

      <div class="ed-section">
        <span class="ed-section-label">Number (Spawn 1–6 / Checkpoint 1–5)</span>
        <div class="ed-btn-row">${paramHtml}</div>
      </div>

      <div class="ed-section">
        <span class="ed-section-label">Push Panel Active Registers</span>
        <div class="ed-btn-row">${pushRegsHtml}</div>
      </div>

      ${stockRemixEditorHtml}

      <div class="ed-section">
        <span class="ed-section-label">Validation Checklist</span>
        ${checklistHtml}
      </div>

      <div class="ed-section">
        <span class="ed-section-label">Share String (<code>GOATMAP1:</code>)</span>
        <input id="ed-string-input" class="input" type="text" value="${escapeHtml(opts.editorString ?? "")}" placeholder="Export or paste GOATMAP1:…" aria-label="Editor share string" />
        <div class="ed-action-row">
          <button type="button" class="btn btn-sm btn-secondary" data-action="ed-export">Export String</button>
          <button type="button" class="btn btn-sm btn-secondary" data-action="ed-import">Import String</button>
        </div>
      </div>

      <div class="ed-local-save-row">
        <button type="button" class="btn btn-secondary" data-action="ed-save-local">${opts.editorLocalId ? "Update Local Save" : "Save Locally"}</button>
        ${opts.editorLocalId ? `<button type="button" class="btn btn-ghost" data-action="ed-save-local-copy">Save Copy</button>` : ""}
      </div>

      <button type="button" class="btn btn-primary ed-publish-btn" data-action="ed-publish"${!isValid || opts.editorBusy ? " disabled" : ""}>${opts.editorBusy ? "Publishing…" : "Publish & Play"}</button>
    </aside>

    <section class="maps-editor-canvas panel" aria-label="Interactive map editor grid">
      <div class="ed-canvas-head">
        <strong>${escapeHtml(map.name || "Untitled Map")}</strong>
        <div class="ed-brush-preview">
          ${renderActiveBrushPreviewSvg(opts.editorTool, opts.editorDir, opts.editorParam, opts.editorPushRegs)}
          <span class="ed-canvas-hint">${escapeHtml(formatActiveBrushHint(opts.editorTool, opts.editorDir, opts.editorParam, opts.editorPushRegs))}</span>
        </div>
      </div>
      <div class="ed-svg-wrap">${renderEditorGridSvg(map, {
        hoverCell: opts.editorHoverCell,
        tool: opts.editorTool,
        dir: opts.editorDir,
        param: opts.editorParam,
        pushRegs: opts.editorPushRegs,
      })}</div>
    </section>
  </div>`;
}

export function renderMapsWorkshopHtml(opts: MapsWorkshopOptions): string {
  const bannerHtml = [
    opts.error
      ? `<div class="maps-banner is-error" role="alert">${escapeHtml(opts.error)}</div>`
      : "",
    opts.notice
      ? `<div class="maps-banner is-notice" role="status">${escapeHtml(opts.notice)}</div>`
      : "",
  ].join("");

  const savedCount = (opts.savedMaps ?? []).length;
  return `<section class="maps-workshop" aria-label="Custom Maps Workshop">
    <div class="maps-workshop-header">
      <div>
        <h1 class="maps-title">Custom Maps Workshop</h1>
        <p class="maps-subtitle">Browse community arenas, keep maps saved locally forever, or build and publish your own. Community maps expire after 5 unused days.</p>
      </div>
      <div class="maps-tabs" role="tablist" aria-label="Maps Workshop views">
        <button type="button" class="btn${opts.activeTab === "browse" ? " btn-primary" : " btn-secondary"}" data-action="maps-tab" data-tab="browse" role="tab" aria-selected="${opts.activeTab === "browse"}">Community Maps</button>
        <button type="button" class="btn${opts.activeTab === "saved" ? " btn-primary" : " btn-secondary"}" data-action="maps-tab" data-tab="saved" role="tab" aria-selected="${opts.activeTab === "saved"}">Saved Locally (${savedCount})</button>
        <button type="button" class="btn${opts.activeTab === "editor" ? " btn-primary" : " btn-secondary"}" data-action="maps-tab" data-tab="editor" role="tab" aria-selected="${opts.activeTab === "editor"}">Map Editor</button>
      </div>
    </div>
    ${bannerHtml}
    ${opts.activeTab === "editor" ? renderEditorTabHtml(opts) : opts.activeTab === "saved" ? renderSavedTabHtml(opts) : renderBrowseTabHtml(opts)}
  </section>`;
}
