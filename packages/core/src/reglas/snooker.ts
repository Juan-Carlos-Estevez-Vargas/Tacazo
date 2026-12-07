import type { SimEvent, World } from "../physics.js";
import { SNOOKER_BAULK, SNOOKER_D } from "../table.js";
import {
  cabe,
  firstContact,
  other,
  pocketedIds,
  ponerBola,
  reponerEn,
  type EstadoBase,
  type Player,
  type Veredicto,
} from "./comun.js";

/**
 * Snooker (reglas oficiales simplificadas para jugar en línea).
 *
 * - Ids: 0 blanca, 1-15 rojas, 16 amarilla (2), 17 verde (3), 18 marrón (4),
 *   19 azul (5), 20 rosa (6), 21 negra (7).
 * - Mientras haya rojas se alterna roja y color. El color que se toca primero
 *   es el elegido; solo vale meter ese. Los colores vuelven a su punto.
 * - Sin rojas, los colores van en orden de amarilla a negra y se quedan fuera.
 * - Falta: el rival suma el valor de la bola en juego, de la que se tocó o de
 *   la que cayó mal (lo mayor), y como mínimo 4. Sin "free ball" ni "miss".
 * - Blanca en tronera: el rival la deja dentro de la D.
 * - Termina al caer la negra final. Si hay empate, se repone la negra y sigue.
 */

export const ROJAS = Array.from({ length: 15 }, (_, i) => i + 1);
export const AMARILLA = 16;
export const NEGRA = 21;
export const COLORES = [16, 17, 18, 19, 20, 21] as const;

export const esRoja = (id: number): boolean => id >= 1 && id <= 15;
export const esColor = (id: number): boolean => id >= AMARILLA && id <= NEGRA;
export const valor = (id: number): number => (esRoja(id) ? 1 : esColor(id) ? id - 14 : 0);

export type FaltaSnooker =
  "blanca-en-tronera" | "sin-contacto" | "primera-bola-incorrecta" | "bola-incorrecta-en-tronera" | "tiempo";
export type MotivoSnooker = "puntos" | "abandono";

/** Bola en juego: una roja, un color cualquiera (tras meter roja) o un color concreto al final. */
export type Objetivo = "roja" | "color" | number;

export interface SnookerState extends EstadoBase {
  readonly puntos: readonly [number, number];
  readonly objetivo: Objetivo;
  /** Tacada actual del jugador en turno. */
  readonly tacada: number;
  readonly loss: MotivoSnooker | null;
}

export function newGame(breaker: Player = 0): SnookerState {
  return {
    phase: "saque",
    turn: breaker,
    ballInHand: "cabecera",
    winner: null,
    loss: null,
    puntos: [0, 0],
    objetivo: "roja",
    tacada: 0,
  };
}

/** Puntos de cada color, de amarilla a negra. */
export function puntoDe(table: World["table"], id: number): { x: number; y: number } {
  const { width: W, height: H } = table;
  const c = H / 2;
  switch (id) {
    case 16:
      return { x: SNOOKER_BAULK, y: c - SNOOKER_D };
    case 17:
      return { x: SNOOKER_BAULK, y: c + SNOOKER_D };
    case 18:
      return { x: SNOOKER_BAULK, y: c };
    case 19:
      return { x: W / 2, y: c };
    case 20:
      return { x: (3 * W) / 4, y: c };
    case 21:
      return { x: W - 0.324, y: c };
    default:
      throw new Error(`La bola ${id} no tiene punto`);
  }
}

export function legalTargets(s: SnookerState, ballsOnTable: readonly number[]): number[] {
  if (s.objetivo === "roja") return ballsOnTable.filter(esRoja);
  if (s.objetivo === "color") return ballsOnTable.filter(esColor);
  return ballsOnTable.filter((id) => id === s.objetivo);
}

/** Después de meter bien: tras roja, un color; tras color, roja si quedan o la amarilla. */
const siguienteObjetivo = (rojasQuedan: boolean, ultimo: "roja" | "color"): Objetivo =>
  ultimo === "roja" ? "color" : rojasQuedan ? "roja" : AMARILLA;

