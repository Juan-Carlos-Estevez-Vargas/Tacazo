import type { BallInit, SimEvent, World } from "./physics.js";
import * as b8 from "./reglas/bola8.js";
import * as b9 from "./reglas/bola9.js";
import * as car from "./reglas/carambola.js";
import { reponerEn, type EstadoBase, type Player, type Veredicto } from "./reglas/comun.js";
import * as snk from "./reglas/snooker.js";
import type { Rng } from "./rng.js";
import { armarCarambola, armarSnooker, rack10, rack8, rack9 } from "./setup.js";
import { CAROM_284, POOL_9FT, SNOOKER_12FT, SNOOKER_BAULK, SNOOKER_D, type TableSpec } from "./table.js";

/**
 * Un modo de juego es una mesa, cómo se arman las bolas y sus reglas. La
 * sala, el cliente, el bot y las repeticiones solo hablan con esta interfaz,
 * así que un modo nuevo no toca nada fuera de `reglas/` y de este archivo.
 */

export const MODOS_JUEGO = ["bola8", "bola9", "bola10", "carambola", "tresbandas", "snooker"] as const;
export type ModoId = (typeof MODOS_JUEGO)[number];

export const esModo = (x: unknown): x is ModoId =>
  typeof x === "string" && (MODOS_JUEGO as readonly string[]).includes(x);

/**
 * Estado de reglas de cualquier modo: los campos comunes y los propios de
 * cada uno como opcionales, para que la interfaz los muestre sin adivinar.
 */
export type EstadoReglas = EstadoBase & {
  readonly groups?: readonly [b8.Group | null, b8.Group | null];
  readonly puntos?: readonly [number, number];
  readonly entradas?: readonly [number, number];
  readonly serie?: number;
  readonly tacada?: number;
  readonly objetivo?: snk.Objetivo;
  readonly faltasSeguidas?: readonly [number, number];
  readonly variante?: string;
};

export interface Modo {
  readonly id: ModoId;
  readonly mesa: TableSpec;
  /** Bolas al empezar (la semilla decide el orden del triángulo). */
  armar(rng: Rng): BallInit[];
  nuevo(saca?: Player): EstadoReglas;
  /** Id de la bola con la que tira el jugador en turno. */
  bolaJugador(s: EstadoReglas): number;
  /** Bolas que el jugador puede tocar primero. */
  objetivos(s: EstadoReglas, enMesa: readonly number[]): number[];
  /** ¿Hay que cantar tronera en este tiro? */
  cantar(s: EstadoReglas, enMesa: readonly number[]): boolean;
  juzgar(
    s: EstadoReglas,
    antes: readonly number[],
    eventos: readonly SimEvent[],
    tronera: number | null,
  ): Veredicto<EstadoReglas>;
  tiempo(s: EstadoReglas, enMesa: readonly number[]): EstadoReglas;
  abandono(s: EstadoReglas, quien: Player): EstadoReglas;
  /** ¿Se puede dejar la bola del jugador en (x, y) con la bola en mano actual? */
  puedeDejar(w: World, s: EstadoReglas, x: number, y: number): boolean;
  dejar(w: World, s: EstadoReglas, x: number, y: number): void;
  reponer(w: World, id: number): void;
  /** Puntos de cada jugador si el modo cuenta puntos. */
  marcador(s: EstadoReglas): readonly [number, number] | null;
}

const llamada = (t: number | null) => (t === null ? {} : { pocket: t });

/** Colocación con bola en mano de pool: en la cabecera o en cualquier sitio. */
const dejarPool = {
  puedeDejar(w: World, s: EstadoReglas, x: number, y: number): boolean {
    return b8.canPlaceCueBall(w, s.ballInHand, x, y);
  },
  dejar(w: World, s: EstadoReglas, x: number, y: number): void {
    b8.placeCueBall(w, s.ballInHand, x, y);
  },
};

const bola8: Modo = {
  id: "bola8",
  mesa: POOL_9FT,
  armar: (rng) => rack8(POOL_9FT, rng),
  nuevo: (p) => b8.newGame(p),
  bolaJugador: () => 0,
  objetivos: (s, on) => b8.legalTargets(s as b8.Bola8State, on),
  cantar: (s, on) => b8.needsCall(s as b8.Bola8State, on),
  juzgar: (s, antes, ev, t) => b8.judgeShot(s as b8.Bola8State, antes, ev, llamada(t)),
  tiempo: (s) => b8.timeoutFoul(s as b8.Bola8State),
  abandono: (s, p) => b8.forfeit(s as b8.Bola8State, p),
  ...dejarPool,
  reponer: (w, id) => b8.spotBall(w, id),
  marcador: () => null,
};

