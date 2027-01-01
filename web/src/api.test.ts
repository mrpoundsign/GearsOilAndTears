import { describe, expect, it, vi } from "vitest";
import { ApiError, ArenaApiClient } from "./api";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ArenaApiClient", () => {
  it("calls health and boards endpoints cleanly", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ boards: [] }));
    const api = new ArenaApiClient({ baseUrl: "http://localhost:8080/", fetchImpl });

    expect(await api.getHealth()).toEqual({ ok: true });
    expect(await api.listBoards()).toEqual({ boards: [] });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("http://localhost:8080/api/health");
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("http://localhost:8080/api/boards");
  });

  it("sends X-Player-Token header and query params on state polling", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({ code: "AB3CD", version: 2 }));
    const api = new ArenaApiClient({ fetchImpl });

    await api.getState("ab3cd", 7, "tok_xyz");
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/api/games/AB3CD/state?player_id=7&token=tok_xyz");
    const headers = new Headers(init?.headers);
    expect(headers.get("X-Player-Token")).toBe("tok_xyz");
  });

  it("sends expected payloads for create, program, and energy actions", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: "XYZ23", player_id: 1, token: "t1", state: {} }, 201))
      .mockResolvedValueOnce(jsonResponse({ version: 3 }))
      .mockResolvedValueOnce(jsonResponse({ version: 4 }));
    const api = new ArenaApiClient({ fetchImpl });

    await api.createGame("Alice", "assembly_line");
    await api.submitProgram("XYZ23", "t1", [1, 2, 3, 4, 5]);
    await api.energyAction("XYZ23", "t1", "purge_glitch", 42);

    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      host_name: "Alice",
      board_id: "assembly_line",
      mode: "standard",
      sabotage_enabled: false,
      stream_delay_sec: 0,
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toEqual({
      token: "t1",
      card_ids: [1, 2, 3, 4, 5],
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[2]?.[1]?.body))).toEqual({
      token: "t1",
      action: "purge_glitch",
      card_id: 42,
      target_id: 0,
    });
  });

  it("supports stream mode creation and spectateGame with optional token", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: "K7M4P", player_id: 0, token: "disp_1", role: "display", state: { mode: "stream", is_display_host: true } }, 201))
      .mockResolvedValueOnce(jsonResponse({ code: "K7M4P", mode: "stream", is_display_host: false }))
      .mockResolvedValueOnce(jsonResponse({ code: "K7M4P", mode: "stream", is_display_host: true }));
    const api = new ArenaApiClient({ fetchImpl });

    const created = await api.createGame("", "assembly_line", "stream", false, 5);
    expect(created.role).toBe("display");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      host_name: "",
      board_id: "assembly_line",
      mode: "stream",
      sabotage_enabled: false,
      stream_delay_sec: 5,
    });

    await api.spectateGame("k7m4p");
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("/api/games/K7M4P/spectate");
    expect(new Headers(fetchImpl.mock.calls[1]?.[1]?.headers).get("X-Player-Token")).toBeNull();

    await api.spectateGame("k7m4p", "disp_1");
    expect(fetchImpl.mock.calls[2]?.[0]).toBe("/api/games/K7M4P/spectate?token=disp_1");
    expect(new Headers(fetchImpl.mock.calls[2]?.[1]?.headers).get("X-Player-Token")).toBe("disp_1");
  });

  it("sends setOptions and sabotage energy actions with target_id", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ version: 5, sabotage_enabled: true }))
      .mockResolvedValueOnce(jsonResponse({ version: 6, last_notice: "Alice sabotaged Bob!" }));
    const api = new ArenaApiClient({ fetchImpl });

    await api.setOptions("k7m4p", "tok_host", true, 4);
    await api.energyAction("k7m4p", "tok_alice", "sabotage_short_circuit", 0, 2);

    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/api/games/K7M4P/options");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      token: "tok_host",
      sabotage_enabled: true,
      stream_delay_sec: 4,
    });
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("/api/games/K7M4P/energy");
    expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toEqual({
      token: "tok_alice",
      action: "sabotage_short_circuit",
      card_id: 0,
      target_id: 2,
    });
  });

  it("throws ApiError with parsed server error message or fallback text", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ error: "Room is full" }, 409))
      .mockResolvedValueOnce(new Response("Gateway timeout", { status: 502 }));
    const api = new ArenaApiClient({ fetchImpl });

    await expect(api.joinGame("AB3CD", "Bob")).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      message: "Room is full",
    });
    await expect(api.getHealth()).rejects.toBeInstanceOf(ApiError);
  });

  it("supports powerDown endpoint", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: "K7M4P", version: 9 }));
    const api = new ArenaApiClient({ fetchImpl });

    await api.powerDown("k7m4p", "tok_p1");
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/api/games/K7M4P/shutdown");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      token: "tok_p1",
    });
  });

  it("supports leaveGame and custom map CRUD/vote endpoints", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ code: "K7M4P", phase: "abandoned" }))
      .mockResolvedValueOnce(jsonResponse({ maps: [] }))
      .mockResolvedValueOnce(jsonResponse({ id: "m1", name: "Test" }, 201))
      .mockResolvedValueOnce(jsonResponse({ id: "m1", name: "Test" }))
      .mockResolvedValueOnce(jsonResponse({ id: "m1", votes: 1, has_voted: true }));
    const api = new ArenaApiClient({ fetchImpl });

    await api.leaveGame("k7m4p", "tok_host");
    await api.listCustomMaps("factory", "plays", "voter_1");
    await api.createCustomMap("GOATMAP1:abc");
    await api.getCustomMap("m1");
    await api.voteCustomMap("m1", "voter_1");

    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/api/games/K7M4P/leave");
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({ token: "tok_host" });
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("/api/custom-maps?q=factory&sort=plays&voter_id=voter_1");
    expect(fetchImpl.mock.calls[2]?.[0]).toBe("/api/custom-maps");
    expect(JSON.parse(String(fetchImpl.mock.calls[2]?.[1]?.body))).toEqual({
      export_string: "GOATMAP1:abc",
    });
    expect(fetchImpl.mock.calls[3]?.[0]).toBe("/api/custom-maps/m1");
    expect(fetchImpl.mock.calls[4]?.[0]).toBe("/api/custom-maps/m1/vote");
    expect(JSON.parse(String(fetchImpl.mock.calls[4]?.[1]?.body))).toEqual({
      voter_id: "voter_1",
    });
  });

  it("supports getBoard and manageBots configure/remove with tunables", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ id: "assembly_line", name: "Assembly Line" }))
      .mockResolvedValueOnce(jsonResponse({ version: 2 }))
      .mockResolvedValueOnce(jsonResponse({ version: 3 }));
    const api = new ArenaApiClient({ fetchImpl });

    await api.getBoard("assembly_line");
    await api.manageBots("k7m4p", "tok_host", "configure", {
      playerId: 4,
      skill: "master",
      aggression: "aggressive",
    });
    await api.manageBots("k7m4p", "tok_host", "remove", { playerId: 4 });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe("/api/boards/assembly_line");
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("/api/games/K7M4P/bots");
    expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toEqual({
      token: "tok_host",
      action: "configure",
      player_id: 4,
      skill: "master",
      aggression: "aggressive",
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[2]?.[1]?.body))).toEqual({
      token: "tok_host",
      action: "remove",
      player_id: 4,
    });
  });
});