export function judgeShot(
  s: SnookerState,
  before: readonly number[],
  events: readonly SimEvent[],
): Veredicto<SnookerState> {
  if (s.phase === "terminada") throw new Error("La partida ya terminó");
  const me = s.turn;
  const pocketed = pocketedIds(events);
  const objectsIn = pocketed.filter((id) => id !== 0);
  const { ball: firstHit } = firstContact(events);
  const legal = legalTargets(s, before);

  const fouls: FaltaSnooker[] = [];
  if (pocketed.includes(0)) fouls.push("blanca-en-tronera");
  if (firstHit === null) fouls.push("sin-contacto");
  else if (!legal.includes(firstHit)) fouls.push("primera-bola-incorrecta");
  // Lo que vale meter en este tiro.
  const validas =
    s.objetivo === "roja"
      ? objectsIn.filter(esRoja)
      : firstHit !== null && legal.includes(firstHit)
        ? objectsIn.filter((id) => id === firstHit)
        : [];
  const malas = objectsIn.filter((id) => !validas.includes(id));
  if (malas.length || (s.objetivo !== "roja" && validas.length > 1)) fouls.push("bola-incorrecta-en-tronera");
  const foul = fouls.length > 0;

  const valorEnJuego = s.objetivo === "roja" ? 1 : s.objetivo === "color" ? 0 : valor(s.objetivo);
  const penal = Math.min(
    7,
    Math.max(4, valorEnJuego, firstHit === null ? 0 : valor(firstHit), ...objectsIn.map(valor)),
  );

  const rojasQuedan = before.some((id) => esRoja(id) && !objectsIn.includes(id));
  const finalDeColores = typeof s.objetivo === "number";
  // Los colores vuelven a su punto salvo en el final, cuando se meten bien.
  const respot = objectsIn.filter((id) => esColor(id) && (foul || !finalDeColores));

  const puntos: [number, number] = [s.puntos[0], s.puntos[1]];
  if (foul) {
    puntos[other(me)] += penal;
    const objetivo: Objetivo = typeof s.objetivo === "number" ? s.objetivo : rojasQuedan ? "roja" : AMARILLA;
    return {
      state: {
        ...s,
        phase: "juego",
        puntos,
        turn: other(me),
        objetivo,
        tacada: 0,
        ballInHand: pocketed.includes(0) ? "cabecera" : "no",
      },
      fouls,
      keepsTurn: false,
      respot,
      pocketed,
    };
  }

  const suma = validas.reduce((a, id) => a + valor(id), 0);
  puntos[me] += suma;
  const metio = validas.length > 0;

  if (finalDeColores && metio) {
    if (s.objetivo === NEGRA) {
      if (puntos[0] !== puntos[1]) {
        const winner: Player = puntos[0] > puntos[1] ? 0 : 1;
        return {
          state: { ...s, phase: "terminada", puntos, winner, loss: "puntos", ballInHand: "no", tacada: 0 },
          fouls,
          keepsTurn: false,
          respot: [],
          pocketed,
        };
      }
      // Empate: la negra vuelve a su punto y tira el rival.
      return {
        state: { ...s, phase: "juego", puntos, turn: other(me), ballInHand: "no", tacada: 0 },
        fouls,
        keepsTurn: false,
        respot: [NEGRA],
        pocketed,
      };
    }
    return {
      state: {
        ...s,
        phase: "juego",
        puntos,
        objetivo: (s.objetivo as number) + 1,
        tacada: s.tacada + suma,
        ballInHand: "no",
      },
      fouls,
      keepsTurn: true,
      respot: [],
      pocketed,
    };
  }

  // Aquí el objetivo no es un color concreto: ese caso ya salió arriba si metió.
  const objetivo: Objetivo =
    typeof s.objetivo === "number"
      ? s.objetivo
      : metio
        ? siguienteObjetivo(rojasQuedan, s.objetivo)
        : rojasQuedan
          ? "roja"
          : // Sin rojas: tras fallar el color que seguía a la última roja, empieza la amarilla.
            AMARILLA;
  return {
    state: {
      ...s,
      phase: "juego",
      puntos,
      objetivo,
      turn: metio ? me : other(me),
      tacada: metio ? s.tacada + suma : 0,
      ballInHand: "no",
    },
    fouls,
    keepsTurn: metio,
    respot,
    pocketed,
  };
}

export function timeoutFoul(s: SnookerState, ballsOnTable: readonly number[]): SnookerState {
  if (s.phase === "terminada") return s;
  const puntos: [number, number] = [s.puntos[0], s.puntos[1]];
  puntos[other(s.turn)] += Math.max(4, typeof s.objetivo === "number" ? valor(s.objetivo) : 0);
  const objetivo: Objetivo =
    typeof s.objetivo === "number" ? s.objetivo : ballsOnTable.some(esRoja) ? "roja" : AMARILLA;
  return { ...s, puntos, objetivo, turn: other(s.turn), tacada: 0 };
}

export function forfeit(s: SnookerState, quitter: Player): SnookerState {
  if (s.phase === "terminada") return s;
  return { ...s, phase: "terminada", winner: other(quitter), loss: "abandono", ballInHand: "no" };
}

/** ¿Se puede dejar la blanca en (x, y)? Con bola en mano, solo dentro de la D. */
export function canPlaceCueBall(w: World, s: SnookerState, x: number, y: number): boolean {
  if (s.ballInHand === "no") return false;
  const c = w.table.height / 2;
  if (x > SNOOKER_BAULK || (x - SNOOKER_BAULK) ** 2 + (y - c) ** 2 > SNOOKER_D ** 2) return false;
  return cabe(w, 0, x, y);
}

export function placeCueBall(w: World, s: SnookerState, x: number, y: number): void {
  if (!canPlaceCueBall(w, s, x, y)) throw new Error("No se puede dejar la blanca ahí");
  ponerBola(w, 0, x, y);
}

/**
 * Repone un color en su punto. Si está ocupado, en el punto libre de más
 * valor; si no hay ninguno, lo más cerca posible de su punto hacia arriba.
 */
export function spotBall(w: World, id: number): void {
  const p = puntoDe(w.table, id);
  if (cabe(w, id, p.x, p.y)) return ponerBola(w, id, p.x, p.y);
  for (const c of [...COLORES].reverse()) {
    const q = puntoDe(w.table, c);
    if (cabe(w, id, q.x, q.y)) return ponerBola(w, id, q.x, q.y);
  }
  reponerEn(w, id, p.x, p.y);
}
