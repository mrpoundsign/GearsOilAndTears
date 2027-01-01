import { buildPreviewCardFromKind } from "./rules-helpers";
import { renderTileLegendSvg } from "./svg-board";
import { renderCardSvg } from "./svg-cards";
import { FAULT_CARDS_INFO, escapeHtml, type GamePhase, type SubStepKind, type TileKind } from "./types";

export interface RailSubStep {
  id: string;
  code: string;
  label: string;
  description: string;
}

export const ACTIVATION_SUB_STEPS: readonly RailSubStep[] = [
  {
    id: "priority",
    code: "2.1",
    label: "Turn Order",
    description: "Starts in a random pilot order on Round 1 and rotates who goes #1 FIRST each round (skipping rebooting and shut-down robots).",
  },
  {
    id: "card",
    code: "2.2",
    label: "Cards",
    description: "In priority order, each active robot executes its programmed card (or Fault card) for this register.",
  },
  {
    id: "conveyor",
    code: "2.3",
    label: "Conveyors",
    description: "Express conveyors move twice (first alone, then with all conveyors). Curves rotate robots; collisions cancel.",
  },
  {
    id: "push_panel",
    code: "2.4",
    label: "Pushers",
    description: "Push panels matching the current register number shove occupying robots 1 tile (walls and pushes apply).",
  },
  {
    id: "gear",
    code: "2.5",
    label: "Gears",
    description: "Clockwise gears rotate robots 90° right; counter-clockwise gears rotate 90° left.",
  },
  {
    id: "laser",
    code: "2.6",
    label: "Lasers",
    description: "Board lasers fire first (stopped by walls or first robot), then every active robot fires forward.",
  },
  {
    id: "energy_checkpoint",
    code: "2.7",
    label: "Checkpoints",
    description: "Gain +1 Energy on Energy pads. Advance your checkpoint badge when ending a register on your next number.",
  },
];

export function mapSubStepToRailId(subStep: SubStepKind | null | undefined): string | null {
  if (!subStep) return null;
  switch (subStep) {
    case "priority":
      return "priority";
    case "card_reveal":
    case "card":
    case "fall_off":
      return "card";
    case "express_conveyor":
    case "all_conveyor":
      return "conveyor";
    case "push_panel":
      return "push_panel";
    case "gear":
      return "gear";
    case "board_laser":
    case "robot_laser":
      return "laser";
    case "energy_checkpoint":
      return "energy_checkpoint";
    case "cleanup":
      return "cleanup";
  }
}

export function getSubStepLabel(subStep: SubStepKind | null | undefined): string {
  switch (subStep) {
    case "priority":
      return "2.1 Turn Order";
    case "card_reveal":
      return "2.2 Reveal Card";
    case "card":
      return "2.2 Execute Card";
    case "fall_off":
      return "Hazard Fall";
    case "express_conveyor":
      return "2.3a Express Conveyors";
    case "all_conveyor":
      return "2.3b All Conveyors";
    case "push_panel":
      return "2.4 Push Panels";
    case "gear":
      return "2.5 Gears";
    case "board_laser":
      return "2.6a Board Lasers";
    case "robot_laser":
      return "2.6b Robot Lasers";
    case "energy_checkpoint":
      return "2.7 Energy & Checkpoints";
    case "cleanup":
      return "3 Cleanup";
    default:
      return "1 Programming";
  }
}

export interface RoundRailOptions {
  phase: GamePhase | "landing";
  activeSubStep?: SubStepKind | null;
  activeRegister?: number;
  isPlayingBack?: boolean;
}

