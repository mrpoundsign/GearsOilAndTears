export type Dir = "N" | "E" | "S" | "W";

export type CardKind =
  | "move1"
  | "move2"
  | "move3"
  | "backup"
  | "turn_left"
  | "turn_right"
  | "u_turn"
  | "power_up"
  | "again"
  | "glitch"
  | "short_circuit"
  | "reboot_fault"
  | "feedback_loop";

export type TileKind =
  | "floor"
  | "pit"
  | "conveyor"
  | "express_conveyor"
  | "gear_cw"
  | "gear_ccw"
  | "push_panel"
  | "energy"
  | "reboot"
  | "spawn"
  | "checkpoint";

export type TileTurn = "" | "cw" | "ccw";

export type GamePhase = "lobby" | "programming" | "finished" | "abandoned";

export type GameMode = "standard" | "stream";

export type BotSkill = "rookie" | "tactician" | "master";

export type BotAggression = "passive" | "balanced" | "aggressive";

export type SessionRole = "player" | "display" | "spectator";

export type ViewMode = "auto" | "controller" | "full";

export type SubStepKind =
  | "priority"
  | "card_reveal"
  | "card"
  | "fall_off"
  | "express_conveyor"
  | "all_conveyor"
  | "push_panel"
  | "gear"
  | "board_laser"
  | "robot_laser"
  | "energy_checkpoint"
  | "cleanup";

export const WALL_NORTH = 1;
export const WALL_EAST = 2;
export const WALL_SOUTH = 4;
export const WALL_WEST = 8;

export interface BoardSummaryView {
  id: string;
  name: string;
  difficulty: string;
  width: number;
  height: number;
  checkpoint_count: number;
  description: string;
}

export interface TileView {
  x: number;
  y: number;
  kind: TileKind;
  dir: Dir;
  turn: TileTurn;
  walls: number;
  registers: number[];
  param: number;
}

export interface BoardLaserView {
  x: number;
  y: number;
  dir: Dir;
  strength: number;
}

export interface BoardView extends BoardSummaryView {
  tiles: TileView[];
  lasers: BoardLaserView[];
}

export interface CardView {
  id: number;
  kind: CardKind;
  name: string;
  priority: number;
  is_fault: boolean;
  variant?: number;
  detail?: string;
}

export interface JammedRegisterView {
  register: number;
  card: CardView;
}

export interface PlayerPublicView {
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
  shutdown?: boolean;
  locked: boolean;
  hand_count: number;
  deck_count: number;
  discard_count: number;
  faults_count: number;
  turn_order?: number;
  bot_skill?: BotSkill;
  bot_aggression?: BotAggression;
}

export interface RobotSnapView {
  id: number;
  x: number;
  y: number;
  dir: Dir;
  energy: number;
  next_checkpoint: number;
  rebooting: boolean;
  shutdown?: boolean;
  faults_count: number;
  turn_order?: number;
  bot_skill?: BotSkill;
  bot_aggression?: BotAggression;
}

export interface LaserBeamView {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: "board" | "robot";
  shooter_id: number;
}

export interface StepEventView {
  register: number;
  sub_step: SubStepKind;
  actor_id: number;
  card_kind: string;
  source_card_kind?: string;
  message: string;
  robots: RobotSnapView[];
  beams: LaserBeamView[];
}

export interface ClientGameView {
  code: string;
  version: number;
  phase: GamePhase;
  mode?: GameMode;
  is_display_host?: boolean;
  sabotage_enabled?: boolean;
  stream_delay_sec?: number;
  abandoned_reason?: string;
  fault_supply_count?: number;
  last_notice?: string;
  round: number;
  board: BoardView;
  available_boards: BoardSummaryView[];
  self_id: number;
  host_id: number;
  winner_id: number;
  winner_name: string;
  players: PlayerPublicView[];
  hand: CardView[];
  locked_program: CardView[];
  last_locked_program?: CardView[];
  jammed_registers?: JammedRegisterView[];
  last_round_num: number;
  last_round_events: StepEventView[];
}

export interface JoinResponseView {
  code: string;
  player_id: number;
  token: string;
  role?: "player" | "display";
  state: ClientGameView;
}

export interface BoardsResponseView {
  boards: BoardSummaryView[];
}

export interface HealthResponseView {
  ok: boolean;
}

export interface ErrorResponseView {
  error: string;
}

