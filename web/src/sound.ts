import { escapeHtml, type StepEventView } from "./types";

export type SoundCue =
  | "ui_click"
  | "card_lock"
  | "card_reveal"
  | "robot_move"
  | "robot_turn"
  | "conveyor"
  | "gear"
  | "push_panel"
  | "wall_bump"
  | "laser"
  | "fault"
  | "fall_reboot"
  | "energy"
  | "checkpoint"
  | "win";

export interface SfxPackCredit {
  id: string;
  name: string;
  author: string;
  license: string;
  spdx: string;
  license_url: string;
  source_url: string;
  notes?: string;
}

export interface SfxCueCredit {
  id: SoundCue;
  file: string;
  label: string;
  pack_id: string;
  original_file: string;
  bytes: number;
}

export interface OriginalAssetCredit {
  name: string;
  author: string;
  notes?: string;
}

export interface SfxCreditsManifest {
  updated: string;
  format: string;
  packs: SfxPackCredit[];
  cues: SfxCueCredit[];
  original_assets?: OriginalAssetCredit[];
}

export const AUDIO_STORAGE_KEY = "codecardarena.audio.v1";
const DEFAULT_VOLUME = 0.55;
const CUE_DEBOUNCE_MS = 45;

export function clampVolume(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, raw));
}

export function isWallBumpEvent(ev: StepEventView | null): boolean {
  if (!ev || ev.sub_step !== "card") return false;
  const lower = ev.message.toLowerCase();
  return lower.includes("blocked") || lower.includes("hits wall");
}

