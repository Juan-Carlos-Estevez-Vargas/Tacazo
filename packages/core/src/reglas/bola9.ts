import type { SimEvent } from "../physics.js";
import {
  firstContact,
  other,
  pocketOf,
  pocketedIds,
  railAfter,
  railBalls,
  type EstadoBase,
  type Player,
  type Veredicto,
} from "./comun.js";

/**
 * Bola 9 y bola 10 (reglas mundiales simplificadas para jugar en línea).
 *
 * - Siempre hay que tocar primero la bola más baja de la mesa.
 * - Bola 9: gana quien mete la 9 en un tiro legal, también en el saque.
 * - Bola 10: se canta la tronera en cada tiro (después del saque). Sigue
 *   tirando quien mete la bola más baja en la tronera cantada; las demás que
 *   caigan se quedan fuera. Gana quien mete la 10 cantada cuando ya es la
 *   más baja. Una 10 que cae antes, o sin cantar, se vuelve a poner.
 * - Cualquier falta da bola en mano en toda la mesa al rival. Tres faltas
 *   seguidas del mismo jugador pierden la partida.
 * - Sin "push out" ni cantar seguridad: el rival siempre tira.
 */

export type Variante = "bola9" | "bola10";

export type Falta9 =
  "blanca-en-tronera" | "sin-contacto" | "primera-bola-incorrecta" | "sin-banda" | "saque-ilegal" | "tiempo";

export type Motivo9 = "tres-faltas" | "abandono";

export interface Bola9State extends EstadoBase {
  readonly variante: Variante;
  /** Faltas seguidas de cada jugador. */
  readonly faltasSeguidas: readonly [number, number];
  readonly loss: Motivo9 | null;
}

export const bolaFinal = (v: Variante): number => (v === "bola9" ? 9 : 10);

export function newGame(variante: Variante, breaker: Player = 0): Bola9State {
  return {
    variante,
    phase: "saque",
    turn: breaker,
    ballInHand: "cabecera",
    winner: null,
    loss: null,
    faltasSeguidas: [0, 0],
  };
}

/** La bola más baja en la mesa (la que hay que tocar primero). */
export const lowest = (ballsOnTable: readonly number[]): number | null => {
  const objs = ballsOnTable.filter((id) => id !== 0);
  return objs.length ? Math.min(...objs) : null;
};

export function legalTargets(s: Bola9State, ballsOnTable: readonly number[]): number[] {
  void s;
  const l = lowest(ballsOnTable);
  return l === null ? [] : [l];
}

/** En bola 10 se canta tronera en todos los tiros después del saque. */
export const needsCall = (s: Bola9State): boolean => s.variante === "bola10" && s.phase === "juego";

const contarFalta = (s: Bola9State, p: Player, falta: boolean): readonly [number, number] => {
  const f: [number, number] = [s.faltasSeguidas[0], s.faltasSeguidas[1]];
  f[p] = falta ? f[p] + 1 : 0;
  return f;
};

export function judgeShot(
  s: Bola9State,
  before: readonly number[],
  events: readonly SimEvent[],
  call: { readonly pocket?: number } = {},
): Veredicto<Bola9State> {
  if (s.phase === "terminada") throw new Error("La partida ya terminó");
  const me = s.turn;
  const final = bolaFinal(s.variante);
  const pocketed = pocketedIds(events);
  const objectsIn = pocketed.filter((id) => id !== 0);
  const { ball: firstHit, index } = firstContact(events);
  const low = lowest(before);
  const saque = s.phase === "saque";

  const fouls: Falta9[] = [];
  if (pocketed.includes(0)) fouls.push("blanca-en-tronera");
  if (firstHit === null) fouls.push("sin-contacto");
  else if (firstHit !== low) fouls.push("primera-bola-incorrecta");
  if (saque) {
    if (firstHit !== null && objectsIn.length === 0 && railBalls(events) < 4) fouls.push("saque-ilegal");
  } else if (firstHit !== null && objectsIn.length === 0 && !railAfter(events, index))
    fouls.push("sin-banda");
  const foul = fouls.length > 0;
  const faltasSeguidas = contarFalta(s, me, foul);

  const finalIn = objectsIn.includes(final);
  let gana = false;
  let sigue = false;
  if (!foul) {
    if (s.variante === "bola9") {
      gana = finalIn;
      sigue = objectsIn.length > 0;
    } else if (!saque) {
      const lowIn = low !== null && pocketOf(events, low) === call.pocket;
      gana = lowIn && low === final;
      sigue = lowIn;
    } else {
      sigue = objectsIn.some((id) => id !== final);
    }
  }

  if (gana) {
    return {
      state: { ...s, phase: "terminada", winner: me, loss: null, ballInHand: "no", faltasSeguidas },
      fouls,
      keepsTurn: false,
      respot: [],
      pocketed,
    };
  }
  if (faltasSeguidas[me] >= 3) {
    return {
      state: {
        ...s,
        phase: "terminada",
        winner: other(me),
        loss: "tres-faltas",
        ballInHand: "no",
        faltasSeguidas,
      },
      fouls,
      keepsTurn: false,
      respot: [],
      pocketed,
    };
  }
  const keepsTurn = !foul && sigue;
  return {
    state: {
      ...s,
      phase: "juego",
      turn: keepsTurn ? me : other(me),
      ballInHand: foul ? "cualquiera" : "no",
      faltasSeguidas,
    },
    fouls,
    keepsTurn,
    respot: finalIn ? [final] : [],
    pocketed,
  };
}

export function timeoutFoul(s: Bola9State): Bola9State {
  if (s.phase === "terminada") return s;
  const faltasSeguidas = contarFalta(s, s.turn, true);
  if (faltasSeguidas[s.turn] >= 3)
    return {
      ...s,
      phase: "terminada",
      winner: other(s.turn),
      loss: "tres-faltas",
      ballInHand: "no",
      faltasSeguidas,
    };
  return {
    ...s,
    turn: other(s.turn),
    ballInHand: s.phase === "saque" ? "cabecera" : "cualquiera",
    faltasSeguidas,
  };
}

export function forfeit(s: Bola9State, quitter: Player): Bola9State {
  if (s.phase === "terminada") return s;
  return { ...s, phase: "terminada", winner: other(quitter), loss: "abandono", ballInHand: "no" };
}