export function renderRoundRailHtml(opts: RoundRailOptions): string {
  const railId = opts.isPlayingBack ? mapSubStepToRailId(opts.activeSubStep) : null;
  const activeReg = opts.isPlayingBack && opts.activeRegister ? opts.activeRegister : 0;

  const isPhase1Active =
    (opts.phase === "programming" && !opts.isPlayingBack) || opts.phase === "lobby" || opts.phase === "landing";
  const isPhase2Active = opts.isPlayingBack && railId !== null && railId !== "cleanup";
  const isPhase3Active = opts.isPlayingBack && railId === "cleanup";

  const activeIdx = ACTIVATION_SUB_STEPS.findIndex((s) => s.id === railId);

  const subStepMarkup = ACTIVATION_SUB_STEPS.map((step, idx) => {
    const cls = ["rail-step"];
    if (isPhase2Active && step.id === railId) cls.push("active");
    else if (isPhase2Active && activeIdx >= 0 && idx < activeIdx) cls.push("done");
    return `<span class="${cls.join(" ")}" title="${escapeHtml(step.description)}">${escapeHtml(step.code)} ${escapeHtml(step.label)}</span>`;
  }).join("");

  const regPips = [1, 2, 3, 4, 5]
    .map((r) => {
      const cls = ["reg-pip"];
      if (isPhase2Active && r === activeReg) cls.push("active");
      else if (isPhase2Active && activeReg > r) cls.push("done");
      else if (isPhase3Active) cls.push("done");
      return `<span class="${cls.join(" ")}" aria-label="Register ${r}">R${r}</span>`;
    })
    .join("");

  return [
    `<nav class="round-rail" aria-label="Round order progression">`,
    `<span class="rail-phase ${isPhase1Active ? "active" : ""}">1. Programming</span>`,
    `<span class="rail-arrow" aria-hidden="true">→</span>`,
    `<div class="rail-group">`,
    `<span class="rail-group-label">2. Activation</span>`,
    `<span class="rail-reg-badges">${regPips}</span>`,
    subStepMarkup,
    `</div>`,
    `<span class="rail-arrow" aria-hidden="true">→</span>`,
    `<span class="rail-phase ${isPhase3Active ? "active-amber" : ""}">3. Cleanup</span>`,
    `</nav>`,
  ].join("");
}

interface LegendEntry {
  kind: TileKind;
  name: string;
  desc: string;
}

const TILE_LEGEND: readonly LegendEntry[] = [
  { kind: "floor", name: "Factory Floor", desc: "Safe riveted steel decking." },
  { kind: "pit", name: "Pit Hazard", desc: "Entering triggers an immediate Reboot." },
  { kind: "conveyor", name: "Conveyor Belt", desc: "Moves 1 tile during sub-step 2.3b." },
  { kind: "express_conveyor", name: "Express Belt", desc: "Moves 2 tiles total (2.3a + 2.3b)." },
  { kind: "gear_cw", name: "CW Gear", desc: "Rotates robot 90° clockwise (2.5)." },
  { kind: "gear_ccw", name: "CCW Gear", desc: "Rotates robot 90° counter-clockwise (2.5)." },
  { kind: "push_panel", name: "Push Panel", desc: "Pushes on listed register numbers (2.4)." },
  { kind: "energy", name: "Energy Pad", desc: "Gain +1 Energy when ending a register here." },
  { kind: "reboot", name: "Reboot Pad", desc: "Recovery spot after a pit, wall exit, or Reboot Fault." },
  { kind: "spawn", name: "Spawn Bay", desc: "Starting dock numbered 1 through 6." },
  { kind: "checkpoint", name: "Checkpoint", desc: "Touch 1 → 2 → 3 → ... in order to win." },
];

export interface RoundLegendStep {
  id: string;
  code: string;
  label: string;
  caption: string;
  iconSvg: string;
}

