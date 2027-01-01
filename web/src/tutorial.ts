import { buildPreviewCardFromKind } from "./rules-helpers";
import { renderCardSvg } from "./svg-cards";
import { renderTileLegendSvg } from "./svg-board";
import { escapeHtml } from "./types";
import { ROUND_LEGEND_STEPS } from "./round-guide";

export interface TutorialSlide {
  id: string;
  title: string;
  subtitle: string;
  bullets: readonly string[];
  diagramSvg: string;
  tip?: string;
}

function getIcon(id: string, size = 22): string {
  const step = ROUND_LEGEND_STEPS.find((s) => s.id === id);
  if (!step) return "";
  return step.iconSvg.replace(/width="26" height="26"/g, `width="${size}" height="${size}"`);
}

function renderGoalDiagramSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 190" class="tutorial-svg" role="img" aria-label="Robot path from spawn through conveyors and energy pad to checkpoints 1, 2, and 3">
    <defs>
      <linearGradient id="tut-goal-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0d1726"/>
        <stop offset="100%" stop-color="#09101a"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="556" height="186" rx="12" fill="url(#tut-goal-bg)" stroke="#243a59" stroke-width="2"/>
    <g transform="translate(26 30)">
      <!-- Grid tiles -->
      <rect x="0" y="34" width="66" height="66" rx="8" fill="#132238" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="5 3"/>
      <text x="33" y="24" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="800" fill="#7dd3fc">SPAWN</text>

      <rect x="86" y="34" width="66" height="66" rx="8" fill="#0f3a5d" stroke="#38bdf8" stroke-width="1.5"/>
      <polygon points="108,52 126,67 108,82 115,67" fill="#7dd3fc"/>
      <polygon points="122,52 140,67 122,82 129,67" fill="#7dd3fc" opacity="0.75"/>
      <text x="119" y="24" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="700" fill="#94a3b8">BELT</text>

      <rect x="172" y="34" width="66" height="66" rx="8" fill="#2e2208" stroke="#f59e0b" stroke-width="2.2"/>
      <polygon points="205,43 227,67 205,91 183,67" fill="#d97706" stroke="#fef3c7" stroke-width="1.6"/>
      <text x="205" y="73" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" font-weight="900" fill="#0c121b">1</text>
      <text x="205" y="24" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="800" fill="#fde68a">CP 1</text>

      <rect x="258" y="34" width="66" height="66" rx="8" fill="#062c22" stroke="#10b981" stroke-width="2"/>
      <polygon points="294,45 278,69 289,69 286,87 303,63 292,63" fill="#6ee7b7"/>
      <text x="291" y="24" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="800" fill="#6ee7b7">+1E</text>

      <rect x="344" y="34" width="66" height="66" rx="8" fill="#2e2208" stroke="#f59e0b" stroke-width="2.2"/>
      <polygon points="377,43 399,67 377,91 355,67" fill="#d97706" stroke="#fef3c7" stroke-width="1.6"/>
      <text x="377" y="73" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" font-weight="900" fill="#0c121b">2</text>
      <text x="377" y="24" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="800" fill="#fde68a">CP 2</text>

      <rect x="430" y="34" width="76" height="66" rx="8" fill="#3a2907" stroke="#fbbf24" stroke-width="2.8"/>
      <polygon points="468,42 493,67 468,92 443,67" fill="#f59e0b" stroke="#fffbeb" stroke-width="2"/>
      <text x="468" y="73" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" font-weight="900" fill="#0c121b">3</text>
      <text x="468" y="24" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="900" fill="#fef08a">WIN!</text>

      <!-- Robot token on spawn -->
      <g transform="translate(8 42)">
        <polygon points="25,7 41,15 41,35 25,43 9,35 9,15" fill="#0ea5e9" stroke="#bae6fd" stroke-width="2.2"/>
        <polygon points="45,25 32,17 35,25 32,33" fill="#ffffff" stroke="#082f49" stroke-width="1"/>
        <circle cx="24" cy="25" r="7" fill="#082f49" stroke="#bae6fd" stroke-width="1.2"/>
        <text x="24" y="29" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9.5" font-weight="900" fill="#fff">P1</text>
      </g>

      <!-- Connecting dashed arrows -->
      <path d="M 68 67 L 83 67" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/>
      <polygon points="86,67 79,62 79,72" fill="#38bdf8"/>
      <path d="M 154 67 L 169 67" stroke="#fde68a" stroke-width="2.5" stroke-linecap="round"/>
      <polygon points="172,67 165,62 165,72" fill="#fde68a"/>
      <path d="M 240 67 L 255 67" stroke="#6ee7b7" stroke-width="2.5" stroke-linecap="round"/>
      <polygon points="258,67 251,62 251,72" fill="#6ee7b7"/>
      <path d="M 326 67 L 341 67" stroke="#fde68a" stroke-width="2.5" stroke-linecap="round"/>
      <polygon points="344,67 337,62 337,72" fill="#fde68a"/>
      <path d="M 412 67 L 427 67" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round"/>
      <polygon points="430,67 423,62 423,72" fill="#fbbf24"/>

      <!-- Legend bar underneath -->
      <rect x="0" y="118" width="506" height="30" rx="7" fill="#111b2a" stroke="#22324a" stroke-width="1"/>
      <circle cx="20" cy="133" r="6" fill="#f59e0b"/>
      <text x="33" y="137" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="700" fill="#e2e8f0">Must tag in order (1 → 2 → 3) at the END of any register (step 2.7)</text>
    </g>
  </svg>`;
}

function renderProgramDiagramSvg(): string {
  const kinds = ["move2", "turn_right", "move1", "power_up", "again"] as const;
  const slots = kinds
    .map((k, idx) => {
      const card = buildPreviewCardFromKind(k, 8100 + idx);
      if (!card) return "";
      const svg = renderCardSvg(card, { slotIndex: idx, compact: true, hidePriority: true })
        .replace(/<svg [^>]+>/, `<svg x="${16 + idx * 106}" y="22" width="96" height="114" viewBox="0 0 120 140">`);
      return svg;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 190" class="tutorial-svg" role="img" aria-label="Five programmed registers R1 through R5 with cards slotted in order">
    <rect x="2" y="2" width="556" height="186" rx="12" fill="#0b1320" stroke="#243a59" stroke-width="2"/>
    ${slots}
    <g transform="translate(16 146)">
      <rect x="0" y="0" width="528" height="30" rx="7" fill="#111e30" stroke="#1e3a5f" stroke-width="1.2"/>
      <text x="264" y="19" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="700" fill="#bae6fd">Draw up to 9 cards → Slot 5 into R1–R5 → Click Lock Program</text>
    </g>
  </svg>`;
}

