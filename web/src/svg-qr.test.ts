import { describe, expect, it } from "vitest";
import { computeFormatBits, encodeQrMatrix, renderQrSvg } from "./svg-qr";

function assertFinderPattern(modules: boolean[][], top: number, left: number): void {
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
      const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      expect(modules[top + r][left + c]).toBe(isBorder || isCenter);
    }
  }
}

describe("svg-qr", () => {
  it("computes exact ISO/IEC 18004 format string for EC level L mask 0", () => {
    // Standard known value for EC=L (01), mask=0 (000) -> 0x77C4 (111011111000100)
    expect(computeFormatBits(0)).toBe(0x77c4);
  });

  it("selects version 1 for tiny payloads and version 2 for short strings", () => {
    const tiny = encodeQrMatrix("K7M4P");
    expect(tiny.version).toBe(1);
    expect(tiny.size).toBe(21);
    assertFinderPattern(tiny.modules, 0, 0);
    assertFinderPattern(tiny.modules, 0, tiny.size - 7);
    assertFinderPattern(tiny.modules, tiny.size - 7, 0);

    const v2 = encodeQrMatrix("http://10.0.0.5/?code=K7M4P"); // 27 bytes + 2 header = 29 <= 34
    expect(v2.version).toBe(2);
    expect(v2.size).toBe(25);
  });

  it("generates crisp valid QR SVG for join URLs", () => {
    const url = "http://localhost:8080/?code=K7M4P";
    const qr = encodeQrMatrix(url);
    expect(qr.version).toBe(3); // 33 bytes + 2 header = 35 > V2(34), fits V3(55)
    expect(qr.size).toBe(29);
    assertFinderPattern(qr.modules, 0, 0);
    assertFinderPattern(qr.modules, 0, qr.size - 7);
    assertFinderPattern(qr.modules, qr.size - 7, 0);
    // Dark module at (4*version + 9, 8)
    expect(qr.modules[4 * qr.version + 9][8]).toBe(true);
    // Alignment pattern center at (22, 22) for V3
    expect(qr.modules[22][22]).toBe(true);
    expect(qr.modules[21][22]).toBe(false);
    expect(qr.modules[20][22]).toBe(true);

    const svg = renderQrSvg(url, { size: 240, fg: "#0c121b", bg: "#f8fafc", quietZone: 4 });
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain('viewBox="0 0 37 37"'); // 29 + 4*2 quiet zone
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('<rect x="0" y="0" width="37" height="37" fill="#f8fafc"/>');
    expect(svg).not.toContain("<image");
  });

  it("supports longer URLs up to version 6 and rejects empty/oversized inputs", () => {
    const v6 = encodeQrMatrix("https://arena.example.com/join?code=K7M4P&ref=" + "a".repeat(80));
    expect(v6.version).toBe(6);
    expect(v6.size).toBe(41);
    assertFinderPattern(v6.modules, 0, 0);
    assertFinderPattern(v6.modules, 0, v6.size - 7);
    assertFinderPattern(v6.modules, v6.size - 7, 0);

    expect(() => encodeQrMatrix("")).toThrow(/empty/i);
    expect(() => encodeQrMatrix("x".repeat(200))).toThrow(/too long/i);
  });
});
