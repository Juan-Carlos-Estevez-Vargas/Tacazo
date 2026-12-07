import type { SimEvent } from "../physics.js";
import { other, type EstadoBase, type Player, type Veredicto } from "./comun.js";

/**
 * Carambola en mesa sin troneras, con tres bolas: 0 blanca (jugador 0),
 * 1 amarilla (jugador 1) y 2 roja.
 *
 * - Libre: hay punto si la bola del jugador toca las otras dos.
 * - Tres bandas: además, la bola del jugador toca banda al menos tres veces
 *   antes de tocar la segunda bola.
 * - Quien hace punto sigue; si no, pasa el turno y se le cuenta la entrada.
 * - En el saque hay que tocar primero la roja.
 * - Gana quien llega primero a la meta. Si se acaban las entradas, gana quien
 *   lleve más puntos; con empate se sigue hasta que uno haga punto.
 */

export type Variante = "carambola" | "tresbandas";
export type FaltaCarambola = "saque-ilegal" | "tiempo";
export type MotivoCarambola = "puntos" | "entradas" | "abandono";

export interface CarambolaState extends EstadoBase {
  readonly variante: Variante;
  readonly puntos: readonly [number, number];
  /** Entradas terminadas de cada jugador. */
  readonly entradas: readonly [number, number];
  /** Serie actual del jugador en turno. */
  readonly serie: number;
  readonly loss: MotivoCarambola | null;
}

export const ROJA = 2;
export const META: Record<Variante, number> = { carambola: 25, tresbandas: 10 };
export const MAX_ENTRADAS: Record<Variante, number> = { carambola: 30, tresbandas: 40 };

/** Bola con la que tira cada jugador. */
export const bolaDe = (p: Player): number => p;

export function newGame(variante: Variante, breaker: Player = 0): CarambolaState {
  return {
    variante,
    phase: "saque",
    turn: breaker,
    ballInHand: "no",
    winner: null,
    loss: null,
    puntos: [0, 0],
    entradas: [0, 0],
    serie: 0,
  };
}

/** ¿El tiro hizo carambola? */
export function esCarambola(variante: Variante, cue: number, events: readonly SimEvent[]): boolean {
  const tocadas: number[] = [];
  let bandas = 0;
  for (const e of events) {
    if (e.kind === "cushion" && e.ball === cue) bandas++;
    if (e.kind === "ball" && (e.a === cue || e.b === cue)) {
      const o = e.a === cue ? e.b : e.a;
      if (!tocadas.includes(o)) {
        tocadas.push(o);
        if (tocadas.length === 2) return variante === "carambola" || bandas >= 3;
      }
    }
  }
  return false;
}

export function judgeShot(
  s: CarambolaState,
  _before: readonly number[],
  events: readonly SimEvent[],
): Veredicto<CarambolaState> {
  if (s.phase === "terminada") throw new Error("La partida ya terminó");
  const me = s.turn;
  const cue = bolaDe(me);
  const fouls: FaltaCarambola[] = [];
  if (s.phase === "saque") {
    const primera = events.find((e) => e.kind === "ball" && (e.a === cue || e.b === cue));
    const tocada = primera && primera.kind === "ball" ? (primera.a === cue ? primera.b : primera.a) : null;
    if (tocada !== ROJA) fouls.push("saque-ilegal");
  }
  const punto = fouls.length === 0 && esCarambola(s.variante, cue, events);
  const puntos: [number, number] = [s.puntos[0], s.puntos[1]];
  const entradas: [number, number] = [s.entradas[0], s.entradas[1]];
  if (punto) puntos[me]++;
  else entradas[me]++;
  const base = { ...s, phase: "juego" as const, puntos, entradas };
  const fin = terminar(base, me);
  if (fin) return { state: fin, fouls, keepsTurn: false, respot: [], pocketed: [] };
  return {
    state: { ...base, turn: punto ? me : other(me), serie: punto ? s.serie + 1 : 0 },
    fouls,
    keepsTurn: punto,
    respot: [],
    pocketed: [],
  };
}

function terminar(s: CarambolaState, me: Player): CarambolaState | null {
  if (s.puntos[me] >= META[s.variante])
    return { ...s, phase: "terminada", winner: me, loss: "puntos", serie: 0 };
  const max = MAX_ENTRADAS[s.variante];
  if (s.entradas[0] >= max && s.entradas[1] >= max && s.puntos[0] !== s.puntos[1]) {
    const winner: Player = s.puntos[0] > s.puntos[1] ? 0 : 1;
    return { ...s, phase: "terminada", winner, loss: "entradas", serie: 0 };
  }
  return null;
}

export function timeoutFoul(s: CarambolaState): CarambolaState {
  if (s.phase === "terminada") return s;
  const entradas: [number, number] = [s.entradas[0], s.entradas[1]];
  entradas[s.turn]++;
  const base = { ...s, entradas };
  return terminar(base, s.turn) ?? { ...base, turn: other(s.turn), serie: 0 };
}

export function forfeit(s: CarambolaState, quitter: Player): CarambolaState {
  if (s.phase === "terminada") return s;
  return { ...s, phase: "terminada", winner: other(quitter), loss: "abandono" };
}
