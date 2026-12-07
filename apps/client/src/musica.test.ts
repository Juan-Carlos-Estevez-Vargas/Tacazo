import { describe, expect, it } from "vitest";
import { frecuencia, notasDelCompas, PISTAS } from "./musica.js";

describe("música de menús", () => {
  it("tiene tres pistas distintas y bien formadas", () => {
    expect(PISTAS).toHaveLength(3);
    expect(new Set(PISTAS.map((p) => p.id)).size).toBe(3);
    for (const p of PISTAS) {
      expect(p.acordes.length).toBe(p.melodia.length);
      for (const m of p.melodia) expect(m).toHaveLength(8);
    }
  });

  it("cada compás dura cuatro pulsos y todo suena en rango audible", () => {
    for (const p of PISTAS)
      for (let c = 0; c < 32; c++)
        for (const n of notasDelCompas(p, c)) {
          expect(n.t).toBeGreaterThanOrEqual(0);
          expect(n.t + n.dur).toBeLessThanOrEqual(4);
          expect(frecuencia(n.midi)).toBeGreaterThan(40);
          expect(frecuencia(n.midi)).toBeLessThan(2000);
        }
  });

  it("varía: la tercera vuelta descansa la melodía y la cuarta sube una octava", () => {
    const p = PISTAS[0]!;
    const largo = p.acordes.length;
    const melodia = (c: number) => notasDelCompas(p, c).filter((n) => n.voz === "melodia");
    expect(melodia(0).length).toBeGreaterThan(0);
    expect(melodia(2 * largo)).toEqual([]);
    expect(melodia(3 * largo).map((n) => n.midi)).toEqual(melodia(0).map((n) => n.midi + 12));
  });

  it("el La de 440 Hz es el MIDI 69", () => {
    expect(frecuencia(69)).toBe(440);
    expect(frecuencia(81)).toBeCloseTo(880);
  });
});