function renderLegendCustomIcon(kind: "programming" | "turn_order" | "card" | "board_laser" | "robot_laser" | "cleanup"): string {
  switch (kind) {
    case "turn_order":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#101c2d" stroke="#f59e0b" stroke-width="1.4"/>
        <path d="M 7.5 13 A 6.8 6.8 0 0 1 19.2 9.4" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>
        <polygon points="19.6,6.8 21.8,11.2 16.9,10.6" fill="#38bdf8"/>
        <path d="M 20.5 15 A 6.8 6.8 0 0 1 8.8 18.6" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>
        <polygon points="8.4,21.2 6.2,16.8 11.1,17.4" fill="#f59e0b"/>
        <text x="14" y="17.2" text-anchor="middle" font-family="ui-monospace, monospace" font-size="8.6" font-weight="900" fill="#fef3c7">#1</text>
      </svg>`;
    case "programming":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#101a28" stroke="#38bdf8" stroke-width="1.5"/>
        <rect x="5" y="7" width="4" height="14" rx="1" fill="#0ea5e9"/>
        <rect x="10.5" y="7" width="4" height="14" rx="1" fill="#38bdf8"/>
        <rect x="16" y="7" width="4" height="14" rx="1" fill="#1e3a5f" stroke="#38bdf8" stroke-width="1"/>
        <rect x="21.5" y="10" width="2" height="8" rx="1" fill="#64748b"/>
      </svg>`;
    case "card":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" aria-hidden="true">
        <rect x="5" y="2" width="18" height="24" rx="4" fill="#12263d" stroke="#38bdf8" stroke-width="1.6"/>
        <polygon points="14,7 20,15 16,15 16,21 12,21 12,15 8,15" fill="#7dd3fc"/>
      </svg>`;
    case "board_laser":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#1a1016" stroke="#ef4444" stroke-width="1.4"/>
        <rect x="2" y="8" width="6" height="12" rx="1" fill="#eab308"/>
        <polygon points="8,11 12,14 8,17" fill="#ef4444"/>
        <line x1="11" y1="14" x2="25" y2="14" stroke="#ef4444" stroke-width="4" stroke-linecap="round" opacity="0.5"/>
        <line x1="11" y1="14" x2="25" y2="14" stroke="#fef2f2" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
    case "robot_laser":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#0f1826" stroke="#38bdf8" stroke-width="1.4"/>
        <polygon points="11,9 14,14 11,19 5,19 5,9" fill="#0ea5e9" stroke="#bae6fd" stroke-width="1"/>
        <line x1="14" y1="14" x2="25" y2="14" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" opacity="0.5"/>
        <line x1="14" y1="14" x2="25" y2="14" stroke="#f0f9ff" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
    case "cleanup":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="26" height="26" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#181f2b" stroke="#f59e0b" stroke-width="1.4"/>
        <path d="M 8 13 A 6 6 0 1 1 10 18.5" fill="none" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round"/>
        <polygon points="6.5,11.5 11.5,12.5 8,16.5" fill="#f59e0b"/>
      </svg>`;
  }
}

export const ROUND_LEGEND_STEPS: readonly RoundLegendStep[] = [
  {
    id: "programming",
    code: "1",
    label: "Programming",
    caption: "Slot 5 cards & lock",
    iconSvg: renderLegendCustomIcon("programming"),
  },
  {
    id: "priority",
    code: "2.1",
    label: "Turn Order",
    caption: "Starts random & rotates each round",
    iconSvg: renderLegendCustomIcon("turn_order"),
  },
  {
    id: "card",
    code: "2.2",
    label: "Cards",
    caption: "Reveal & run register move",
    iconSvg: renderLegendCustomIcon("card"),
  },
  {
    id: "express_conveyor",
    code: "2.3a",
    label: "Express Belts",
    caption: "Blue belts move 1 tile",
    iconSvg: renderTileLegendSvg("express_conveyor", 26),
  },
  {
    id: "all_conveyor",
    code: "2.3b",
    label: "All Belts",
    caption: "All belts move 1 & rotate",
    iconSvg: renderTileLegendSvg("conveyor", 26),
  },
  {
    id: "push_panel",
    code: "2.4",
    label: "Push Panels",
    caption: "Shove on active register",
    iconSvg: renderTileLegendSvg("push_panel", 26),
  },
  {
    id: "gear",
    code: "2.5",
    label: "Gears",
    caption: "Rotate 90° CW / CCW",
    iconSvg: renderTileLegendSvg("gear_cw", 26),
  },
  {
    id: "board_laser",
    code: "2.6a",
    label: "Board Lasers",
    caption: "Wall emitters fire across lane",
    iconSvg: renderLegendCustomIcon("board_laser"),
  },
  {
    id: "robot_laser",
    code: "2.6b",
    label: "Robot Lasers",
    caption: "Active bots fire forward",
    iconSvg: renderLegendCustomIcon("robot_laser"),
  },
  {
    id: "energy_checkpoint",
    code: "2.7",
    label: "Energy & CP",
    caption: "Charge +1E & tag checkpoint",
    iconSvg: renderTileLegendSvg("checkpoint", 26),
  },
  {
    id: "cleanup",
    code: "3",
    label: "Cleanup",
    caption: "Discard, reboot & deal",
    iconSvg: renderLegendCustomIcon("cleanup"),
  },
];

