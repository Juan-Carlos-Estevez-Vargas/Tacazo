import type { BallInit } from "./physics.js";
import type { Rng } from "./rng.js";
import type { TableSpec } from "./table.js";

const SQRT3_2 = 0.8660254037844386;

/** Hueco entre bolas del triángulo; la semilla mueve cada bola un poco más. */
const RACK_GAP = 0.0003;
const RACK_JITTER = 0.0001;

/**
 * Triángulo de bola 8: la 1 en la punta, la 8 en el centro, una lisa y una
 * rayada en las esquinas de atrás y el resto al azar con la semilla. La
 * blanca va en la cabecera. Ids: 0 blanca, 1-7 lisas, 8, 9-15 rayadas.
 */
export function rack8(table: TableSpec, rng: Rng): BallInit[] {
  const R = table.ballRadius;
  const D = 2 * R + RACK_GAP;
  const slots: { x: number; y: number }[] = [];
  for (let r = 0; r < 5; r++)
    for (let k = 0; k <= r; k++)
      slots.push({ x: table.footSpot.x + r * D * SQRT3_2, y: table.footSpot.y + (k - r / 2) * D });

  const pick = <T>(arr: T[]): T => arr.splice(Math.floor(rng.next() * arr.length), 1)[0]!;
  const solids = [2, 3, 4, 5, 6, 7];
  const stripes = [9, 10, 11, 12, 13, 14, 15];
  const order: number[] = new Array<number>(15);
  order[0] = 1;
  order[4] = 8; // fila 3, centro
  const solidCorner = rng.next() < 0.5;
  order[10] = solidCorner ? pick(solids) : pick(stripes);
  order[14] = solidCorner ? pick(stripes) : pick(solids);
  const rest = [...solids, ...stripes];
  for (let i = 0; i < 15; i++) if (order[i] === undefined) order[i] = pick(rest);

  const jitter = () => (rng.next() * 2 - 1) * RACK_JITTER;
  const balls: BallInit[] = [{ id: 0, x: table.headStringX, y: table.height / 2 }];
  slots.forEach((s, i) => balls.push({ id: order[i]!, x: s.x + jitter(), y: s.y + jitter() }));
  return balls;
}

const pickFrom =
  (rng: Rng) =>
  <T>(arr: T[]): T =>
    arr.splice(Math.floor(rng.next() * arr.length), 1)[0]!;
const jitterOf = (rng: Rng) => () => (rng.next() * 2 - 1) * RACK_JITTER;

/** Huecos del triángulo, fila por fila desde la punta, con `rows` filas de anchos dados. */
function triangle(
  table: TableSpec,
  widths: readonly number[],
  apexX = table.footSpot.x,
): { x: number; y: number }[] {
  const D = 2 * table.ballRadius + RACK_GAP;
  const slots: { x: number; y: number }[] = [];
  widths.forEach((n, r) => {
    for (let k = 0; k < n; k++)
      slots.push({ x: apexX + r * D * SQRT3_2, y: table.footSpot.y + (k - (n - 1) / 2) * D });
  });
  return slots;
}

/** Rombo de bola 9: la 1 en la punta, la 9 en el centro y el resto al azar. */
export function rack9(table: TableSpec, rng: Rng): BallInit[] {
  const slots = triangle(table, [1, 2, 3, 2, 1]);
  const pick = pickFrom(rng);
  const rest = [2, 3, 4, 5, 6, 7, 8];
  const order = slots.map((_, i) => (i === 0 ? 1 : i === 4 ? 9 : pick(rest)));
  const jitter = jitterOf(rng);
  return [
    { id: 0, x: table.headStringX, y: table.height / 2 },
    ...slots.map((s, i) => ({ id: order[i]!, x: s.x + jitter(), y: s.y + jitter() })),
  ];
}

/** Triángulo de bola 10: la 1 en la punta, la 10 en el centro de la tercera fila. */
export function rack10(table: TableSpec, rng: Rng): BallInit[] {
  const slots = triangle(table, [1, 2, 3, 4]);
  const pick = pickFrom(rng);
  const rest = [2, 3, 4, 5, 6, 7, 8, 9];
  const order = slots.map((_, i) => (i === 0 ? 1 : i === 4 ? 10 : pick(rest)));
  const jitter = jitterOf(rng);
  return [
    { id: 0, x: table.headStringX, y: table.height / 2 },
    ...slots.map((s, i) => ({ id: order[i]!, x: s.x + jitter(), y: s.y + jitter() })),
  ];
}

/**
 * Salida de carambola: la roja (2) en el punto de pie, la amarilla (1) en el
 * punto de cabecera y la blanca (0) en la línea de cabecera, a un lado. La
 * semilla elige el lado.
 */
export function armarCarambola(table: TableSpec, rng: Rng): BallInit[] {
  const lado = rng.next() < 0.5 ? -1 : 1;
  const c = table.height / 2;
  return [
    { id: 0, x: table.headStringX, y: c + lado * 0.1524 },
    { id: 1, x: table.headStringX, y: c },
    { id: 2, x: table.footSpot.x, y: c },
  ];
}

/**
 * Snooker: colores en sus puntos, 15 rojas en triángulo detrás de la rosa y
 * la blanca dentro de la D. La semilla solo mueve un poco las rojas.
 */
export function armarSnooker(table: TableSpec, rng: Rng, baulk: number, d: number): BallInit[] {
  const R = table.ballRadius;
  const W = table.width;
  const c = table.height / 2;
  const pink = table.footSpot.x;
  const slots = triangle(table, [1, 2, 3, 4, 5], pink + 2 * R + 0.003);
  const jitter = jitterOf(rng);
  return [
    { id: 0, x: baulk - d / 2, y: c + d / 3 },
    ...slots.map((s, i) => ({ id: i + 1, x: s.x + jitter(), y: s.y + jitter() })),
    { id: 16, x: baulk, y: c - d },
    { id: 17, x: baulk, y: c + d },
    { id: 18, x: baulk, y: c },
    { id: 19, x: W / 2, y: c },
    { id: 20, x: pink, y: c },
    { id: 21, x: W - 0.324, y: c },
  ];
}
