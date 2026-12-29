import { describe, expect, it } from "vitest";
import { landingPathForPage, parseLandingRoute } from "./routing";

describe("routing", () => {
  it("parses core landing sub-pages cleanly", () => {
    expect(parseLandingRoute("/", "")).toEqual({
      page: "home",
      joinCode: "",
      streamCode: "",
      obs: false,
    });
    expect(parseLandingRoute("/start", "")).toEqual({
      page: "start",
      joinCode: "",
      streamCode: "",
      obs: false,
    });
    expect(parseLandingRoute("/join", "")).toEqual({
      page: "join",
      joinCode: "",
      streamCode: "",
      obs: false,
    });
    expect(parseLandingRoute("/stream", "")).toEqual({
      page: "stream",
      joinCode: "",
      streamCode: "",
      obs: false,
    });
    expect(parseLandingRoute("/maps", "")).toEqual({
      page: "maps",
      joinCode: "",
      streamCode: "",
      obs: false,
    });
  });

  it("handles join and stream query parameters case-insensitively", () => {
    expect(parseLandingRoute("/join", "?code=abcde")).toEqual({
      page: "join",
      joinCode: "ABCDE",
      streamCode: "",
      obs: false,
    });
    expect(parseLandingRoute("/", "?code=ABCDE")).toEqual({
      page: "join",
      joinCode: "ABCDE",
      streamCode: "",
      obs: false,
    });
    expect(parseLandingRoute("/stream", "?code=K7M4P&obs=1")).toEqual({
      page: "stream",
      joinCode: "",
      streamCode: "K7M4P",
      obs: true,
    });
    expect(parseLandingRoute("/", "?stream=k7m4p")).toEqual({
      page: "stream",
      joinCode: "",
      streamCode: "K7M4P",
      obs: false,
    });
  });

  it("falls back to home on unknown paths and handles trailing slashes", () => {
    expect(parseLandingRoute("/unknown/path", "")).toEqual({
      page: "home",
      joinCode: "",
      streamCode: "",
      obs: false,
    });
    expect(parseLandingRoute("/join/", "?code=xy23z").page).toBe("join");
    expect(parseLandingRoute("/start/", "").page).toBe("start");
    expect(landingPathForPage("home")).toBe("/");
    expect(landingPathForPage("start")).toBe("/start");
    expect(landingPathForPage("join")).toBe("/join");
    expect(landingPathForPage("stream")).toBe("/stream");
    expect(landingPathForPage("maps")).toBe("/maps");
  });
});
