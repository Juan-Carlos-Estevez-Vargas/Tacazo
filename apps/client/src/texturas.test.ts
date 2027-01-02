import { describe, expect, it } from "vitest";
import { azar, mezcla, rgb, rgba, tono } from "./texturas.js";

describe("texturas", () => {
  it("el ruido con semilla se repite igual", () => {
    const a = azar(7);
    const b = azar(7);
    const xs = Array.from({ length: 5 }, () => a());
    expect(xs).toEqual(Array.from({ length: 5 }, () => b()));
    for (const x of xs) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    expect(azar(8)()).not.toBe(xs[0]);
  });

  it("lee, aclara, oscurece y mezcla colores", () => {
    expect(rgb("#0E5A45")).toEqual([14, 90, 69]);
    expect(rgb("#fff")).toEqual([255, 255, 255]);
    expect(tono("#808080", 0)).toBe("#808080");
    expect(tono("#808080", 1)).toBe("#ffffff");
    expect(tono("#808080", -1)).toBe("#000000");
    expect(mezcla("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(rgba("#ff0000", 0.5)).toBe("rgba(255,0,0,0.5)");
  });
});
