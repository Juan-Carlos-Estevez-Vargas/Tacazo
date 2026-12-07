import { describe, expect, it } from "vitest";
import { bonoVictoria, eventosActivos, multiplicadorDiario, proximoEvento } from "./eventos.js";

// Hora de Colombia = UTC − 5.
const co = (a: number, m: number, d: number, h: number, min = 0) => Date.UTC(a, m - 1, d, h + 5, min);

describe("eventos", () => {
  it("fin de semana: premio diario doble de sábado 00:00 a domingo 23:59 (hora de Colombia)", () => {
    expect(multiplicadorDiario(co(2026, 12, 4, 23, 59))).toBe(1); // viernes
    expect(multiplicadorDiario(co(2026, 12, 5, 0, 0))).toBe(2); // sábado
    expect(multiplicadorDiario(co(2026, 12, 6, 23, 59))).toBe(2); // domingo
    expect(multiplicadorDiario(co(2026, 12, 7, 0, 0))).toBe(1); // lunes
  });

  it("hora feliz: 25 % más al ganador de 7 a 9 de la noche", () => {
    expect(bonoVictoria(co(2026, 12, 8, 18, 59))).toBe(0);
    expect(bonoVictoria(co(2026, 12, 8, 19, 0))).toBe(0.25);
    expect(bonoVictoria(co(2026, 12, 8, 20, 59))).toBe(0.25);
    expect(bonoVictoria(co(2026, 12, 8, 21, 0))).toBe(0);
    const e = eventosActivos(co(2026, 12, 8, 20, 0)).find((x) => x.id === "hora-feliz")!;
    expect(e.desde).toBe(co(2026, 12, 8, 19));
    expect(e.hasta).toBe(co(2026, 12, 8, 21));
  });

  it("los dos a la vez en un sábado por la noche", () => {
    expect(eventosActivos(co(2026, 12, 5, 19, 30)).map((e) => e.id)).toEqual(["finde-doble", "hora-feliz"]);
  });

  it("anuncia el próximo", () => {
    expect(proximoEvento(co(2026, 12, 8, 10))).toMatchObject({
      id: "hora-feliz",
      desde: co(2026, 12, 8, 19),
    });
    expect(proximoEvento(co(2026, 12, 4, 22))).toMatchObject({
      id: "finde-doble",
      desde: co(2026, 12, 5, 0),
    });
  });
});
