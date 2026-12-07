/**
 * Eventos por tiempo. Se repiten cada semana en hora de Colombia (UTC−5) y no
 * necesitan configuración: el servidor sabe cuál está activo con solo mirar el
 * reloj. Solo dan monedas extra que salen de emisión, nunca cobran.
 */

export type IdEvento = "finde-doble" | "hora-feliz";

export interface Evento {
  readonly id: IdEvento;
  /** Multiplicador del premio diario. */
  readonly diario: number;
  /** Bono al ganador de una clasificatoria, como fracción del premio de la sala. */
  readonly bonoVictoria: number;
}

export interface EventoActivo extends Evento {
  /** Cuándo empezó y cuándo termina (ms desde 1970). */
  readonly desde: number;
  readonly hasta: number;
}

const HORA = 3_600_000;
const DIA = 24 * HORA;
const COLOMBIA = -5 * HORA;

interface Regla extends Evento {
  /** Días de la semana (0 = domingo) en que empieza. */
  readonly dias: readonly number[];
  readonly desdeHora: number;
  readonly horas: number;
}

export const EVENTOS: readonly Regla[] = [
  // Sábado y domingo: premio diario doble.
  { id: "finde-doble", diario: 2, bonoVictoria: 0, dias: [6], desdeHora: 0, horas: 48 },
  // Todos los días de 7 a 9 de la noche: el ganador recibe 25 % más.
  { id: "hora-feliz", diario: 1, bonoVictoria: 0.25, dias: [0, 1, 2, 3, 4, 5, 6], desdeHora: 19, horas: 2 },
];

/** Inicio (ms) de la ocurrencia de `r` que empieza el día local que contiene `ms`. */
function inicioEnDia(r: Regla, ms: number): number | null {
  const local = ms + COLOMBIA;
  const dia = Math.floor(local / DIA) * DIA;
  const semana = new Date(dia).getUTCDay();
  if (!r.dias.includes(semana)) return null;
  return dia + r.desdeHora * HORA - COLOMBIA;
}

/** Eventos activos en `ahora`. */
export function eventosActivos(ahora: number): EventoActivo[] {
  const activos: EventoActivo[] = [];
  for (const r of EVENTOS) {
    // Una ocurrencia puede haber empezado hasta `horas` antes.
    for (let atras = 0; atras * DIA <= r.horas * HORA; atras++) {
      const desde = inicioEnDia(r, ahora - atras * DIA);
      if (desde === null) continue;
      const hasta = desde + r.horas * HORA;
      if (desde <= ahora && ahora < hasta) {
        activos.push({ id: r.id, diario: r.diario, bonoVictoria: r.bonoVictoria, desde, hasta });
        break;
      }
    }
  }
  return activos;
}

/** El próximo evento que empieza después de `ahora` (en los próximos 8 días). */
export function proximoEvento(ahora: number): EventoActivo | null {
  let mejor: EventoActivo | null = null;
  for (const r of EVENTOS)
    for (let adelante = 0; adelante <= 8; adelante++) {
      const desde = inicioEnDia(r, ahora + adelante * DIA);
      if (desde === null || desde <= ahora) continue;
      if (!mejor || desde < mejor.desde)
        mejor = {
          id: r.id,
          diario: r.diario,
          bonoVictoria: r.bonoVictoria,
          desde,
          hasta: desde + r.horas * HORA,
        };
      break;
    }
  return mejor;
}

/** Multiplicador del premio diario en `ahora`. */
export const multiplicadorDiario = (ahora: number): number =>
  eventosActivos(ahora).reduce((m, e) => m * e.diario, 1);

/** Bono por victoria en `ahora`, como fracción del premio. */
export const bonoVictoria = (ahora: number): number =>
  eventosActivos(ahora).reduce((b, e) => b + e.bonoVictoria, 0);
