import { describe, expect, it } from "vitest";
import type { SimEvent } from "../physics.js";
import { AMARILLA, NEGRA, judgeShot, newGame, timeoutFoul, valor, type SnookerState } from "./snooker.js";

const hit = (a: number, b: number): SimEvent => ({ kind: "ball", step: 0, a, b, speed: 1 });
const pot = (ball: number, pocket = 0): SimEvent => ({ kind: "pocket", step: 0, ball, pocket });
const TODAS = Array.from({ length: 22 }, (_, i) => i);
const jugando = (over: Partial<SnookerState> = {}): SnookerState => ({
  ...newGame(),
  phase: "juego",
  ballInHand: "no",
  ...over,
});

describe("snooker", () => {
  it("valores de las bolas", () => {
    expect(valor(3)).toBe(1);
    expect(valor(AMARILLA)).toBe(2);
    expect(valor(NEGRA)).toBe(7);
  });

  it("roja metida: suma 1 y le toca un color", () => {
    const v = judgeShot(jugando(), TODAS, [hit(0, 4), pot(4)]);
    expect(v.state.puntos).toEqual([1, 0]);
    expect(v.state.objetivo).toBe("color");
    expect(v.keepsTurn).toBe(true);
  });

  it("dos rojas en un tiro suman 2", () => {
    const v = judgeShot(jugando(), TODAS, [hit(0, 4), pot(4), pot(5)]);
    expect(v.state.puntos).toEqual([2, 0]);
  });

  it("color metido con rojas en la mesa: suma y vuelve a su punto", () => {
    const v = judgeShot(jugando({ objetivo: "color" }), TODAS, [hit(0, 20), pot(20)]);
    expect(v.state.puntos).toEqual([6, 0]);
    expect(v.respot).toEqual([20]);
    expect(v.state.objetivo).toBe("roja");
  });

  it("meter un color distinto al que se tocó es falta", () => {
    const v = judgeShot(jugando({ objetivo: "color" }), TODAS, [hit(0, 19), hit(19, 21), pot(21)]);
    expect(v.fouls).toContain("bola-incorrecta-en-tronera");
    expect(v.state.puntos).toEqual([0, 7]);
    expect(v.respot).toEqual([21]);
  });

  it("tocar un color cuando toca roja: falta de al menos 4", () => {
    const v = judgeShot(jugando(), TODAS, [hit(0, AMARILLA)]);
    expect(v.fouls).toEqual(["primera-bola-incorrecta"]);
    expect(v.state.puntos).toEqual([0, 4]);
    expect(v.state.turn).toBe(1);
  });

  it("blanca en tronera: el rival la deja en la D", () => {
    const v = judgeShot(jugando(), TODAS, [hit(0, 3), pot(0)]);
    expect(v.state.ballInHand).toBe("cabecera");
    expect(v.state.puntos).toEqual([0, 4]);
  });

  it("tras la última roja y su color, empieza la amarilla", () => {
    const sinRojas = [0, 16, 17, 18, 19, 20, 21];
    const v = judgeShot(jugando({ objetivo: "color" }), sinRojas, [hit(0, 19), pot(19)]);
    expect(v.respot).toEqual([19]);
    expect(v.state.objetivo).toBe(AMARILLA);
  });

  it("en el final los colores van en orden y no vuelven", () => {
    const v = judgeShot(jugando({ objetivo: 17 }), [0, 17, 18, 19, 20, 21], [hit(0, 17), pot(17)]);
    expect(v.respot).toEqual([]);
    expect(v.state.objetivo).toBe(18);
    expect(v.keepsTurn).toBe(true);
  });

  it("la negra final termina la partida", () => {
    const v = judgeShot(
      jugando({ objetivo: NEGRA, puntos: [40, 50] }),
      [0, NEGRA],
      [hit(0, NEGRA), pot(NEGRA)],
    );
    expect(v.state.phase).toBe("terminada");
    expect(v.state.winner).toBe(1);
  });

  it("empate tras la negra: se repone y sigue", () => {
    const v = judgeShot(
      jugando({ objetivo: NEGRA, puntos: [43, 50] }),
      [0, NEGRA],
      [hit(0, NEGRA), pot(NEGRA)],
    );
    expect(v.state.phase).toBe("juego");
    expect(v.respot).toEqual([NEGRA]);
  });

  it("el tiempo da 4 al rival", () => {
    const s = timeoutFoul(jugando({ objetivo: "color" }), TODAS);
    expect(s.puntos).toEqual([0, 4]);
    expect(s.objetivo).toBe("roja");
  });
});
