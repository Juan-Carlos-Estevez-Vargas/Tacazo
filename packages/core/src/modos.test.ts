import { describe, expect, it } from "vitest";
import { botMove } from "./bot.js";
import { MODOS, MODOS_JUEGO, puedeTirarDesdeAhi } from "./modos.js";
import { cloneWorld, createWorld, simulateShot, worldHash } from "./physics.js";
import { reproducir, verificarRepeticion, type EntradaRepeticion } from "./repeticion.js";
import { ballsOnTable } from "./reglas/comun.js";
import { createRng } from "./rng.js";
import { validateTable } from "./table.js";

describe.each(MODOS_JUEGO)("modo %s", (id) => {
  const m = MODOS[id];

  it("la mesa es válida y las bolas caben sin tocarse", () => {
    expect(validateTable(m.mesa)).toEqual([]);
    const bolas = m.armar(createRng(7));
    const R = m.mesa.ballRadius;
    for (const a of bolas) {
      expect(a.x).toBeGreaterThanOrEqual(R);
      expect(a.x).toBeLessThanOrEqual(m.mesa.width - R);
      expect(a.y).toBeGreaterThanOrEqual(R);
      expect(a.y).toBeLessThanOrEqual(m.mesa.height - R);
      for (const b of bolas)
        if (a !== b) expect((a.x - b.x) ** 2 + (a.y - b.y) ** 2).toBeGreaterThanOrEqual((2 * R) ** 2);
    }
    expect(new Set(bolas.map((b) => b.id)).size).toBe(bolas.length);
  });

  it("el jugador que saca puede tirar desde donde está su bola", () => {
    const w = createWorld(m.mesa, m.armar(createRng(1)));
    expect(puedeTirarDesdeAhi(m, w, m.nuevo(0))).toBe(true);
  });

  it("dos bots juegan una partida y la repetición da lo mismo", () => {
    const inicio = m.armar(createRng(3));
    const w = createWorld(m.mesa, inicio);
    const rng = createRng(11);
    let s = m.nuevo(0);
    const entradas: EntradaRepeticion[] = [];
    for (let seq = 1; seq <= 30 && s.phase !== "terminada"; seq++) {
      const jugada = botMove(w, s, "facil", rng, m);
      if (jugada.place) m.dejar(w, s, jugada.place.x, jugada.place.y);
      expect(puedeTirarDesdeAhi(m, w, s)).toBe(true);
      const antes = ballsOnTable(w);
      const res = simulateShot(w, jugada.shot, undefined, m.bolaJugador(s));
      const tronera = jugada.call.pocket ?? null;
      const v = m.juzgar(s, antes, res.events, tronera);
      const hash = worldHash(w);
      for (const b of v.respot) m.reponer(w, b);
      entradas.push({
        tipo: "tiro",
        jugador: s.turn,
        seq,
        tiro: jugada.shot,
        cantar: tronera,
        blanca: jugada.place ?? null,
        hash,
      });
      s = v.state;
    }
    const rep = {
      formato: 1 as const,
      motor: 0,
      modo: id,
      sala: "x",
      mesa: m.mesa.id,
      semilla: 3,
      inicio,
      jugadores: ["a", "b"],
      entradas,
      ganador: s.winner,
      motivo: s.loss,
    };
    expect(verificarRepeticion(rep)).toEqual({ ok: true, fallos: [] });
    expect([...reproducir(rep)].length).toBe(entradas.length);
  }, 30_000);

  it("el bot no toca el mundo que le pasan", () => {
    const w = createWorld(m.mesa, m.armar(createRng(5)));
    const copia = cloneWorld(w);
    botMove(w, m.nuevo(0), "facil", createRng(1), m);
    expect(worldHash(w)).toBe(worldHash(copia));
  });
});