export interface CustomMapTileDto {
  x: number;
  y: number;
  kind: TileKind;
  dir?: Dir;
  turn?: TileTurn;
  walls?: number;
  registers?: number[];
  param?: number;
}

export interface CustomMapPayload {
  v: number;
  name: string;
  author: string;
  description: string;
  width: number;
  height: number;
  tiles: CustomMapTileDto[];
  lasers: BoardLaserView[];
}

export interface CustomMapSummaryView {
  id: string;
  name: string;
  author: string;
  description: string;
  difficulty: string;
  width: number;
  height: number;
  checkpoint_count: number;
  votes: number;
  has_voted: boolean;
  plays: number;
  export_string: string;
  expires_in_hours: number;
  board: BoardView;
}

export interface CustomMapsResponseView {
  maps: CustomMapSummaryView[];
}

export interface VoteMapResponseView {
  id: string;
  votes: number;
  has_voted: boolean;
}

export interface StoredSession {
  code: string;
  playerId: number;
  token: string;
  name: string;
  role: SessionRole;
  viewMode?: ViewMode;
}

export interface PlayerPalette {
  name: string;
  fill: string;
  stroke: string;
  accent: string;
  shape: "hex" | "diamond" | "triangle" | "octagon" | "square" | "cross";
}

export const PLAYER_PALETTES: readonly PlayerPalette[] = [
  { name: "Cobalt", fill: "#0ea5e9", stroke: "#bae6fd", accent: "#082f49", shape: "hex" },
  { name: "Amber", fill: "#f59e0b", stroke: "#fde68a", accent: "#451a03", shape: "diamond" },
  { name: "Emerald", fill: "#10b981", stroke: "#a7f3d0", accent: "#022c22", shape: "triangle" },
  { name: "Coral", fill: "#f43f5e", stroke: "#fecdd3", accent: "#4c0519", shape: "octagon" },
  { name: "Violet", fill: "#a78bfa", stroke: "#ede9fe", accent: "#2e1065", shape: "square" },
  { name: "Lime", fill: "#84cc16", stroke: "#d9f99d", accent: "#1a2e05", shape: "cross" },
];

export function getPlayerPalette(colorId: number): PlayerPalette {
  const idx = ((Math.trunc(colorId) % PLAYER_PALETTES.length) + PLAYER_PALETTES.length) % PLAYER_PALETTES.length;
  return PLAYER_PALETTES[idx];
}

export interface FaultCardInfo {
  kind: "glitch" | "short_circuit" | "reboot_fault" | "feedback_loop";
  name: string;
  shortHint: string;
  description: string;
}

export const FAULT_CARDS_INFO: readonly FaultCardInfo[] = [
  {
    kind: "glitch",
    name: "Glitch",
    shortHint: "Swap with top deck card",
    description: "Return to the Fault supply, reveal the top card of your programming deck, and execute it immediately instead.",
  },
  {
    kind: "short_circuit",
    name: "Short Circuit",
    shortHint: "8 wild faults, jams R (1E purge)",
    description: "A class of 8 chaotic multi-step faults (e.g. Runaway Surge: Fwd 5, Stutter Step: Fwd 3 → Right → Back 1, Transmission Failure: Back 4). When dealt by damage, the exact card jams face-up into that register for the next round so you can plan around it or purge it for 1E.",
  },
  {
    kind: "reboot_fault",
    name: "Reboot Fault",
    shortHint: "Immediate Reboot + 2 Faults",
    description: "Return to the Fault supply and immediately Reboot: clear remaining registers, move to the Reboot Pad, and draw 2 Fault cards from the supply.",
  },
  {
    kind: "feedback_loop",
    name: "Feedback Loop",
    shortHint: "Nearby bots +1 Glitch, swap",
    description: "Every other active robot within a 3-tile diamond (distance ≤ 3) takes 1 Glitch card to discard; return this card to the Fault supply and execute your top deck card.",
  },
];

export const FAULT_HINT_BY_KIND: Record<string, string> = {
  glitch: "Swap: play top deck",
  short_circuit: "Compound move (jams R)",
  reboot_fault: "Reboot + 2 Faults",
  feedback_loop: "Arc +1 Glitch (d≤3)",
};

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function dirToDegrees(dir: Dir): number {
  switch (dir) {
    case "N":
      return 0;
    case "E":
      return 90;
    case "S":
      return 180;
    case "W":
      return 270;
  }
}
