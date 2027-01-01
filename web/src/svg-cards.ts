import { FAULT_HINT_BY_KIND, escapeHtml, type CardKind, type CardView } from "./types";

interface CardVisualStyle {
  bgTop: string;
  bgBottom: string;
  border: string;
  accent: string;
  badgeBg: string;
  badgeText: string;
  shortTag: string;
}

function getCardStyle(kind: CardKind, isFault: boolean): CardVisualStyle {
  if (isFault) {
    return {
      bgTop: "#2c0d18",
      bgBottom: "#17070d",
      border: "#f43f5e",
      accent: "#fda4af",
      badgeBg: "#f43f5e",
      badgeText: "#1f050b",
      shortTag: "FAULT",
    };
  }
  switch (kind) {
    case "move1":
    case "move2":
    case "move3":
      return {
        bgTop: "#12263d",
        bgBottom: "#0c1826",
        border: "#38bdf8",
        accent: "#7dd3fc",
        badgeBg: "#0ea5e9",
        badgeText: "#06101b",
        shortTag: "MOVE",
      };
    case "backup":
      return {
        bgTop: "#1b2638",
        bgBottom: "#101724",
        border: "#60a5fa",
        accent: "#bfdbfe",
        badgeBg: "#3b82f6",
        badgeText: "#06101b",
        shortTag: "REV",
      };
    case "turn_left":
    case "turn_right":
    case "u_turn":
      return {
        bgTop: "#2b210c",
        bgBottom: "#171206",
        border: "#f59e0b",
        accent: "#fde68a",
        badgeBg: "#f59e0b",
        badgeText: "#1c1100",
        shortTag: "TURN",
      };
    case "power_up":
      return {
        bgTop: "#0a2a21",
        bgBottom: "#061813",
        border: "#10b981",
        accent: "#6ee7b7",
        badgeBg: "#10b981",
        badgeText: "#031c15",
        shortTag: "PWR",
      };
    case "again":
      return {
        bgTop: "#211839",
        bgBottom: "#120d22",
        border: "#a78bfa",
        accent: "#ddd6fe",
        badgeBg: "#a78bfa",
        badgeText: "#190c3b",
        shortTag: "LOOP",
      };
    default:
      return {
        bgTop: "#2c0d18",
        bgBottom: "#17070d",
        border: "#f43f5e",
        accent: "#fda4af",
        badgeBg: "#f43f5e",
        badgeText: "#1f050b",
        shortTag: "FAULT",
      };
  }
}

function renderTurnRightArc(accent: string): string {
  // Clean 240° clockwise rotational arc around pivot (60, 42)
  return [
    `<circle cx="60" cy="42" r="21" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="4 4" opacity="0.28"/>`,
    `<path d="M 41 53 A 22 22 0 1 1 81 48" fill="none" stroke="${accent}" stroke-width="7.5" stroke-linecap="round"/>`,
    `<polygon points="79,63 72,43 92,47" fill="${accent}"/>`,
    `<circle cx="60" cy="42" r="5" fill="${accent}"/>`,
  ].join("");
}

