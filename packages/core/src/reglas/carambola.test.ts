import { describe, expect, it } from "vitest";
import type { SimEvent } from "../physics.js";
import { esCarambola, judgeShot, newGame, timeoutFoul, type CarambolaState } from "./carambola.js";

const hit = (a: number, b: number): SimEvent => ({ kind: "ball", step: 0, a, b, speed: 1 });
const rail = (ball: number): SimEvent => ({ kind: "cushion", step: 0, ball, speed: 1 });
const ALL = [0, 1, 2];
const jugando = (v: "carambola" | "tresbandas", over: Partial<CarambolaState> = {}): CarambolaState => ({
  ...newGame(v),
  phase: "juego",
  ...over,
});

describe("carambola", () => {
  it("libre: tocar las dos bolas es punto", () => {
    expect(esCarambola("carambola", 0, [hit(0, 2), hit(0, 1)])).toBe(true);
    expect(esCarambola("carambola", 0, [hit(0, 2), hit(2, 1)])).toBe(false);
  });

  it("tres bandas: tres bandas antes de la segunda bola", () => {
    expect(esCarambola("tresbandas", 0, [hit(0, 2), rail(0), rail(0), rail(0), hit(0, 1)])).toBe(true);
    expect(esCarambola("tresbandas", 0, [rail(0), rail(0), rail(0), hit(0, 2), hit(0, 1)])).toBe(true);
    expect(esCarambola("tresbandas", 0, [hit(0, 2), rail(0), rail(0), hit(0, 1), rail(0)])).toBe(false);
    // Las bandas de otra bola no cuentan.
    expect(esCarambola("tresbandas", 0, [hit(0, 2), rail(2), rail(2), rail(0), hit(0, 1)])).toBe(false);
  });

  it("cada jugador tira con su bola", () => {
    const s = jugando("carambola", { turn: 1 });
    const v = judgeShot(s, ALL, [hit(1, 2), hit(1, 0)]);
    expect(v.keepsTurn).toBe(true);
    expect(v.state.puntos).toEqual([0, 1]);
    expect(v.state.serie).toBe(1);
  });

  it("sin punto pasa el turno y cuenta la entrada", () => {
    const v = judgeShot(jugando("carambola"), ALL, [hit(0, 2)]);
    expect(v.state.turn).toBe(1);
    expect(v.state.entradas).toEqual([1, 0]);
  });

  it("en el saque hay que tocar primero la roja", () => {
    const v = judgeShot(newGame("carambola"), ALL, [hit(0, 1), hit(0, 2)]);
    expect(v.fouls).toEqual(["saque-ilegal"]);
    expect(v.state.puntos).toEqual([0, 0]);
  });

  it("gana quien llega a la meta", () => {
    const v = judgeShot(jugando("tresbandas", { puntos: [9, 3] }), ALL, [
      hit(0, 2),
      rail(0),
      rail(0),
      rail(0),
      hit(0, 1),
    ]);
    expect(v.state.phase).toBe("terminada");
    expect(v.state.winner).toBe(0);
  });

  it("al acabar las entradas gana quien lleve más", () => {
    const s = jugando("carambola", { puntos: [5, 8], entradas: [30, 29], turn: 1 });
    const v = judgeShot(s, ALL, [hit(1, 2)]);
    expect(v.state.winner).toBe(1);
    expect(v.state.loss).toBe("entradas");
  });

  it("con empate al final de las entradas se sigue", () => {
    const s = timeoutFoul(jugando("carambola", { puntos: [5, 5], entradas: [30, 29], turn: 1 }));
    expect(s.phase).toBe("juego");
    expect(s.turn).toBe(0);
  });
});
