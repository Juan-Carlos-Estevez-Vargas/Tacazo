/**
 * Torneos de eliminación directa: formatos, premios y lo que se guarda en la
 * base. El cuadro y las salas los maneja el servidor de partidas en memoria.
 *
 * Economía: cada jugador paga la entrada de su sala; el campeón se lleva el
 * 60 % del pozo y el subcampeón el 27,5 %. El 12,5 % que queda sale de
 * circulación, igual que en las salas clasificatorias (ver ECONOMIA.md).
 */
import type { Consulta } from "./db.js";
import { mover, pagar, salaPorId, type SalaNivel } from "./monedas.js";

export interface FormatoTorneo {
  readonly id: string;
  readonly tamano: 8 | 16;
  /** Sala cuyo precio de entrada se cobra. */
  readonly sala: string;
}

export const FORMATOS_TORNEO: readonly FormatoTorneo[] = [
  { id: "barrio-8", tamano: 8, sala: "barrio" },
  { id: "barrio-16", tamano: 16, sala: "barrio" },
  { id: "club-8", tamano: 8, sala: "club" },
  { id: "club-16", tamano: 16, sala: "club" },
];

export const formatoPorId = (id: string): FormatoTorneo | undefined =>
  FORMATOS_TORNEO.find((f) => f.id === id);

export const salaDe = (f: FormatoTorneo): SalaNivel => {
  const s = salaPorId(f.sala);
  if (!s) throw new Error(`Sala desconocida: ${f.sala}`);
  return s;
};

/** Premios del campeón y del subcampeón. */
export function premiosTorneo(f: FormatoTorneo): readonly [number, number] {
  const pozo = salaDe(f).entrada * f.tamano;
  return [Math.floor(pozo * 0.6), Math.floor(pozo * 0.275)];
}

/** Clave de partida en el libro: las entradas usan `entrada:torneo-<id>:<jugador>`. */
export const partidaTorneo = (id: string) => `torneo-${id}`;

/**
 * Paga a campeón y subcampeón en un solo movimiento. Repetirlo no paga dos
 * veces, y con este movimiento las entradas dejan de contar como huérfanas.
 */
export function pagarTorneo(
  c: Consulta,
  id: string,
  f: FormatoTorneo,
  campeon: string,
  subcampeon: string,
): Promise<boolean> {
  const [p1, p2] = premiosTorneo(f);
  return mover(c, {
    clave: `premio:${partidaTorneo(id)}`,
    tipo: "premio",
    asientos: [...pagar(campeon, p1, "mesa"), ...pagar(subcampeon, p2, "mesa")],
  });
}

export interface TorneoTerminado {
  readonly id: string;
  readonly modo: string;
  readonly formato: string;
  readonly jugadores: readonly string[];
  readonly cuadro: unknown;
  readonly campeon: string | null;
  readonly subcampeon: string | null;
  readonly empezado: number;
}

export async function guardarTorneo(c: Consulta, t: TorneoTerminado): Promise<void> {
  const f = formatoPorId(t.formato);
  if (!f) throw new Error(`Formato desconocido: ${t.formato}`);
  await c.query(
    `INSERT INTO torneos (id, modo, formato, tamano, entrada, jugadores, cuadro, campeon, subcampeon, empezado)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, to_timestamp($10::double precision / 1000))
     ON CONFLICT (id) DO NOTHING`,
    [
      t.id,
      t.modo,
      t.formato,
      f.tamano,
      salaDe(f).entrada,
      t.jugadores,
      JSON.stringify(t.cuadro),
      t.campeon,
      t.subcampeon,
      t.empezado,
    ],
  );
}