function renderCardArtwork(kind: CardKind, accent: string): string {
  switch (kind) {
    case "move1":
      return [
        `<polygon points="60,26 84,56 72,56 60,41 48,56 36,56" fill="${accent}"/>`,
        `<text x="60" y="79" text-anchor="middle" font-family="ui-monospace, monospace" font-size="18" font-weight="900" fill="${accent}">+1</text>`,
      ].join("");
    case "move2":
      return [
        `<polygon points="60,20 82,42 71,42 60,31 49,42 38,42" fill="${accent}"/>`,
        `<polygon points="60,40 82,62 71,62 60,51 49,62 38,62" fill="${accent}" opacity="0.88"/>`,
        `<text x="60" y="81" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" font-weight="900" fill="${accent}">+2</text>`,
      ].join("");
    case "move3":
      return [
        `<polygon points="60,16 80,33 70,33 60,25 50,33 40,33" fill="${accent}"/>`,
        `<polygon points="60,33 80,50 70,50 60,42 50,50 40,50" fill="${accent}" opacity="0.9"/>`,
        `<polygon points="60,50 80,67 70,67 60,59 50,67 40,67" fill="${accent}" opacity="0.78"/>`,
        `<text x="60" y="83" text-anchor="middle" font-family="ui-monospace, monospace" font-size="14" font-weight="900" fill="${accent}">+3</text>`,
      ].join("");
    case "backup":
      return [
        `<polygon points="60,72 84,42 72,42 60,57 48,42 36,42" fill="${accent}"/>`,
        `<text x="60" y="34" text-anchor="middle" font-family="ui-monospace, monospace" font-size="16" font-weight="900" fill="${accent}">-1</text>`,
      ].join("");
    case "turn_right":
      return [
        renderTurnRightArc(accent),
        `<text x="60" y="83" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="900" fill="${accent}">90° CW</text>`,
      ].join("");
    case "turn_left":
      // Exact horizontal mirror of turn_right around card center x=60
      return [
        `<g transform="translate(120 0) scale(-1 1)">${renderTurnRightArc(accent)}</g>`,
        `<text x="60" y="83" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="900" fill="${accent}">90° CCW</text>`,
      ].join("");
    case "u_turn":
      return [
        `<path d="M 41 62 V 39 A 19 19 0 0 1 79 39 V 50" fill="none" stroke="${accent}" stroke-width="7.5" stroke-linecap="round"/>`,
        `<polygon points="79,65 67,47 91,47" fill="${accent}"/>`,
        `<circle cx="60" cy="42" r="4.5" fill="${accent}"/>`,
        `<text x="60" y="83" text-anchor="middle" font-family="ui-monospace, monospace" font-size="12" font-weight="900" fill="${accent}">180°</text>`,
      ].join("");
    case "power_up":
      return [
        `<polygon points="60,16 86,31 86,61 60,76 34,61 34,31" fill="none" stroke="${accent}" stroke-width="3.5"/>`,
        `<polygon points="64,22 44,49 59,49 55,70 76,43 61,43" fill="${accent}"/>`,
      ].join("");
    case "again":
      return [
        `<path d="M 40 36 A 22 22 0 1 1 36 56" fill="none" stroke="${accent}" stroke-width="7" stroke-linecap="round"/>`,
        `<polygon points="31,24 52,32 34,46" fill="${accent}"/>`,
        `<text x="60" y="53" text-anchor="middle" font-family="ui-monospace, monospace" font-size="14" font-weight="900" fill="${accent}">x2</text>`,
      ].join("");
    case "glitch":
      return [
        `<polyline points="26,52 38,52 45,28 54,68 64,24 72,62 79,40 94,40" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<circle cx="60" cy="46" r="24" fill="none" stroke="#f43f5e" stroke-width="2" stroke-dasharray="5 4"/>`,
      ].join("");
    case "short_circuit":
      return [
        `<polyline points="46,18 32,46 47,46 38,74" fill="none" stroke="${accent}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="78,18 64,46 79,46 70,74" fill="none" stroke="${accent}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<line x1="28" y1="76" x2="92" y2="76" stroke="#f43f5e" stroke-width="3" stroke-dasharray="6 4"/>`,
      ].join("");
    case "reboot_fault":
      return [
        `<polygon points="60,18 90,72 30,72" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linejoin="round"/>`,
        `<line x1="60" y1="36" x2="60" y2="54" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>`,
        `<circle cx="60" cy="63" r="3.6" fill="${accent}"/>`,
      ].join("");
    case "feedback_loop":
      return [
        `<circle cx="60" cy="46" r="26" fill="none" stroke="#f43f5e" stroke-width="2.5" stroke-dasharray="4 3"/>`,
        `<circle cx="60" cy="46" r="17" fill="none" stroke="${accent}" stroke-width="3.2"/>`,
        `<circle cx="60" cy="46" r="8" fill="${accent}"/>`,
        `<line x1="60" y1="12" x2="60" y2="21" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`,
        `<line x1="60" y1="71" x2="60" y2="80" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`,
        `<line x1="26" y1="46" x2="35" y2="46" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`,
        `<line x1="85" y1="46" x2="94" y2="46" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`,
      ].join("");
  }
}

export interface CardRenderOptions {
  slotIndex?: number;
  compact?: boolean;
  hidePriority?: boolean;
  jammed?: boolean;
}

function renderShortCircuitStepsBox(detail: string, accent: string, compact: boolean): string {
  const steps = detail
    .split("→")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (steps.length === 0) {
    return renderCardArtwork("short_circuit", accent);
  }
  const boxY = compact ? 13 : 16;
  const boxH = compact ? 62 : 66;
  const lineFont = steps.length === 1 ? "13.5" : steps.length === 2 ? "11" : "9.8";
  const lineStep = steps.length === 1 ? 0 : steps.length === 2 ? 20 : 16;
  const startY = boxY + boxH / 2 - ((steps.length - 1) * lineStep) / 2;

  const lines = steps.map((step, i) => {
    const y = startY + i * lineStep;
    const prefix = i > 0 ? "→ " : "";
    return `<text x="60" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace, monospace" font-size="${lineFont}" font-weight="900" fill="#ffe4e6">${escapeHtml(`${prefix}${step.toUpperCase()}`)}</text>`;
  });

  return [
    `<rect x="10" y="${boxY}" width="100" height="${boxH}" rx="6" fill="#1b0710" stroke="#f43f5e" stroke-width="1.6"/>`,
    `<polyline points="20,${boxY + 7} 16,${boxY + 14} 20,${boxY + 14} 17,${boxY + 21}" fill="none" stroke="${accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>`,
    `<polyline points="103,${boxY + 7} 99,${boxY + 14} 103,${boxY + 14} 100,${boxY + 21}" fill="none" stroke="${accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>`,
    ...lines,
  ].join("");
}

