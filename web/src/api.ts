import type {
  BoardView,
  BoardsResponseView,
  BotAggression,
  BotSkill,
  ClientGameView,
  CustomMapPayload,
  CustomMapsResponseView,
  CustomMapSummaryView,
  ErrorResponseView,
  GameMode,
  HealthResponseView,
  JoinResponseView,
  VoteMapResponseView,
} from "./types";

export class ApiError extends Error {
  public readonly status: number;

  public constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
}

async function parseResponseJson<T>(res: Response): Promise<T> {
  const raw = await res.text();
  let parsed: unknown = null;
  if (raw.trim().length > 0) {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      if (!res.ok) {
        throw new ApiError(res.status, raw.slice(0, 160) || `HTTP ${res.status}`);
      }
      throw new ApiError(res.status, "Invalid JSON received from server");
    }
  }

  if (!res.ok) {
    const errObj = parsed as Partial<ErrorResponseView> | null;
    const message =
      errObj && typeof errObj.error === "string" && errObj.error.trim().length > 0
        ? errObj.error
        : `Request failed (HTTP ${res.status})`;
    throw new ApiError(res.status, message);
  }

  return parsed as T;
}

export class ArenaApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  public constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private async requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await this.fetchImpl(this.url(path), {
      ...init,
      headers,
      cache: "no-store",
    });
    return parseResponseJson<T>(res);
  }

  public getHealth(): Promise<HealthResponseView> {
    return this.requestJson<HealthResponseView>("/api/health");
  }

  public listBoards(): Promise<BoardsResponseView> {
    return this.requestJson<BoardsResponseView>("/api/boards");
  }

  public getBoard(boardId: string): Promise<BoardView> {
    const cleanId = encodeURIComponent(boardId.trim());
    return this.requestJson<BoardView>(`/api/boards/${cleanId}`);
  }

  public createGame(
    hostName: string,
    boardId: string,
    mode: GameMode = "standard",
    sabotageEnabled = false,
    streamDelaySec = 0,
  ): Promise<JoinResponseView> {
    return this.requestJson<JoinResponseView>("/api/games", {
      method: "POST",
      body: JSON.stringify({
        host_name: hostName,
        board_id: boardId,
        mode,
        sabotage_enabled: sabotageEnabled,
        stream_delay_sec: streamDelaySec,
      }),
    });
  }

  public setOptions(
    code: string,
    token: string,
    sabotageEnabled: boolean,
    streamDelaySec = 0,
  ): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/options`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({
        token,
        sabotage_enabled: sabotageEnabled,
        stream_delay_sec: streamDelaySec,
      }),
    });
  }

  public joinGame(code: string, playerName: string): Promise<JoinResponseView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<JoinResponseView>(`/api/games/${cleanCode}/join`, {
      method: "POST",
      body: JSON.stringify({ player_name: playerName }),
    });
  }

  public spectateGame(code: string, token = ""): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    const qs = token ? `?${new URLSearchParams({ token }).toString()}` : "";
    const headers: Record<string, string> = {};
    if (token) {
      headers["X-Player-Token"] = token;
    }
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/spectate${qs}`, {
      method: "GET",
      headers,
    });
  }

  public getState(code: string, playerId: number, token: string): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    const qs = new URLSearchParams({
      player_id: String(playerId),
      token,
    });
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/state?${qs.toString()}`, {
      method: "GET",
      headers: {
        "X-Player-Token": token,
      },
    });
  }

  public manageBots(
    code: string,
    token: string,
    action: "add" | "remove" | "configure",
    opts?: { playerId?: number; skill?: BotSkill; aggression?: BotAggression },
  ): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    const body: Record<string, unknown> = { token, action };
    if (opts?.playerId !== undefined) body.player_id = opts.playerId;
    if (opts?.skill !== undefined) body.skill = opts.skill;
    if (opts?.aggression !== undefined) body.aggression = opts.aggression;
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/bots`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify(body),
    });
  }

  public setBoard(code: string, token: string, boardId: string): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/board`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({ token, board_id: boardId }),
    });
  }

  public startGame(code: string, token: string): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/start`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({ token }),
    });
  }

  public submitProgram(code: string, token: string, cardIds: number[]): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/program`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({ token, card_ids: cardIds }),
    });
  }

  public energyAction(
    code: string,
    token: string,
    action:
      | "purge_glitch"
      | "purge_fault"
      | "overclock_draw"
      | "sabotage_short_circuit"
      | "sabotage_feedback_loop"
      | "sabotage_reboot_fault",
    cardId = 0,
    targetId = 0,
  ): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/energy`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({ token, action, card_id: cardId, target_id: targetId }),
    });
  }

  public rematch(code: string, token: string): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/rematch`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({ token }),
    });
  }

  public leaveGame(code: string, token: string): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/leave`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({ token }),
    });
  }

  public powerDown(code: string, token: string): Promise<ClientGameView> {
    const cleanCode = encodeURIComponent(code.trim().toUpperCase());
    return this.requestJson<ClientGameView>(`/api/games/${cleanCode}/shutdown`, {
      method: "POST",
      headers: { "X-Player-Token": token },
      body: JSON.stringify({ token }),
    });
  }

  public listCustomMaps(
    query = "",
    sort: "votes" | "plays" | "newest" = "votes",
    voterId = "",
  ): Promise<CustomMapsResponseView> {
    const params = new URLSearchParams();
    if (query.trim().length > 0) params.set("q", query.trim());
    params.set("sort", sort);
    if (voterId.trim().length > 0) params.set("voter_id", voterId.trim());
    const headers: Record<string, string> = {};
    if (voterId.trim().length > 0) headers["X-Voter-Id"] = voterId.trim();
    return this.requestJson<CustomMapsResponseView>(`/api/custom-maps?${params.toString()}`, {
      headers,
    });
  }

  public createCustomMap(
    payloadOrExport: CustomMapPayload | string,
  ): Promise<CustomMapSummaryView> {
    const body =
      typeof payloadOrExport === "string"
        ? { export_string: payloadOrExport }
        : { map: payloadOrExport };
    return this.requestJson<CustomMapSummaryView>("/api/custom-maps", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  public getCustomMap(id: string, voterId = ""): Promise<CustomMapSummaryView> {
    const headers: Record<string, string> = {};
    const qs = voterId.trim().length > 0 ? `?${new URLSearchParams({ voter_id: voterId.trim() }).toString()}` : "";
    if (voterId.trim().length > 0) headers["X-Voter-Id"] = voterId.trim();
    return this.requestJson<CustomMapSummaryView>(`/api/custom-maps/${encodeURIComponent(id.trim())}${qs}`, {
      headers,
    });
  }

  public voteCustomMap(id: string, voterId: string): Promise<VoteMapResponseView> {
    return this.requestJson<VoteMapResponseView>(
      `/api/custom-maps/${encodeURIComponent(id.trim())}/vote`,
      {
        method: "POST",
        body: JSON.stringify({ voter_id: voterId }),
      },
    );
  }
}

export const defaultApi = new ArenaApiClient();
