/**
 * Cuadro de eliminación directa para 8 o 16 jugadores. Es puro: no sabe de
 * salas ni de monedas. Los jugadores llegan ordenados por siembra (el mejor
 * primero) y se cruzan para que los dos mejores solo se puedan ver en la final.
 */

export interface Llave {
  readonly ronda: number;
  readonly pos: number;
  a: string | null;
  b: string | null;
  ganador: string | null;
}

export interface Cuadro {
  readonly tamano: 8 | 16;
  readonly rondas: Llave[][];
}

/** Orden de siembra estándar: 1 contra el último, y así hacia el centro. */
export function ordenSiembra(n: number): number[] {
  let orden = [1];
  while (orden.length < n) {
    const m = orden.length * 2 + 1;
    orden = orden.flatMap((s) => [s, m - s]);
  }
  return orden;
}

export function crearCuadro(sembrados: readonly string[]): Cuadro {
  const tamano = sembrados.length;
  if (tamano !== 8 && tamano !== 16) throw new Error("El torneo es de 8 o 16 jugadores");
  if (new Set(sembrados).size !== tamano) throw new Error("Jugador repetido en el torneo");
  const orden = ordenSiembra(tamano);
  const rondas: Llave[][] = [];
  const primera: Llave[] = [];
  for (let i = 0; i < tamano / 2; i++)
    primera.push({
      ronda: 0,
      pos: i,
      a: sembrados[orden[2 * i]! - 1]!,
      b: sembrados[orden[2 * i + 1]! - 1]!,
      ganador: null,
    });
  rondas.push(primera);
  for (let n = tamano / 4, r = 1; n >= 1; n /= 2, r++)
    rondas.push(Array.from({ length: n }, (_, pos) => ({ ronda: r, pos, a: null, b: null, ganador: null })));
  return { tamano, rondas };
}

/** Anota al ganador de una llave y lo pasa a la siguiente. Devuelve la llave siguiente, si hay. */
export function anotar(c: Cuadro, ronda: number, pos: number, ganador: string): Llave | null {
  const l = c.rondas[ronda]?.[pos];
  if (!l) throw new Error("Esa llave no existe");
  if (l.ganador !== null) throw new Error("Esa llave ya tiene ganador");
  if (ganador !== l.a && ganador !== l.b) throw new Error("El ganador no juega esa llave");
  l.ganador = ganador;
  const sig = c.rondas[ronda + 1]?.[Math.floor(pos / 2)];
  if (!sig) return null;
  if (pos % 2 === 0) sig.a = ganador;
  else sig.b = ganador;
  return sig;
}

/** Llaves con los dos jugadores y sin ganador. */
export const listas = (c: Cuadro): Llave[] =>
  c.rondas.flat().filter((l) => l.a !== null && l.b !== null && l.ganador === null);

export const final = (c: Cuadro): Llave => c.rondas[c.rondas.length - 1]![0]!;

export const campeon = (c: Cuadro): string | null => final(c).ganador;

export function subcampeon(c: Cuadro): string | null {
  const f = final(c);
  if (f.ganador === null) return null;
  return f.ganador === f.a ? f.b : f.a;
}

/** La llave que le toca jugar a alguien, si sigue vivo. */
export const llaveDe = (c: Cuadro, jugador: string): Llave | null =>
  c.rondas.flat().find((l) => l.ganador === null && (l.a === jugador || l.b === jugador)) ?? null;

/** ¿Perdió alguna llave? */
export const eliminado = (c: Cuadro, jugador: string): boolean =>
  c.rondas
    .flat()
    .some((l) => l.ganador !== null && l.ganador !== jugador && (l.a === jugador || l.b === jugador));
