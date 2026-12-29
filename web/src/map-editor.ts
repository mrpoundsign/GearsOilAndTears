import { BOARD_PAD, TILE_SIZE, renderBoardSvg, renderTileLegendSvg } from "./svg-board";
import {
  WALL_EAST,
  WALL_NORTH,
  WALL_SOUTH,
  WALL_WEST,
  escapeHtml,
  type BoardLaserView,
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

export type EditorTool =
  | TileKind
  | "wall_n"
  | "wall_e"
  | "wall_s"
  | "wall_w"
  | "laser"
  | "erase";

export type MapsTab = "browse" | "editor";
export type MapsSortMode = "votes" | "plays" | "newest";

export interface MapsWorkshopOptions {
  activeTab: MapsTab;
  maps: readonly CustomMapSummaryView[];
  loading?: boolean;
  error?: string;
  notice?: string;
  searchQuery?: string;
  sort?: MapsSortMode;
  editorMap: CustomMapPayload;
  editorTool: EditorTool;
  editorDir: Dir;
  editorParam: number;
  editorPushRegs: readonly number[];
  editorString?: string;
  editorBusy?: boolean;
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
  "antenna",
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
    { x: 0, y: midY, kind: "antenna", dir: "E" },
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

  let antennas = 0;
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
      case "antenna":
        antennas += 1;
        break;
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
  if (antennas !== 1) {
    errors.push(`Place exactly 1 Priority Antenna (currently ${antennas}).`);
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

  if (tool === "wall_n" || tool === "wall_e" || tool === "wall_s" || tool === "wall_w") {
    const bit =
      tool === "wall_n"
        ? WALL_NORTH
        : tool === "wall_e"
          ? WALL_EAST
          : tool === "wall_s"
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

  // Paint a TileKind while preserving existing walls on this cell
  if (tool === "floor") {
    if (existingWalls === 0) {
      if (tileIdx >= 0) nextTiles.splice(tileIdx, 1);
    } else {
      const floorTile: CustomMapTileDto = { x, y, kind: "floor", walls: existingWalls };
      if (tileIdx >= 0) nextTiles[tileIdx] = floorTile;
      else nextTiles.push(floorTile);
    }
    return { ...payload, tiles: nextTiles, lasers: nextLasers };
  }

  const nextTile: CustomMapTileDto = { x, y, kind: tool };
  if (existingWalls !== 0) {
    nextTile.walls = existingWalls;
  }

  switch (tool) {
    case "conveyor":
    case "express_conveyor":
      nextTile.dir = dir;
      if (existing && existing.kind === tool && existing.dir === dir && existing.turn) {
        nextTile.turn = existing.turn;
      }
      break;
    case "antenna":
    case "reboot":
      nextTile.dir = dir;
      break;
    case "push_panel": {
      nextTile.dir = dir;
      const regs = Array.from(
        new Set(pushRegs.map((r) => Math.trunc(r)).filter((r) => r >= 1 && r <= 5)),
      ).sort((a, b) => a - b);
      nextTile.registers = regs.length > 0 ? regs : [1, 3, 5];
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

  if (tileIdx >= 0) {
    nextTiles[tileIdx] = nextTile;
  } else {
    nextTiles.push(nextTile);
  }

  return { ...payload, tiles: nextTiles, lasers: nextLasers };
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
  { id: "conveyor", label: "Belt", iconSvg: renderTileLegendSvg("conveyor", 24) },
  { id: "express_conveyor", label: "Express", iconSvg: renderTileLegendSvg("express_conveyor", 24) },
  { id: "gear_cw", label: "CW Gear", iconSvg: renderTileLegendSvg("gear_cw", 24) },
  { id: "gear_ccw", label: "CCW Gear", iconSvg: renderTileLegendSvg("gear_ccw", 24) },
  { id: "push_panel", label: "Pusher", iconSvg: renderTileLegendSvg("push_panel", 24) },
  { id: "energy", label: "Energy", iconSvg: renderTileLegendSvg("energy", 24) },
  { id: "antenna", label: "Antenna", iconSvg: renderTileLegendSvg("antenna", 24) },
  { id: "reboot", label: "Reboot", iconSvg: renderTileLegendSvg("reboot", 24) },
  { id: "spawn", label: "Spawn", iconSvg: renderTileLegendSvg("spawn", 24) },
  { id: "checkpoint", label: "Checkpt", iconSvg: renderTileLegendSvg("checkpoint", 24) },
  { id: "wall_n", label: "Wall N", iconSvg: renderWallToolSvg("N") },
  { id: "wall_e", label: "Wall E", iconSvg: renderWallToolSvg("E") },
  { id: "wall_s", label: "Wall S", iconSvg: renderWallToolSvg("S") },
  { id: "wall_w", label: "Wall W", iconSvg: renderWallToolSvg("W") },
  { id: "laser", label: "Laser", iconSvg: renderLaserToolSvg() },
  { id: "erase", label: "Erase", iconSvg: renderEraseToolSvg() },
];

function renderEditorGridSvg(payload: CustomMapPayload): string {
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
  return baseSvg.replace(
    "</svg>",
    `<g class="layer-editor-hit">${hitRects.join("")}</g></svg>`,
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
                  <button type="button" class="btn btn-sm btn-ghost" data-action="maps-copy-string" data-map-id="${escapeHtml(m.id)}">Copy String</button>
                  <button type="button" class="btn btn-sm btn-ghost" data-action="maps-remix" data-map-id="${escapeHtml(m.id)}">Remix</button>
                  <button type="button" class="btn btn-sm btn-primary" data-action="maps-play" data-map-id="${escapeHtml(m.id)}">Play This Map</button>
                </div>
              </div>
            </article>`;
          })
          .join("")}</div>`;

  return `<div class="maps-browse">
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
        `<button type="button" class="btn btn-sm${opts.editorDir === d ? " btn-primary" : " btn-secondary"}" data-action="ed-dir" data-dir="${d}">${d}</button>`,
    )
    .join("");

  const paramHtml = [1, 2, 3, 4, 5, 6]
    .map(
      (n) =>
        `<button type="button" class="btn btn-sm${opts.editorParam === n ? " btn-primary" : " btn-ghost"}" data-action="ed-param" data-param="${n}">${n}</button>`,
    )
    .join("");

  const pushRegsHtml = [1, 2, 3, 4, 5]
    .map((r) => {
      const active = opts.editorPushRegs.includes(r);
      return `<button type="button" class="btn btn-sm${active ? " btn-primary" : " btn-ghost"}" data-action="ed-push-reg" data-reg="${r}">R${r}</button>`;
    })
    .join("");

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
        <span class="ed-section-label">Direction (Belts / Pusher / Laser / Antenna / Reboot)</span>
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

      <button type="button" class="btn btn-primary ed-publish-btn" data-action="ed-publish"${!isValid || opts.editorBusy ? " disabled" : ""}>${opts.editorBusy ? "Publishing…" : "Publish & Play"}</button>
    </aside>

    <section class="maps-editor-canvas panel" aria-label="Interactive map editor grid">
      <div class="ed-canvas-head">
        <strong>${escapeHtml(map.name || "Untitled Map")}</strong>
        <span class="ed-canvas-hint">Click any tile to paint <strong>${escapeHtml(opts.editorTool)}</strong> (dir ${escapeHtml(opts.editorDir)}).</span>
      </div>
      <div class="ed-svg-wrap">${renderEditorGridSvg(map)}</div>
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

  return `<section class="maps-workshop" aria-label="Custom Maps Workshop">
    <div class="maps-workshop-header">
      <div>
        <h1 class="maps-title">Custom Maps Workshop</h1>
        <p class="maps-subtitle">Browse community arenas, paste <code>GOATMAP1:</code> strings, or build and publish your own. Maps expire after 5 unused days.</p>
      </div>
      <div class="maps-tabs" role="tablist" aria-label="Maps Workshop views">
        <button type="button" class="btn${opts.activeTab === "browse" ? " btn-primary" : " btn-secondary"}" data-action="maps-tab" data-tab="browse" role="tab" aria-selected="${opts.activeTab === "browse"}">Community Maps</button>
        <button type="button" class="btn${opts.activeTab === "editor" ? " btn-primary" : " btn-secondary"}" data-action="maps-tab" data-tab="editor" role="tab" aria-selected="${opts.activeTab === "editor"}">Map Editor</button>
      </div>
    </div>
    ${bannerHtml}
    ${opts.activeTab === "editor" ? renderEditorTabHtml(opts) : renderBrowseTabHtml(opts)}
  </section>`;
}
