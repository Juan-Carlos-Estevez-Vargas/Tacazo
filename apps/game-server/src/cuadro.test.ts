import { describe, expect, it } from "vitest";
import {
  anotar,
  campeon,
  crearCuadro,
  eliminado,
  listas,
  llaveDe,
  ordenSiembra,
  subcampeon,
} from "./cuadro.js";

const ocho = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"];

describe("cuadro", () => {
  it("siembra estándar", () => {
    expect(ordenSiembra(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(ordenSiembra(16).slice(0, 4)).toEqual([1, 16, 8, 9]);
  });

  it("los dos mejores solo se cruzan en la final", () => {
    const c = crearCuadro(ocho);
    expect(c.rondas.map((r) => r.length)).toEqual([4, 2, 1]);
    expect(c.rondas[0]![0]).toMatchObject({ a: "s1", b: "s8" });
    expect(c.rondas[0]![2]).toMatchObject({ a: "s2", b: "s7" });
  });

  it("solo acepta 8 o 16 jugadores distintos", () => {
    expect(() => crearCuadro(ocho.slice(0, 6))).toThrow();
    expect(() => crearCuadro([...ocho.slice(0, 7), "s1"])).toThrow();
    expect(crearCuadro([...ocho, ...ocho.map((x) => x + "b")]).rondas.length).toBe(4);
  });

  it("juega el torneo entero hasta campeón y subcampeón", () => {
    const c = crearCuadro(ocho);
    // Gana siempre el de mejor siembra (número menor).
    const mejor = (a: string, b: string) => (Number(a.slice(1)) < Number(b.slice(1)) ? a : b);
    let jugadas = 0;
    for (let l = listas(c)[0]; l; l = listas(c)[0]) {
      anotar(c, l.ronda, l.pos, mejor(l.a!, l.b!));
      jugadas++;
    }
    expect(jugadas).toBe(7);
    expect(campeon(c)).toBe("s1");
    expect(subcampeon(c)).toBe("s2");
    expect(eliminado(c, "s8")).toBe(true);
    expect(eliminado(c, "s1")).toBe(false);
    expect(llaveDe(c, "s1")).toBeNull();
  });

  it("no deja anotar dos veces ni a quien no juega", () => {
    const c = crearCuadro(ocho);
    expect(() => anotar(c, 0, 0, "s3")).toThrow();
    anotar(c, 0, 0, "s8");
    expect(() => anotar(c, 0, 0, "s1")).toThrow();
    expect(c.rondas[1]![0]!.a).toBe("s8");
  });
});
