import { ApiError, defaultApi } from "./api";
import { BoardAnimator } from "./board-animator";
import {
  adjustExistingTileAt,
  applyEditorTool,
  boardViewToCustomMapPayload,
  createStarterCustomMap,
  decodeCustomMapString,
  deleteSavedLocalMap,
  encodeCustomMapString,
  invertPushRegisters,
  isSavedLocalMapPlayable,
  loadSavedLocalMaps,
  persistSavedLocalMaps,
  renderEditorGhostMarkup,
  renderMapsWorkshopHtml,
  resizeCustomMap,
  savedLocalMapToBoardView,
  stepEditorWheel,
  upsertSavedLocalMap,
  type EditorTool,
  type MapsSortMode,
  type MapsTab,
  type SavedLocalMap,
} from "./map-editor";
import {
  getSubStepLabel,
  renderRoundOrderLegendHtml,
  renderRulesDialogBodyHtml,
} from "./round-guide";
import { landingPathForPage, parseLandingRoute, type LandingPage } from "./routing";
import {
  buildPreviewCardFromKind,
  buildSubmissionCardIds,
  clampStreamDelaySec,
  countSlottedHandCards,
  emptyRegisterSlots,
  formatTurnOrderText,
  getMandatoryFaultStatus,
  getPlaybackStepDelayMs,
  getVisibleNarrationEvents,
  nextPlaybackSpeed,
  reconcileRegisterSlots,
  shouldRevealWinner,
  sortPlayersByTurnOrder,
  toggleHandCardInSlots,
  type PlaybackSpeed,
  type RegisterSlots,
} from "./rules-helpers";
import { renderBoardPreviewSvg, renderBoardSvg, renderPlayerBadgeSvg } from "./svg-board";
import { renderCardSvg } from "./svg-cards";
import { renderQrSvg } from "./svg-qr";
import { renderCreditsDialogHtml, soundCueForEvent, soundEngine } from "./sound";
import { renderTutorialDialogHtml, TUTORIAL_SLIDE_COUNT } from "./tutorial";
import {
  escapeHtml,
  type BoardSummaryView,
  type BoardView,
  type BotAggression,
  type BotSkill,
  type CardView,
  type ClientGameView,
  type CustomMapPayload,
  type CustomMapSummaryView,
  type Dir,
  type GameMode,
  type JammedRegisterView,
  type PlayerPublicView,
  type SessionRole,
  type StepEventView,
  type StoredSession,
  type ViewMode,
} from "./types";

const SESSION_KEY = "codecardarena.session.v1";
const VOTER_ID_KEY = "goat.voter_id.v1";
const POLL_INTERVAL_MS = 700;

interface AppState {
  landingPage: LandingPage;
  startMode: GameMode;
  startSabotage: boolean;
  startStreamDelay: number;
  sabotageTargetId: number;
  boards: BoardSummaryView[];
  stockBoardCache: Record<string, BoardView>;
  boardsError: string | null;
  selectedBoardId: string;
  draftName: string;
  draftJoinCode: string;
  draftStreamCode: string;
  session: StoredSession | null;
  game: ClientGameView | null;
  selectedSlots: RegisterSlots;
  purgeMode: boolean;
  busy: boolean;
  obsMode: boolean;
  focusJoinName: boolean;
  toast: { text: string; kind: "info" | "error" | "success" } | null;
  // Playback & countdown state
  playbackActive: boolean;
  playbackIndex: number;
  playbackPlaying: boolean;
  playbackSpeed: PlaybackSpeed;
  playbackCountdownSec: number;
  controllerDelaySec: number;
  controllerResultsRevealed: boolean;
  lastPlayedRoundNum: number;
  controlsDrawerOpen: boolean;
  // Tutorial & Custom Maps Workshop state
  tutorialStep: number;
  voterId: string;
  customMaps: CustomMapSummaryView[];
  savedMaps: SavedLocalMap[];
  mapsLoading: boolean;
  mapsError: string | null;
  mapsNotice: string | null;
  mapsTab: MapsTab;
  mapsSearch: string;
  mapsSort: MapsSortMode;
  editorMap: CustomMapPayload;
  editorLocalId: string | null;
  editorHoverCell: { x: number; y: number } | null;
  editorTool: EditorTool;
  editorDir: Dir;
  editorParam: number;
  editorPushRegs: number[];
  editorString: string;
  editorBusy: boolean;
}

function getOrCreateVoterId(): string {
  try {
    const existing = window.localStorage.getItem(VOTER_ID_KEY);
    if (existing && existing.trim().length > 0) return existing.trim();
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VOTER_ID_KEY, generated);
    return generated;
  } catch {
    return `v_${Date.now().toString(36)}`;
  }
}

const state: AppState = {
  landingPage: "home",
  startMode: "stream",
  startSabotage: false,
  startStreamDelay: 0,
  sabotageTargetId: 0,
  boards: [],
  stockBoardCache: {},
  boardsError: null,
  selectedBoardId: "assembly_line",
  draftName: "",
  draftJoinCode: "",
  draftStreamCode: "",
  session: null,
  game: null,
  selectedSlots: emptyRegisterSlots(),
  purgeMode: false,
  busy: false,
  obsMode: false,
  focusJoinName: false,
  toast: null,
  playbackActive: false,
  playbackIndex: 0,
  playbackPlaying: false,
  playbackSpeed: 1,
  playbackCountdownSec: 0,
  controllerDelaySec: 0,
  controllerResultsRevealed: false,
  lastPlayedRoundNum: 0,
  controlsDrawerOpen: false,
  tutorialStep: 0,
  voterId: getOrCreateVoterId(),
  customMaps: [],
  savedMaps: loadSavedLocalMaps(),
  mapsLoading: false,
  mapsError: null,
  mapsNotice: null,
  mapsTab: "browse",
  mapsSearch: "",
  mapsSort: "votes",
  editorMap: createStarterCustomMap(10, 10),
  editorLocalId: null,
  editorHoverCell: null,
  editorTool: "conveyor",
  editorDir: "E",
  editorParam: 1,
  editorPushRegs: [1, 3, 5],
  editorString: "",
  editorBusy: false,
};

let pollTimer: number | null = null;
let playbackTimer: number | null = null;
let countdownTimer: number | null = null;
let toastTimer: number | null = null;
let mapsSearchTimer: number | null = null;

const boardAnimator = new BoardAnimator();
let mountedViewKey = "";
let lastTrayHtml = "";
let lastNarrationHtml = "";
let lastWinnerHtml = "";
let lastPlayersHtml = "";
let lastPlaybackHtml = "";
let lastFlashKey = "";
let lastNoticeHtml = "";
let lastLegendHtml = "";
let lastCaptionHtml = "";
let lastDrawerDelayHtml = "";
let lastSoundEventKey = "";
let lastNoticeSoundText = "";
let lastSlottedIndex: number | null = null;
let lastDealtRoundKey = "";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

function loadStoredSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    const role: SessionRole =
      parsed.role === "display" || parsed.role === "spectator" || parsed.role === "player"
        ? parsed.role
        : "player";
    const viewMode: ViewMode =
      parsed.viewMode === "controller" || parsed.viewMode === "full" || parsed.viewMode === "auto"
        ? parsed.viewMode
        : "auto";
    if (
      typeof parsed.code === "string" &&
      typeof parsed.playerId === "number" &&
      typeof parsed.token === "string" &&
      (parsed.token.length > 0 || role === "spectator")
    ) {
      return {
        code: parsed.code.toUpperCase(),
        playerId: parsed.playerId,
        token: parsed.token,
        name: typeof parsed.name === "string" ? parsed.name : role === "player" ? "Pilot" : "Screen",
        role,
        viewMode,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredSession(session: StoredSession | null): void {
  try {
    if (!session) {
      window.sessionStorage.removeItem(SESSION_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

function showToast(text: string, kind: "info" | "error" | "success" = "info"): void {
  if (state.obsMode && kind !== "error") return;
  state.toast = { text, kind };
  renderToast();
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    state.toast = null;
    renderToast();
  }, kind === "error" ? 5000 : 3200);
}

function renderToast(): void {
  const el = $("toast-banner");
  if (!state.toast) {
    el.hidden = true;
    el.textContent = "";
    el.className = "toast-banner";
    return;
  }
  el.hidden = false;
  el.textContent = state.toast.text;
  el.className =
    state.toast.kind === "error"
      ? "toast-banner toast-error"
      : state.toast.kind === "success"
        ? "toast-banner toast-success"
        : "toast-banner";
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

function startPolling(): void {
  stopPolling();
  pollTimer = window.setInterval(() => {
    void pollStateOnce();
  }, POLL_INTERVAL_MS);
}

function stopPlaybackTimer(): void {
  if (playbackTimer !== null) {
    window.clearTimeout(playbackTimer);
    playbackTimer = null;
  }
}

function stopCountdownTimer(): void {
  if (countdownTimer !== null) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function startPlaybackCountdown(delaySec: number): void {
  stopCountdownTimer();
  stopPlaybackTimer();
  state.playbackCountdownSec = clampStreamDelaySec(delaySec);
  if (state.playbackCountdownSec <= 0) {
    if (state.playbackActive) {
      state.playbackPlaying = true;
      schedulePlaybackTick();
    }
    return;
  }
  state.playbackPlaying = false;
  countdownTimer = window.setInterval(() => {
    if (state.playbackCountdownSec > 1) {
      state.playbackCountdownSec -= 1;
      render();
    } else {
      stopCountdownTimer();
      state.playbackCountdownSec = 0;
      if (state.playbackActive) {
        state.playbackPlaying = true;
        schedulePlaybackTick();
      }
      render();
    }
  }, 1000);
}

function startControllerDelay(delaySec: number): void {
  stopCountdownTimer();
  state.controllerDelaySec = clampStreamDelaySec(delaySec);
  if (state.controllerDelaySec <= 0) return;
  countdownTimer = window.setInterval(() => {
    if (state.controllerDelaySec > 1) {
      state.controllerDelaySec -= 1;
      render();
    } else {
      stopCountdownTimer();
      state.controllerDelaySec = 0;
      render();
    }
  }, 1000);
}

function schedulePlaybackTick(): void {
  stopPlaybackTimer();
  if (!state.playbackActive || !state.playbackPlaying || !state.game) return;
  const events = state.game.last_round_events;
  if (events.length === 0) {
    state.playbackPlaying = false;
    state.playbackActive = false;
    return;
  }
  const curEv = events[state.playbackIndex] ?? null;
  const delay = getPlaybackStepDelayMs(curEv?.sub_step, state.playbackSpeed);
  playbackTimer = window.setTimeout(() => {
    if (!state.game || !state.playbackPlaying) return;
    if (state.playbackIndex < state.game.last_round_events.length - 1) {
      state.playbackIndex += 1;
      render();
      schedulePlaybackTick();
    } else {
      // Auto-end playback cleanly after the final step finishes so Round N+1 registers open empty
      state.playbackPlaying = false;
      state.playbackActive = false;
      render();
    }
  }, delay);
}

function startRoundPlayback(autoPlay: boolean, delaySec = 0): void {
  if (!state.game || state.game.last_round_events.length === 0) return;
  stopCountdownTimer();
  state.playbackActive = true;
  state.playbackIndex = 0;
  state.lastPlayedRoundNum = state.game.last_round_num;
  if (autoPlay && delaySec > 0) {
    startPlaybackCountdown(delaySec);
  } else {
    state.playbackCountdownSec = 0;
    state.playbackPlaying = autoPlay;
    if (autoPlay) {
      schedulePlaybackTick();
    } else {
      stopPlaybackTimer();
    }
  }
}

function getGameMode(game: ClientGameView): "standard" | "stream" {
  return game.mode === "stream" ? "stream" : "standard";
}

function isDisplayScreen(session: StoredSession | null): boolean {
  return session !== null && (session.role === "display" || session.role === "spectator");
}

function canControlRoom(game: ClientGameView, session: StoredSession | null): boolean {
  if (!session) return false;
  if (session.role === "display" && game.is_display_host) return true;
  if (session.role === "player" && game.self_id >= 0 && game.self_id === game.host_id) return true;
  return false;
}

function isControllerLayout(game: ClientGameView, session: StoredSession | null): boolean {
  if (!session || session.role !== "player") return false;
  const vm = session.viewMode ?? "auto";
  if (vm === "controller") return true;
  if (vm === "full") return false;
  return getGameMode(game) === "stream";
}

function applyGameState(next: ClientGameView, isInitial = false): void {
  const prevGame = state.game;
  const prevVersion = prevGame?.version ?? -1;
  const prevPhase = prevGame?.phase ?? null;
  const prevRoundNum = prevGame?.last_round_num ?? 0;

  state.game = next;

  const nextNotice = (next.last_notice ?? "").trim();
  if (!isInitial && nextNotice.length > 0 && nextNotice !== lastNoticeSoundText) {
    soundEngine.play("fault");
  }
  lastNoticeSoundText = nextNotice;

  // Reconcile slotted card IDs (clears unconditionally across round/phase/room transitions or lock)
  state.selectedSlots = reconcileRegisterSlots(prevGame, next, state.selectedSlots);

  const self = getSelfPlayer(next);
  if (
    self?.locked ||
    next.phase !== "programming" ||
    (prevGame !== null &&
      (next.round !== prevGame.round ||
        next.last_round_num !== prevGame.last_round_num ||
        next.phase !== prevGame.phase))
  ) {
    state.purgeMode = false;
  }

  // Auto-play round activation on full board / big screen views when a new round resolves
  if (prevPhase !== next.phase && next.phase !== "finished") {
    state.controllerResultsRevealed = false;
  }
  const controllerMode = isControllerLayout(next, state.session);
  const configuredDelay = clampStreamDelaySec(next.stream_delay_sec ?? 0);
  if (!controllerMode) {
    if (next.last_round_events.length > 0 && next.last_round_num > prevRoundNum) {
      const shouldAutoPlay = !isInitial || next.phase === "finished";
      startRoundPlayback(shouldAutoPlay, shouldAutoPlay && !isInitial ? configuredDelay : 0);
    } else if (next.last_round_events.length === 0) {
      state.playbackActive = false;
      state.playbackPlaying = false;
      state.playbackCountdownSec = 0;
      state.playbackIndex = 0;
      stopPlaybackTimer();
      stopCountdownTimer();
    } else if (prevPhase !== next.phase && next.phase === "finished") {
      startRoundPlayback(true, 0);
    }
  } else if (next.last_round_events.length > 0 && next.last_round_num > prevRoundNum && !isInitial) {
    if (configuredDelay > 0) {
      startControllerDelay(configuredDelay);
    }
  } else if (next.last_round_events.length === 0) {
    state.controllerDelaySec = 0;
    stopCountdownTimer();
  }

  if (prevVersion !== next.version || isInitial) {
    render();
    refreshPeekDialogIfOpen();
  }
}

function getSelfPlayer(game: ClientGameView): PlayerPublicView | null {
  if (game.self_id < 0) return null;
  return game.players.find((p) => p.id === game.self_id) ?? null;
}

function isVipHost(p: PlayerPublicView, game: ClientGameView): boolean {
  return p.id === game.host_id;
}

function formatError(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Unexpected network error";
}

function formatSpacedCode(code: string): string {
  return code.toUpperCase().split("").join(" ");
}

function buildJoinUrl(code: string): string {
  return `${window.location.origin}/join?code=${encodeURIComponent(code.toUpperCase())}`;
}

function buildObsUrl(code: string): string {
  return `${window.location.origin}/stream?code=${encodeURIComponent(code.toUpperCase())}&obs=1`;
}

function navigateLanding(page: LandingPage, push = true): void {
  state.landingPage = page;
  if (push) {
    const targetPath = landingPathForPage(page);
    if (window.location.pathname !== targetPath || window.location.search.length > 0) {
      window.history.pushState({ landingPage: page }, "", targetPath);
    }
  }
  if (page === "maps" && state.customMaps.length === 0 && !state.mapsLoading) {
    void fetchCustomMaps();
  } else if (page === "start" && state.customMaps.length === 0 && !state.mapsLoading) {
    void fetchCustomMaps();
  }
  render();
}

async function fetchCustomMaps(): Promise<void> {
  state.mapsLoading = true;
  state.mapsError = null;
  if (!state.game && state.landingPage === "maps") render();
  try {
    const res = await defaultApi.listCustomMaps(state.mapsSearch, state.mapsSort, state.voterId);
    state.customMaps = res.maps;
    state.mapsError = null;
  } catch (err) {
    state.mapsError = formatError(err);
  } finally {
    state.mapsLoading = false;
  }
  if (!state.game && (state.landingPage === "maps" || state.landingPage === "start")) {
    render();
  }
}

function dirArrow(dir: string): string {
  switch (dir) {
    case "N":
      return "↑ N";
    case "E":
      return "→ E";
    case "S":
      return "↓ S";
    case "W":
      return "← W";
    default:
      return dir;
  }
}

function copyText(text: string, successLabel: string, fallback: string): void {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard
      .writeText(text)
      .then(() => showToast(successLabel, "success"))
      .catch(() => showToast(fallback, "info"));
  } else {
    showToast(fallback, "info");
  }
}

async function fetchBoards(): Promise<void> {
  try {
    const res = await defaultApi.listBoards();
    state.boards = res.boards;
    state.boardsError = null;
    if (res.boards.length > 0) {
      if (!res.boards.some((b) => b.id === state.selectedBoardId)) {
        state.selectedBoardId = res.boards[0].id;
      }
    }
  } catch (err) {
    state.boardsError = formatError(err);
  }
  // Only re-render if the user is viewing the Start page arena picker so focus/typing on /join is never clobbered
  if (!state.game && !state.session && state.landingPage === "start") {
    render();
  }
}

async function pollStateOnce(): Promise<void> {
  if (!state.session) return;
  try {
    const next = isDisplayScreen(state.session)
      ? await defaultApi.spectateGame(state.session.code, state.session.token)
      : await defaultApi.getState(state.session.code, state.session.playerId, state.session.token);
    applyGameState(next, false);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
      showToast(`Disconnected from arena: ${err.message}`, "error");
      leaveRoom(false);
    }
  }
}

function resetMountedArena(): void {
  boardAnimator.reset();
  mountedViewKey = "";
  lastTrayHtml = "";
  lastNarrationHtml = "";
  lastWinnerHtml = "";
  lastPlayersHtml = "";
  lastPlaybackHtml = "";
  lastFlashKey = "";
  lastNoticeHtml = "";
  lastLegendHtml = "";
  lastCaptionHtml = "";
  lastDrawerDelayHtml = "";
  lastSoundEventKey = "";
  lastSlottedIndex = null;
}

function leaveRoom(notifyServer = true): void {
  const prevSession = state.session;
  if (notifyServer && prevSession && prevSession.role !== "spectator" && prevSession.token) {
    void defaultApi.leaveGame(prevSession.code, prevSession.token).catch(() => {
      // Ignore network errors while exiting arena
    });
  }
  stopPolling();
  stopPlaybackTimer();
  stopCountdownTimer();
  resetMountedArena();
  state.session = null;
  state.game = null;
  state.selectedSlots = emptyRegisterSlots();
  state.purgeMode = false;
  state.obsMode = false;
  state.playbackActive = false;
  state.playbackPlaying = false;
  state.playbackCountdownSec = 0;
  state.controllerDelaySec = 0;
  state.controllerResultsRevealed = false;
  state.playbackIndex = 0;
  state.lastPlayedRoundNum = 0;
  state.controlsDrawerOpen = false;
  lastNoticeSoundText = "";
  lastDealtRoundKey = "";
  document.body.classList.remove("obs-mode");
  saveStoredSession(null);
  state.landingPage = "home";
  window.history.pushState({ landingPage: "home" }, "", "/");
  render();
}

async function resolvePlayableBoardId(boardId: string): Promise<string> {
  if (!boardId.startsWith("local_")) return boardId;
  const saved = state.savedMaps.find((m) => m.id === boardId);
  if (!saved) throw new Error("Saved local map not found.");
  const existing = state.customMaps.find((m) => m.export_string === saved.export_string);
  if (existing) return existing.id;
  const published = await defaultApi.createCustomMap(saved.export_string);
  state.customMaps = [published, ...state.customMaps.filter((m) => m.id !== published.id)];
  return published.id;
}

async function handleCreateStreamGame(boardId: string): Promise<void> {
  state.busy = true;
  render();
  try {
    const resolvedBoardId = await resolvePlayableBoardId(boardId);
    const res = await defaultApi.createGame("", resolvedBoardId, "stream", state.startSabotage, state.startStreamDelay);
    state.session = {
      code: res.code.toUpperCase(),
      playerId: res.player_id,
      token: res.token,
      name: "Big Screen",
      role: "display",
      viewMode: "full",
    };
    saveStoredSession(state.session);
    applyGameState(res.state, true);
    startPolling();
    showToast(`Big Screen ready! Scan the QR code or join ${res.code}.`, "success");
  } catch (err) {
    showToast(formatError(err), "error");
  } finally {
    state.busy = false;
    render();
  }
}

async function handleCreateClassicGame(name: string, boardId: string): Promise<void> {
  const cleanName = name.trim();
  if (!cleanName) {
    showToast("Enter your callsign to create an arena.", "error");
    return;
  }
  state.busy = true;
  render();
  try {
    const resolvedBoardId = await resolvePlayableBoardId(boardId);
    const res = await defaultApi.createGame(cleanName, resolvedBoardId, "standard", state.startSabotage, state.startStreamDelay);
    state.session = {
      code: res.code.toUpperCase(),
      playerId: res.player_id,
      token: res.token,
      name: cleanName,
      role: "player",
      viewMode: "full",
    };
    saveStoredSession(state.session);
    applyGameState(res.state, true);
    startPolling();
    showToast(`Arena ${res.code} ready. Share the join code or add bots!`, "success");
  } catch (err) {
    showToast(formatError(err), "error");
  } finally {
    state.busy = false;
    render();
  }
}

async function handleJoinGame(code: string, name: string): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const cleanName = name.trim();
  if (cleanCode.length < 4) {
    showToast("Enter a valid 5-character arena join code.", "error");
    return;
  }
  if (!cleanName) {
    showToast("Enter your callsign to join the arena.", "error");
    return;
  }
  state.busy = true;
  render();
  try {
    const res = await defaultApi.joinGame(cleanCode, cleanName);
    const mode = getGameMode(res.state);
    state.session = {
      code: res.code.toUpperCase(),
      playerId: res.player_id,
      token: res.token,
      name: cleanName,
      role: "player",
      viewMode: mode === "stream" ? "controller" : "auto",
    };
    saveStoredSession(state.session);
    applyGameState(res.state, true);
    startPolling();
    showToast(
      mode === "stream" ? `Connected to Big Screen ${res.code}!` : `Joined arena ${res.code}!`,
      "success",
    );
  } catch (err) {
    showToast(formatError(err), "error");
  } finally {
    state.busy = false;
    render();
  }
}

async function handleSpectateGame(code: string, token = "", obs = false): Promise<boolean> {
  const cleanCode = code.trim().toUpperCase();
  if (cleanCode.length < 4) {
    showToast("Enter a valid 5-character arena join code to watch.", "error");
    return false;
  }
  state.busy = true;
  render();
  try {
    const next = await defaultApi.spectateGame(cleanCode, token);
    state.obsMode = obs;
    document.body.classList.toggle("obs-mode", obs);
    state.session = {
      code: next.code.toUpperCase(),
      playerId: 0,
      token,
      name: "Spectator",
      role: token && next.is_display_host ? "display" : "spectator",
      viewMode: "full",
    };
    saveStoredSession(state.session);
    applyGameState(next, true);
    startPolling();
    if (!obs) {
      showToast(`Watching arena ${next.code}.`, "success");
    }
    return true;
  } catch (err) {
    showToast(formatError(err), "error");
    return false;
  } finally {
    state.busy = false;
    render();
  }
}

async function runGameAction(fn: (s: StoredSession) => Promise<ClientGameView>, successMsg?: string): Promise<void> {
  if (!state.session || state.busy) return;
  state.busy = true;
  render();
  try {
    const next = await fn(state.session);
    applyGameState(next, false);
    if (successMsg) showToast(successMsg, "success");
  } catch (err) {
    showToast(formatError(err), "error");
  } finally {
    state.busy = false;
    render();
  }
}

function getCurrentEvent(): StepEventView | null {
  if (!state.game || !state.playbackActive) return null;
  const events = state.game.last_round_events;
  if (events.length === 0) return null;
  const idx = Math.max(0, Math.min(events.length - 1, state.playbackIndex));
  return events[idx] ?? null;
}

function renderHeaderAndRail(): void {
  const headerStatus = $("header-status");
  const headerCode = $("header-code");
  const headerRound = $("header-round");
  const leaveBtn = $("btn-leave-room");
  const viewToggle = $("view-toggle");
  const btnCtrl = $("btn-view-controller");
  const btnFull = $("btn-view-full");
  const railWrap = $("round-rail-container");

  document.body.classList.toggle("obs-mode", state.obsMode);

  if (!state.game || !state.session) {
    headerStatus.hidden = true;
    leaveBtn.hidden = true;
    viewToggle.hidden = true;
    railWrap.hidden = true;
    return;
  }

  headerStatus.hidden = false;
  leaveBtn.hidden = false;
  railWrap.hidden = true;
  railWrap.innerHTML = "";
  headerCode.textContent = `CODE: ${state.game.code}`;
  headerRound.textContent =
    state.game.phase === "lobby"
      ? `Lobby (${state.game.players.length}/6)`
      : state.game.phase === "abandoned"
        ? "Match Ended"
        : state.game.phase === "finished"
          ? shouldRevealWinner(
              state.game,
              state.playbackActive,
              state.playbackIndex,
              state.playbackCountdownSec,
            )
            ? `Finished · Round ${state.game.last_round_num || state.game.round}`
            : `Final Round · ${state.game.last_round_num || state.game.round}`
          : `Round ${state.game.round}`;

  let sabPill = document.getElementById("header-sabotage");
  if (!sabPill) {
    sabPill = document.createElement("span");
    sabPill.id = "header-sabotage";
    sabPill.className = "pill pill-sabotage";
    sabPill.textContent = "SABOTAGE ON";
    headerStatus.appendChild(sabPill);
  }
  sabPill.hidden = !state.game.sabotage_enabled;

  let supplyPill = document.getElementById("header-fault-supply");
  if (!supplyPill) {
    supplyPill = document.createElement("span");
    supplyPill.id = "header-fault-supply";
    supplyPill.className = "pill pill-supply";
    headerStatus.appendChild(supplyPill);
  }
  const supplyCount = state.game.fault_supply_count ?? 0;
  supplyPill.hidden = supplyCount <= 0 || state.game.phase === "lobby";
  supplyPill.textContent = `FAULTS: ${supplyCount}`;

  if (state.session.role === "player") {
    viewToggle.hidden = false;
    const isCtrl = isControllerLayout(state.game, state.session);
    btnCtrl.classList.toggle("is-selected", isCtrl);
    btnFull.classList.toggle("is-selected", !isCtrl);
    btnCtrl.setAttribute("aria-pressed", String(isCtrl));
    btnFull.setAttribute("aria-pressed", String(!isCtrl));
  } else {
    viewToggle.hidden = true;
  }
}

function renderBoardPicker(
  selectedId: string,
  action: "select-board" | "select-stream-board",
): string {
  const playableLocal = action === "select-board"
    ? state.savedMaps.filter((s) => isSavedLocalMapPlayable(s))
    : [];
  if (state.boards.length > 0 || state.customMaps.length > 0 || playableLocal.length > 0) {
    const builtInHtml = state.boards
      .map((b) => {
        const selected = b.id === selectedId;
        return `<button type="button" class="board-option ${selected ? "selected" : ""}" data-action="${action}" data-board-id="${escapeHtml(b.id)}">
          <div class="preview-svg-box">${renderBoardPreviewSvg(b)}</div>
          <div class="board-option-title">${escapeHtml(b.name)}</div>
          <div class="board-option-meta">
            <span class="difficulty-badge">${escapeHtml(b.difficulty)}</span>
            <span>${b.width}×${b.height}</span>
            <span>${b.checkpoint_count} CP</span>
          </div>
          <p class="board-option-desc">${escapeHtml(b.description)}</p>
        </button>`;
      })
      .join("");
    const localExportSet = new Set(playableLocal.map((s) => s.export_string));
    const localHtml = playableLocal
      .map((s) => {
        const selected = s.id === selectedId;
        const board = savedLocalMapToBoardView(s);
        const preview = board ? renderBoardSvg({ board, players: [], showCoords: false }) : "";
        return `<button type="button" class="board-option ${selected ? "selected" : ""}" data-action="${action}" data-board-id="${escapeHtml(s.id)}">
          <div class="preview-svg-box">${preview}</div>
          <div class="board-option-title">${escapeHtml(s.name)}</div>
          <div class="board-option-meta">
            <span class="tag map-local-badge">Saved Locally</span>
            <span>${s.width}×${s.height}</span>
            <span>${s.checkpoint_count} CP</span>
          </div>
          <p class="board-option-desc">by ${escapeHtml(s.author)}${s.description ? ` — ${escapeHtml(s.description)}` : ""}</p>
        </button>`;
      })
      .join("");
    const customHtml =
      action === "select-board"
        ? state.customMaps
            .filter((m) => !localExportSet.has(m.export_string))
            .map((m) => {
              const selected = m.id === selectedId;
              return `<button type="button" class="board-option ${selected ? "selected" : ""}" data-action="${action}" data-board-id="${escapeHtml(m.id)}">
                <div class="preview-svg-box">${renderBoardSvg({ board: m.board, players: [], showCoords: false })}</div>
                <div class="board-option-title">${escapeHtml(m.name)}</div>
                <div class="board-option-meta">
                  <span class="difficulty-badge">Custom</span>
                  <span>${m.width}×${m.height}</span>
                  <span>${m.checkpoint_count} CP</span>
                  <span>▲ ${m.votes}</span>
                </div>
                <p class="board-option-desc">by ${escapeHtml(m.author)}${m.description ? ` — ${escapeHtml(m.description)}` : ""}</p>
              </button>`;
            })
            .join("")
        : "";
    return builtInHtml + localHtml + customHtml;
  }
  if (state.boardsError) {
    return `<div class="empty-state">Unable to load arenas (${escapeHtml(state.boardsError)}). <button type="button" class="btn btn-sm" data-action="retry-boards">Retry</button></div>`;
  }
  return `<div class="empty-state">Loading blueprint arenas…</div>`;
}

function renderHomeGateHtml(): string {
  return `
    <div class="home-gate">
      <div class="home-hero">
        <p class="eyebrow">Gears, Oil And Tears</p>
        <h2>Ready for the Factory Floor?</h2>
        <p>Program 5 registers, survive conveyors and lasers, and reach every checkpoint first.</p>
      </div>

      <div class="home-cards-grid">
        <button type="button" class="home-action-card card-start" data-action="nav-start">
          <span class="home-card-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="4" width="20" height="14" rx="2"/>
              <line x1="8" y1="21" x2="16" y2="21"/>
              <line x1="12" y1="18" x2="12" y2="21"/>
            </svg>
          </span>
          <div>
            <h3>Start a Game</h3>
            <p>Host a Big Screen party match with a QR code or a classic single-screen arena.</p>
          </div>
          <span class="home-card-cta">Host Arena →</span>
        </button>

        <button type="button" class="home-action-card card-join" data-action="nav-join">
          <span class="home-card-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="6" y="2" width="12" height="20" rx="2"/>
              <circle cx="12" cy="18" r="1"/>
            </svg>
          </span>
          <div>
            <h3>Join a Game</h3>
            <p>Enter a 5-character Join Code to play from your phone or another browser.</p>
          </div>
          <span class="home-card-cta">Enter Code →</span>
        </button>
      </div>

      <section class="home-maps-banner" aria-label="Custom Maps Workshop">
        <div>
          <h3>Custom Maps &amp; Editor</h3>
          <p>Browse community arenas, vote on favorites, import <code>GOATMAP1:</code> strings, or paint your own map.</p>
        </div>
        <button type="button" class="btn btn-emerald" data-action="nav-maps">Open Maps Workshop →</button>
      </section>

      <footer class="home-footer-links">
        <button type="button" class="link-btn" data-action="open-tutorial">Interactive Tutorial</button>
        <span aria-hidden="true" style="color:var(--border-strong);">·</span>
        <button type="button" class="link-btn" data-action="nav-stream">Watch a Stream Board</button>
        <span aria-hidden="true" style="color:var(--border-strong);">·</span>
        <button type="button" class="link-btn" data-action="open-rules">Round Order &amp; Rules</button>
        <span aria-hidden="true" style="color:var(--border-strong);">·</span>
        <button type="button" class="link-btn" data-action="open-credits">Licenses &amp; Credits</button>
      </footer>
    </div>
  `;
}

function renderStartPageHtml(): string {
  const isStream = state.startMode === "stream";
  return `
    <div class="subpage-shell">
      <div class="subpage-nav">
        <button type="button" class="btn btn-sm btn-ghost" data-action="nav-home">← Back</button>
        <span class="eyebrow" style="margin:0;">Host Setup</span>
      </div>

      <section class="subpage-card" aria-labelledby="start-heading">
        <div>
          <h2 id="start-heading">Start a Game</h2>
          <p class="subpage-lead">Choose how you want to play, pick a factory arena, and launch.</p>
        </div>

        <div class="mode-switch" role="group" aria-label="Game mode">
          <button type="button" class="mode-switch-btn ${isStream ? "is-active" : ""}" data-action="set-start-mode" data-mode="stream" aria-pressed="${isStream}">
            <strong>Big Screen (Jackbox Mode)</strong>
            <span>TV / projector board + QR code for phones</span>
          </button>
          <button type="button" class="mode-switch-btn ${!isStream ? "is-active" : ""}" data-action="set-start-mode" data-mode="standard" aria-pressed="${!isStream}">
            <strong>Classic Single-Screen</strong>
            <span>All-in-one desktop arena &amp; hand tray</span>
          </button>
        </div>

        <form id="form-start">
          ${
            !isStream
              ? `<div class="field">
                  <label for="create-name">Your Callsign</label>
                  <input id="create-name" name="name" type="text" maxlength="20" placeholder="e.g. Gearhead" value="${escapeHtml(state.draftName)}" required autocomplete="nickname" />
                </div>`
              : ""
          }
          <div class="field">
            <label>Select Factory Arena</label>
            <div class="board-picker-grid">${renderBoardPicker(state.selectedBoardId, "select-board")}</div>
          </div>
          <div class="field">
            <label for="start-map-import">Or Import Custom Map String (optional)</label>
            <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
              <input id="start-map-import" type="text" placeholder="GOATMAP1:…" style="flex:1 1 220px;font-family:var(--font-mono);font-size:0.78rem;" />
              <button type="button" class="btn btn-sm" data-action="start-import-map">Import &amp; Select</button>
              <button type="button" class="btn btn-sm btn-ghost" data-action="nav-maps">Open Editor</button>
            </div>
          </div>
          <label class="sabotage-toggle-card">
            <input type="checkbox" id="start-sabotage-toggle" data-action="toggle-start-sabotage" ${state.startSabotage ? "checked" : ""} />
            <div>
              <strong>Sabotage Mode</strong>
              <span>Spend Energy during Programming to inject Faults into opponents (2E / 2E / 3E)</span>
            </div>
          </label>
          <div class="delay-slider-card">
            <div class="delay-slider-head">
              <label for="start-delay-slider"><strong>Couch / Stream Delay</strong></label>
              <span class="tag" id="start-delay-val">${state.startStreamDelay === 0 ? "Off (0s)" : `${state.startStreamDelay}s`}</span>
            </div>
            <input type="range" id="start-delay-slider" min="0" max="10" step="1" value="${state.startStreamDelay}" data-action="change-start-delay" />
            <span class="delay-slider-hint">Pause before playback so phone players can look up at the Big Screen.</span>
          </div>
          <button type="submit" class="btn ${isStream ? "btn-primary" : "btn-amber"} join-big-btn" ${state.busy ? "disabled" : ""}>
            ${
              state.busy
                ? isStream
                  ? "Launching…"
                  : "Creating…"
                : isStream
                  ? "Launch Big Screen"
                  : "Create Classic Match"
            }
          </button>
        </form>
      </section>
    </div>
  `;
}

function renderJoinPageHtml(): string {
  return `
    <div class="subpage-shell compact">
      <section class="subpage-card" aria-labelledby="join-heading">
        <div>
          <p class="eyebrow">Pilot Check-In</p>
          <h2 id="join-heading">Join a Game</h2>
          <p class="subpage-lead">Enter the 5-character code shown on the host screen.</p>
        </div>

        <form id="form-join">
          <div class="field">
            <label for="join-code">Join Code</label>
            <input id="join-code" class="code-input" name="code" type="text" maxlength="8" placeholder="K7M4P" value="${escapeHtml(state.draftJoinCode)}" required autocomplete="off" />
          </div>
          <div class="field">
            <label for="join-name">Your Callsign</label>
            <input id="join-name" name="name" type="text" maxlength="20" placeholder="e.g. Torque" value="${escapeHtml(state.draftName)}" required autocomplete="nickname" />
          </div>
          <button type="submit" class="btn btn-amber join-big-btn" ${state.busy ? "disabled" : ""}>
            ${state.busy ? "Joining…" : "Join Game"}
          </button>
        </form>

        <div class="subpage-footer-links">
          <button type="button" class="link-btn" data-action="nav-home">← Back</button>
          <button type="button" class="link-btn" data-action="watch-board" ${state.busy ? "disabled" : ""}>Watch Board Only</button>
        </div>
      </section>
    </div>
  `;
}

function renderStreamPageHtml(): string {
  return `
    <div class="subpage-shell compact">
      <section class="subpage-card" aria-labelledby="stream-watch-heading">
        <div>
          <p class="eyebrow">Spectator Mode</p>
          <h2 id="stream-watch-heading">Watch a Stream Board</h2>
          <p class="subpage-lead">Open a read-only Big Screen view for any active arena code.</p>
        </div>

        <form id="form-stream-watch">
          <div class="field">
            <label for="stream-code">Join Code</label>
            <input id="stream-code" class="code-input" name="code" type="text" maxlength="8" placeholder="K7M4P" value="${escapeHtml(state.draftStreamCode)}" required autocomplete="off" />
          </div>
          <button type="submit" class="btn btn-primary join-big-btn" ${state.busy ? "disabled" : ""}>
            ${state.busy ? "Connecting…" : "Watch Big Screen"}
          </button>
        </form>

        <div class="subpage-footer-links">
          <button type="button" class="link-btn" data-action="nav-home">← Back</button>
        </div>
      </section>
    </div>
  `;
}

function renderLandingHtml(): string {
  switch (state.landingPage) {
    case "start":
      return renderStartPageHtml();
    case "join":
      return renderJoinPageHtml();
    case "stream":
      return renderStreamPageHtml();
    case "maps":
      return renderMapsWorkshopHtml({
        activeTab: state.mapsTab,
        maps: state.customMaps,
        stockBoards: state.boards,
        savedMaps: state.savedMaps,
        searchQuery: state.mapsSearch,
        sort: state.mapsSort,
        loading: state.mapsLoading,
        error: state.mapsError ?? undefined,
        notice: state.mapsNotice ?? undefined,
        editorMap: state.editorMap,
        editorLocalId: state.editorLocalId,
        editorHoverCell: state.editorHoverCell,
        editorTool: state.editorTool,
        editorDir: state.editorDir,
        editorParam: state.editorParam,
        editorPushRegs: state.editorPushRegs,
        editorString: state.editorString,
        editorBusy: state.editorBusy,
      });
    case "home":
    default:
      return renderHomeGateHtml();
  }
}

function formatBotTuningLabel(p: PlayerPublicView): string {
  const sk = p.bot_skill ?? "tactician";
  const ag = p.bot_aggression ?? "balanced";
  const skLabel = sk === "rookie" ? "Rookie" : sk === "master" ? "Master" : "Tactician";
  const agLabel = ag === "passive" ? "Passive" : ag === "aggressive" ? "Aggressive" : "Balanced";
  return `${skLabel} · ${agLabel}`;
}

function renderBotTuningControlsHtml(p: PlayerPublicView, canHost: boolean): string {
  if (!p.is_bot) return "";
  if (!canHost) {
    return `<span class="bot-tuning-label">${escapeHtml(formatBotTuningLabel(p))}</span>`;
  }
  const sk = p.bot_skill ?? "tactician";
  const ag = p.bot_aggression ?? "balanced";
  const disabled = state.busy ? " disabled" : "";
  return `<div class="bot-tuning-row">
    <select class="bot-select" data-action="bot-skill" data-player-id="${p.id}" aria-label="${escapeHtml(p.name)} skill"${disabled}>
      <option value="rookie"${sk === "rookie" ? " selected" : ""}>Rookie</option>
      <option value="tactician"${sk === "tactician" ? " selected" : ""}>Tactician</option>
      <option value="master"${sk === "master" ? " selected" : ""}>Master</option>
    </select>
    <select class="bot-select" data-action="bot-aggression" data-player-id="${p.id}" aria-label="${escapeHtml(p.name)} aggression"${disabled}>
      <option value="passive"${ag === "passive" ? " selected" : ""}>Passive</option>
      <option value="balanced"${ag === "balanced" ? " selected" : ""}>Balanced</option>
      <option value="aggressive"${ag === "aggressive" ? " selected" : ""}>Aggressive</option>
    </select>
  </div>`;
}

function renderStreamLobbyHtml(game: ClientGameView): string {
  const canHost = canControlRoom(game, state.session);
  const botCount = game.players.filter((p) => p.is_bot).length;
  const joinUrl = buildJoinUrl(game.code);
  const qrSvg = renderQrSvg(joinUrl, {
    size: 208,
    fg: "#0c121b",
    bg: "#ffffff",
    quietZone: 3,
    label: `Scan to join arena ${game.code}`,
  });

  const slotsHtml = [0, 1, 2, 3, 4, 5]
    .map((slot) => {
      const p = game.players[slot];
      if (!p) {
        return `<div class="stream-slot empty">Slot ${slot + 1} · Open docking bay</div>`;
      }
      const tags: string[] = [];
      if (isVipHost(p, game)) tags.push(`<span class="tag tag-vip">VIP</span>`);
      if (p.is_bot) tags.push(`<span class="tag tag-bot">Bot</span>`);
      return `<div class="stream-slot">
        ${renderPlayerBadgeSvg(p.color_id, 38)}
        <div class="stream-slot-info">
          <span class="stream-slot-name">${escapeHtml(p.name)}</span>
          <div style="display:flex;gap:0.3rem;flex-wrap:wrap;">${tags.join("")}</div>
          ${renderBotTuningControlsHtml(p, canHost)}
        </div>
      </div>`;
    })
    .join("");

  const localLobbyOptions = state.savedMaps
    .filter((s) => isSavedLocalMapPlayable(s) && s.id !== game.board.id)
    .map(
      (s) =>
        `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (Saved Locally, ${s.checkpoint_count} CP)</option>`,
    )
    .join("");
  const boardOptions =
    game.available_boards
      .map(
        (b) =>
          `<option value="${escapeHtml(b.id)}" ${b.id === game.board.id ? "selected" : ""}>${escapeHtml(b.name)} (${escapeHtml(b.difficulty)}, ${b.checkpoint_count} CP)</option>`,
      )
      .join("") + localLobbyOptions;

  return `
    <div class="stream-lobby-layout">
      <section class="stream-hero-card">
        <div>
          <p class="stream-code-label">Join on your phone at</p>
          <div class="stream-join-grid">
            <div class="stream-code-block">
              <div class="stream-join-code" aria-label="Join code ${escapeHtml(game.code)}">${escapeHtml(formatSpacedCode(game.code))}</div>
              <p class="stream-join-url">${escapeHtml(joinUrl)}</p>
            </div>
            <div class="qr-frame">${qrSvg}</div>
          </div>
        </div>

        <div class="lobby-actions obs-hide">
          ${
            canHost
              ? `<button type="button" class="btn btn-primary" data-action="start-game" ${state.busy || game.players.length < 2 ? "disabled" : ""}>
                  Start Match
                </button>
                <button type="button" class="btn" data-action="add-bot" ${state.busy || game.players.length >= 6 ? "disabled" : ""}>+ Add Bot</button>
                <button type="button" class="btn" data-action="remove-bot" ${state.busy || botCount === 0 ? "disabled" : ""}>− Remove Bot</button>`
              : ""
          }
          <button type="button" class="btn btn-amber" data-action="copy-invite">Copy Join Link</button>
          <button type="button" class="btn" data-action="copy-obs">Copy OBS Link</button>
        </div>
        ${
          canHost && game.players.length < 2
            ? `<p class="empty-state">Waiting for at least 2 pilots (scan QR code or add a practice bot).</p>`
            : ""
        }
      </section>

      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Pilot Bay (${game.players.length}/6)</h2>
          <span class="difficulty-badge">${escapeHtml(game.board.difficulty)}</span>
        </div>
        <div class="stream-slots-grid">${slotsHtml}</div>
        ${
          canHost && !state.obsMode
            ? `<label class="sabotage-toggle-card" style="margin-block-end:0.65rem;">
                <input type="checkbox" data-action="toggle-lobby-sabotage" ${game.sabotage_enabled ? "checked" : ""} ${state.busy ? "disabled" : ""} />
                <div>
                  <strong>Sabotage Mode</strong>
                  <span>Spend Energy to inject Faults into opponents</span>
                </div>
              </label>
              <div class="delay-slider-card" style="margin-block-end:0.65rem;">
                <div class="delay-slider-head">
                  <label for="lobby-delay-slider"><strong>Couch / Stream Delay</strong></label>
                  <span class="tag">${(game.stream_delay_sec ?? 0) === 0 ? "Off (0s)" : `${game.stream_delay_sec}s`}</span>
                </div>
                <input type="range" id="lobby-delay-slider" min="0" max="10" step="1" value="${game.stream_delay_sec ?? 0}" data-action="change-room-delay" ${state.busy ? "disabled" : ""} />
              </div>
              <div class="field">
                <label for="lobby-board-select">Arena Selection</label>
                <select id="lobby-board-select" data-action="lobby-board">${boardOptions}</select>
              </div>`
            : game.sabotage_enabled
              ? `<div style="margin-block-end:0.65rem;"><span class="pill pill-sabotage">SABOTAGE ON</span></div>`
              : ""
        }
        <div class="preview-svg-box">
          ${renderBoardSvg({ board: game.board, players: game.players, showCoords: false })}
        </div>
      </section>
    </div>
  `;
}

function renderClassicLobbyHtml(game: ClientGameView): string {
  const canHost = canControlRoom(game, state.session);
  const botCount = game.players.filter((p) => p.is_bot).length;
  const rosterHtml = game.players
    .map((p) => {
      const tags: string[] = [];
      if (isVipHost(p, game)) tags.push(`<span class="tag tag-host">Host</span>`);
      if (p.is_bot) tags.push(`<span class="tag tag-bot">Bot</span>`);
      if (p.id === game.self_id) tags.push(`<span class="tag tag-you">You</span>`);
      return `<div class="roster-item">
        <div class="roster-item-top">
          <div class="roster-item-main">
            ${renderPlayerBadgeSvg(p.color_id, 28)}
            <strong>${escapeHtml(p.name)}</strong>
          </div>
          <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">${tags.join("")}</div>
        </div>
        ${renderBotTuningControlsHtml(p, canHost)}
      </div>`;
    })
    .join("");

  const localLobbyOptions = state.savedMaps
    .filter((s) => isSavedLocalMapPlayable(s) && s.id !== game.board.id)
    .map(
      (s) =>
        `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (Saved Locally, ${s.checkpoint_count} CP)</option>`,
    )
    .join("");
  const boardOptions =
    game.available_boards
      .map(
        (b) =>
          `<option value="${escapeHtml(b.id)}" ${b.id === game.board.id ? "selected" : ""}>${escapeHtml(b.name)} (${escapeHtml(b.difficulty)}, ${b.checkpoint_count} CP)</option>`,
      )
      .join("") + localLobbyOptions;

  return `
    <div class="lobby-layout">
      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Staging Lobby</h2>
          <span class="tag">${game.players.length} / 6 Pilots</span>
        </div>

        <div class="join-code-card">
          <div>
            <p class="eyebrow">Shareable Join Code</p>
            <div class="join-code-value">${escapeHtml(game.code)}</div>
          </div>
          <button type="button" class="btn btn-amber" data-action="copy-invite">Copy Invite Link</button>
        </div>

        <div class="roster-list">${rosterHtml}</div>

        ${
          canHost
            ? `<div class="lobby-actions">
                <button type="button" class="btn" data-action="add-bot" ${state.busy || game.players.length >= 6 ? "disabled" : ""}>+ Add Practice Bot</button>
                <button type="button" class="btn" data-action="remove-bot" ${state.busy || botCount === 0 ? "disabled" : ""}>− Remove Bot</button>
                <button type="button" class="btn btn-primary" data-action="start-game" ${state.busy || game.players.length < 2 ? "disabled" : ""}>
                  Start Match
                </button>
              </div>
              ${game.players.length < 2 ? `<p class="empty-state" style="margin-block-start:0.55rem;">Add at least one practice bot or wait for another pilot to join.</p>` : ""}`
            : `<p class="empty-state">Waiting for host to select an arena and start the match…</p>`
        }
      </section>

      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">${escapeHtml(game.board.name)}</h2>
          <span class="difficulty-badge">${escapeHtml(game.board.difficulty)}</span>
        </div>
        ${
          canHost
            ? `<label class="sabotage-toggle-card" style="margin-block-end:0.65rem;">
                <input type="checkbox" data-action="toggle-lobby-sabotage" ${game.sabotage_enabled ? "checked" : ""} ${state.busy ? "disabled" : ""} />
                <div>
                  <strong>Sabotage Mode</strong>
                  <span>Spend Energy to inject Faults into opponents</span>
                </div>
              </label>
              <div class="delay-slider-card" style="margin-block-end:0.65rem;">
                <div class="delay-slider-head">
                  <label for="classic-lobby-delay-slider"><strong>Couch / Stream Delay</strong></label>
                  <span class="tag">${(game.stream_delay_sec ?? 0) === 0 ? "Off (0s)" : `${game.stream_delay_sec}s`}</span>
                </div>
                <input type="range" id="classic-lobby-delay-slider" min="0" max="10" step="1" value="${game.stream_delay_sec ?? 0}" data-action="change-room-delay" ${state.busy ? "disabled" : ""} />
              </div>
              <div class="field">
                <label for="lobby-board-select">Change Arena</label>
                <select id="lobby-board-select" data-action="lobby-board">${boardOptions}</select>
              </div>`
            : game.sabotage_enabled
              ? `<div style="margin-block-end:0.65rem;"><span class="pill pill-sabotage">SABOTAGE ON</span></div>`
              : ""
        }
        <div class="preview-svg-box">
          ${renderBoardSvg({ board: game.board, players: game.players, selfId: game.self_id, showCoords: false })}
        </div>
        <p style="margin-block-start:0.7rem;font-size:0.86rem;color:var(--ink-secondary);">${escapeHtml(game.board.description)}</p>
      </section>
    </div>
  `;
}

function renderPlaybackBar(game: ClientGameView, curEv: StepEventView | null): string {
  const events = game.last_round_events;
  if (events.length === 0) {
    return `<div class="playback-bar">
      <span class="playback-counter">Round ${game.round} — Waiting for pilots to lock all 5 registers.</span>
    </div>`;
  }

  const captionClass = curEv
    ? curEv.sub_step === "board_laser" || curEv.sub_step === "robot_laser"
      ? "step-caption is-laser"
      : curEv.sub_step === "energy_checkpoint"
        ? "step-caption is-energy"
        : curEv.card_kind.includes("glitch") || curEv.card_kind.includes("fault") || curEv.card_kind.includes("circuit") || curEv.card_kind.includes("loop")
          ? "step-caption is-fault"
          : "step-caption"
    : "step-caption";

  const stepLabel = curEv
    ? `<span class="tag tag-host">${curEv.register > 0 ? `R${curEv.register}` : "End"} · ${escapeHtml(getSubStepLabel(curEv.sub_step))}</span>`
    : `<span class="tag">Round ${game.last_round_num} Summary</span>`;

  return `
    <div class="playback-bar obs-hide">
      <div class="playback-controls">
        <button type="button" class="btn btn-sm ${state.playbackPlaying ? "btn-active" : "btn-primary"}" data-action="pb-toggle">
          ${state.playbackPlaying ? "Pause" : state.playbackActive && state.playbackIndex < events.length - 1 ? "Play" : "Play Round"}
        </button>
        <button type="button" class="btn btn-sm" data-action="pb-prev" ${!state.playbackActive || state.playbackIndex <= 0 ? "disabled" : ""}>Prev</button>
        <button type="button" class="btn btn-sm" data-action="pb-next" ${!state.playbackActive || state.playbackIndex >= events.length - 1 ? "disabled" : ""}>Next</button>
        <button type="button" class="btn btn-sm ${state.playbackSpeed !== 1 ? "btn-active" : ""}" data-action="pb-speed">
          ${state.playbackSpeed}× Speed
        </button>
        <button type="button" class="btn btn-sm" data-action="pb-skip" ${!state.playbackActive ? "disabled" : ""}>Skip</button>
        <button type="button" class="btn btn-sm btn-amber" data-action="pb-replay">Replay R${game.last_round_num}</button>
      </div>
      <span class="playback-counter">
        ${state.playbackActive ? `Step ${state.playbackIndex + 1} / ${events.length}` : `${events.length} events recorded`}
      </span>
    </div>
    <div class="${captionClass}">
      ${stepLabel}
      <span>${escapeHtml(curEv ? curEv.message : "Viewing current board positions. Lock in to start the next round.")}</span>
    </div>
  `;
}

function renderTurnOrderPill(turnOrder: number | undefined): string {
  if (!turnOrder || turnOrder <= 0) return "";
  const isFirst = turnOrder === 1;
  return `<span class="turn-order-pill${isFirst ? " is-first" : ""}">${escapeHtml(formatTurnOrderText(turnOrder))}</span>`;
}

function renderAbandonedHtml(game: ClientGameView): string {
  const reason = (game.abandoned_reason ?? "").trim() || "The host ended this match.";
  return `<section class="abandoned-banner" role="alert">
    <p class="eyebrow" style="color:#fda4af;">Room ${escapeHtml(game.code)}</p>
    <h2>Match Ended</h2>
    <p>${escapeHtml(reason)}</p>
    <button type="button" class="btn btn-primary" data-action="leave-home">Return to Home</button>
  </section>`;
}

function renderPlayerStatusCard(p: PlayerPublicView, game: ClientGameView, curEv: StepEventView | null): string {
  const snap = curEv?.robots.find((r) => r.id === p.id) ?? null;
  const energy = snap ? snap.energy : p.energy;
  const nextCp = snap ? snap.next_checkpoint : p.next_checkpoint;
  const rebooting = snap ? snap.rebooting : p.rebooting;
  const shutdown = snap ? snap.shutdown === true : p.shutdown === true;
  const faults = snap ? snap.faults_count : p.faults_count;
  const turnOrder = snap?.turn_order ?? p.turn_order ?? 0;
  const isSelf = p.id === game.self_id;
  const revealWinner = shouldRevealWinner(
    game,
    state.playbackActive,
    state.playbackIndex,
    state.playbackCountdownSec,
  );

  const tags: string[] = [];
  if (turnOrder > 0 && !rebooting && !shutdown) tags.push(renderTurnOrderPill(turnOrder));
  if (isSelf) tags.push(`<span class="tag tag-you">You</span>`);
  if (isVipHost(p, game) && getGameMode(game) === "stream") tags.push(`<span class="tag tag-vip">VIP</span>`);
  if (p.is_bot) tags.push(`<span class="tag tag-bot">Bot</span>`);
  if (rebooting) tags.push(`<span class="tag tag-reboot">Reboot</span>`);
  else if (shutdown) tags.push(`<span class="tag tag-shutdown">SHUTDOWN</span>`);
  else if (game.phase === "programming" && p.locked) tags.push(`<span class="tag tag-locked">Locked</span>`);
  else if (revealWinner && p.id === game.winner_id) tags.push(`<span class="tag tag-vip">Winner</span>`);
  else if (revealWinner && game.phase === "finished") tags.push(`<span class="tag">Finished</span>`);

  const cpText =
    nextCp > game.board.checkpoint_count && revealWinner
      ? "WIN"
      : `${Math.min(game.board.checkpoint_count, Math.max(0, nextCp - 1))}/${game.board.checkpoint_count}`;

  return `<article class="player-card ${isSelf ? "is-self" : ""} ${rebooting ? "is-rebooting" : ""}">
    <div class="player-card-top">
      <div class="player-identity">
        ${renderPlayerBadgeSvg(p.color_id, 24)}
        <span class="player-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
      </div>
      <div style="display:flex;gap:0.25rem;flex-wrap:wrap;">${tags.join("")}</div>
    </div>
    <div class="player-stats">
      <div class="stat-chip stat-checkpoint"><strong>${escapeHtml(cpText)}</strong><span>Checkpts</span></div>
      <div class="stat-chip stat-energy"><strong>${energy}</strong><span>Energy</span></div>
      <div class="stat-chip stat-fault"><strong>${faults}</strong><span>Faults</span></div>
    </div>
    <div class="player-deck-meta">
      <span>Hand: ${p.hand_count}</span>
      <span>Deck: ${p.deck_count}</span>
      <span>Discard: ${p.discard_count}</span>
    </div>
  </article>`;
}

function renderStreamLockBoard(game: ClientGameView, curEv: StepEventView | null): string {
  const revealWinner = shouldRevealWinner(
    game,
    state.playbackActive,
    state.playbackIndex,
    state.playbackCountdownSec,
  );
  return sortPlayersByTurnOrder(game.players, curEv)
    .map((p) => {
      const snap = curEv?.robots.find((r) => r.id === p.id) ?? null;
      const energy = snap ? snap.energy : p.energy;
      const nextCp = snap ? snap.next_checkpoint : p.next_checkpoint;
      const rebooting = snap ? snap.rebooting : p.rebooting;
      const shutdown = snap ? snap.shutdown === true : p.shutdown === true;
      const faults = snap ? snap.faults_count : p.faults_count;
      const turnOrder = snap?.turn_order ?? p.turn_order ?? 0;
      const cpText =
        nextCp > game.board.checkpoint_count && revealWinner
          ? "WIN"
          : `${Math.min(game.board.checkpoint_count, Math.max(0, nextCp - 1))}/${game.board.checkpoint_count}`;

      const statusBadge =
        revealWinner
          ? p.id === game.winner_id
            ? `<span class="tag tag-vip">Winner</span>`
            : `<span class="tag">Finished</span>`
          : game.phase === "finished"
            ? `<span class="tag tag-programming">Playing…</span>`
            : rebooting
              ? `<span class="tag tag-reboot">Reboot</span>`
              : shutdown
                ? `<span class="tag tag-shutdown">SHUTDOWN</span>`
                : p.locked
                  ? `<span class="tag tag-locked">Locked ✓</span>`
                  : `<span class="tag tag-programming">Programming…</span>`;

      return `<div class="lock-row ${p.locked && game.phase === "programming" ? "is-locked" : ""} ${rebooting ? "is-rebooting" : ""}">
        <div class="player-identity" style="flex:1;">
          ${renderPlayerBadgeSvg(p.color_id, 28)}
          <div style="min-inline-size:0;">
            <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
              <span class="player-name">${escapeHtml(p.name)}</span>
              ${turnOrder > 0 && !rebooting && !shutdown ? renderTurnOrderPill(turnOrder) : ""}
              ${isVipHost(p, game) ? `<span class="tag tag-vip">VIP</span>` : ""}
              ${p.is_bot ? `<span class="tag tag-bot">Bot</span>` : ""}
            </div>
            <div class="lock-row-meta">
              <span>CP ${escapeHtml(cpText)}</span>
              <span>E ${energy}</span>
              <span>F ${faults}</span>
            </div>
          </div>
        </div>
        ${statusBadge}
      </div>`;
    })
    .join("");
}

function formatJammedSummary(jammedRegs: readonly JammedRegisterView[]): string {
  if (jammedRegs.length === 0) return "";
  const items = jammedRegs.map(
    (j) => `R${j.register}: ${j.card.name}${j.card.detail ? ` (${j.card.detail})` : ""}`,
  );
  return `<strong>${jammedRegs.length} Jammed Register${jammedRegs.length > 1 ? "s" : ""}:</strong> ${escapeHtml(items.join(" · "))}. `;
}

function renderCardTitleAttr(card: CardView): string {
  if (card.kind === "short_circuit" && card.detail) {
    return ` title="${escapeHtml(`${card.name} — Short Circuit: ${card.detail}`)}"`;
  }
  return "";
}

function renderControllerViewHtml(game: ClientGameView): string {
  const self = getSelfPlayer(game);
  if (!self) return "";
  const isVip = isVipHost(self, game);
  const lockedCount = game.players.filter((p) => p.locked).length;

  const idBar = `
    <section class="controller-id-bar">
      <div class="controller-id-main">
        ${renderPlayerBadgeSvg(self.color_id, 38)}
        <div style="min-inline-size:0;">
          <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;">
            <span class="controller-id-name">${escapeHtml(self.name)}</span>
            ${isVip ? `<span class="tag tag-vip">VIP</span>` : ""}
          </div>
          <span class="eyebrow" style="margin:0;">Room ${escapeHtml(game.code)} · ${game.phase === "lobby" ? "Lobby" : `Round ${game.round}`}</span>
        </div>
      </div>
      <button type="button" class="btn btn-sm" data-action="peek-board">Peek Board</button>
    </section>
  `;

  if (game.phase === "lobby") {
    const botCount = game.players.filter((p) => p.is_bot).length;
    const listHtml = game.players
      .map((p) => {
        const tags: string[] = [];
        if (isVipHost(p, game)) tags.push(`<span class="tag tag-vip">VIP</span>`);
        if (p.is_bot) tags.push(`<span class="tag tag-bot">Bot</span>`);
        if (p.id === game.self_id) tags.push(`<span class="tag tag-you">You</span>`);
        return `<div class="roster-item">
          <div class="roster-item-main">
            ${renderPlayerBadgeSvg(p.color_id, 26)}
            <strong>${escapeHtml(p.name)}</strong>
          </div>
          <div style="display:flex;gap:0.25rem;flex-wrap:wrap;">${tags.join("")}</div>
        </div>`;
      })
      .join("");

    return `
      <div class="controller-shell">
        ${idBar}
        <section class="panel" style="text-align:center;">
          <p class="eyebrow">Connected to Big Screen</p>
          <h2 class="panel-title" style="font-size:1.35rem;color:var(--amber);margin-block:0.25rem;">${escapeHtml(game.code)}</h2>
          <p style="font-size:0.88rem;color:var(--ink-secondary);margin-block-end:0.85rem;">${escapeHtml(game.board.name)} · ${game.players.length}/6 pilots connected</p>
          <div class="roster-list" style="text-align:start;">${listHtml}</div>
          ${
            isVip
              ? `<label class="sabotage-toggle-card" style="margin-block-end:0.75rem;text-align:start;">
                  <input type="checkbox" data-action="toggle-lobby-sabotage" ${game.sabotage_enabled ? "checked" : ""} ${state.busy ? "disabled" : ""} />
                  <div>
                    <strong>Sabotage Mode</strong>
                    <span>Spend Energy to inject Faults into opponents</span>
                  </div>
                </label>
                <div class="delay-slider-card" style="margin-block-end:0.75rem;text-align:start;">
                  <div class="delay-slider-head">
                    <label for="vip-delay-slider"><strong>Couch / Stream Delay</strong></label>
                    <span class="tag">${(game.stream_delay_sec ?? 0) === 0 ? "Off (0s)" : `${game.stream_delay_sec}s`}</span>
                  </div>
                  <input type="range" id="vip-delay-slider" min="0" max="10" step="1" value="${game.stream_delay_sec ?? 0}" data-action="change-room-delay" ${state.busy ? "disabled" : ""} />
                </div>
                <div style="display:flex;flex-direction:column;gap:0.55rem;">
                  <button type="button" class="btn btn-primary ctrl-lock-btn" data-action="start-game" ${state.busy || game.players.length < 2 ? "disabled" : ""}>
                    Everybody's In — Start Match
                  </button>
                  <div class="ctrl-actions-row">
                    <button type="button" class="btn" data-action="add-bot" ${state.busy || game.players.length >= 6 ? "disabled" : ""}>+ Add Bot</button>
                    <button type="button" class="btn" data-action="remove-bot" ${state.busy || botCount === 0 ? "disabled" : ""}>− Remove Bot</button>
                  </div>
                </div>`
              : `<p class="empty-state">Waiting for VIP to start the match on the Big Screen…</p>`
          }
        </section>
      </div>
    `;
  }

  const cpText =
    self.next_checkpoint > game.board.checkpoint_count
      ? "WIN"
      : `${Math.max(0, self.next_checkpoint - 1)}/${game.board.checkpoint_count}`;

  const moveOrder = self.turn_order ?? 0;
  const moveOrderColor = moveOrder === 1 ? "#f59e0b" : "var(--cyan)";
  const telemetry = `
    <div class="controller-telemetry controller-telemetry-5">
      <div class="ctrl-stat"><strong style="color:${moveOrderColor};">${escapeHtml(formatTurnOrderText(moveOrder))}</strong><span>Move Order</span></div>
      <div class="ctrl-stat"><strong>(${self.x},${self.y}) ${dirArrow(self.dir)}</strong><span>Position</span></div>
      <div class="ctrl-stat"><strong style="color:var(--amber);">${escapeHtml(cpText)}</strong><span>Checkpts</span></div>
      <div class="ctrl-stat"><strong style="color:var(--emerald);">${self.energy}</strong><span>Energy</span></div>
      <div class="ctrl-stat"><strong style="color:#fda4af;">${self.faults_count}</strong><span>Faults</span></div>
    </div>
  `;

  if (game.phase === "finished") {
    if (!state.controllerResultsRevealed) {
      return `
        <div class="controller-shell">
          ${idBar}
          <section class="watch-screen-card countdown-card">
            <span class="tag tag-host">Final Round</span>
            <h2>Final Round Playing on Big Screen…</h2>
            <p>Watch the Big Screen to see who crosses the final checkpoint first!</p>
            <button type="button" class="btn btn-amber" data-action="reveal-controller-results">Reveal Results</button>
          </section>
        </div>
      `;
    }
    return `
      <div class="controller-shell">
        ${idBar}
        ${telemetry}
        <section class="watch-screen-card">
          <p class="eyebrow" style="color:#fde68a;">Match Complete</p>
          <h2>Winner: ${escapeHtml(game.winner_name || "Unknown Pilot")}</h2>
          <p>Check the Big Screen for final playback and scores.</p>
          ${
            isVip
              ? `<button type="button" class="btn btn-amber ctrl-lock-btn" data-action="rematch" ${state.busy ? "disabled" : ""}>Rematch</button>`
              : `<span class="tag">Waiting for VIP to rematch</span>`
          }
        </section>
      </div>
    `;
  }

  if (self.locked) {
    if (self.shutdown) {
      return `
        <div class="controller-shell">
          ${idBar}
          ${telemetry}
          <section class="watch-screen-card shutdown-locked-card">
            <span class="tag tag-shutdown">SHUTDOWN</span>
            <h2>Powered Down (Shutdown)</h2>
            <p>All Faults cleared! Your robot is offline this round and will boot back up next round.</p>
            <button type="button" class="btn" data-action="peek-board">Peek Board</button>
          </section>
        </div>
      `;
    }
    const lockedCards = game.locked_program
      .map(
        (card, i) => `<div class="ctrl-register filled">
          <span class="ctrl-register-label">R${i + 1}</span>
          ${renderCardSvg(card, { slotIndex: i, compact: true })}
        </div>`,
      )
      .join("");
    const latestEvent =
      game.last_round_events.length > 0
        ? game.last_round_events[game.last_round_events.length - 1]?.message ?? ""
        : "";
    return `
      <div class="controller-shell">
        ${idBar}
        ${telemetry}
        <section class="watch-screen-card">
          <span class="tag tag-locked">${lockedCount} / ${game.players.length} Locked In</span>
          <h2>Watch the Big Screen!</h2>
          <p>Your 5 registers are locked. Once everyone locks in, the factory executes Round ${game.round}.</p>
          ${latestEvent ? `<p class="empty-state" style="color:var(--ink-secondary);font-style:normal;">Last event: ${escapeHtml(latestEvent)}</p>` : ""}
          <button type="button" class="btn" data-action="peek-board">Peek Board</button>
        </section>
        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Your Locked Program</h2>
            <span class="tag tag-locked">Ready</span>
          </div>
          <div class="ctrl-registers">${lockedCards}</div>
        </section>
      </div>
    `;
  }

  const handMap = new Map<number, CardView>();
  for (const c of game.hand) handMap.set(c.id, c);
  const jammedRegs = game.jammed_registers ?? [];
  const jammedByIdx = new Map<number, JammedRegisterView>();
  for (const j of jammedRegs) {
    if (j.register >= 1 && j.register <= 5) jammedByIdx.set(j.register - 1, j);
  }

  // Couch / Stream Delay countdown on Phone Controller (shows last executed program before Round N+1 hand)
  if (state.controllerDelaySec > 0 && (game.last_locked_program?.length ?? 0) > 0) {
    const prevCards = (game.last_locked_program ?? [])
      .map(
        (card, i) => `<div class="ctrl-register filled is-executed">
          <span class="ctrl-register-label">R${i + 1}</span>
          ${renderCardSvg(card, { slotIndex: i, compact: true })}
        </div>`,
      )
      .join("");
    return `
      <div class="controller-shell">
        ${idBar}
        ${telemetry}
        <section class="watch-screen-card countdown-card">
          <span class="tag tag-host">Round ${game.last_round_num} Starting</span>
          <h2>Watch the Big Screen!</h2>
          <p>Round ${game.last_round_num} starting in <strong>${state.controllerDelaySec}s</strong>…</p>
          <button type="button" class="btn btn-primary" data-action="skip-controller-delay">Program Round ${game.round} Now</button>
        </section>
        <section class="panel">
          <div class="panel-header">
            <h2 class="panel-title">Round ${game.last_round_num} Program</h2>
            <span class="tag">Executing</span>
          </div>
          <div class="ctrl-registers">${prevCards}</div>
        </section>
      </div>
    `;
  }

  const allFaultsCount = game.hand.filter((c) => c.is_fault).length + jammedRegs.length;
  const canPurge = self.energy >= 1 && allFaultsCount > 0;
  const canOverclock = self.energy >= 2;
  const faultStatus = getMandatoryFaultStatus(game.hand, state.selectedSlots, jammedRegs);
  const submissionIds = buildSubmissionCardIds(state.selectedSlots, jammedRegs);
  const filledCount = jammedRegs.length + countSlottedHandCards(state.selectedSlots, jammedRegs);
  const canLock = submissionIds !== null && faultStatus.missing === 0;
  const lockLabel =
    submissionIds !== null && faultStatus.missing > 0
      ? `Slot ${faultStatus.missing} Fault Card${faultStatus.missing > 1 ? "s" : ""}`
      : "Lock In Program";

  const dealKey = `${game.code}:${game.round}`;
  const isFreshDeal = dealKey !== lastDealtRoundKey;
  if (isFreshDeal) lastDealtRoundKey = dealKey;
  const freshSlotIdx = lastSlottedIndex;
  lastSlottedIndex = null;

  const registersHtml = [0, 1, 2, 3, 4]
    .map((idx) => {
      const jammed = jammedByIdx.get(idx);
      if (jammed) {
        const isPurgeTarget = state.purgeMode;
        return `<div class="ctrl-register is-jammed${isPurgeTarget ? " is-purge-target" : ""}">
          <span class="ctrl-register-label">R${idx + 1} · JAM</span>
          <button type="button" class="card-btn" data-action="jammed-card" data-card-id="${jammed.card.id}"${renderCardTitleAttr(jammed.card)}>
            ${renderCardSvg(jammed.card, { slotIndex: idx, compact: true, jammed: true })}
          </button>
        </div>`;
      }
      const cardId = state.selectedSlots[idx];
      const card = cardId !== null ? handMap.get(cardId) : undefined;
      if (!card) {
        return `<div class="ctrl-register">
          <span class="ctrl-register-label">R${idx + 1}</span>
          <span style="font-size:0.7rem;color:var(--ink-muted);">—</span>
        </div>`;
      }
      const slotAnim = freshSlotIdx === idx ? " card-slot-in" : "";
      return `<div class="ctrl-register filled">
        <span class="ctrl-register-label">R${idx + 1}</span>
        <button type="button" class="card-btn${slotAnim}" data-action="unslot-card" data-slot="${idx}">
          ${renderCardSvg(card, { slotIndex: idx, compact: true })}
        </button>
      </div>`;
    })
    .join("");

  const handHtml = game.hand
    .map((card, handIdx) => {
      const slotIdx = state.selectedSlots.indexOf(card.id);
      const isSlotted = slotIdx >= 0;
      const isPurgeTarget = state.purgeMode && card.is_fault;
      const isReqFault = card.is_fault && !isSlotted && faultStatus.missing > 0;
      const dealCls = isFreshDeal ? " card-deal-in" : "";
      const dealStyle = isFreshDeal ? ` style="--deal-delay:${handIdx * 28}ms"` : "";
      return `<button
        type="button"
        class="card-btn ${isSlotted ? "is-slotted" : ""} ${isPurgeTarget ? "is-purge-target" : ""} ${isReqFault ? "is-required-fault" : ""}${dealCls}"${dealStyle}
        data-action="hand-card"
        data-card-id="${card.id}"
        aria-pressed="${isSlotted ? "true" : "false"}"${renderCardTitleAttr(card)}
      >
        ${isReqFault ? `<span class="must-play-badge">Must Play</span>` : ""}
        ${renderCardSvg(card, { slotIndex: isSlotted ? slotIdx : undefined })}
      </button>`;
    })
    .join("");

  const faultNotice =
    faultStatus.required > 0 || jammedRegs.length > 0
      ? `<div class="fault-required-banner" role="alert">
          ${formatJammedSummary(jammedRegs)}
          ${faultStatus.required > 0 ? `Slot all ${faultStatus.required} Fault card${faultStatus.required > 1 ? "s" : ""} in hand (${faultStatus.slotted}/${faultStatus.required}), ` : ""}
          or use <strong>Purge Fault (1E)</strong>.
        </div>`
      : "";

  const noticeBanner = renderSabotageNoticeHtml(game);
  const sabotagePanel = renderSabotagePanelHtml(game, self);

  return `
    <div class="controller-shell">
      ${idBar}
      ${telemetry}
      ${noticeBanner}
      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Program 5 Registers (${filledCount}/5)</h2>
          <span class="tag">${lockedCount}/${game.players.length} ready</span>
        </div>
        ${faultNotice}
        <div class="ctrl-registers" style="margin-block-end:0.7rem;">${registersHtml}</div>
        <button type="button" class="btn btn-primary ctrl-lock-btn" data-action="lock-program" ${!canLock || state.busy ? "disabled" : ""}>
          ${escapeHtml(lockLabel)}
        </button>
        <div class="ctrl-actions-row" style="margin-block-start:0.5rem;">
          <button type="button" class="btn btn-sm ${state.purgeMode ? "btn-danger" : ""}" data-action="toggle-purge" ${!canPurge || state.busy ? "disabled" : ""}>
            ${state.purgeMode ? "Cancel Purge" : "Purge Fault (1E)"}
          </button>
          <button type="button" class="btn btn-sm btn-emerald" data-action="overclock-draw" ${!canOverclock || state.busy ? "disabled" : ""}>
            Overclock Draw (2E)
          </button>
        </div>
        <div class="ctrl-actions-row" style="margin-block-start:0.45rem;">
          <button type="button" class="btn btn-sm btn-shutdown" data-action="power-down" title="Clear ALL Faults &amp; jammed Short Circuits, skip this round motionless without firing lasers" ${state.busy ? "disabled" : ""}>
            ${self.faults_count > 0 ? `Power Down (Clear ${self.faults_count})` : "Power Down"}
          </button>
          <button type="button" class="btn btn-sm btn-ghost" data-action="clear-program" ${countSlottedHandCards(state.selectedSlots, jammedRegs) === 0 || state.busy ? "disabled" : ""}>
            Clear Registers
          </button>
        </div>
      </section>

      ${sabotagePanel}

      <section class="panel">
        <div class="panel-header">
          <h2 class="panel-title">Your Hand (${game.hand.length})</h2>
          <span class="eyebrow" style="margin:0;">Tap to slot</span>
        </div>
        ${
          state.purgeMode
            ? `<div class="purge-hint">Tap a glowing <strong>Fault</strong> card (in hand or jammed register) to return it to the Fault Supply for 1 Energy.</div>`
            : ""
        }
        <div class="ctrl-hand-grid">${handHtml}</div>
      </section>
    </div>
  `;
}

function renderSabotageNoticeHtml(game: ClientGameView): string {
  const notice = (game.last_notice ?? "").trim();
  if (!notice) return "";
  return `<div class="sabotage-alert-banner" role="alert">
    <span class="tag tag-reboot">Sabotage</span>
    <span>${escapeHtml(notice)}</span>
  </div>`;
}

function getEffectiveSabotageTarget(game: ClientGameView, selfId: number): number {
  const opponents = game.players.filter((p) => p.id !== selfId);
  if (opponents.length === 0) return 0;
  if (opponents.some((o) => o.id === state.sabotageTargetId)) {
    return state.sabotageTargetId;
  }
  state.sabotageTargetId = opponents[0].id;
  return state.sabotageTargetId;
}

function renderSabotagePanelHtml(game: ClientGameView, self: PlayerPublicView): string {
  if (!game.sabotage_enabled || game.phase !== "programming" || self.locked) return "";
  const opponents = game.players.filter((p) => p.id !== self.id);
  const selectedId = getEffectiveSabotageTarget(game, self.id);
  const hasTarget = opponents.length > 0 && selectedId > 0;

  const chips = opponents
    .map((o) => {
      const selected = o.id === selectedId;
      return `<button type="button" class="target-chip ${selected ? "is-selected" : ""}" data-action="select-sabotage-target" data-target-id="${o.id}" aria-pressed="${selected}">
        ${renderPlayerBadgeSvg(o.color_id, 20)}
        <span>${escapeHtml(o.name)}</span>
      </button>`;
    })
    .join("");

  return `<section class="panel sabotage-panel" aria-label="Sabotage attacks">
    <div class="sabotage-panel-top">
      <div>
        <span class="eyebrow" style="color:#fda4af;margin:0;">Sabotage Mode</span>
        <strong style="font-size:0.86rem;margin-inline-start:0.45rem;">Inject a Fault into an opponent's discard</strong>
      </div>
      <span class="tag tag-reboot">Energy: ${self.energy}</span>
    </div>
    <div class="sabotage-targets">${hasTarget ? chips : `<span class="empty-state">No opponents available</span>`}</div>
    <div class="sabotage-attacks-row">
      <button type="button" class="btn btn-sm btn-danger" data-action="sabotage-attack" data-sabotage-kind="sabotage_short_circuit" ${!hasTarget || self.energy < 2 || state.busy ? "disabled" : ""}>
        Short Circuit (2E)
      </button>
      <button type="button" class="btn btn-sm btn-danger" data-action="sabotage-attack" data-sabotage-kind="sabotage_feedback_loop" ${!hasTarget || self.energy < 2 || state.busy ? "disabled" : ""}>
        Feedback Loop (2E)
      </button>
      <button type="button" class="btn btn-sm btn-danger" data-action="sabotage-attack" data-sabotage-kind="sabotage_reboot_fault" ${!hasTarget || self.energy < 3 || state.busy ? "disabled" : ""}>
        Reboot Fault (3E)
      </button>
    </div>
  </section>`;
}

function renderBoardCaptionStrip(game: ClientGameView, curEv: StepEventView | null): string {
  const events = game.last_round_events;
  const hasEvents = events.length > 0;
  const isCountingDown = state.playbackActive && state.playbackCountdownSec > 0;
  const tagText = isCountingDown
    ? `Starting in ${state.playbackCountdownSec}s`
    : curEv
      ? `${curEv.register > 0 ? `R${curEv.register}` : "End"} · ${getSubStepLabel(curEv.sub_step)}`
      : `Round ${game.round}`;
  const msgText = isCountingDown
    ? `Eyes on the Screen · Round ${game.last_round_num} starts in ${state.playbackCountdownSec}s…`
    : curEv
      ? curEv.message
      : hasEvents
        ? `${events.length} events recorded from Round ${game.last_round_num}.`
        : "Lock 5 registers to execute the factory round.";
  const stepBadge = hasEvents
    ? state.playbackActive
      ? `${state.playbackIndex + 1}/${events.length}`
      : `${events.length}`
    : "0";

  return `<div class="board-caption-strip${isCountingDown ? " is-countdown" : ""}">
    <div class="board-caption-main">
      <span class="tag tag-host">${escapeHtml(tagText)}</span>
      <span class="board-caption-msg" title="${escapeHtml(msgText)}">${escapeHtml(msgText)}</span>
    </div>
    <div class="board-caption-actions obs-hide">
      ${
        isCountingDown
          ? `<button type="button" class="btn btn-sm btn-primary" data-action="start-playback-now">Start Now</button>`
          : hasEvents
            ? `<button type="button" class="btn btn-sm ${state.playbackPlaying ? "btn-active" : "btn-primary"}" data-action="pb-toggle">${state.playbackPlaying ? "Pause" : "Play"}</button>
               <button type="button" class="btn btn-sm ${state.playbackSpeed !== 1 ? "btn-active" : ""}" data-action="pb-speed">${state.playbackSpeed}×</button>`
            : ""
      }
      <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-controls-drawer" aria-expanded="${state.controlsDrawerOpen}">
        Controls &amp; Feed <span class="caption-count">${escapeHtml(stepBadge)}</span>
      </button>
    </div>
  </div>`;
}

function renderControlsDrawerShell(): string {
  return `
    <button type="button" class="controls-drawer-tab obs-hide" id="controls-drawer-tab" data-action="toggle-controls-drawer" aria-controls="controls-drawer" aria-expanded="false">
      Controls &amp; Feed
    </button>
    <aside id="controls-drawer" class="controls-drawer obs-hide" aria-label="Playback controls and live feed">
      <header class="controls-drawer-header">
        <div>
          <h2 class="panel-title">Playback &amp; Feed</h2>
          <span class="tag" id="narration-round-tag" hidden></span>
        </div>
        <button type="button" class="btn btn-ghost btn-icon" data-action="close-controls-drawer" aria-label="Close playback drawer">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <line x1="6" y1="6" x2="18" y2="18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
            <line x1="18" y1="6" x2="6" y2="18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
          </svg>
        </button>
      </header>
      <div class="controls-drawer-body">
        <div id="drawer-delay-slot"></div>
        <div id="playback-bar-slot"></div>
        <div class="narration-feed" id="narration-feed"></div>
      </div>
    </aside>
  `;
}

function renderProgrammingTray(game: ClientGameView): string {
  const self = getSelfPlayer(game);
  if (!self || game.phase !== "programming") return "";

  const curEv = getCurrentEvent();
  const prevProgram = game.last_locked_program ?? [];
  // Keep executing Round N cards visible in the 5 registers until playback ends or Skip is clicked!
  if (state.playbackActive && prevProgram.length > 0) {
    const activeReg = curEv?.register ?? 0;
    const isCleanup = curEv?.sub_step === "cleanup";
    const execCards = prevProgram
      .map((card, i) => {
        const regNum = i + 1;
        const isExec = !isCleanup && activeReg === regNum;
        const isDone = isCleanup || (activeReg > 0 && regNum < activeReg);
        const cls = ["register-slot", "filled"];
        if (isExec) cls.push("is-executing");
        else if (isDone) cls.push("is-executed");
        const stateLbl = isExec ? "Running" : isDone ? "Done" : "Queued";
        return `<div class="${cls.join(" ")}">
          <div class="register-label"><span>R${regNum}</span><span>${stateLbl}</span></div>
          <div>${renderCardSvg(card, { slotIndex: i, compact: true })}</div>
        </div>`;
      })
      .join("");

    const dimmedHand = game.hand
      .map(
        (card) => `<div class="card-btn is-next-hand" aria-disabled="true">
          ${renderCardSvg(card)}
        </div>`,
      )
      .join("");

    return `<section class="panel programming-tray is-executing-tray">
      <div class="tray-top">
        <div>
          <p class="eyebrow">Round ${game.last_round_num} · Executing</p>
          <h2 class="panel-title">Running Program — Next Round Hand Preview</h2>
        </div>
        <div class="tray-actions">
          <button type="button" class="btn btn-sm btn-amber" data-action="pb-skip">Skip to Round ${game.round}</button>
        </div>
      </div>
      <div class="tray-deck-dock">
        <div class="registers-row">${execCards}</div>
        <div class="tray-deck-divider" aria-hidden="true"></div>
        <div class="hand-row">${dimmedHand}</div>
      </div>
    </section>`;
  }

  if (self.locked) {
    if (self.shutdown) {
      const waitingCount = game.players.filter((p) => !p.locked).length;
      return `<section class="panel programming-tray shutdown-locked-card">
        <div class="tray-top">
          <div>
            <p class="eyebrow">Round ${game.round} · Shutdown</p>
            <h2 class="panel-title">Powered Down (Shutdown) — Waiting for ${waitingCount} ${waitingCount === 1 ? "pilot" : "pilots"}</h2>
          </div>
          <span class="tag tag-shutdown">SHUTDOWN</span>
        </div>
        <p style="font-size:0.88rem;color:var(--ink-secondary);">All Faults cleared! Your robot is offline this round and will boot back up next round.</p>
      </section>`;
    }
    const lockedCards = game.locked_program
      .map(
        (card, i) => `<div class="register-slot filled">
          <div class="register-label"><span>Register ${i + 1}</span><span>Locked</span></div>
          <div>${renderCardSvg(card, { slotIndex: i, compact: true })}</div>
        </div>`,
      )
      .join("");
    const waitingCount = game.players.filter((p) => !p.locked).length;
    return `<section class="panel programming-tray">
      <div class="tray-top">
        <div>
          <p class="eyebrow">Round ${game.round} · Ready</p>
          <h2 class="panel-title">Program Locked — Waiting for ${waitingCount} ${waitingCount === 1 ? "pilot" : "pilots"}</h2>
        </div>
        <span class="tag tag-locked">Locked In</span>
      </div>
      <div class="registers-row">${lockedCards}</div>
    </section>`;
  }

  const handMap = new Map<number, CardView>();
  for (const c of game.hand) handMap.set(c.id, c);
  const jammedRegs = game.jammed_registers ?? [];
  const jammedByIdx = new Map<number, JammedRegisterView>();
  for (const j of jammedRegs) {
    if (j.register >= 1 && j.register <= 5) jammedByIdx.set(j.register - 1, j);
  }

  const dealKey = `${game.code}:${game.round}`;
  const isFreshDeal = dealKey !== lastDealtRoundKey;
  if (isFreshDeal) lastDealtRoundKey = dealKey;
  const freshSlotIdx = lastSlottedIndex;
  lastSlottedIndex = null;

  const registersHtml = [0, 1, 2, 3, 4]
    .map((idx) => {
      const jammed = jammedByIdx.get(idx);
      if (jammed) {
        const isPurgeTarget = state.purgeMode;
        return `<div class="register-slot is-jammed${isPurgeTarget ? " is-purge-target" : ""}">
          <div class="register-label"><span>Register ${idx + 1}</span><span>Jammed</span></div>
          <button type="button" class="card-btn" data-action="jammed-card" data-card-id="${jammed.card.id}"${renderCardTitleAttr(jammed.card)}>
            ${renderCardSvg(jammed.card, { slotIndex: idx, compact: true, jammed: true })}
          </button>
        </div>`;
      }
      const cardId = state.selectedSlots[idx];
      const card = cardId !== null ? handMap.get(cardId) : undefined;
      if (!card) {
        return `<div class="register-slot">
          <div class="register-label"><span>Register ${idx + 1}</span><span>Empty</span></div>
          <p class="empty-state" style="text-align:center;margin-block:auto;">Click a card</p>
        </div>`;
      }
      const slotAnim = freshSlotIdx === idx ? " card-slot-in" : "";
      return `<div class="register-slot filled">
        <div class="register-label"><span>Register ${idx + 1}</span><span>Remove</span></div>
        <button type="button" class="card-btn${slotAnim}" data-action="unslot-card" data-slot="${idx}">
          ${renderCardSvg(card, { slotIndex: idx, compact: true })}
        </button>
      </div>`;
    })
    .join("");

  const allFaultsCount = game.hand.filter((c) => c.is_fault).length + jammedRegs.length;
  const canPurge = self.energy >= 1 && allFaultsCount > 0;
  const canOverclock = self.energy >= 2;
  const faultStatus = getMandatoryFaultStatus(game.hand, state.selectedSlots, jammedRegs);
  const submissionIds = buildSubmissionCardIds(state.selectedSlots, jammedRegs);
  const filledCount = jammedRegs.length + countSlottedHandCards(state.selectedSlots, jammedRegs);
  const canLock = submissionIds !== null && faultStatus.missing === 0;
  const lockLabel =
    submissionIds !== null && faultStatus.missing > 0
      ? `Slot ${faultStatus.missing} Fault Card${faultStatus.missing > 1 ? "s" : ""}`
      : "Lock Program";

  const handHtml = game.hand
    .map((card, handIdx) => {
      const slotIdx = state.selectedSlots.indexOf(card.id);
      const isSlotted = slotIdx >= 0;
      const isPurgeTarget = state.purgeMode && card.is_fault;
      const isReqFault = card.is_fault && !isSlotted && faultStatus.missing > 0;
      const dealCls = isFreshDeal ? " card-deal-in" : "";
      const dealStyle = isFreshDeal ? ` style="--deal-delay:${handIdx * 28}ms"` : "";
      return `<button
        type="button"
        class="card-btn ${isSlotted ? "is-slotted" : ""} ${isPurgeTarget ? "is-purge-target" : ""} ${isReqFault ? "is-required-fault" : ""}${dealCls}"${dealStyle}
        data-action="hand-card"
        data-card-id="${card.id}"
        aria-pressed="${isSlotted ? "true" : "false"}"${renderCardTitleAttr(card)}
      >
        ${isReqFault ? `<span class="must-play-badge">Must Play</span>` : ""}
        ${renderCardSvg(card, { slotIndex: isSlotted ? slotIdx : undefined })}
      </button>`;
    })
    .join("");

  const faultNotice =
    faultStatus.required > 0 || jammedRegs.length > 0
      ? `<div class="fault-required-banner" role="alert">
          ${formatJammedSummary(jammedRegs)}
          ${faultStatus.required > 0 ? `Slot all ${faultStatus.required} Fault card${faultStatus.required > 1 ? "s" : ""} in hand (${faultStatus.slotted}/${faultStatus.required}), ` : ""}
          or <strong>Purge Fault (1E)</strong> before locking.
        </div>`
      : "";

  const sabotagePanel = renderSabotagePanelHtml(game, self);

  return `<section class="panel programming-tray">
    <div class="tray-top">
      <div>
        <p class="eyebrow">Phase 1 · Programming</p>
        <h2 class="panel-title">Slot 5 Registers (${filledCount}/5)</h2>
      </div>
      <div class="tray-actions">
        <button type="button" class="btn btn-sm ${state.purgeMode ? "btn-danger" : ""}" data-action="toggle-purge" ${!canPurge || state.busy ? "disabled" : ""}>
          ${state.purgeMode ? "Cancel Purge" : "Purge Fault (1E)"}
        </button>
        <button type="button" class="btn btn-sm btn-emerald" data-action="overclock-draw" ${!canOverclock || state.busy ? "disabled" : ""}>
          Overclock Draw (2E)
        </button>
        <button type="button" class="btn btn-sm btn-shutdown" data-action="power-down" title="Clear ALL Faults &amp; jammed Short Circuits, skip this round motionless without firing lasers" ${state.busy ? "disabled" : ""}>
          ${self.faults_count > 0 ? `Power Down (Clear ${self.faults_count})` : "Power Down"}
        </button>
        <button type="button" class="btn btn-sm" data-action="clear-program" ${countSlottedHandCards(state.selectedSlots, jammedRegs) === 0 || state.busy ? "disabled" : ""}>
          Clear
        </button>
        <button type="button" class="btn btn-primary" data-action="lock-program" ${!canLock || state.busy ? "disabled" : ""}>
          ${escapeHtml(lockLabel)}
        </button>
      </div>
    </div>

    ${faultNotice}
    ${
      state.purgeMode
        ? `<div class="purge-hint">Select a glowing <strong>Fault</strong> card (in hand or jammed register) to return it to the Fault Supply for 1 Energy.</div>`
        : ""
    }

    <div class="tray-deck-dock">
      <div class="registers-row">${registersHtml}</div>
      <div class="tray-deck-divider" aria-hidden="true"></div>
      <div class="hand-row">${handHtml}</div>
    </div>
    ${sabotagePanel}
  </section>`;
}

function renderWinnerBannerHtml(game: ClientGameView): string {
  if (!shouldRevealWinner(game, state.playbackActive, state.playbackIndex, state.playbackCountdownSec)) {
    return "";
  }
  const canHost = canControlRoom(game, state.session);
  const obsClass = isDisplayScreen(state.session) ? ` class="obs-hide"` : "";
  return `<section class="winner-banner" role="status">
    <div>
      <p class="eyebrow" style="color:#fde68a;">Match Complete</p>
      <h2>Winner: ${escapeHtml(game.winner_name || "Unknown Pilot")}</h2>
      <p>All ${game.board.checkpoint_count} checkpoints reached in ${game.last_round_num || game.round} rounds.</p>
    </div>
    <div style="display:flex;gap:0.5rem;flex-wrap:wrap;"${obsClass}>
      ${game.last_round_events.length > 0 ? `<button type="button" class="btn" data-action="pb-replay">Replay Final Round</button>` : ""}
      ${
        canHost
          ? `<button type="button" class="btn btn-amber" data-action="rematch" ${state.busy ? "disabled" : ""}>Rematch</button>`
          : isDisplayScreen(state.session)
            ? ""
            : `<span class="tag">Waiting for host to rematch</span>`
      }
    </div>
  </section>`;
}

function renderNarrationEntriesHtml(game: ClientGameView, emptyText: string): string {
  if (game.last_round_events.length === 0) {
    return `<p class="empty-state">${escapeHtml(emptyText)}</p>`;
  }
  const visible = getVisibleNarrationEvents(game, state.playbackActive, state.playbackIndex);
  const hiddenCount = Math.max(0, game.last_round_events.length - visible.length);
  const entriesHtml = visible
    .map((ev, idx) => {
      const active = state.playbackActive && idx === state.playbackIndex;
      const badge = ev.register > 0 ? `R${ev.register}` : "END";
      return `<button type="button" class="log-entry ${active ? "active" : ""}" data-action="jump-step" data-step="${idx}">
        <span class="log-badge">${badge}</span>
        <span>${escapeHtml(ev.message)}</span>
      </button>`;
    })
    .join("");
  const liveNote =
    hiddenCount > 0
      ? `<p class="narration-live-note">Playing live… ${hiddenCount} more ${hiddenCount === 1 ? "step" : "steps"}</p>`
      : "";
  return entriesHtml + liveNote;
}

function renderArenaShell(root: HTMLElement, isStream: boolean, game: ClientGameView): void {
  const nextKey = `${isStream ? "stream" : "classic"}:${game.board.id}`;
  const existingMount = document.getElementById("board-mount");
  if (mountedViewKey === nextKey && existingMount) {
    return;
  }
  resetMountedArena();
  mountedViewKey = nextKey;

  if (isStream) {
    root.innerHTML = `
      <div class="stream-game-layout">
        <aside class="round-legend-rail" id="round-legend-slot"></aside>
        <section class="arena-stage">
          <div id="notice-slot"></div>
          <div id="winner-slot"></div>
          <div class="board-card">
            <div id="card-flash-slot" class="card-flash-slot" aria-live="polite"></div>
            <div class="board-svg-wrap" id="board-mount"></div>
            <div id="board-caption-slot"></div>
          </div>
        </section>

        <aside class="side-rail">
          <section class="panel side-roster-panel">
            <div class="panel-header">
              <h2 class="panel-title">Pilot Lock-In</h2>
              <span class="tag" id="players-count-tag"></span>
            </div>
            <div class="stream-lock-list" id="players-slot"></div>
            <button type="button" class="btn btn-sm btn-ghost side-drawer-btn obs-hide" data-action="toggle-controls-drawer">
              Playback &amp; Live Feed
            </button>
          </section>
        </aside>
      </div>
      ${renderControlsDrawerShell()}
    `;
  } else {
    root.innerHTML = `
      <div class="game-layout">
        <aside class="round-legend-rail" id="round-legend-slot"></aside>
        <section class="arena-stage">
          <div id="notice-slot"></div>
          <div id="winner-slot"></div>
          <div class="board-card">
            <div id="card-flash-slot" class="card-flash-slot" aria-live="polite"></div>
            <div class="board-svg-wrap" id="board-mount"></div>
            <div id="board-caption-slot"></div>
          </div>
        </section>

        <aside class="side-rail">
          <section class="panel side-roster-panel">
            <div class="panel-header">
              <h2 class="panel-title">Robots</h2>
              <span class="tag" id="players-count-tag"></span>
            </div>
            <div class="player-cards" id="players-slot"></div>
            <button type="button" class="btn btn-sm btn-ghost side-drawer-btn obs-hide" data-action="toggle-controls-drawer">
              Playback &amp; Live Feed
            </button>
          </section>
        </aside>

        <div id="programming-tray-slot" style="grid-column: 1 / -1;"></div>
      </div>
      ${renderControlsDrawerShell()}
    `;
  }
}

function updateActiveArenaInPlace(root: HTMLElement, isStream: boolean, game: ClientGameView): void {
  renderArenaShell(root, isStream, game);

  const curEv = getCurrentEvent();
  const legendHtml = renderRoundOrderLegendHtml({
    phase: game.phase,
    activeSubStep: curEv?.sub_step ?? null,
    activeRegister: curEv?.register ?? 0,
    isPlayingBack: state.playbackActive && curEv !== null,
  });
  const legendSlot = document.getElementById("round-legend-slot");
  if (legendSlot && legendHtml !== lastLegendHtml) {
    legendSlot.innerHTML = legendHtml;
    lastLegendHtml = legendHtml;
  }

  const noticeHtml = renderSabotageNoticeHtml(game);
  const noticeSlot = document.getElementById("notice-slot");
  if (noticeSlot && noticeHtml !== lastNoticeHtml) {
    noticeSlot.innerHTML = noticeHtml;
    lastNoticeHtml = noticeHtml;
  }

  const winnerHtml = renderWinnerBannerHtml(game);
  const winnerSlot = document.getElementById("winner-slot");
  if (winnerSlot && winnerHtml !== lastWinnerHtml) {
    winnerSlot.innerHTML = winnerHtml;
    lastWinnerHtml = winnerHtml;
  }

  const boardMount = document.getElementById("board-mount");
  if (boardMount) {
    const eventKey =
      state.playbackActive && curEv
        ? `r${game.last_round_num}-s${state.playbackIndex}-${curEv.register}-${curEv.sub_step}-${curEv.actor_id}`
        : `live-v${game.version}`;
    if (state.playbackActive && curEv && eventKey !== lastSoundEventKey) {
      lastSoundEventKey = eventKey;
      const cue = soundCueForEvent(curEv);
      if (cue) soundEngine.play(cue);
    }
    boardAnimator.update(boardMount, {
      board: game.board,
      players: game.players,
      snapshot: curEv?.robots ?? null,
      event: curEv,
      eventKey,
      selfId: isStream ? -1 : game.self_id,
      speed: state.playbackSpeed,
      showCoords: true,
    });
  }

  const flashSlot = document.getElementById("card-flash-slot");
  if (flashSlot) {
    const isReveal = state.playbackActive && curEv?.sub_step === "card_reveal" && curEv.card_kind.length > 0;
    const sourceKind = curEv?.source_card_kind ?? "";
    const flashKey = isReveal
      ? `r${game.last_round_num}-s${state.playbackIndex}-${curEv.actor_id}-${sourceKind}-${curEv.card_kind}`
      : "";
    if (flashKey !== lastFlashKey) {
      lastFlashKey = flashKey;
      if (!isReveal || !curEv) {
        flashSlot.innerHTML = "";
      } else {
        const actor = game.players.find((p) => p.id === curEv.actor_id) ?? null;
        const actionCard = buildPreviewCardFromKind(curEv.card_kind, 9000 + state.playbackIndex);
        const sourceCard = sourceKind ? buildPreviewCardFromKind(sourceKind, 8000 + state.playbackIndex) : null;
        if (actor && sourceCard && actionCard) {
          flashSlot.innerHTML = `<div class="card-flash-overlay is-fault is-dual">
            <div class="card-flash-meta">
              <span class="tag tag-host">Register ${curEv.register}</span>
              <div class="card-flash-actor">
                ${renderPlayerBadgeSvg(actor.color_id, 30)}
                <strong>${escapeHtml(actor.name)}</strong>
              </div>
              <span class="card-flash-verb">${escapeHtml(`${sourceCard.name} - ${actionCard.name}`)}</span>
            </div>
            <div class="card-flash-art-pair">
              <div class="card-flash-art">${renderCardSvg(sourceCard, { compact: true, hidePriority: true })}</div>
              <span class="card-flash-arrow" aria-hidden="true">→</span>
              <div class="card-flash-art">${renderCardSvg(actionCard, { compact: true, hidePriority: true })}</div>
            </div>
          </div>`;
        } else if (actor && actionCard) {
          flashSlot.innerHTML = `<div class="card-flash-overlay${actionCard.is_fault ? " is-fault" : ""}">
            <div class="card-flash-meta">
              <span class="tag tag-host">Register ${curEv.register}</span>
              <div class="card-flash-actor">
                ${renderPlayerBadgeSvg(actor.color_id, 30)}
                <strong>${escapeHtml(actor.name)}</strong>
              </div>
              <span class="card-flash-verb">${actionCard.is_fault ? "Resolves Fault" : "Reveals"}</span>
            </div>
            <div class="card-flash-art">${renderCardSvg(actionCard, { compact: true, hidePriority: true })}</div>
          </div>`;
        } else {
          flashSlot.innerHTML = "";
        }
      }
    }
  }

  const captionHtml = renderBoardCaptionStrip(game, curEv);
  const captionSlot = document.getElementById("board-caption-slot");
  if (captionSlot && captionHtml !== lastCaptionHtml) {
    captionSlot.innerHTML = captionHtml;
    lastCaptionHtml = captionHtml;
  }

  const drawerEl = document.getElementById("controls-drawer");
  const drawerTab = document.getElementById("controls-drawer-tab");
  if (drawerEl) {
    drawerEl.classList.toggle("is-open", state.controlsDrawerOpen);
  }
  if (drawerTab) {
    drawerTab.setAttribute("aria-expanded", String(state.controlsDrawerOpen));
    drawerTab.classList.toggle("is-hidden", state.controlsDrawerOpen);
  }

  const drawerDelaySlot = document.getElementById("drawer-delay-slot");
  if (drawerDelaySlot) {
    let drawerDelayHtml = "";
    if (canControlRoom(game, state.session)) {
      const d = game.stream_delay_sec ?? 0;
      drawerDelayHtml = `<div class="delay-slider-card">
        <div class="delay-slider-head">
          <label for="drawer-delay-slider"><strong>Couch / Stream Delay</strong></label>
          <span class="tag">${d === 0 ? "Off (0s)" : `${d}s`}</span>
        </div>
        <input type="range" id="drawer-delay-slider" min="0" max="10" step="1" value="${d}" data-action="change-room-delay" ${state.busy ? "disabled" : ""} />
      </div>`;
    }
    if (drawerDelayHtml !== lastDrawerDelayHtml) {
      drawerDelaySlot.innerHTML = drawerDelayHtml;
      lastDrawerDelayHtml = drawerDelayHtml;
    }
  }

  const playbackHtml = renderPlaybackBar(game, curEv);
  const playbackSlot = document.getElementById("playback-bar-slot");
  if (playbackSlot && playbackHtml !== lastPlaybackHtml) {
    playbackSlot.innerHTML = playbackHtml;
    lastPlaybackHtml = playbackHtml;
  }

  const countTag = document.getElementById("players-count-tag");
  if (countTag) {
    if (isStream) {
      const lockedCount = game.players.filter((p) => p.locked).length;
      countTag.textContent = `${lockedCount} / ${game.players.length}`;
      countTag.className = `tag ${lockedCount === game.players.length && game.players.length > 0 ? "tag-locked" : ""}`;
    } else {
      countTag.textContent = `${game.players.length} active`;
      countTag.className = "tag";
    }
  }

  const playersHtml = isStream
    ? renderStreamLockBoard(game, curEv)
    : sortPlayersByTurnOrder(game.players, curEv)
        .map((p) => renderPlayerStatusCard(p, game, curEv))
        .join("");
  const playersSlot = document.getElementById("players-slot");
  if (playersSlot && playersHtml !== lastPlayersHtml) {
    playersSlot.innerHTML = playersHtml;
    lastPlayersHtml = playersHtml;
  }

  const roundTag = document.getElementById("narration-round-tag");
  if (roundTag) {
    if (game.last_round_num > 0) {
      roundTag.hidden = false;
      roundTag.textContent = `Round ${game.last_round_num}`;
    } else {
      roundTag.hidden = true;
    }
  }

  const emptyText = isStream
    ? `Waiting for pilots to lock in Round ${game.round}…`
    : "No round events yet. Events will appear here once everyone locks in.";
  const narrationHtml = renderNarrationEntriesHtml(game, emptyText);
  const feedEl = document.getElementById("narration-feed");
  if (feedEl && narrationHtml !== lastNarrationHtml) {
    feedEl.innerHTML = narrationHtml;
    lastNarrationHtml = narrationHtml;
  }

  if (!isStream) {
    const trayHtml = renderProgrammingTray(game);
    const traySlot = document.getElementById("programming-tray-slot");
    if (traySlot && trayHtml !== lastTrayHtml) {
      traySlot.innerHTML = trayHtml;
      lastTrayHtml = trayHtml;
    }
  }
}

function render(): void {
  renderHeaderAndRail();
  const root = $("app-root");
  if (!state.game || !state.session) {
    resetMountedArena();
    root.innerHTML = renderLandingHtml();
    if (state.focusJoinName) {
      state.focusJoinName = false;
      const input = document.getElementById("join-name") as HTMLInputElement | null;
      if (input) input.focus();
    }
    return;
  }

  if (state.game.phase === "abandoned") {
    resetMountedArena();
    root.innerHTML = renderAbandonedHtml(state.game);
    return;
  }

  if (isDisplayScreen(state.session)) {
    if (state.game.phase === "lobby") {
      resetMountedArena();
      root.innerHTML = renderStreamLobbyHtml(state.game);
      return;
    }
    updateActiveArenaInPlace(root, true, state.game);
  } else if (isControllerLayout(state.game, state.session)) {
    resetMountedArena();
    root.innerHTML = renderControllerViewHtml(state.game);
    return;
  } else if (state.game.phase === "lobby") {
    resetMountedArena();
    root.innerHTML = renderClassicLobbyHtml(state.game);
    return;
  } else {
    updateActiveArenaInPlace(root, false, state.game);
  }

  const activeLog = root.querySelector(".log-entry.active");
  if (activeLog && typeof activeLog.scrollIntoView === "function") {
    activeLog.scrollIntoView({ block: "nearest" });
  }
}

function refreshPeekDialogIfOpen(): void {
  const dialog = $<HTMLDialogElement>("peek-board-dialog");
  if (!dialog.open || !state.game) return;
  $("peek-board-body").innerHTML = renderBoardSvg({
    board: state.game.board,
    players: state.game.players,
    selfId: state.game.self_id,
    showCoords: true,
  });
}

function openPeekBoardDialog(): void {
  if (!state.game) return;
  const dialog = $<HTMLDialogElement>("peek-board-dialog");
  $("peek-board-title").textContent = `${state.game.board.name} — Round ${state.game.round}`;
  $("peek-board-body").innerHTML = renderBoardSvg({
    board: state.game.board,
    players: state.game.players,
    selfId: state.game.self_id,
    showCoords: true,
  });
  if (!dialog.open) {
    dialog.showModal();
  }
}

function renderSpeakerIconSvg(muted: boolean): string {
  if (muted) {
    return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polygon points="11,5 6,9 2,9 2,15 6,15 11,19" fill="currentColor" stroke="none"/>
      <line x1="22" y1="9" x2="16" y2="15"/>
      <line x1="16" y1="9" x2="22" y2="15"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11,5 6,9 2,9 2,15 6,15 11,19" fill="currentColor" stroke="none"/>
    <path d="M15.5 8.5a5 5 0 0 1 0 7"/>
    <path d="M19 5a9.5 9.5 0 0 1 0 14"/>
  </svg>`;
}

function syncSoundControls(): void {
  const muted = soundEngine.isMuted();
  const volPct = Math.round(soundEngine.getVolume() * 100);
  const toggleBtn = document.getElementById("btn-sound-toggle");
  if (toggleBtn) {
    toggleBtn.innerHTML = renderSpeakerIconSvg(muted);
    toggleBtn.setAttribute("aria-pressed", String(muted));
    toggleBtn.setAttribute("aria-label", muted ? "Unmute sound effects" : "Mute sound effects");
  }
  const slider = document.getElementById("sound-volume-slider") as HTMLInputElement | null;
  if (slider) slider.value = String(volPct);
  const pctLabel = document.getElementById("sound-volume-pct");
  if (pctLabel) pctLabel.textContent = `${volPct}%`;
}

async function openCreditsDialog(): Promise<void> {
  const dialog = $<HTMLDialogElement>("credits-dialog");
  const body = $("credits-dialog-body");
  body.innerHTML = renderCreditsDialogHtml(soundEngine.getManifest(), soundEngine.isMuted());
  if (!dialog.open) {
    dialog.showModal();
  }
  const manifest = await soundEngine.loadManifest();
  if (manifest) {
    body.innerHTML = renderCreditsDialogHtml(manifest, soundEngine.isMuted());
  } else {
    body.innerHTML = renderCreditsDialogHtml(null, soundEngine.isMuted(), "Unable to fetch /sfx/credits.json");
  }
}

function renderTutorialStep(): void {
  const body = document.getElementById("tutorial-dialog-body");
  if (body) {
    body.innerHTML = renderTutorialDialogHtml(state.tutorialStep);
  }
}

function openTutorialDialog(stepIndex = 0): void {
  state.tutorialStep = Math.max(0, Math.min(TUTORIAL_SLIDE_COUNT - 1, Math.trunc(stepIndex)));
  const dialog = $<HTMLDialogElement>("tutorial-dialog");
  renderTutorialStep();
  if (!dialog.open) {
    dialog.showModal();
  }
}

function openRulesDialog(): void {
  const dialog = $<HTMLDialogElement>("rules-dialog");
  if (!dialog.open) {
    dialog.showModal();
  }
}

function installDialogLightDismissFallback(dialog: HTMLDialogElement): void {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  let startedOutside = false;
  dialog.addEventListener("pointerdown", (e) => {
    startedOutside = e.target === dialog;
  });
  dialog.addEventListener("pointerup", (e) => {
    if (startedOutside && e.target === dialog) {
      dialog.close();
    }
    startedOutside = false;
  });
}

function setViewMode(mode: ViewMode): void {
  if (!state.session) return;
  state.session.viewMode = mode;
  saveStoredSession(state.session);
  render();
}

function bindEvents(): void {
  const tutorialDialog = $<HTMLDialogElement>("tutorial-dialog");
  installDialogLightDismissFallback(tutorialDialog);

  const rulesDialog = $<HTMLDialogElement>("rules-dialog");
  $("rules-dialog-body").innerHTML = renderRulesDialogBodyHtml();
  installDialogLightDismissFallback(rulesDialog);

  const creditsDialog = $<HTMLDialogElement>("credits-dialog");
  installDialogLightDismissFallback(creditsDialog);

  const peekDialog = $<HTMLDialogElement>("peek-board-dialog");
  installDialogLightDismissFallback(peekDialog);

  syncSoundControls();
  const unlockOnce = () => {
    soundEngine.unlock();
  };
  document.addEventListener("pointerdown", unlockOnce, { once: true });
  document.addEventListener("keydown", unlockOnce, { once: true });

  $("btn-sound-toggle").addEventListener("click", () => {
    soundEngine.unlock();
    const muted = soundEngine.toggleMuted();
    syncSoundControls();
    if (!muted) soundEngine.play("ui_click");
    if (creditsDialog.open && soundEngine.getManifest()) {
      $("credits-dialog-body").innerHTML = renderCreditsDialogHtml(soundEngine.getManifest(), muted);
    }
  });

  $("sound-volume-slider").addEventListener("input", (e) => {
    const raw = Number((e.target as HTMLInputElement).value);
    if (!Number.isNaN(raw)) {
      soundEngine.setVolume(raw / 100);
      syncSoundControls();
    }
  });

  $("btn-sound-test").addEventListener("click", () => {
    soundEngine.unlock();
    soundEngine.play("energy", true);
  });

  $("btn-sound-credits").addEventListener("click", () => {
    const pop = document.getElementById("sound-settings-popover") as (HTMLElement & { hidePopover?: () => void }) | null;
    if (pop && typeof pop.hidePopover === "function") {
      try {
        pop.hidePopover();
      } catch {
        // Ignore popover close error
      }
    }
    void openCreditsDialog();
  });

  $("btn-rules-open-credits").addEventListener("click", () => {
    rulesDialog.close();
    void openCreditsDialog();
  });

  creditsDialog.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-action='preview-sfx']");
    if (!btn) return;
    const cue = btn.dataset.cue as import("./sound").SoundCue | undefined;
    if (cue) {
      soundEngine.unlock();
      soundEngine.play(cue, true);
    }
  });

  $("btn-open-tutorial").addEventListener("click", () => openTutorialDialog(0));
  $("btn-open-rules").addEventListener("click", () => openRulesDialog());
  $("btn-leave-room").addEventListener("click", () => leaveRoom(true));
  $("btn-view-controller").addEventListener("click", () => setViewMode("controller"));
  $("btn-view-full").addEventListener("click", () => setViewMode("full"));

  tutorialDialog.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "tutorial-prev") {
      state.tutorialStep = Math.max(0, state.tutorialStep - 1);
      renderTutorialStep();
    } else if (action === "tutorial-next") {
      state.tutorialStep = Math.min(TUTORIAL_SLIDE_COUNT - 1, state.tutorialStep + 1);
      renderTutorialStep();
    } else if (action === "tutorial-goto") {
      const idx = Number(btn.dataset.step);
      if (!Number.isNaN(idx)) {
        state.tutorialStep = Math.max(0, Math.min(TUTORIAL_SLIDE_COUNT - 1, idx));
        renderTutorialStep();
      }
    } else if (action === "tutorial-close") {
      tutorialDialog.close();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (tutorialDialog.open) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        state.tutorialStep = Math.max(0, state.tutorialStep - 1);
        renderTutorialStep();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        state.tutorialStep = Math.min(TUTORIAL_SLIDE_COUNT - 1, state.tutorialStep + 1);
        renderTutorialStep();
        return;
      }
    }
    if (e.key === "Escape" && state.controlsDrawerOpen) {
      state.controlsDrawerOpen = false;
      const drawerEl = document.getElementById("controls-drawer");
      const drawerTab = document.getElementById("controls-drawer-tab");
      if (drawerEl) drawerEl.classList.remove("is-open");
      if (drawerTab) {
        drawerTab.setAttribute("aria-expanded", "false");
        drawerTab.classList.remove("is-hidden");
      }
    }
  });

  const brandEl = document.querySelector<HTMLElement>(".brand");
  if (brandEl) {
    brandEl.classList.add("brand-home-link");
    brandEl.setAttribute("role", "link");
    brandEl.setAttribute("tabindex", "0");
    brandEl.setAttribute("aria-label", "G.O.A.T. Home");
    const goHome = () => {
      if (!state.game && !state.session) navigateLanding("home");
    };
    brandEl.addEventListener("click", goHome);
    brandEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        goHome();
      }
    });
  }

  window.addEventListener("popstate", () => {
    if (state.game || state.session) return;
    const parsed = parseLandingRoute(window.location.pathname, window.location.search);
    state.landingPage = parsed.page;
    if (parsed.joinCode) {
      state.draftJoinCode = parsed.joinCode;
      state.focusJoinName = true;
    }
    if (parsed.streamCode) {
      state.draftStreamCode = parsed.streamCode;
    }
    render();
  });

  const root = $("app-root");

  root.addEventListener("pointermove", (e) => {
    if (state.game || state.landingPage !== "maps" || state.mapsTab !== "editor") return;
    const cell = (e.target as Element | null)?.closest<SVGElement>(".ed-hit-cell");
    const ghostLayer = document.getElementById("editor-ghost-layer");
    if (!cell) {
      if (state.editorHoverCell !== null) {
        state.editorHoverCell = null;
        if (ghostLayer) ghostLayer.innerHTML = "";
      }
      return;
    }
    const gx = Number(cell.dataset.gridX);
    const gy = Number(cell.dataset.gridY);
    if (Number.isNaN(gx) || Number.isNaN(gy)) return;
    if (state.editorHoverCell && state.editorHoverCell.x === gx && state.editorHoverCell.y === gy) {
      return;
    }
    state.editorHoverCell = { x: gx, y: gy };
    if (ghostLayer) {
      ghostLayer.innerHTML = renderEditorGhostMarkup(
        gx,
        gy,
        state.editorTool,
        state.editorDir,
        state.editorParam,
        state.editorPushRegs,
      );
    }
  });

  root.addEventListener("pointerout", (e) => {
    if (state.game || state.landingPage !== "maps" || state.mapsTab !== "editor") return;
    const related = e.relatedTarget as Element | null;
    if (related && related.closest(".ed-svg-wrap")) return;
    if (state.editorHoverCell !== null) {
      state.editorHoverCell = null;
      const ghostLayer = document.getElementById("editor-ghost-layer");
      if (ghostLayer) ghostLayer.innerHTML = "";
    }
  });

  root.addEventListener(
    "wheel",
    (e) => {
      if (state.game || state.landingPage !== "maps" || state.mapsTab !== "editor") return;
      const target = e.target as Element | null;
      if (!target || !target.closest(".ed-svg-wrap, .maps-editor-canvas")) return;
      if (e.deltaY === 0) return;
      if (e.shiftKey && state.editorTool === "push_panel") {
        e.preventDefault();
        state.editorPushRegs = invertPushRegisters(state.editorPushRegs);
        render();
        return;
      }
      const cellEl = target.closest<SVGElement>(".ed-hit-cell");
      const hover = cellEl
        ? { x: Number(cellEl.dataset.gridX), y: Number(cellEl.dataset.gridY) }
        : state.editorHoverCell;
      if (hover && !Number.isNaN(hover.x) && !Number.isNaN(hover.y)) {
        state.editorHoverCell = hover;
        const adj = adjustExistingTileAt(
          state.editorMap,
          hover.x,
          hover.y,
          state.editorTool,
          e.deltaY,
        );
        if (adj.adjusted) {
          e.preventDefault();
          state.editorMap = adj.payload;
          if (adj.dir !== undefined) state.editorDir = adj.dir;
          if (adj.param !== undefined) state.editorParam = adj.param;
          render();
          return;
        }
      }
      const res = stepEditorWheel(state.editorTool, state.editorDir, state.editorParam, e.deltaY);
      if (res.changed) {
        e.preventDefault();
        state.editorTool = res.tool;
        state.editorDir = res.dir;
        state.editorParam = res.param;
        render();
      }
    },
    { passive: false },
  );

  root.addEventListener("input", (e) => {
    const target = e.target as HTMLInputElement | null;
    if (!target) return;
    if (target.id === "create-name" || target.id === "join-name") {
      state.draftName = target.value;
    } else if (target.id === "join-code") {
      state.draftJoinCode = target.value.toUpperCase();
    } else if (target.id === "stream-code") {
      state.draftStreamCode = target.value.toUpperCase();
    } else if (target.dataset.action === "change-start-delay") {
      state.startStreamDelay = clampStreamDelaySec(Number(target.value));
      const lbl = document.getElementById("start-delay-val");
      if (lbl) lbl.textContent = state.startStreamDelay === 0 ? "Off (0s)" : `${state.startStreamDelay}s`;
    } else if (target.dataset.action === "change-room-delay") {
      const delay = clampStreamDelaySec(Number(target.value));
      const card = target.closest(".delay-slider-card");
      const lbl = card?.querySelector(".tag");
      if (lbl) lbl.textContent = delay === 0 ? "Off (0s)" : `${delay}s`;
    } else if (target.id === "maps-search-input") {
      state.mapsSearch = target.value;
      if (mapsSearchTimer !== null) window.clearTimeout(mapsSearchTimer);
      mapsSearchTimer = window.setTimeout(() => {
        void fetchCustomMaps();
      }, 260);
    } else if (target.id === "ed-name") {
      state.editorMap = { ...state.editorMap, name: target.value };
    } else if (target.id === "ed-author") {
      state.editorMap = { ...state.editorMap, author: target.value };
    } else if (target.id === "ed-desc") {
      state.editorMap = { ...state.editorMap, description: target.value };
    } else if (target.id === "ed-string-input") {
      state.editorString = target.value;
    }
  });

  root.addEventListener("change", (e) => {
    const target = e.target as HTMLInputElement | HTMLSelectElement | null;
    if (!target) return;
    if (target.dataset.action === "lobby-board" && state.session) {
      const boardId = target.value;
      void runGameAction(async (s) => {
        const resolved = await resolvePlayableBoardId(boardId);
        return defaultApi.setBoard(s.code, s.token, resolved);
      }, "Arena updated.");
    } else if (target.dataset.action === "toggle-start-sabotage") {
      state.startSabotage = (target as HTMLInputElement).checked;
    } else if (target.dataset.action === "toggle-lobby-sabotage" && state.session && state.game) {
      const enabled = (target as HTMLInputElement).checked;
      const delay = state.game.stream_delay_sec ?? 0;
      void runGameAction(
        (s) => defaultApi.setOptions(s.code, s.token, enabled, delay),
        enabled ? "Sabotage Mode enabled!" : "Sabotage Mode disabled.",
      );
    } else if (target.dataset.action === "change-room-delay" && state.session && state.game) {
      const delay = clampStreamDelaySec(Number(target.value));
      const sab = state.game.sabotage_enabled === true;
      void runGameAction(
        (s) => defaultApi.setOptions(s.code, s.token, sab, delay),
        delay === 0 ? "Stream delay turned off." : `Stream delay set to ${delay}s.`,
      );
    } else if (target.dataset.action === "bot-skill" && state.session) {
      const playerId = Number(target.dataset.playerId);
      const skill = target.value as BotSkill;
      if (!Number.isNaN(playerId) && playerId > 0) {
        void runGameAction(
          (s) => defaultApi.manageBots(s.code, s.token, "configure", { playerId, skill }),
          "Bot skill updated.",
        );
      }
    } else if (target.dataset.action === "bot-aggression" && state.session) {
      const playerId = Number(target.dataset.playerId);
      const aggression = target.value as BotAggression;
      if (!Number.isNaN(playerId) && playerId > 0) {
        void runGameAction(
          (s) => defaultApi.manageBots(s.code, s.token, "configure", { playerId, aggression }),
          "Bot aggression updated.",
        );
      }
    } else if (target.id === "maps-sort-select") {
      const val = target.value;
      state.mapsSort = val === "plays" || val === "newest" ? val : "votes";
      void fetchCustomMaps();
    } else if (target.id === "ed-width") {
      const w = Number(target.value);
      if (!Number.isNaN(w)) {
        state.editorMap = resizeCustomMap(state.editorMap, w, state.editorMap.height);
        render();
      }
    } else if (target.id === "ed-height") {
      const h = Number(target.value);
      if (!Number.isNaN(h)) {
        state.editorMap = resizeCustomMap(state.editorMap, state.editorMap.width, h);
        render();
      }
    } else if (target.id === "ed-name" || target.id === "ed-author" || target.id === "ed-desc") {
      render();
    }
  });

  root.addEventListener("submit", (e) => {
    const form = e.target as HTMLFormElement | null;
    if (!form) return;
    e.preventDefault();
    if (form.id === "form-start") {
      if (state.startMode === "stream") {
        void handleCreateStreamGame(state.selectedBoardId);
      } else {
        const input = form.querySelector<HTMLInputElement>("#create-name");
        state.draftName = input?.value ?? state.draftName;
        void handleCreateClassicGame(state.draftName, state.selectedBoardId);
      }
    } else if (form.id === "form-join") {
      const nameInput = form.querySelector<HTMLInputElement>("#join-name");
      const codeInput = form.querySelector<HTMLInputElement>("#join-code");
      state.draftName = nameInput?.value ?? state.draftName;
      state.draftJoinCode = (codeInput?.value ?? state.draftJoinCode).toUpperCase();
      void handleJoinGame(state.draftJoinCode, state.draftName);
    } else if (form.id === "form-stream-watch") {
      const codeInput = form.querySelector<HTMLInputElement>("#stream-code");
      state.draftStreamCode = (codeInput?.value ?? state.draftStreamCode).toUpperCase();
      void handleSpectateGame(state.draftStreamCode, "", false);
    }
  });

  root.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (!action) return;

    switch (action) {
      case "nav-home":
        navigateLanding("home");
        break;
      case "nav-start":
        navigateLanding("start");
        break;
      case "nav-join":
        navigateLanding("join");
        break;
      case "nav-stream":
        navigateLanding("stream");
        break;
      case "nav-maps":
        navigateLanding("maps");
        break;
      case "open-tutorial":
        openTutorialDialog(0);
        break;
      case "leave-home":
        leaveRoom(true);
        break;
      case "reveal-controller-results":
        state.controllerResultsRevealed = true;
        render();
        break;
      case "start-import-map": {
        const input = root.querySelector<HTMLInputElement>("#start-map-import");
        const raw = (input?.value ?? "").trim();
        if (!raw) {
          showToast("Paste a GOATMAP1: share string first.", "error");
          break;
        }
        void (async () => {
          try {
            const imported = await defaultApi.createCustomMap(raw);
            if (!state.customMaps.some((m) => m.id === imported.id)) {
              state.customMaps = [imported, ...state.customMaps];
            }
            state.selectedBoardId = imported.id;
            showToast(`Imported & selected "${imported.name}"!`, "success");
            render();
          } catch (err) {
            showToast(formatError(err), "error");
          }
        })();
        break;
      }
      case "maps-tab": {
        const rawTab = btn.dataset.tab;
        const tab: MapsTab =
          rawTab === "editor" || rawTab === "saved" ? rawTab : "browse";
        state.mapsTab = tab;
        state.mapsError = null;
        state.mapsNotice = null;
        if (tab === "browse") void fetchCustomMaps();
        render();
        break;
      }
      case "maps-save-local": {
        const mapId = btn.dataset.mapId;
        const found = state.customMaps.find((m) => m.id === mapId);
        if (!found) break;
        try {
          const decoded = decodeCustomMapString(found.export_string);
          const { maps, saved } = upsertSavedLocalMap(state.savedMaps, decoded, null);
          state.savedMaps = maps;
          persistSavedLocalMaps(state.savedMaps);
          state.mapsNotice = `Saved "${saved.name}" locally in this browser!`;
          state.mapsError = null;
          showToast(`Saved "${saved.name}" locally.`, "success");
          render();
        } catch (err) {
          state.mapsError = formatError(err);
          render();
        }
        break;
      }
      case "local-new":
        state.editorMap = createStarterCustomMap();
        state.editorLocalId = null;
        state.editorString = "";
        state.mapsTab = "editor";
        state.mapsError = null;
        state.mapsNotice = null;
        render();
        break;
      case "local-import-string": {
        const input = root.querySelector<HTMLInputElement>("#local-import-input");
        const raw = (input?.value ?? "").trim();
        if (!raw) {
          state.mapsError = "Paste a GOATMAP1: string to save locally.";
          render();
          break;
        }
        try {
          const decoded = decodeCustomMapString(raw);
          const { maps, saved } = upsertSavedLocalMap(state.savedMaps, decoded, null);
          state.savedMaps = maps;
          persistSavedLocalMaps(state.savedMaps);
          state.mapsNotice = `Saved "${saved.name}" locally!`;
          state.mapsError = null;
          showToast(`Saved "${saved.name}" locally.`, "success");
        } catch (err) {
          state.mapsError = formatError(err);
        }
        render();
        break;
      }
      case "local-edit": {
        const localId = btn.dataset.localId;
        const found = state.savedMaps.find((m) => m.id === localId);
        if (!found) break;
        try {
          state.editorMap = decodeCustomMapString(found.export_string);
          state.editorString = found.export_string;
          state.editorLocalId = found.id;
          state.mapsTab = "editor";
          state.mapsNotice = `Editing local save "${found.name}".`;
          state.mapsError = null;
        } catch (err) {
          state.mapsError = formatError(err);
        }
        render();
        break;
      }
      case "local-copy-string": {
        const localId = btn.dataset.localId;
        const found = state.savedMaps.find((m) => m.id === localId);
        if (found) {
          copyText(found.export_string, `Copied share string for "${found.name}"!`, found.export_string);
        }
        break;
      }
      case "local-play": {
        const localId = btn.dataset.localId;
        const found = state.savedMaps.find((m) => m.id === localId);
        if (!found) break;
        if (!isSavedLocalMapPlayable(found)) {
          state.mapsError = `"${found.name}" is an incomplete draft. Finish editing it before playing.`;
          render();
          break;
        }
        state.selectedBoardId = found.id;
        navigateLanding("start");
        break;
      }
      case "local-delete": {
        const localId = btn.dataset.localId;
        if (!localId) break;
        const found = state.savedMaps.find((m) => m.id === localId);
        state.savedMaps = deleteSavedLocalMap(state.savedMaps, localId);
        persistSavedLocalMaps(state.savedMaps);
        if (state.editorLocalId === localId) state.editorLocalId = null;
        if (state.selectedBoardId === localId) state.selectedBoardId = "assembly_line";
        state.mapsNotice = found ? `Deleted "${found.name}" from local storage.` : "Deleted local map.";
        state.mapsError = null;
        render();
        break;
      }
      case "ed-save-local": {
        const { maps, saved } = upsertSavedLocalMap(state.savedMaps, state.editorMap, state.editorLocalId);
        state.savedMaps = maps;
        state.editorLocalId = saved.id;
        state.editorString = saved.export_string;
        const ok = persistSavedLocalMaps(state.savedMaps);
        if (ok) {
          state.mapsNotice = `Saved "${saved.name}" locally in this browser.`;
          state.mapsError = null;
          showToast(`Saved "${saved.name}" locally.`, "success");
        } else {
          state.mapsError = "Could not write to localStorage (storage may be full or blocked).";
        }
        render();
        break;
      }
      case "ed-save-local-copy": {
        const { maps, saved } = upsertSavedLocalMap(state.savedMaps, state.editorMap, null);
        state.savedMaps = maps;
        state.editorLocalId = saved.id;
        state.editorString = saved.export_string;
        const ok = persistSavedLocalMaps(state.savedMaps);
        if (ok) {
          state.mapsNotice = `Saved new local copy "${saved.name}".`;
          state.mapsError = null;
          showToast(`Saved copy "${saved.name}" locally.`, "success");
        } else {
          state.mapsError = "Could not write to localStorage (storage may be full or blocked).";
        }
        render();
        break;
      }
      case "maps-import-string": {
        const input = root.querySelector<HTMLInputElement>("#maps-import-input");
        const raw = (input?.value ?? "").trim();
        if (!raw) {
          state.mapsError = "Paste a GOATMAP1: string to import.";
          render();
          break;
        }
        state.mapsError = null;
        state.mapsNotice = null;
        void (async () => {
          try {
            const imported = await defaultApi.createCustomMap(raw);
            state.mapsNotice = `Imported "${imported.name}"!`;
            await fetchCustomMaps();
            render();
          } catch (err) {
            state.mapsError = formatError(err);
            render();
          }
        })();
        break;
      }
      case "maps-vote": {
        const mapId = btn.dataset.mapId;
        if (!mapId) break;
        void (async () => {
          try {
            const res = await defaultApi.voteCustomMap(mapId, state.voterId);
            state.customMaps = state.customMaps.map((m) =>
              m.id === mapId ? { ...m, votes: res.votes, has_voted: res.has_voted } : m,
            );
            render();
          } catch (err) {
            state.mapsError = formatError(err);
            render();
          }
        })();
        break;
      }
      case "maps-copy-string": {
        const mapId = btn.dataset.mapId;
        const found = state.customMaps.find((m) => m.id === mapId);
        if (found) {
          copyText(found.export_string, `Copied share string for "${found.name}"!`, found.export_string);
        }
        break;
      }
      case "maps-remix": {
        const mapId = btn.dataset.mapId;
        const found = state.customMaps.find((m) => m.id === mapId);
        if (!found) break;
        try {
          const decoded = decodeCustomMapString(found.export_string);
          state.editorMap = { ...decoded, name: `${decoded.name.slice(0, 32)} Remix` };
          state.editorString = found.export_string;
          state.editorLocalId = null;
          state.mapsTab = "editor";
          state.mapsNotice = `Loaded "${found.name}" into the Map Editor.`;
          state.mapsError = null;
          render();
        } catch (err) {
          state.mapsError = formatError(err);
          render();
        }
        break;
      }
      case "stock-remix": {
        const boardId = btn.dataset.boardId;
        if (!boardId) break;
        void (async () => {
          try {
            let fullBoard = state.stockBoardCache[boardId];
            if (!fullBoard) {
              fullBoard = await defaultApi.getBoard(boardId);
              state.stockBoardCache[boardId] = fullBoard;
            }
            const payload = boardViewToCustomMapPayload(fullBoard);
            state.editorMap = payload;
            state.editorString = encodeCustomMapString(payload);
            state.editorLocalId = null;
            state.mapsTab = "editor";
            state.mapsNotice = `Loaded stock arena "${fullBoard.name}" into the Map Editor for remixing.`;
            state.mapsError = null;
            render();
          } catch (err) {
            state.mapsError = formatError(err);
            render();
          }
        })();
        break;
      }
      case "maps-play": {
        const mapId = btn.dataset.mapId;
        if (!mapId) break;
        state.selectedBoardId = mapId;
        navigateLanding("start");
        break;
      }
      case "ed-tool": {
        const tool = btn.dataset.tool as EditorTool | undefined;
        if (tool) {
          state.editorTool = tool;
          if (tool === "checkpoint") {
            state.editorParam = Math.min(5, Math.max(1, state.editorParam));
          }
          render();
        }
        break;
      }
      case "ed-dir": {
        const dir = btn.dataset.dir as Dir | undefined;
        if (dir === "N" || dir === "E" || dir === "S" || dir === "W") {
          state.editorDir = dir;
          render();
        }
        break;
      }
      case "ed-param": {
        const p = Number(btn.dataset.param);
        if (!Number.isNaN(p) && p >= 1 && p <= 6) {
          state.editorParam = p;
          render();
        }
        break;
      }
      case "ed-push-reg": {
        const r = Number(btn.dataset.reg);
        if (!Number.isNaN(r) && r >= 1 && r <= 5) {
          const has = state.editorPushRegs.includes(r);
          state.editorPushRegs = has
            ? state.editorPushRegs.filter((v) => v !== r)
            : [...state.editorPushRegs, r].sort((a, b) => a - b);
          if (state.editorPushRegs.length === 0) state.editorPushRegs = [r];
          render();
        }
        break;
      }
      case "ed-push-invert":
        state.editorPushRegs = invertPushRegisters(state.editorPushRegs);
        render();
        break;
      case "ed-cell": {
        const gx = Number(btn.dataset.gridX);
        const gy = Number(btn.dataset.gridY);
        if (!Number.isNaN(gx) && !Number.isNaN(gy)) {
          state.editorMap = applyEditorTool(
            state.editorMap,
            gx,
            gy,
            state.editorTool,
            state.editorDir,
            state.editorParam,
            state.editorPushRegs,
          );
          render();
        }
        break;
      }
      case "ed-reset":
        state.editorMap = createStarterCustomMap(state.editorMap.width, state.editorMap.height);
        state.editorLocalId = null;
        state.mapsNotice = "Reset editor to starter template.";
        state.mapsError = null;
        render();
        break;
      case "ed-export": {
        const encoded = encodeCustomMapString(state.editorMap);
        state.editorString = encoded;
        copyText(encoded, "Exported & copied GOATMAP1: share string!", "Share string generated in box.");
        render();
        break;
      }
      case "ed-import": {
        const input = root.querySelector<HTMLInputElement>("#ed-string-input");
        const raw = (input?.value ?? state.editorString).trim();
        try {
          state.editorMap = decodeCustomMapString(raw);
          state.editorString = raw;
          state.editorLocalId = null;
          state.mapsNotice = `Loaded "${state.editorMap.name}" into editor.`;
          state.mapsError = null;
        } catch (err) {
          state.mapsError = formatError(err);
        }
        render();
        break;
      }
      case "ed-publish": {
        if (state.editorBusy) break;
        state.editorBusy = true;
        state.mapsError = null;
        state.mapsNotice = null;
        render();
        void (async () => {
          try {
            const published = await defaultApi.createCustomMap(state.editorMap);
            state.customMaps = [published, ...state.customMaps.filter((m) => m.id !== published.id)];
            state.selectedBoardId = published.id;
            showToast(`Published "${published.name}"!`, "success");
            navigateLanding("start");
          } catch (err) {
            state.mapsError = formatError(err);
          } finally {
            state.editorBusy = false;
            render();
          }
        })();
        break;
      }
      case "set-start-mode": {
        const mode = btn.dataset.mode === "standard" ? "standard" : "stream";
        state.startMode = mode;
        render();
        break;
      }
      case "open-rules":
        openRulesDialog();
        break;
      case "toggle-controls-drawer":
        state.controlsDrawerOpen = !state.controlsDrawerOpen;
        if (state.game && mountedViewKey) {
          const drawerEl = document.getElementById("controls-drawer");
          const drawerTab = document.getElementById("controls-drawer-tab");
          if (drawerEl) drawerEl.classList.toggle("is-open", state.controlsDrawerOpen);
          if (drawerTab) {
            drawerTab.setAttribute("aria-expanded", String(state.controlsDrawerOpen));
            drawerTab.classList.toggle("is-hidden", state.controlsDrawerOpen);
          }
          const capBtn = document.querySelector<HTMLButtonElement>(".board-caption-actions [data-action='toggle-controls-drawer']");
          if (capBtn) capBtn.setAttribute("aria-expanded", String(state.controlsDrawerOpen));
        }
        break;
      case "close-controls-drawer":
        state.controlsDrawerOpen = false;
        if (state.game && mountedViewKey) {
          const drawerEl = document.getElementById("controls-drawer");
          const drawerTab = document.getElementById("controls-drawer-tab");
          if (drawerEl) drawerEl.classList.remove("is-open");
          if (drawerTab) {
            drawerTab.setAttribute("aria-expanded", "false");
            drawerTab.classList.remove("is-hidden");
          }
          const capBtn = document.querySelector<HTMLButtonElement>(".board-caption-actions [data-action='toggle-controls-drawer']");
          if (capBtn) capBtn.setAttribute("aria-expanded", "false");
        }
        break;
      case "open-credits":
        void openCreditsDialog();
        break;
      case "peek-board":
        openPeekBoardDialog();
        break;
      case "retry-boards":
        void fetchBoards();
        break;
      case "select-board": {
        const boardId = btn.dataset.boardId;
        if (boardId) {
          state.selectedBoardId = boardId;
          render();
        }
        break;
      }
      case "watch-board": {
        const codeInput = root.querySelector<HTMLInputElement>("#join-code");
        state.draftJoinCode = (codeInput?.value ?? state.draftJoinCode).toUpperCase();
        void handleSpectateGame(state.draftJoinCode, "", false);
        break;
      }
      case "copy-invite": {
        if (!state.game) break;
        const link = buildJoinUrl(state.game.code);
        copyText(link, `Join link copied (${state.game.code}).`, `Join code: ${state.game.code}`);
        break;
      }
      case "copy-obs": {
        if (!state.game) break;
        const link = buildObsUrl(state.game.code);
        copyText(link, `OBS Browser Source link copied!`, link);
        break;
      }
      case "add-bot":
        void runGameAction((s) => defaultApi.manageBots(s.code, s.token, "add"));
        break;
      case "remove-bot":
        void runGameAction((s) => defaultApi.manageBots(s.code, s.token, "remove"));
        break;
      case "start-game":
        soundEngine.play("ui_click");
        void runGameAction((s) => defaultApi.startGame(s.code, s.token), "Match started!");
        break;
      case "rematch":
        soundEngine.play("ui_click");
        void runGameAction((s) => defaultApi.rematch(s.code, s.token), "Rematch started!");
        break;
      case "clear-program":
        soundEngine.play("ui_click");
        state.selectedSlots = emptyRegisterSlots();
        render();
        break;
      case "lock-program": {
        if (!state.game) break;
        const jammedRegs = state.game.jammed_registers ?? [];
        const faultStatus = getMandatoryFaultStatus(state.game.hand, state.selectedSlots, jammedRegs);
        const ids = buildSubmissionCardIds(state.selectedSlots, jammedRegs);
        if (ids !== null && faultStatus.missing === 0) {
          soundEngine.play("card_lock");
          void runGameAction((s) => defaultApi.submitProgram(s.code, s.token, ids), "Program locked!");
        } else if (faultStatus.missing > 0) {
          soundEngine.play("fault");
          showToast(
            `Slot all ${faultStatus.missing} remaining Fault card${faultStatus.missing > 1 ? "s" : ""} (or Purge Fault for 1E) first.`,
            "error",
          );
        }
        break;
      }
      case "select-sabotage-target": {
        const tid = Number(btn.dataset.targetId);
        if (!Number.isNaN(tid) && tid > 0) {
          state.sabotageTargetId = tid;
          render();
        }
        break;
      }
      case "sabotage-attack": {
        if (!state.game) break;
        const kind = btn.dataset.sabotageKind;
        if (
          kind !== "sabotage_short_circuit" &&
          kind !== "sabotage_feedback_loop" &&
          kind !== "sabotage_reboot_fault"
        ) {
          break;
        }
        const self = getSelfPlayer(state.game);
        if (!self) break;
        const targetId = getEffectiveSabotageTarget(state.game, self.id);
        if (targetId <= 0) {
          showToast("Select an opponent to sabotage.", "error");
          break;
        }
        const targetPlayer = state.game.players.find((p) => p.id === targetId);
        const label =
          kind === "sabotage_reboot_fault"
            ? "Reboot Fault"
            : kind === "sabotage_feedback_loop"
              ? "Feedback Loop"
              : "Short Circuit";
        soundEngine.play("fault");
        void runGameAction(
          (s) => defaultApi.energyAction(s.code, s.token, kind, 0, targetId),
          `Injected ${label} into ${targetPlayer?.name ?? "opponent"}'s discard!`,
        );
        break;
      }
      case "toggle-purge": {
        if (!state.game) break;
        const handFaults = state.game.hand.filter((c) => c.is_fault);
        const jammedFaults = (state.game.jammed_registers ?? []).map((j) => j.card);
        const allFaults = [...handFaults, ...jammedFaults];
        if (!state.purgeMode && allFaults.length === 1) {
          const target = allFaults[0];
          soundEngine.play("energy");
          void runGameAction(
            (s) => defaultApi.energyAction(s.code, s.token, "purge_fault", target.id),
            `${target.name} purged for 1 Energy.`,
          );
        } else {
          state.purgeMode = !state.purgeMode;
          render();
        }
        break;
      }
      case "jammed-card": {
        if (!state.game) break;
        const cardId = Number(btn.dataset.cardId);
        if (Number.isNaN(cardId)) break;
        const jammed = (state.game.jammed_registers ?? []).find((j) => j.card.id === cardId);
        if (!jammed) break;
        if (state.purgeMode) {
          state.purgeMode = false;
          soundEngine.play("energy");
          void runGameAction(
            (s) => defaultApi.energyAction(s.code, s.token, "purge_fault", cardId),
            `${jammed.card.name} cleared from Register ${jammed.register} for 1 Energy.`,
          );
        } else {
          showToast(`Register ${jammed.register} is jammed with Short Circuit — ${jammed.card.name} (${jammed.card.detail || "wild fault"}). Purge for 1E or execute this round.`, "info");
        }
        break;
      }
      case "start-playback-now":
        stopCountdownTimer();
        state.playbackCountdownSec = 0;
        if (state.playbackActive) {
          state.playbackPlaying = true;
          schedulePlaybackTick();
        }
        render();
        break;
      case "skip-controller-delay":
        stopCountdownTimer();
        state.controllerDelaySec = 0;
        render();
        break;
      case "overclock-draw":
        soundEngine.play("energy");
        void runGameAction(
          (s) => defaultApi.energyAction(s.code, s.token, "overclock_draw", 0),
          "Overclock Draw! +1 card drawn.",
        );
        break;
      case "power-down":
        soundEngine.play("ui_click");
        void runGameAction(
          (s) => defaultApi.powerDown(s.code, s.token),
          "Powered down — all Faults cleared for this round!",
        );
        break;
      case "unslot-card": {
        const slot = Number(btn.dataset.slot);
        if (!Number.isNaN(slot) && slot >= 0 && slot < 5 && state.selectedSlots[slot] !== null) {
          soundEngine.play("ui_click");
          state.selectedSlots[slot] = null;
          render();
        }
        break;
      }
      case "hand-card": {
        if (!state.game) break;
        const cardId = Number(btn.dataset.cardId);
        if (Number.isNaN(cardId)) break;
        const card = state.game.hand.find((c) => c.id === cardId);
        if (!card) break;
        if (state.purgeMode) {
          if (!card.is_fault) {
            showToast("Choose a Fault card to purge.", "error");
            break;
          }
          state.purgeMode = false;
          soundEngine.play("energy");
          void runGameAction(
            (s) => defaultApi.energyAction(s.code, s.token, "purge_fault", cardId),
            `${card.name} purged for 1 Energy.`,
          );
          break;
        }
        const jammedRegs = state.game.jammed_registers ?? [];
        const beforeCount = countSlottedHandCards(state.selectedSlots, jammedRegs);
        const alreadyIn = state.selectedSlots.includes(cardId);
        const updated = toggleHandCardInSlots(state.selectedSlots, cardId, jammedRegs);
        const afterCount = countSlottedHandCards(updated, jammedRegs);
        if (alreadyIn || afterCount !== beforeCount) {
          soundEngine.play("ui_click");
          lastSlottedIndex = !alreadyIn ? updated.indexOf(cardId) : null;
          state.selectedSlots = updated;
          render();
        } else {
          showToast("All open registers are filled. Click a register to remove a card.", "info");
        }
        break;
      }
      case "pb-toggle": {
        if (!state.game || state.game.last_round_events.length === 0) break;
        if (!state.playbackActive) {
          startRoundPlayback(true);
        } else if (state.playbackPlaying) {
          state.playbackPlaying = false;
          stopPlaybackTimer();
        } else {
          if (state.playbackIndex >= state.game.last_round_events.length - 1) {
            state.playbackIndex = 0;
          }
          state.playbackPlaying = true;
          schedulePlaybackTick();
        }
        render();
        break;
      }
      case "pb-prev":
        state.playbackPlaying = false;
        stopPlaybackTimer();
        state.playbackIndex = Math.max(0, state.playbackIndex - 1);
        render();
        break;
      case "pb-next":
        if (!state.game) break;
        state.playbackPlaying = false;
        stopPlaybackTimer();
        state.playbackIndex = Math.min(state.game.last_round_events.length - 1, state.playbackIndex + 1);
        render();
        break;
      case "pb-speed":
        state.playbackSpeed = nextPlaybackSpeed(state.playbackSpeed);
        if (state.playbackPlaying) schedulePlaybackTick();
        render();
        break;
      case "pb-skip":
        stopCountdownTimer();
        stopPlaybackTimer();
        state.playbackCountdownSec = 0;
        state.playbackPlaying = false;
        state.playbackActive = false;
        render();
        break;
      case "pb-replay":
        startRoundPlayback(true);
        render();
        break;
      case "jump-step": {
        const idx = Number(btn.dataset.step);
        if (!state.game || Number.isNaN(idx)) break;
        state.playbackPlaying = false;
        stopPlaybackTimer();
        state.playbackActive = true;
        state.playbackIndex = Math.max(0, Math.min(state.game.last_round_events.length - 1, idx));
        render();
        break;
      }
    }
  });
}