export function soundCueForEvent(ev: StepEventView | null): SoundCue | null {
  if (!ev) return null;
  if (isWallBumpEvent(ev)) {
    return "wall_bump";
  }
  switch (ev.sub_step) {
    case "card_reveal":
      if (
        ev.source_card_kind === "glitch" ||
        ev.source_card_kind === "short_circuit" ||
        ev.source_card_kind === "reboot_fault" ||
        ev.source_card_kind === "feedback_loop"
      ) {
        return "fault";
      }
      return "card_reveal";
    case "card": {
      switch (ev.card_kind) {
        case "move1":
        case "move2":
        case "move3":
        case "backup":
          return "robot_move";
        case "turn_left":
        case "turn_right":
        case "u_turn":
          return "robot_turn";
        case "power_up":
          return "energy";
        case "glitch":
        case "short_circuit":
        case "reboot_fault":
        case "feedback_loop":
          return "fault";
        case "again":
        default:
          return null;
      }
    }
    case "express_conveyor":
    case "all_conveyor":
      return "conveyor";
    case "gear":
      return "gear";
    case "push_panel":
      return "push_panel";
    case "board_laser":
    case "robot_laser":
      return "laser";
    case "fall_off":
      return "fall_reboot";
    case "energy_checkpoint": {
      const lower = ev.message.toLowerCase();
      if (lower.includes("wins")) return "win";
      if (lower.includes("checkpoint")) return "checkpoint";
      return "energy";
    }
    case "priority":
    case "cleanup":
    default:
      return null;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function safeExternalUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return "#";
}

export function renderCreditsDialogHtml(
  manifest: SfxCreditsManifest | null,
  isMuted: boolean,
  errorText?: string | null,
): string {
  if (errorText) {
    return `<section class="rules-section">
      <h3>Sound Effects Catalog</h3>
      <p class="empty-state">Unable to load audio credits (${escapeHtml(errorText)}).</p>
    </section>`;
  }

  if (!manifest) {
    return `<section class="rules-section">
      <h3>Sound Effects Catalog</h3>
      <p class="empty-state">Loading sound effect credits and licenses…</p>
    </section>`;
  }

  const packById = new Map<string, SfxPackCredit>();
  for (const p of manifest.packs) packById.set(p.id, p);

  const packsHtml = manifest.packs
    .map((p) => {
      const srcUrl = escapeHtml(safeExternalUrl(p.source_url));
      const licUrl = escapeHtml(safeExternalUrl(p.license_url));
      return `<article class="rule-card credit-pack-card">
        <div class="credit-pack-top">
          <h4>${escapeHtml(p.name)}</h4>
          <span class="tag tag-locked">${escapeHtml(p.spdx || p.license)}</span>
        </div>
        <p class="credit-pack-author">Author: <strong>${escapeHtml(p.author)}</strong> · ${escapeHtml(p.license)}</p>
        ${p.notes ? `<p class="credit-pack-notes">${escapeHtml(p.notes)}</p>` : ""}
        <div class="credit-pack-links">
          <a class="credit-link" href="${srcUrl}" target="_blank" rel="noopener noreferrer">Source Pack ↗</a>
          <a class="credit-link" href="${licUrl}" target="_blank" rel="noopener noreferrer">License Deed ↗</a>
        </div>
      </article>`;
    })
    .join("");

  const cuesHtml = manifest.cues
    .map((cue) => {
      const pack = packById.get(cue.pack_id);
      const packName = pack ? pack.name : cue.pack_id;
      return `<div class="credit-cue-row">
        <div class="credit-cue-main">
          <strong>${escapeHtml(cue.label)}</strong>
          <span class="credit-cue-meta">${escapeHtml(cue.file)} · ${escapeHtml(formatBytes(cue.bytes))}</span>
          <span class="credit-cue-meta">${escapeHtml(packName)} (<code>${escapeHtml(cue.original_file)}</code>)</span>
        </div>
        <button type="button" class="btn btn-sm btn-ghost credit-preview-btn" data-action="preview-sfx" data-cue="${escapeHtml(cue.id)}" aria-label="Preview ${escapeHtml(cue.label)} sound">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <polygon points="4,2 13,8 4,14" fill="currentColor"/>
          </svg>
          <span>Play</span>
        </button>
      </div>`;
    })
    .join("");

  const originals = manifest.original_assets ?? [];
  const originalsHtml =
    originals.length > 0
      ? `<section class="rules-section">
          <h3>Original Project Assets</h3>
          <div class="rules-grid">
            ${originals
              .map(
                (item) => `<article class="rule-card">
                  <h4>${escapeHtml(item.name)}</h4>
                  <p>Author: <strong>${escapeHtml(item.author)}</strong>${item.notes ? ` — ${escapeHtml(item.notes)}` : ""}</p>
                </article>`,
              )
              .join("")}
          </div>
        </section>`
      : "";

  const mutedHint = isMuted
    ? `<p class="credits-muted-note">Sound effects are currently muted — click the speaker icon in the header (or click Play to preview after unmuting).</p>`
    : "";

  return [
    `<section class="rules-section">
      <div class="credits-heading-row">
        <h3>Public Domain Sound Packs</h3>
        <span class="tag">${escapeHtml(manifest.format.toUpperCase())} · ${manifest.cues.length} Cues</span>
      </div>
      <div class="rules-grid">${packsHtml}</div>
    </section>`,
    `<section class="rules-section">
      <h3>Bundled Sound Effects</h3>
      ${mutedHint}
      <div class="credit-cues-grid">${cuesHtml}</div>
    </section>`,
    originalsHtml,
    `<section class="rules-section">
      <div class="credits-doc-row">
        <span>Full attribution file:</span>
        <a class="credit-link" href="/THIRD_PARTY_LICENSES.md" target="_blank" rel="noopener noreferrer">THIRD_PARTY_LICENSES.md ↗</a>
      </div>
    </section>`,
  ].join("");
}

export interface AudioPrefs {
  muted: boolean;
  volume: number;
}

export function loadAudioPrefs(storage: Pick<Storage, "getItem"> | null | undefined): AudioPrefs {
  try {
    const raw = storage?.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return { muted: false, volume: DEFAULT_VOLUME };
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
    return {
      muted: parsed.muted === true,
      volume: typeof parsed.volume === "number" ? clampVolume(parsed.volume) : DEFAULT_VOLUME,
    };
  } catch {
    return { muted: false, volume: DEFAULT_VOLUME };
  }
}

export function saveAudioPrefs(
  storage: Pick<Storage, "setItem"> | null | undefined,
  prefs: AudioPrefs,
): void {
  try {
    storage?.setItem(
      AUDIO_STORAGE_KEY,
      JSON.stringify({ muted: prefs.muted, volume: clampVolume(prefs.volume) }),
    );
  } catch {
    // Ignore storage failures
  }
}

type AudioContextCtor = new () => AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export class SoundEngine {
  private muted: boolean;
  private volume: number;
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private manifest: SfxCreditsManifest | null = null;
  private manifestPromise: Promise<SfxCreditsManifest | null> | null = null;
  private buffers = new Map<SoundCue, AudioBuffer>();
  private loadingBuffers = new Map<SoundCue, Promise<AudioBuffer | null>>();
  private lastPlayedAt = new Map<SoundCue, number>();

  public constructor() {
    const storage = typeof window !== "undefined" ? window.localStorage : null;
    const prefs = loadAudioPrefs(storage);
    this.muted = prefs.muted;
    this.volume = prefs.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncGain();
    if (typeof window !== "undefined") {
      saveAudioPrefs(window.localStorage, { muted: this.muted, volume: this.volume });
    }
  }

  public toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(volume: number): void {
    this.volume = clampVolume(volume);
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    this.syncGain();
    if (typeof window !== "undefined") {
      saveAudioPrefs(window.localStorage, { muted: this.muted, volume: this.volume });
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : this.volume;
      gain.connect(ctx.destination);
      this.ctx = ctx;
      this.gainNode = gain;
      return ctx;
    } catch {
      return null;
    }
  }

  private syncGain(): void {
    if (this.gainNode) {
      this.gainNode.gain.value = this.muted ? 0 : this.volume;
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        // Ignore blocked autoplay
      });
    }
    void this.loadManifest();
  }

  public getManifest(): SfxCreditsManifest | null {
    return this.manifest;
  }

  public loadManifest(): Promise<SfxCreditsManifest | null> {
    if (this.manifest) return Promise.resolve(this.manifest);
    if (this.manifestPromise) return this.manifestPromise;

    this.manifestPromise = fetch("/sfx/credits.json", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<SfxCreditsManifest>;
      })
      .then((data) => {
        this.manifest = data;
        return data;
      })
      .catch(() => {
        this.manifestPromise = null;
        return null;
      });
    return this.manifestPromise;
  }

  private async loadBuffer(cue: SoundCue): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(cue);
    if (cached) return cached;

    const pending = this.loadingBuffers.get(cue);
    if (pending) return pending;

    const ctx = this.ensureContext();
    if (!ctx) return null;

    const task = this.loadManifest()
      .then(async (manifest) => {
        const entry = manifest?.cues.find((c) => c.id === cue);
        if (!entry) return null;
        const res = await fetch(`/sfx/${encodeURIComponent(entry.file)}`);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.buffers.set(cue, decoded);
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.loadingBuffers.delete(cue);
      });

    this.loadingBuffers.set(cue, task);
    return task;
  }

  public play(cue: SoundCue, force = false): void {
    if (!force && (this.muted || this.volume <= 0)) return;
    if (force && this.volume <= 0) return;

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const prev = this.lastPlayedAt.get(cue) ?? -Infinity;
    if (now - prev < CUE_DEBOUNCE_MS) return;
    this.lastPlayedAt.set(cue, now);

    const ctx = this.ensureContext();
    if (!ctx || !this.gainNode) return;

    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        // Ignore blocked autoplay
      });
    }

    const trigger = (buf: AudioBuffer) => {
      try {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        if (force && this.muted) {
          const tempGain = ctx.createGain();
          tempGain.gain.value = this.volume;
          src.connect(tempGain);
          tempGain.connect(ctx.destination);
        } else {
          src.connect(this.gainNode!);
        }
        src.start(0);
      } catch {
        // Ignore playback errors
      }
    };

    const cached = this.buffers.get(cue);
    if (cached) {
      trigger(cached);
      return;
    }

    void this.loadBuffer(cue).then((buf) => {
      if (buf && (force || !this.muted)) {
        trigger(buf);
      }
    });
  }
}

export const soundEngine = new SoundEngine();
