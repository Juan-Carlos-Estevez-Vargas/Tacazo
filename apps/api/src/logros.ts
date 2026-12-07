/**
 * Logros: metas que se miden con lo que ya está en la base (partidas, ratings,
 * torneos, amigos, club). No hay tabla propia: el progreso se calcula al pedirlo
 * y el premio se cobra una sola vez con un movimiento de clave única.
 */
import type { Consulta } from "./db.js";
import { mover, pagar } from "./monedas.js";

export type Medida = "victorias" | "partidas" | "modos" | "torneos" | "amigos" | "club" | "compartidas";

export interface Logro {
  readonly id: string;
  readonly medida: Medida;
  readonly meta: number;
  /** Monedas al cobrarlo. */
  readonly premio: number;
}

export const LOGROS: readonly Logro[] = [
  { id: "primera-victoria", medida: "victorias", meta: 1, premio: 100 },
  { id: "diez-victorias", medida: "victorias", meta: 10, premio: 300 },
  { id: "cincuenta-victorias", medida: "victorias", meta: 50, premio: 800 },
  { id: "cien-partidas", medida: "partidas", meta: 100, premio: 500 },
  { id: "todos-los-modos", medida: "modos", meta: 6, premio: 300 },
  { id: "campeon", medida: "torneos", meta: 1, premio: 500 },
  { id: "cinco-amigos", medida: "amigos", meta: 5, premio: 150 },
  { id: "en-club", medida: "club", meta: 1, premio: 100 },
  { id: "compartir", medida: "compartidas", meta: 1, premio: 50 },
];

export const logroPorId = (id: string) => LOGROS.find((l) => l.id === id);

/** Mide todo de una vez. Corre con la sesión del jugador (solo ve lo suyo). */
export async function medir(c: Consulta, jugador: string): Promise<Record<Medida, number>> {
  const { rows } = await c.query<Record<Medida, string | number>>(
    `SELECT
       (SELECT count(*) FROM partidas WHERE ganador = $1 AND clasificatoria) AS victorias,
       (SELECT coalesce(sum(partidas), 0) FROM ratings WHERE jugador = $1) AS partidas,
       (SELECT count(*) FROM ratings WHERE jugador = $1 AND partidas > 0) AS modos,
       (SELECT count(*) FROM torneos WHERE campeon = $1) AS torneos,
       (SELECT count(*) FROM amistades WHERE $1 IN (a, b)) AS amigos,
       (SELECT count(*) FROM club_miembros WHERE jugador = $1) AS club,
       (SELECT count(*) FROM partidas WHERE compartida AND $1 IN (jugador_a, jugador_b)) AS compartidas`,
    [jugador],
  );
  const r = rows[0]!;
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])) as Record<Medida, number>;
}

const clave = (id: string, jugador: string) => `logro:${id}:${jugador}`;

/** Logros ya cobrados. Corre como `tacazo_monedas`. */
export async function cobrados(c: Consulta, jugador: string): Promise<Set<string>> {
  const { rows } = await c.query<{ clave: string }>(
    "SELECT clave FROM movimientos WHERE tipo = 'logro' AND clave = ANY ($1)",
    [LOGROS.map((l) => clave(l.id, jugador))],
  );
  return new Set(rows.map((r) => r.clave.split(":")[1]!));
}

export function progreso(medidas: Record<Medida, number>, ya: Set<string>) {
  return LOGROS.map((l) => ({
    ...l,
    valor: Math.min(medidas[l.medida], l.meta),
    logrado: medidas[l.medida] >= l.meta,
    cobrado: ya.has(l.id),
  }));
}

/** Paga el premio de un logro. Devuelve false si ya estaba cobrado. Corre como `tacazo_monedas`. */
export function cobrarLogro(c: Consulta, jugador: string, l: Logro): Promise<boolean> {
  return mover(c, {
    clave: clave(l.id, jugador),
    tipo: "logro",
    asientos: pagar(jugador, l.premio, "emision"),
  });
}
