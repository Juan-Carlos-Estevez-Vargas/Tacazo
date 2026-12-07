import { describe, expect, it } from "vitest";
import type { SimEvent } from "../physics.js";
import { judgeShot, needsCall, newGame, timeoutFoul, type Bola9State } from "./bola9.js";

const hit = (a: number, b: number): SimEvent => ({ kind: "ball", step: 0, a, b, speed: 1 });
const rail = (ball: number): SimEvent => ({ kind: "cushion", step: 0, ball, speed: 1 });
const pot = (ball: number, pocket = 0): SimEvent => ({ kind: "pocket", step: 0, ball, pocket });

const ALL9 = Array.from({ length: 10 }, (_, i) => i);
const ALL10 = Array.from({ length: 11 }, (_, i) => i);
const jugando = (v: "bola9" | "bola10", over: Partial<Bola9State> = {}): Bola9State => ({
  ...newGame(v),
  phase: "juego",
  ballInHand: "no",
  ...over,
});

describe("bola 9", () => {
  it("la 9 en el saque legal gana", () => {
    const v = judgeShot(newGame("bola9"), ALL9, [hit(0, 1), pot(9)]);
    expect(v.state.phase).toBe("terminada");
    expect(v.state.winner).toBe(0);
  });

  it("hay que tocar primero la más baja", () => {
    const v = judgeShot(jugando("bola9"), [0, 3, 5, 9], [hit(0, 5), pot(3)]);
    expect(v.fouls).toContain("primera-bola-incorrecta");
    expect(v.state.ballInHand).toBe("cualquiera");
    expect(v.state.turn).toBe(1);
  });

  it("combinación: tocar la más baja y meter la 9 gana", () => {
    const v = judgeShot(jugando("bola9"), [0, 3, 9], [hit(0, 3), hit(3, 9), pot(9)]);
    expect(v.state.winner).toBe(0);
  });

  it("la 9 con falta se vuelve a poner", () => {
    const v = judgeShot(jugando("bola9"), [0, 3, 9], [hit(0, 3), pot(9), pot(0)]);
    expect(v.respot).toEqual([9]);
    expect(v.state.phase).toBe("juego");
  });

  it("sin banda después del contacto es falta", () => {
    const v = judgeShot(jugando("bola9"), [0, 3, 9], [hit(0, 3)]);
    expect(v.fouls).toEqual(["sin-banda"]);
  });

  it("tres faltas seguidas pierden", () => {
    let s = jugando("bola9");
    s = { ...s, faltasSeguidas: [2, 0] };
    const v = judgeShot(s, [0, 3, 9], [rail(0)]);
    expect(v.state.phase).toBe("terminada");
    expect(v.state.winner).toBe(1);
    expect(v.state.loss).toBe("tres-faltas");
  });

  it("un tiro legal borra las faltas seguidas", () => {
    const v = judgeShot(jugando("bola9", { faltasSeguidas: [2, 1] }), [0, 3, 9], [hit(0, 3), pot(3)]);
    expect(v.state.faltasSeguidas).toEqual([0, 1]);
    expect(v.keepsTurn).toBe(true);
  });

  it("el tiempo cuenta como falta", () => {
    const s = timeoutFoul(jugando("bola9"));
    expect(s.turn).toBe(1);
    expect(s.faltasSeguidas).toEqual([1, 0]);
  });
});

describe("bola 10", () => {
  it("la 10 en el saque se repone y no gana", () => {
    const v = judgeShot(newGame("bola10"), ALL10, [hit(0, 1), pot(10), pot(4)]);
    expect(v.respot).toEqual([10]);
    expect(v.state.winner).toBeNull();
    expect(v.keepsTurn).toBe(true);
  });

  it("después del saque se canta tronera", () => {
    expect(needsCall(newGame("bola10"))).toBe(false);
    expect(needsCall(jugando("bola10"))).toBe(true);
  });

  it("la más baja en la tronera cantada: sigue", () => {
    const v = judgeShot(jugando("bola10"), [0, 2, 5, 10], [hit(0, 2), pot(2, 3)], { pocket: 3 });
    expect(v.keepsTurn).toBe(true);
  });

  it("la más baja en otra tronera: pasa el turno sin falta", () => {
    const v = judgeShot(jugando("bola10"), [0, 2, 5, 10], [hit(0, 2), pot(2, 1)], { pocket: 3 });
    expect(v.fouls).toEqual([]);
    expect(v.keepsTurn).toBe(false);
    expect(v.state.ballInHand).toBe("no");
  });

  it("la 10 antes de tiempo se repone", () => {
    const v = judgeShot(jugando("bola10"), [0, 2, 10], [hit(0, 2), hit(2, 10), pot(10, 3)], { pocket: 3 });
    expect(v.respot).toEqual([10]);
    expect(v.state.phase).toBe("juego");
  });

  it("la 10 cantada cuando es la última gana", () => {
    const v = judgeShot(jugando("bola10"), [0, 10], [hit(0, 10), pot(10, 2)], { pocket: 2 });
    expect(v.state.winner).toBe(0);
  });
});