function mapSubStepToLegendId(subStep: SubStepKind | null | undefined): string | null {
  if (!subStep) return null;
  switch (subStep) {
    case "priority":
      return "priority";
    case "card_reveal":
    case "card":
    case "fall_off":
      return "card";
    case "express_conveyor":
      return "express_conveyor";
    case "all_conveyor":
      return "all_conveyor";
    case "push_panel":
      return "push_panel";
    case "gear":
      return "gear";
    case "board_laser":
      return "board_laser";
    case "robot_laser":
      return "robot_laser";
    case "energy_checkpoint":
      return "energy_checkpoint";
    case "cleanup":
      return "cleanup";
  }
}

export function renderRoundOrderLegendHtml(opts: RoundRailOptions): string {
  const legendId = opts.isPlayingBack
    ? mapSubStepToLegendId(opts.activeSubStep)
    : opts.phase === "programming"
      ? "programming"
      : null;

  const activeIdx = legendId ? ROUND_LEGEND_STEPS.findIndex((s) => s.id === legendId) : -1;
  const activeReg = opts.isPlayingBack && opts.activeRegister ? opts.activeRegister : 0;

  let phaseLabel = "Overview";
  let badgeClass = "tag";
  if (opts.isPlayingBack && legendId === "cleanup") {
    phaseLabel = "Cleanup";
    badgeClass = "tag tag-host";
  } else if (opts.isPlayingBack && activeReg > 0) {
    phaseLabel = "Activation";
    badgeClass = "tag tag-host";
  } else if (opts.phase === "programming") {
    phaseLabel = "Programming";
    badgeClass = "tag tag-you";
  } else if (opts.phase === "finished") {
    phaseLabel = "Finished";
    badgeClass = "tag tag-locked";
  }

  const regPipsHtml = [1, 2, 3, 4, 5]
    .map((r) => {
      const cls = ["legend-reg-pip"];
      if (opts.isPlayingBack && legendId === "cleanup") {
        cls.push("is-done");
      } else if (opts.isPlayingBack && activeReg > 0) {
        if (r === activeReg) cls.push("is-active");
        else if (r < activeReg) cls.push("is-done");
      }
      return `<span class="${cls.join(" ")}" aria-label="Register ${r}">R${r}</span>`;
    })
    .join("");

  const itemsHtml = ROUND_LEGEND_STEPS.map((step, idx) => {
    const cls = ["round-legend-item"];
    if (idx === activeIdx) cls.push("is-active");
    else if (opts.isPlayingBack && activeIdx > 0 && idx > 0 && idx < activeIdx) cls.push("is-done");
    else if (opts.isPlayingBack && legendId === "cleanup" && idx < activeIdx) cls.push("is-done");
    const compactIcon = step.iconSvg.replace(/width="26" height="26"/g, 'width="24" height="24"');
    return `<li class="${cls.join(" ")}">
      <div class="round-legend-icon">${compactIcon}</div>
      <div class="round-legend-body">
        <div class="round-legend-head">
          <span class="round-legend-code">${escapeHtml(step.code)}</span>
          <strong class="round-legend-title">${escapeHtml(step.label)}</strong>
        </div>
        <span class="round-legend-desc">${escapeHtml(step.caption)}</span>
      </div>
    </li>`;
  }).join("");

  return `<section class="panel round-legend-panel" aria-label="Round order legend">
    <div class="legend-reg-header">
      <span class="legend-reg-label">Registers</span>
      <span class="${badgeClass}">${escapeHtml(phaseLabel)}</span>
    </div>
    <div class="legend-reg-bar" role="group" aria-label="Active register">${regPipsHtml}</div>
    <div class="panel-header legend-order-header">
      <h2 class="panel-title">Round Order</h2>
    </div>
    <ol class="round-legend-list">${itemsHtml}</ol>
  </section>`;
}