function renderRoundOrderDiagramSvg(): string {
  const steps = [
    { id: "programming", code: "1", label: "Program", color: "#38bdf8" },
    { id: "priority", code: "2.1", label: "Priority", color: "#38bdf8" },
    { id: "card", code: "2.2", label: "Cards", color: "#7dd3fc" },
    { id: "express_conveyor", code: "2.3a", label: "Express", color: "#38bdf8" },
    { id: "all_conveyor", code: "2.3b", label: "All Belts", color: "#94a3b8" },
    { id: "push_panel", code: "2.4", label: "Pushers", color: "#f59e0b" },
    { id: "gear", code: "2.5", label: "Gears", color: "#f59e0b" },
    { id: "board_laser", code: "2.6a", label: "Board Lsr", color: "#ef4444" },
    { id: "robot_laser", code: "2.6b", label: "Bot Lsr", color: "#38bdf8" },
    { id: "energy_checkpoint", code: "2.7", label: "E & CP", color: "#10b981" },
    { id: "cleanup", code: "3", label: "Cleanup", color: "#f59e0b" },
  ];

  const row1 = steps.slice(0, 6);
  const row2 = steps.slice(6);

  const renderTile = (s: (typeof steps)[number], x: number, y: number, w: number) => {
    const icon = getIcon(s.id, 24).replace(/<svg [^>]+>/, `<svg x="${x + w / 2 - 12}" y="${y + 8}" width="24" height="24" viewBox="0 0 28 28">`);
    const safeIcon =
      s.id === "priority" || s.id === "express_conveyor" || s.id === "all_conveyor" || s.id === "push_panel" || s.id === "gear" || s.id === "energy_checkpoint"
        ? getIcon(s.id, 24).replace(/<svg [^>]+>/, `<svg x="${x + w / 2 - 12}" y="${y + 8}" width="24" height="24" viewBox="0 0 64 64">`)
        : icon;
    return `<g>
      <rect x="${x}" y="${y}" width="${w}" height="62" rx="8" fill="#121e2e" stroke="${s.color}" stroke-width="1.5"/>
      ${safeIcon}
      <text x="${x + w / 2}" y="${y + 44}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9.5" font-weight="900" fill="${s.color}">${s.code}</text>
      <text x="${x + w / 2}" y="${y + 56}" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="9.5" font-weight="700" fill="#e2e8f0">${s.label}</text>
    </g>`;
  };

  const r1Markup = row1
    .map((s, i) => {
      const x = 16 + i * 89;
      const arrow =
        i < row1.length - 1
          ? `<polygon points="${x + 86},51 ${x + 80},46 ${x + 80},56" fill="#475569"/>`
          : "";
      return renderTile(s, x, 20, 76) + arrow;
    })
    .join("");

  const r2Markup = row2
    .map((s, i) => {
      const x = 44 + i * 96;
      const arrow =
        i < row2.length - 1
          ? `<polygon points="${x + 90},133 ${x + 84},128 ${x + 84},138" fill="#475569"/>`
          : "";
      return renderTile(s, x, 102, 80) + arrow;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 190" class="tutorial-svg" role="img" aria-label="Round order progression from step 1 through step 2.7 to step 3 cleanup">
    <rect x="2" y="2" width="556" height="186" rx="12" fill="#0b1320" stroke="#243a59" stroke-width="2"/>
    ${r1Markup}
    <path d="M 499 84 L 499 93 L 84 93 L 84 100" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.65"/>
    <polygon points="84,102 79,95 89,95" fill="#38bdf8" opacity="0.8"/>
    ${r2Markup}
    <text x="280" y="180" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10.5" font-weight="700" fill="#94a3b8">Steps 2.1 – 2.7 repeat for every register (R1 → R5) before Cleanup (3)</text>
  </svg>`;
}

function renderFaultsDiagramSvg(): string {
  const faultKinds = ["glitch", "short_circuit", "reboot_fault", "feedback_loop"] as const;
  const cards = faultKinds
    .map((k, idx) => {
      const card = buildPreviewCardFromKind(k, 8200 + idx);
      if (!card) return "";
      return renderCardSvg(card, { compact: true, hidePriority: true })
        .replace(/<svg [^>]+>/, `<svg x="${18 + idx * 108}" y="18" width="96" height="114" viewBox="0 0 120 140">`);
    })
    .join("");

  const rebootTile = renderTileLegendSvg("reboot", 54).replace(
    /<svg [^>]+>/,
    `<svg x="466" y="34" width="54" height="54" viewBox="0 0 64 64">`,
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 190" class="tutorial-svg" role="img" aria-label="Four Fault cards and Reboot Pad recovery">
    <rect x="2" y="2" width="556" height="186" rx="12" fill="#120b14" stroke="#4c1d32" stroke-width="2"/>
    ${cards}
    <rect x="454" y="18" width="84" height="114" rx="10" fill="#1c2331" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="5 3"/>
    ${rebootTile}
    <text x="496" y="106" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9.5" font-weight="900" fill="#fde68a">REBOOT</text>
    <text x="496" y="121" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="8.5" font-weight="700" fill="#fda4af">+2 Faults</text>

    <g transform="translate(18 144)">
      <rect x="0" y="0" width="524" height="32" rx="7" fill="#1f1120" stroke="#f43f5e" stroke-width="1.2"/>
      <text x="262" y="20" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.2" font-weight="700" fill="#fecdd3">Faults MUST be slotted! Spend 1 Energy to Purge any Fault or jammed Short Circuit.</text>
    </g>
  </svg>`;
}

function renderModesDiagramSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 190" class="tutorial-svg" role="img" aria-label="Play modes showing Big Screen TV, Phone Controller, and Custom Maps sharing">
    <rect x="2" y="2" width="556" height="186" rx="12" fill="#0b1320" stroke="#243a59" stroke-width="2"/>

    <!-- Big Screen TV -->
    <g transform="translate(22 26)">
      <rect x="0" y="0" width="154" height="96" rx="8" fill="#101e30" stroke="#38bdf8" stroke-width="2.2"/>
      <rect x="8" y="8" width="138" height="72" rx="4" fill="#09111c"/>
      <!-- Tiny grid preview -->
      <rect x="18" y="16" width="118" height="56" rx="3" fill="#162234" stroke="#2c4464" stroke-width="1"/>
      <circle cx="48" cy="44" r="7" fill="#0ea5e9"/>
      <polygon points="94,30 107,44 94,58 81,44" fill="#f59e0b"/>
      <line x1="56" y1="44" x2="80" y2="44" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4 3"/>
      <rect x="52" y="96" width="50" height="8" rx="3" fill="#334155"/>
      <text x="77" y="124" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="800" fill="#bae6fd">Big Screen TV</text>
      <text x="77" y="139" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="9.5" fill="#94a3b8">Arena + Live Replay</text>
    </g>

    <!-- Phone Controller -->
    <g transform="translate(224 20)">
      <rect x="16" y="0" width="80" height="108" rx="11" fill="#111d2e" stroke="#10b981" stroke-width="2.2"/>
      <rect x="24" y="12" width="64" height="82" rx="4" fill="#09101a"/>
      <rect x="30" y="20" width="52" height="16" rx="3" fill="#10b981" opacity="0.25" stroke="#10b981" stroke-width="1"/>
      <rect x="30" y="42" width="15" height="22" rx="2" fill="#0ea5e9"/>
      <rect x="48" y="42" width="15" height="22" rx="2" fill="#f59e0b"/>
      <rect x="66" y="42" width="15" height="22" rx="2" fill="#38bdf8"/>
      <rect x="30" y="70" width="52" height="16" rx="4" fill="#10b981"/>
      <circle cx="56" cy="100" r="2.6" fill="#475569"/>
      <text x="56" y="130" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="800" fill="#a7f3d0">Phone Controller</text>
      <text x="56" y="145" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="9.5" fill="#94a3b8">Secret Hand + Lock</text>
    </g>

    <!-- Custom Maps Workshop -->
    <g transform="translate(384 26)">
      <rect x="0" y="0" width="154" height="96" rx="8" fill="#161b2e" stroke="#a78bfa" stroke-width="2.2"/>
      <rect x="12" y="12" width="130" height="44" rx="4" fill="#0c1220" stroke="#4c1d95" stroke-width="1"/>
      <g fill="#253654">
        <rect x="18" y="18" width="18" height="14" rx="2"/>
        <rect x="40" y="18" width="18" height="14" rx="2" fill="#0f3a5d"/>
        <rect x="62" y="18" width="18" height="14" rx="2" fill="#2e2208"/>
        <rect x="84" y="18" width="18" height="14" rx="2"/>
        <rect x="106" y="18" width="18" height="14" rx="2" fill="#062c22"/>
        <rect x="18" y="36" width="18" height="14" rx="2"/>
        <rect x="40" y="36" width="18" height="14" rx="2"/>
        <rect x="62" y="36" width="18" height="14" rx="2" fill="#450a0a"/>
        <rect x="84" y="36" width="18" height="14" rx="2" fill="#1f2c3f"/>
        <rect x="106" y="36" width="18" height="14" rx="2"/>
      </g>
      <rect x="12" y="64" width="130" height="22" rx="4" fill="#1f1538" stroke="#a78bfa" stroke-width="1"/>
      <text x="77" y="79" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9.5" font-weight="800" fill="#ddd6fe">GOATMAP1:…</text>
      <text x="77" y="124" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="800" fill="#ddd6fe">Custom Maps</text>
      <text x="77" y="139" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="9.5" fill="#94a3b8">Build, Share &amp; Vote</text>
    </g>

    <!-- Arrows between modes -->
    <path d="M 182 74 L 228 74" stroke="#64748b" stroke-width="2" stroke-dasharray="4 3"/>
    <polygon points="232,74 225,69 225,79" fill="#64748b"/>
    <path d="M 332 74 L 378 74" stroke="#64748b" stroke-width="2" stroke-dasharray="4 3"/>
    <polygon points="382,74 375,69 375,79" fill="#64748b"/>
  </svg>`;
}

export const TUTORIAL_SLIDES: readonly TutorialSlide[] = [
  {
    id: "goal",
    title: "Goal & Checkpoints",
    subtitle: "Race your robot across the factory floor and tag every checkpoint in numerical order.",
    diagramSvg: renderGoalDiagramSvg(),
    bullets: [
      "Start on your assigned Spawn Bay and race to Checkpoint 1 → 2 → 3 (or higher on larger arenas).",
      "Checkpoints only count when you END a register standing on your next number (sub-step 2.7).",
      "Landing on Energy Pads grants +1 Energy to purge Faults, overclock your hand, or sabotage rivals.",
      "You can push other robots — and they can push you into pits, belts, or lasers!",
    ],
    tip: "Turn order starts randomized on Round 1 and rotates who goes #1 FIRST each new round.",
  },
  {
    id: "program",
    title: "Program 5 Registers",
    subtitle: "Every round starts with a simultaneous 5-card programming phase.",
    diagramSvg: renderProgramDiagramSvg(),
    bullets: [
      "Draw up to 9 cards from your personal deck (your discard reshuffles automatically when empty).",
      "Slot 5 cards into Registers R1–R5 in the exact order you want your robot to run them.",
      "Click Lock Program when ready. Bots lock automatically once you confirm your plan.",
      "Higher card priority is great to keep in mind, and move order badges (#1 gold) show turn order live.",
    ],
    tip: "Stuck with a bad hand? Spend 2 Energy on Overclock Draw for 1 extra card before locking.",
  },
  {
    id: "round_order",
    title: "Factory Round Order",
    subtitle: "The factory executes every single register in a strict, deterministic sequence.",
    diagramSvg: renderRoundOrderDiagramSvg(),
    bullets: [
      "Phase 1 (Programming): All players quietly build their 5-card program.",
      "Phase 2 (Activation): Repeat R1 through R5 — 2.1 Turn Order → 2.2 Cards → 2.3a/b Conveyors → 2.4 Pushers → 2.5 Gears → 2.6a/b Lasers → 2.7 Energy & CP.",
      "Express (blue) belts move TWICE per register (2.3a alone, then 2.3b with standard belts).",
      "Phase 3 (Cleanup): Discard played & unplayed cards, clear Reboot status, and deal the next round.",
    ],
    tip: "Watch the left-side Round Order legend during replay — it lights up every active sub-step live.",
  },
  {
    id: "faults",
    title: "Faults, Reboots & Short Circuits",
    subtitle: "Lasers, pits, and sabotages fill your deck with mandatory Fault cards.",
    diagramSvg: renderFaultsDiagramSvg(),
    bullets: [
      "Glitch swaps out on reveal for the top card of your deck — expect surprises!",
      "Short Circuit is a class of 8 wild faults (like Runaway Surge: Fwd 5 or Stutter Step: Fwd 3 → Right → Back 1) that jam face-up in that register so you can plan around them.",
      "Reboot Fault triggers an immediate Reboot: clear remaining registers, warp to the Reboot Pad, and draw 2 Faults.",
      "Feedback Loop arcs +1 Glitch to every active robot within a 3-tile diamond and executes your top card.",
    ],
    tip: "Overwhelmed by Faults? Click Power Down (Shutdown) during Programming to clear ALL Faults and sit out one round!",
  },
  {
    id: "modes",
    title: "Play Modes & Custom Maps",
    subtitle: "Play solo against bots, host a living-room Jackbox match, or build your own arena.",
    diagramSvg: renderModesDiagramSvg(),
    bullets: [
      "Classic Mode puts the arena, controls, and hand together on one screen for solo or desktop play.",
      "Big Screen + Phone Mode shows the arena & live replay on TV while players lock secret hands on their phones.",
      "Stream Delay (0–10s) prevents broadcast viewers from seeing reveals before the host TV finishes playing.",
      "Visit Custom Maps & Editor (/maps) to design arenas, vote on community builds, or paste GOATMAP1: strings.",
    ],
    tip: "Custom maps stay online automatically while players keep playing or voting on them (5-day unused TTL).",
  },
];

export const TUTORIAL_SLIDE_COUNT = TUTORIAL_SLIDES.length;

function clampSlideIndex(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(TUTORIAL_SLIDE_COUNT - 1, Math.trunc(raw)));
}

export function renderTutorialDialogHtml(stepIndex: number): string {
  const idx = clampSlideIndex(stepIndex);
  const slide = TUTORIAL_SLIDES[idx];
  const isFirst = idx === 0;
  const isLast = idx === TUTORIAL_SLIDE_COUNT - 1;

  const pipsHtml = TUTORIAL_SLIDES.map((s, i) => {
    const cls = ["tutorial-pip"];
    if (i === idx) cls.push("is-active");
    else if (i < idx) cls.push("is-done");
    return `<button type="button" class="${cls.join(" ")}" data-action="tutorial-goto" data-step="${i}" aria-label="Step ${i + 1}: ${escapeHtml(s.title)}"${i === idx ? ' aria-current="step"' : ""}>${i + 1}</button>`;
  }).join("");

  const bulletsHtml = slide.bullets
    .map((b) => `<li>${escapeHtml(b)}</li>`)
    .join("");

  const tipHtml = slide.tip
    ? `<p class="tutorial-tip"><strong>Pro Tip:</strong> ${escapeHtml(slide.tip)}</p>`
    : "";

  const nextBtnHtml = isLast
    ? `<button type="button" class="btn btn-primary" data-action="tutorial-close">Done</button>`
    : `<button type="button" class="btn btn-primary" data-action="tutorial-next">Next →</button>`;

  return `<div class="tutorial-content" data-slide-id="${escapeHtml(slide.id)}" data-slide-index="${idx}">
    <div class="tutorial-header">
      <div class="tutorial-header-meta">
        <span class="tag tag-host">Tutorial</span>
        <span class="tutorial-step-counter">Step ${idx + 1} of ${TUTORIAL_SLIDE_COUNT}</span>
      </div>
      <div class="tutorial-pips" role="tablist" aria-label="Tutorial steps">${pipsHtml}</div>
    </div>

    <div class="tutorial-body">
      <h2 class="tutorial-title">${escapeHtml(slide.title)}</h2>
      <p class="tutorial-subtitle">${escapeHtml(slide.subtitle)}</p>
      <div class="tutorial-diagram">${slide.diagramSvg}</div>
      <ul class="tutorial-bullets">${bulletsHtml}</ul>
      ${tipHtml}
    </div>

    <div class="tutorial-footer">
      <button type="button" class="btn btn-secondary" data-action="tutorial-prev"${isFirst ? " disabled" : ""}>← Back</button>
      <span class="tutorial-footer-hint">Use ← / → arrow keys</span>
      ${nextBtnHtml}
    </div>
  </div>`;
}