const modo9 = (variante: b9.Variante): Modo => ({
  id: variante,
  mesa: POOL_9FT,
  armar: (rng) => (variante === "bola9" ? rack9 : rack10)(POOL_9FT, rng),
  nuevo: (p) => b9.newGame(variante, p),
  bolaJugador: () => 0,
  objetivos: (s, on) => b9.legalTargets(s as b9.Bola9State, on),
  cantar: (s) => b9.needsCall(s as b9.Bola9State),
  juzgar: (s, antes, ev, t) => b9.judgeShot(s as b9.Bola9State, antes, ev, llamada(t)),
  tiempo: (s) => b9.timeoutFoul(s as b9.Bola9State),
  abandono: (s, p) => b9.forfeit(s as b9.Bola9State, p),
  ...dejarPool,
  reponer: (w, id) => b8.spotBall(w, id),
  marcador: () => null,
});

const modoCarambola = (variante: car.Variante): Modo => ({
  id: variante,
  mesa: CAROM_284,
  armar: (rng) => armarCarambola(CAROM_284, rng),
  nuevo: (p) => car.newGame(variante, p),
  bolaJugador: (s) => car.bolaDe(s.turn),
  objetivos: (s, on) => (s.phase === "saque" ? [car.ROJA] : on.filter((id) => id !== car.bolaDe(s.turn))),
  cantar: () => false,
  juzgar: (s, antes, ev) => car.judgeShot(s as car.CarambolaState, antes, ev),
  tiempo: (s) => car.timeoutFoul(s as car.CarambolaState),
  abandono: (s, p) => car.forfeit(s as car.CarambolaState, p),
  puedeDejar: () => false,
  dejar: () => {
    throw new Error("En carambola no hay bola en mano");
  },
  reponer: (w, id) => reponerEn(w, id, w.table.footSpot.x, w.table.footSpot.y),
  marcador: (s) => s.puntos ?? [0, 0],
});

const snooker: Modo = {
  id: "snooker",
  mesa: SNOOKER_12FT,
  armar: (rng) => armarSnooker(SNOOKER_12FT, rng, SNOOKER_BAULK, SNOOKER_D),
  nuevo: (p) => snk.newGame(p),
  bolaJugador: () => 0,
  objetivos: (s, on) => snk.legalTargets(s as snk.SnookerState, on),
  cantar: () => false,
  juzgar: (s, antes, ev) => snk.judgeShot(s as snk.SnookerState, antes, ev),
  tiempo: (s, on) => snk.timeoutFoul(s as snk.SnookerState, on),
  abandono: (s, p) => snk.forfeit(s as snk.SnookerState, p),
  puedeDejar: (w, s, x, y) => snk.canPlaceCueBall(w, s as snk.SnookerState, x, y),
  dejar: (w, s, x, y) => snk.placeCueBall(w, s as snk.SnookerState, x, y),
  reponer: (w, id) => snk.spotBall(w, id),
  marcador: (s) => s.puntos ?? [0, 0],
};

export const MODOS: Readonly<Record<ModoId, Modo>> = {
  bola8,
  bola9: modo9("bola9"),
  bola10: modo9("bola10"),
  carambola: modoCarambola("carambola"),
  tresbandas: modoCarambola("tresbandas"),
  snooker,
};

export const modo = (id: ModoId): Modo => MODOS[id];

/**
 * ¿Puede el jugador tirar con su bola donde está? Con bola en mano y sin
 * moverla, tiene que estar en un sitio donde la habría podido dejar.
 */
export function puedeTirarDesdeAhi(m: Modo, w: World, s: EstadoReglas): boolean {
  const id = m.bolaJugador(s);
  const b = w.balls.find((x) => x.id === id);
  if (!b || !b.onTable) return false;
  if (s.ballInHand === "no" || s.ballInHand === "cualquiera") return true;
  return m.puedeDejar(w, s, b.x, b.y);
}