function getLegendIconHtml(id: string, size = 20): string {
  const step = ROUND_LEGEND_STEPS.find((s) => s.id === id);
  if (!step) return "";
  return step.iconSvg.replace(/width="26" height="26"/g, `width="${size}" height="${size}"`);
}

function renderKeySystemIcon(kind: "turn_order" | "wall_push" | "reboot" | "energy_fault" | "sabotage" | "shutdown"): string {
  switch (kind) {
    case "shutdown":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#132032" stroke="#64748b" stroke-width="1.4"/>
        <path d="M 9.2 9.8 A 6.5 6.5 0 1 0 18.8 9.8" fill="none" stroke="#93c5fd" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="14" y1="6.5" x2="14" y2="14" stroke="#93c5fd" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;
    case "turn_order":
      return renderLegendCustomIcon("turn_order").replace(/width="26" height="26"/, 'width="24" height="24"');
    case "wall_push":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#182230" stroke="#eab308" stroke-width="1.4"/>
        <rect x="19" y="5" width="4" height="18" rx="1" fill="#eab308"/>
        <line x1="21" y1="5" x2="21" y2="23" stroke="#0f172a" stroke-width="1" stroke-dasharray="3 3"/>
        <polygon points="5,11 11,11 11,8 17,14 11,20 11,17 5,17" fill="#7dd3fc"/>
      </svg>`;
    case "reboot":
      return renderTileLegendSvg("reboot", 24);
    case "energy_fault":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#0d231d" stroke="#10b981" stroke-width="1.4"/>
        <polygon points="15,5 7,15 13,15 11,23 19,13 13,13" fill="#6ee7b7"/>
        <circle cx="21" cy="8" r="4.2" fill="#f43f5e" stroke="#090e16" stroke-width="1.2"/>
        <line x1="19.3" y1="6.3" x2="22.7" y2="9.7" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="22.7" y1="6.3" x2="19.3" y2="9.7" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>
      </svg>`;
    case "sabotage":
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="5" fill="#230e17" stroke="#f43f5e" stroke-width="1.4"/>
        <circle cx="14" cy="14" r="7" fill="none" stroke="#fda4af" stroke-width="1.8"/>
        <circle cx="14" cy="14" r="2.2" fill="#f43f5e"/>
        <line x1="14" y1="4" x2="14" y2="9" stroke="#fda4af" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="14" y1="19" x2="14" y2="24" stroke="#fda4af" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="4" y1="14" x2="9" y2="14" stroke="#fda4af" stroke-width="1.8" stroke-linecap="round"/>
        <line x1="19" y1="14" x2="24" y2="14" stroke="#fda4af" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
  }
}

function renderWallLegendSvg(size = 40): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <rect x="0" y="0" width="64" height="64" fill="#162030"/>
    <rect x="1" y="1" width="62" height="62" fill="none" stroke="#22324a" stroke-width="1"/>
    <circle cx="6" cy="6" r="1.4" fill="#2c405c"/>
    <circle cx="58" cy="58" r="1.4" fill="#2c405c"/>
    <rect x="0" y="0" width="64" height="9" fill="#eab308" stroke="#1e293b" stroke-width="1"/>
    <line x1="8" y1="0" x2="17" y2="9" stroke="#0f172a" stroke-width="3"/>
    <line x1="26" y1="0" x2="35" y2="9" stroke="#0f172a" stroke-width="3"/>
    <line x1="44" y1="0" x2="53" y2="9" stroke="#0f172a" stroke-width="3"/>
    <rect x="55" y="0" width="9" height="64" fill="#eab308" stroke="#1e293b" stroke-width="1"/>
    <line x1="55" y1="10" x2="64" y2="19" stroke="#0f172a" stroke-width="3"/>
    <line x1="55" y1="28" x2="64" y2="37" stroke="#0f172a" stroke-width="3"/>
    <line x1="55" y1="46" x2="64" y2="55" stroke="#0f172a" stroke-width="3"/>
  </svg>`;
}

function renderBoardLaserLegendSvg(size = 40): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <rect x="0" y="0" width="64" height="64" fill="#162030"/>
    <rect x="1" y="1" width="62" height="62" fill="none" stroke="#22324a" stroke-width="1"/>
    <rect x="0" y="19" width="12" height="26" rx="2" fill="#450a0a" stroke="#ef4444" stroke-width="2"/>
    <polygon points="12,27 22,32 12,37" fill="#ef4444"/>
    <line x1="21" y1="32" x2="61" y2="32" stroke="#ef4444" stroke-width="8" stroke-linecap="round" opacity="0.45"/>
    <line x1="21" y1="32" x2="61" y2="32" stroke="#ef4444" stroke-width="4" stroke-linecap="round"/>
    <line x1="21" y1="32" x2="61" y2="32" stroke="#fef2f2" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="5" cy="28" r="2.2" fill="#fca5a5"/>
    <circle cx="5" cy="36" r="2.2" fill="#fca5a5"/>
  </svg>`;
}

