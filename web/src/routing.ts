export type LandingPage = "home" | "start" | "join" | "stream" | "maps";

export interface ParsedLandingRoute {
  page: LandingPage;
  joinCode: string;
  streamCode: string;
  obs: boolean;
}

export function parseLandingRoute(pathname: string, search: string): ParsedLandingRoute {
  const cleanPath = pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(search);
  const codeParam = (params.get("code") ?? "").trim().toUpperCase();
  const streamParam = (params.get("stream") ?? "").trim().toUpperCase();
  const obsRaw = (params.get("obs") ?? "").trim().toLowerCase();
  const obs = obsRaw === "1" || obsRaw === "true";

  // Explicit ?stream=CODE anywhere routes directly to stream spectator view
  if (streamParam.length > 0) {
    return { page: "stream", joinCode: "", streamCode: streamParam, obs };
  }

  // /stream or /stream?code=CODE
  if (cleanPath === "/stream") {
    return { page: "stream", joinCode: "", streamCode: codeParam, obs };
  }

  // Backwards-compatible /?code=CODE routes directly to /join
  if (cleanPath === "/join" || (cleanPath === "/" && codeParam.length > 0)) {
    return { page: "join", joinCode: codeParam, streamCode: "", obs: false };
  }

  if (cleanPath === "/start") {
    return { page: "start", joinCode: "", streamCode: "", obs: false };
  }

  if (cleanPath === "/maps") {
    return { page: "maps", joinCode: "", streamCode: "", obs: false };
  }

  return { page: "home", joinCode: "", streamCode: "", obs: false };
}

export function landingPathForPage(page: LandingPage): string {
  switch (page) {
    case "start":
      return "/start";
    case "join":
      return "/join";
    case "stream":
      return "/stream";
    case "maps":
      return "/maps";
    case "home":
    default:
      return "/";
  }
}
