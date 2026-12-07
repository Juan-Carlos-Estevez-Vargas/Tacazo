/**
 * Lo que el servidor de partidas necesita de la base: el perfil de quien
 * entra a la cola, guardar las clasificatorias (rol `tacazo_partidas`) y cobrar
 * entradas y pagar premios (rol `tacazo_monedas`).
 */
import { bonoVictoria } from "./eventos.js";
import { ENGINE_VERSION } from "@tacazo/core";
import { comoServidor, type Base } from "./db.js";
import { restricciones } from "./moderacion.js";
import {
  cobrarEntrada,
  comoMonedas,
  devolverEntrada,
  pagarPremio,
  pagarBonoEvento,
  saldo,
  SaldoInsuficiente,
  salaPorId,
} from "./monedas.js";
import { REPETIDOS_RECIENTES } from "./constantes.js";
import { MODOS, registrarPartida, type Modo } from "./ranking.js";
import {
  formatoPorId,
  guardarTorneo,
  pagarTorneo,
  partidaTorneo,
  salaDe,
  type TorneoTerminado,
} from "./torneos.js";

export interface PerfilCola {
  readonly nombre: string;
  readonly region: string;
  readonly rating: number;
  /** Últimos rivales, el más reciente al final. */
  readonly recientes: readonly string[];
  readonly juega: boolean;
  readonly clasifica: boolean;
  readonly saldo: number;
}

export interface Clasificatoria {
  readonly modo: Modo;
  readonly sala: string;
  readonly a: string;
  readonly b: string;
  readonly ganador: string | null;
  readonly motivo: string | null;
  readonly repeticion: unknown;
  /** Falso en partidas de torneo: se guardan para reportes pero no mueven el rating. */
  readonly clasificatoria?: boolean;
}

export interface Datos {
  perfil(jugador: string, modo: Modo): Promise<PerfilCola | null>;
  /**
   * Cobra la entrada a los dos en una sola transacción: o pagan ambos o ninguno.
   * Devuelve null si cobró, o el jugador al que no le alcanzó.
   */
  cobrar(partida: string, nivel: string, a: string, b: string): Promise<string | null>;
  /** Paga al ganador o, si no hubo, devuelve las entradas. Repetirlo no paga dos veces. */
  liquidar(partida: string, nivel: string, a: string, b: string, ganador: string | null): Promise<void>;
  guardar(p: Clasificatoria): Promise<void>;
  /** Cobra la entrada de un torneo a un jugador. Devuelve false si no le alcanza. */
  cobrarTorneo(torneo: string, formato: string, jugador: string): Promise<boolean>;
  /** Devuelve la entrada de un torneo (salió antes de empezar o se canceló). */
  devolverTorneo(torneo: string, formato: string, jugador: string): Promise<void>;
  /** Paga los premios y guarda el torneo. Repetirlo no paga dos veces. */
  cerrarTorneo(t: TorneoTerminado): Promise<void>;
}

const nivelDe = (id: string) => {
  const s = salaPorId(id);
  if (!s) throw new Error(`Sala desconocida: ${id}`);
  return s;
};

export const esModo = (x: unknown): x is Modo =>
  typeof x === "string" && (MODOS as readonly string[]).includes(x);

export function datosPg(base: Base, ahora: () => number = Date.now): Datos {
  return {
    async perfil(jugador, modo) {
      const p = await comoServidor(base, async (c) => {
        const { rows } = await c.query<{ nombre: string; region: string; r: number | null }>(
          `SELECT j.nombre, j.region, r.r FROM jugadores j
           LEFT JOIN ratings r ON r.jugador = j.id AND r.modo = $2
           WHERE j.id = $1`,
          [jugador, modo],
        );
        const j = rows[0];
        if (!j) return null;
        const { rows: rivales } = await c.query<{ rival: string }>(
          `SELECT CASE WHEN jugador_a = $1 THEN jugador_b ELSE jugador_a END AS rival
           FROM partidas WHERE $1 IN (jugador_a, jugador_b) ORDER BY terminada DESC LIMIT $2`,
          [jugador, REPETIDOS_RECIENTES],
        );
        const r = await restricciones(c, jugador);
        return {
          nombre: j.nombre,
          region: j.region,
          rating: j.r ?? 1500,
          recientes: rivales.map((x) => x.rival).reverse(),
          juega: r.juega,
          clasifica: r.clasifica,
        };
      });
      if (!p) return null;
      return { ...p, saldo: await comoMonedas(base, (c) => saldo(c, jugador)) };
    },
    async cobrar(partida, nivel, a, b) {
      const sala = nivelDe(nivel);
      try {
        return await comoMonedas(base, async (c) => {
          for (const j of [a, b]) if ((await saldo(c, j)) < sala.entrada) return j;
          await cobrarEntrada(c, partida, a, sala);
          await cobrarEntrada(c, partida, b, sala);
          return null;
        });
      } catch (e) {
        if (!(e instanceof SaldoInsuficiente)) throw e;
        // Gastó en otra cosa justo a la vez: se mira de nuevo quién quedó corto.
        const cortos = await comoMonedas(base, async (c) => {
          const out: string[] = [];
          for (const j of [a, b]) if ((await saldo(c, j)) < sala.entrada) out.push(j);
          return out;
        });
        return cortos[0] ?? a;
      }
    },
    liquidar: (partida, nivel, a, b, ganador) =>
      comoMonedas(base, async (c) => {
        const sala = nivelDe(nivel);
        if (ganador) {
          await pagarPremio(c, partida, ganador, sala);
          await pagarBonoEvento(c, partida, ganador, Math.round(sala.premio * bonoVictoria(ahora())));
        } else for (const j of [a, b]) await devolverEntrada(c, partida, j, sala);
      }),
    guardar: (p) =>
      comoServidor(base, async (c) => {
        await registrarPartida(c, { ...p, clasificatoria: p.clasificatoria ?? true, motor: ENGINE_VERSION });
      }),
    async cobrarTorneo(torneo, formato, jugador) {
      const f = formatoPorId(formato);
      if (!f) throw new Error(`Formato desconocido: ${formato}`);
      try {
        return await comoMonedas(base, async (c) => {
          if ((await saldo(c, jugador)) < salaDe(f).entrada) return false;
          return cobrarEntrada(c, partidaTorneo(torneo), jugador, salaDe(f));
        });
      } catch (e) {
        if (e instanceof SaldoInsuficiente) return false;
        throw e;
      }
    },
    devolverTorneo: async (torneo, formato, jugador) => {
      const f = formatoPorId(formato);
      if (!f) throw new Error(`Formato desconocido: ${formato}`);
      await comoMonedas(base, (c) => devolverEntrada(c, partidaTorneo(torneo), jugador, salaDe(f)));
    },
    async cerrarTorneo(t) {
      const f = formatoPorId(t.formato);
      if (!f) throw new Error(`Formato desconocido: ${t.formato}`);
      if (t.campeon && t.subcampeon) {
        const [campeon, subcampeon] = [t.campeon, t.subcampeon];
        await comoMonedas(base, (c) => pagarTorneo(c, t.id, f, campeon, subcampeon));
      }
      await comoServidor(base, (c) => guardarTorneo(c, t));
    },
  };
}