function renderSubStepIcons(railId: string): string {
  switch (railId) {
    case "priority":
      return getLegendIconHtml("priority", 20);
    case "card":
      return getLegendIconHtml("card", 20);
    case "conveyor":
      return `${getLegendIconHtml("express_conveyor", 20)}${getLegendIconHtml("all_conveyor", 20)}`;
    case "push_panel":
      return getLegendIconHtml("push_panel", 20);
    case "gear":
      return getLegendIconHtml("gear", 20);
    case "laser":
      return `${getLegendIconHtml("board_laser", 20)}${getLegendIconHtml("robot_laser", 20)}`;
    case "energy_checkpoint":
      return getLegendIconHtml("energy_checkpoint", 20);
    default:
      return "";
  }
}

export function renderRulesDialogBodyHtml(): string {
  const legendMarkup = [
    ...TILE_LEGEND.map(
      (entry) =>
        `<div class="legend-item">
          <div class="legend-swatch">${renderTileLegendSvg(entry.kind, 40)}</div>
          <div><strong>${escapeHtml(entry.name)}</strong><span>${escapeHtml(entry.desc)}</span></div>
        </div>`,
    ),
    `<div class="legend-item">
      <div class="legend-swatch">${renderWallLegendSvg(40)}</div>
      <div><strong>Wall</strong><span>Blocks movement, pushing, and laser beams on either tile edge.</span></div>
    </div>`,
    `<div class="legend-item">
      <div class="legend-swatch">${renderBoardLaserLegendSvg(40)}</div>
      <div><strong>Board Laser</strong><span>Wall emitter fires across the lane in sub-step 2.6a (deals Faults).</span></div>
    </div>`,
  ].join("");

  const faultMarkup = FAULT_CARDS_INFO.map((f, idx) => {
    const previewCard = buildPreviewCardFromKind(f.kind, 9000 + idx);
    const thumbSvg = previewCard
      ? renderCardSvg(previewCard, { compact: true, hidePriority: true })
      : "";
    return `<article class="rule-card fault-card rules-fault-card">
      <div class="rules-fault-thumb">${thumbSvg}</div>
      <div class="rules-fault-copy">
        <h4>${escapeHtml(f.name)}</h4>
        <p>${escapeHtml(f.description)}</p>
      </div>
    </article>`;
  }).join("");

  const subStepList = ACTIVATION_SUB_STEPS.map(
    (s) =>
      `<li class="rules-step-row"><span class="rules-step-icon">${renderSubStepIcons(s.id)}</span><span><strong>${escapeHtml(s.code)} ${escapeHtml(s.label)}:</strong> ${escapeHtml(s.description)}</span></li>`,
  ).join("");

  return [
    `<section class="rules-section">
      <h3>Round Order Progression</h3>
      <ol class="rules-steps">
        <li class="rules-step-row"><span class="rules-step-icon">${getLegendIconHtml("programming", 20)}</span><span><strong>Phase 1 — Programming:</strong> Draw up to 9 cards from your personal deck (reshuffling your discard pile when empty). Slot 5 cards into Registers R1–R5 and click <em>Lock Program</em>. Optional Energy actions may be used before locking.</span></li>
        <li><strong>Phase 2 — Activation (Repeat for Registers R1 through R5):</strong>
          <ol class="rules-steps rules-substeps">${subStepList}</ol>
        </li>
        <li class="rules-step-row"><span class="rules-step-icon">${getLegendIconHtml("cleanup", 20)}</span><span><strong>Phase 3 — Cleanup:</strong> Discard executed registers and unplayed hand cards, clear Reboot status, increment the round counter, and deal fresh hands for the next round.</span></li>
      </ol>
    </section>`,

    `<section class="rules-section">
      <h3>Key Systems &amp; Tie-Breakers</h3>
      <div class="rules-grid">
        <article class="rule-card">
          <h4 class="rules-card-head"><span class="rules-card-icon">${renderKeySystemIcon("turn_order")}</span>Rotating Turn Order</h4>
          <p>Turn order starts randomized on Round 1 and rotates who acts <strong>#1 FIRST</strong> each new round. Numbered badges (<strong>#1</strong> gold, #2, #3…) show exact move order on the board and pilot cards.</p>
        </article>
        <article class="rule-card">
          <h4 class="rules-card-head"><span class="rules-card-icon">${renderKeySystemIcon("shutdown")}</span>Shutdown (Power Down)</h4>
          <p>During Programming, click <strong>Power Down</strong> instead of locking cards to clear <strong>ALL Faults &amp; jammed Short Circuits</strong>. Your robot stays offline for this round (cannot move or fire lasers, though belts/pushers/board lasers still affect it) and boots back up next round.</p>
        </article>
        <article class="rule-card">
          <h4 class="rules-card-head"><span class="rules-card-icon">${renderKeySystemIcon("wall_push")}</span>Walls &amp; Chain Pushing</h4>
          <p>Moving into a wall on either the exit edge or entry edge blocks movement. Moving into another robot pushes it 1 tile forward if the path behind it is clear of walls.</p>
        </article>
        <article class="rule-card">
          <h4 class="rules-card-head"><span class="rules-card-icon">${renderKeySystemIcon("reboot")}</span>Reboot Rules</h4>
          <p>Entering a pit, leaving the board, or resolving a Reboot Fault immediately moves your robot to the Reboot Pad (pushing any occupant), faces the pad direction, clears remaining registers this round, and draws 2 Fault cards from the Fault Supply.</p>
        </article>
        <article class="rule-card">
          <h4 class="rules-card-head"><span class="rules-card-icon">${renderKeySystemIcon("energy_fault")}</span>Mandatory Faults &amp; Energy</h4>
          <p>Any Fault cards in your hand <strong>must be slotted</strong> into your 5 registers (up to 5). Use <strong>Purge Fault (1E)</strong> to return any Fault card to the Fault Supply before locking, or <strong>Overclock Draw (2E)</strong> for 1 extra card.</p>
        </article>
        <article class="rule-card">
          <h4 class="rules-card-head"><span class="rules-card-icon">${renderKeySystemIcon("sabotage")}</span>Sabotage Mode (Optional)</h4>
          <p>When enabled in the lobby, spend Energy during Programming to inject Fault cards directly into an opponent's discard pile: <strong>Short Circuit (2E)</strong>, <strong>Feedback Loop (2E)</strong>, or <strong>Reboot Fault (3E)</strong>.</p>
        </article>
      </div>
    </section>`,

    `<section class="rules-section">
      <h3>Fault Cards (45-Card Mixed Fault Supply)</h3>
      <p style="font-size:0.84rem;color:var(--ink-secondary);margin-block-end:0.65rem;">The shared Fault Supply contains <strong>30 Glitch · 8 Short Circuit · 4 Feedback Loop · 3 Reboot Fault</strong> cards shuffled together. Laser hits and reboots draw directly from this supply.</p>
      <div class="rules-grid">${faultMarkup}</div>
    </section>`,

    `<section class="rules-section">
      <h3>Arena Tile Legend</h3>
      <div class="legend-grid">${legendMarkup}</div>
    </section>`,
  ].join("");
}