async function init(): Promise<void> {
  bindEvents();

  const parsed = parseLandingRoute(window.location.pathname, window.location.search);
  state.landingPage = parsed.page;
  state.obsMode = parsed.obs;

  // Direct stream/spectator URL: /?stream=CODE or /stream?code=CODE (optional &obs=1)
  if (parsed.page === "stream" && parsed.streamCode) {
    state.draftStreamCode = parsed.streamCode;
    const saved = loadStoredSession();
    const matchingToken =
      saved && saved.code === parsed.streamCode && saved.role === "display" ? saved.token : "";
    await handleSpectateGame(parsed.streamCode, matchingToken, parsed.obs);
    await fetchBoards();
    return;
  }

  // Direct join URL: /?code=CODE or /join?code=CODE
  if (parsed.page === "join" && parsed.joinCode) {
    state.draftJoinCode = parsed.joinCode;
    state.focusJoinName = true;
  }

  const saved = loadStoredSession();
  // Only auto-restore a stored session if no conflicting ?code= parameter is present
  const conflictCode = parsed.joinCode && saved && saved.code !== parsed.joinCode;
  if (saved && !conflictCode) {
    state.draftName = saved.name;
    try {
      const next = isDisplayScreen(saved)
        ? await defaultApi.spectateGame(saved.code, saved.token)
        : await defaultApi.getState(saved.code, saved.playerId, saved.token);
      state.session = saved;
      applyGameState(next, true);
      startPolling();
    } catch {
      saveStoredSession(null);
    }
  }

  render();
  await fetchBoards();
  if (state.landingPage === "maps" || state.landingPage === "start") {
    await fetchCustomMaps();
  }
}

void init();