export function renderCardSvg(card: CardView, opts: CardRenderOptions = {}): string {
  const style = getCardStyle(card.kind, card.is_fault);
  const gradId = `cg-${card.kind}-${card.id}`;
  const isShortCircuit = card.kind === "short_circuit";
  const scDetail = isShortCircuit && card.detail ? card.detail.trim() : "";
  const slotBadge = opts.jammed
    ? `<rect x="8" y="8" width="38" height="17" rx="4" fill="#f43f5e"/><text x="27" y="20" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9.5" font-weight="900" fill="#ffffff">JAM</text>`
    : opts.slotIndex !== undefined
      ? `<rect x="8" y="8" width="28" height="17" rx="4" fill="#38bdf8"/><text x="22" y="20" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10.5" font-weight="900" fill="#06101b">R${opts.slotIndex + 1}</text>`
      : `<rect x="8" y="8" width="44" height="16" rx="3" fill="${style.badgeBg}"/><text x="30" y="19.5" text-anchor="middle" font-family="ui-monospace, monospace" font-size="8.6" font-weight="900" fill="${style.badgeText}">${style.shortTag}</text>`;

  const priorityBadge = opts.hidePriority
    ? ""
    : !card.is_fault
      ? `<rect x="76" y="8" width="36" height="17" rx="4" fill="#090e16" stroke="${style.border}" stroke-width="1"/><text x="94" y="20" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9.5" font-weight="800" fill="${style.accent}">${card.priority}</text>`
      : `<rect x="80" y="8" width="32" height="17" rx="4" fill="#090e16" stroke="#f43f5e" stroke-width="1"/><text x="96" y="20" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9" font-weight="800" fill="#fda4af">ERR</text>`;

  const hint = card.is_fault
    ? isShortCircuit
      ? scDetail.length > 0
        ? "SHORT CIRCUIT"
        : FAULT_HINT_BY_KIND.short_circuit ?? "Fault card"
      : FAULT_HINT_BY_KIND[card.kind] ?? "Fault card"
    : "";
  const footerHeight = card.is_fault ? 34 : 26;
  const viewH = opts.compact ? 140 : 152;
  const titleY = card.is_fault ? viewH - 22 : viewH - 12;
  const titleFontSize =
    card.name.length > 16 ? "9" : card.name.length > 12 ? "10.2" : "12";
  const artwork =
    isShortCircuit && scDetail.length > 0
      ? renderShortCircuitStepsBox(scDetail, style.accent, opts.compact === true)
      : renderCardArtwork(card.kind, style.accent);
  const svgTitle = isShortCircuit && scDetail.length > 0
    ? `<title>${escapeHtml(`${card.name} — Short Circuit: ${scDetail}`)}</title>`
    : "";
  const ariaLabel = isShortCircuit && scDetail.length > 0
    ? `${card.name} card (Short Circuit: ${scDetail})`
    : `${card.name} card${card.is_fault ? " (Fault)" : `, priority ${card.priority}`}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 ${viewH}" role="img" aria-label="${escapeHtml(ariaLabel)}">`,
    svgTitle,
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${style.bgTop}"/><stop offset="100%" stop-color="${style.bgBottom}"/></linearGradient></defs>`,
    `<rect x="2" y="2" width="116" height="${viewH - 4}" rx="9" fill="url(#${gradId})" stroke="${style.border}" stroke-width="2.5"/>`,
    `<rect x="7" y="7" width="106" height="${viewH - 14}" rx="6" fill="none" stroke="${style.border}" stroke-width="0.7" opacity="0.35"/>`,
    slotBadge,
    priorityBadge,
    `<g transform="translate(0 ${opts.compact ? 18 : 22})">${artwork}</g>`,
    `<rect x="4" y="${viewH - footerHeight - 4}" width="112" height="${footerHeight}" rx="5" fill="#080d14" opacity="0.82"/>`,
    `<text x="60" y="${titleY}" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="${titleFontSize}" font-weight="800" fill="#edf2f7">${escapeHtml(card.name)}</text>`,
    card.is_fault
      ? `<text x="60" y="${viewH - 9}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="7.3" font-weight="700" fill="#fda4af">${escapeHtml(hint)}</text>`
      : "",
    `</svg>`,
  ].join("");
}
