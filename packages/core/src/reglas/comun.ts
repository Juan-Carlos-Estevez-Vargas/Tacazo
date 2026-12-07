import type { SimEvent, World } from "../physics.js";

/**
 * Lo que comparten todos los modos. Cada modo tiene su estado, pero todos
 * llevan estos campos para que la sala, el cliente y las repeticiones puedan
 * manejar el turno, el reloj y el final sin saber qué se juega.
 */

export type Player = 0 | 1;
/** Dónde se puede dejar la bola del jugador. "cabecera" es detrás de la línea (en snooker, la D). */
export type BallInHand = "no" | "cabecera" | "cualquiera";

export interface EstadoBase {
  readonly phase: "saque" | "juego" | "terminada";
  readonly turn: Player;
  readonly ballInHand: BallInHand;
  readonly winner: Player | null;
  readonly loss: string | null;
}

export interface Veredicto<S extends EstadoBase = EstadoBase> {
  readonly state: S;
  readonly fouls: readonly string[];
  /** El mismo jugador sigue tirando. */
  readonly keepsTurn: boolean;
  /** Bolas que hay que volver a poner en la mesa. */
  readonly respot: readonly number[];
  readonly pocketed: readonly number[];
}

export const other = (p: Player): Player => (p === 0 ? 1 : 0);

/** Ids en la mesa. */
export const ballsOnTable = (w: World): number[] => w.balls.filter((b) => b.onTable).map((b) => b.id);

/** Primera bola que toca la bola `cue` en el tiro, o null si no toca ninguna. */
export function firstContact(events: readonly SimEvent[], cue = 0): { ball: number | null; index: number } {
  const index = events.findIndex((e) => e.kind === "ball" && (e.a === cue || e.b === cue));
  const e = events[index];
  if (!e || e.kind !== "ball") return { ball: null, index: -1 };
  return { ball: e.a === cue ? e.b : e.a, index };
}

/** ¿Alguna bola tocó banda o cayó después del primer contacto? */
export const railAfter = (events: readonly SimEvent[], index: number): boolean =>
  index >= 0 && events.slice(index + 1).some((e) => e.kind === "cushion" || e.kind === "pocket");

export const pocketedIds = (events: readonly SimEvent[]): number[] =>
  events.flatMap((e) => (e.kind === "pocket" ? [e.ball] : []));

export const pocketOf = (events: readonly SimEvent[], id: number): number | null => {
  const e = events.find((x) => x.kind === "pocket" && x.ball === id);
  return e && e.kind === "pocket" ? e.pocket : null;
};

/** Bolas objetivo distintas que tocaron banda (para el saque legal). */
export const railBalls = (events: readonly SimEvent[], cue = 0): number =>
  new Set(events.flatMap((e) => (e.kind === "cushion" && e.ball !== cue ? [e.ball] : []))).size;

const libre = (w: World, id: number, x: number, y: number): boolean => {
  const R = w.table.ballRadius;
  return w.balls.every((o) => o.id === id || !o.onTable || (o.x - x) ** 2 + (o.y - y) ** 2 >= (2 * R) ** 2);
};

/** ¿Cabe la bola `id` en (x, y) dentro de la mesa sin tocar otra? */
export function cabe(w: World, id: number, x: number, y: number): boolean {
  const { ballRadius: R, width, height } = w.table;
  if (!(x >= R && x <= width - R && y >= R && y <= height - R)) return false;
  return libre(w, id, x, y);
}

/** Pone una bola quieta en (x, y). */
export function ponerBola(w: World, id: number, x: number, y: number): void {
  const b = w.balls.find((o) => o.id === id);
  if (!b) throw new Error(`No existe la bola ${id}`);
  b.x = x;
  b.y = y;
  b.vx = b.vy = b.wx = b.wy = b.wz = b.z = b.vz = 0;
  b.onTable = true;
}

/**
 * Vuelve a poner una bola en (x, y); si está ocupado, en el primer hueco libre
 * hacia la banda de pie y, si no hay, hacia la cabecera.
 */
export function reponerEn(w: World, id: number, x0: number, y: number): void {
  const { ballRadius: R, width } = w.table;
  let x = x0;
  while (x <= width - R && !libre(w, id, x, y)) x += R / 4;
  if (x > width - R) {
    x = x0;
    while (x >= R && !libre(w, id, x, y)) x -= R / 4;
  }
  ponerBola(w, id, x, y);
}
