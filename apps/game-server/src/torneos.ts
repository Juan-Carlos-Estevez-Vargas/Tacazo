import { randomBytes } from "node:crypto";
import type { ModoId } from "@tacazo/core";
import type { Alertar } from "@tacazo/api/alertas";
import type { Datos } from "@tacazo/api/partidas";
import { FORMATOS_TORNEO, formatoPorId, premiosTorneo, salaDe } from "@tacazo/api/torneos";
import {
  anotar,
  campeon,
  crearCuadro,
  eliminado,
  listas,
  llaveDe,
  subcampeon,
  type Cuadro,
  type Llave,
} from "./cuadro.js";
import type { Reloj, Sala } from "./sala.js";

/** Quien deja de preguntar por su torneo antes de que empiece sale (y se le devuelve la entrada). */
export const INSCRITO_SIN_VER_MS = 30_000;
/** Tiempo para conectarse a una partida del torneo antes de perderla. */
export const PLAZO_LLAVE_MS = 90_000;
/** Un torneo terminado se sigue mostrando este tiempo a sus jugadores. */
export const TORNEO_VISIBLE_MS = 30 * 60_000;

interface Inscrito {
  readonly id: string;
  readonly nombre: string;
  readonly rating: number;
  visto: number;
}

interface Asiento {
  readonly sala: string;
  readonly jugador: 0 | 1;
  readonly token: string;
  readonly rival: string;
}

interface Torneo {
  readonly id: string;
  readonly modo: ModoId;
  readonly formato: string;
  fase: "inscripcion" | "jugando" | "terminado";
  readonly inscritos: Map<string, Inscrito>;
  /** Pagaron y salieron antes de empezar: no pueden volver a este torneo. */
  readonly salieron: Set<string>;
  /** Cobros en curso, para no empezar con alguien a medio cobrar. */
  cobrando: number;
  cuadro: Cuadro | null;
  empezado: number;
  terminado: number | null;
  /** Sala y asiento de cada jugador en su llave actual. */
  readonly asientos: Map<string, Asiento>;
}

export interface AbrirSala {
  (
    modo: ModoId,
    a: { nombre: string },
    b: { nombre: string },
    alTerminar: (s: Sala) => void,
  ): {
    sala: Sala;
    tokens: [string, string];
  };
}

export type EstadoTorneo =
  | { readonly estado: "nada"; readonly motivo?: string }
  | {
      readonly estado: "inscripcion";
      readonly torneo: string;
      readonly modo: ModoId;
      readonly formato: string;
      readonly inscritos: number;
      readonly tamano: number;
    }
  | {
      readonly estado: "jugando" | "terminado";
      readonly torneo: string;
      readonly modo: ModoId;
      readonly formato: string;
      /** Rondas con los nombres (nunca los ids) de cada llave. */
      readonly cuadro: readonly (readonly { a: string | null; b: string | null; ganador: string | null }[])[];
      readonly eliminado: boolean;
      readonly partida: Asiento | null;
      readonly puesto: 1 | 2 | null;
      readonly premio: number;
    };

/**
 * Torneos en vivo: inscripción con cobro al entrar, cuadro sembrado por rating,
 * una sala por llave y premios al terminar. Viven en memoria como las salas;
 * si el servidor se reinicia, las entradas sin premio se devuelven solas.
 */
export class Torneos {
  private readonly torneos = new Map<string, Torneo>();
  /** Torneo actual de cada jugador. */
  private readonly deJugador = new Map<string, string>();
  /** Avisos pendientes para quien salió sin jugar. */
  private readonly avisos = new Map<string, string>();
  /** Promesas de cobros, devoluciones y cierres (las pruebas las esperan). */
  readonly pendientes = new Set<Promise<unknown>>();

  constructor(
    private readonly datos: Datos,
    private readonly reloj: Reloj,
    private readonly alertar: Alertar,
    private readonly abrirSala: AbrirSala,
  ) {}

  private seguir<T>(p: Promise<T>): Promise<T> {
    const q = p.finally(() => this.pendientes.delete(q));
    this.pendientes.add(q);
    return q;
  }

  /** Torneo abierto para ese modo y formato; si no hay, abre uno. */
  private abierto(modo: ModoId, formato: string): Torneo {
    for (const t of this.torneos.values())
      if (t.fase === "inscripcion" && t.modo === modo && t.formato === formato) return t;
    const t: Torneo = {
      id: randomBytes(9).toString("base64url"),
      modo,
      formato,
      fase: "inscripcion",
      inscritos: new Map(),
      salieron: new Set(),
      cobrando: 0,
      cuadro: null,
      empezado: 0,
      terminado: null,
      asientos: new Map(),
    };
    this.torneos.set(t.id, t);
    return t;
  }

  /** Lista para el menú: formatos con entrada, premios e inscritos por modo. */
  formatos(modo: ModoId) {
    return FORMATOS_TORNEO.map((f) => {
      const t = [...this.torneos.values()].find(
        (x) => x.fase === "inscripcion" && x.modo === modo && x.formato === f.id,
      );
      return {
        id: f.id,
        tamano: f.tamano,
        sala: f.sala,
        entrada: salaDe(f).entrada,
        premios: premiosTorneo(f),
        inscritos: t?.inscritos.size ?? 0,
      };
    });
  }

  /**
   * Inscribe y cobra la entrada. Devuelve el estado o un error para mostrar.
   */
  async inscribir(
    jugador: string,
    perfil: { nombre: string; rating: number; saldo: number },
    modo: ModoId,
    formato: string,
  ): Promise<EstadoTorneo | { error: string; codigo: string }> {
    const f = formatoPorId(formato);
    if (!f) return { error: "Formato de torneo inválido", codigo: "formato" };
    const actual = this.deJugador.get(jugador);
    if (actual && this.torneos.get(actual)?.fase !== "terminado") return this.estado(jugador);
    if (perfil.saldo < salaDe(f).entrada)
      return { error: `No te alcanzan las monedas: la entrada cuesta ${salaDe(f).entrada}`, codigo: "saldo" };
    let t = this.abierto(modo, formato);
    if (t.salieron.has(jugador)) {
      // Ya pagó y salió de este: espera al siguiente.
      return { error: "Saliste de este torneo; espera a que empiece el siguiente", codigo: "salio" };
    }
    this.deJugador.set(jugador, t.id);
    t.cobrando++;
    let pago: boolean;
    try {
      pago = await this.seguir(this.datos.cobrarTorneo(t.id, formato, jugador));
    } catch (e) {
      this.alertar(`cobrar torneo ${t.id}`, e);
      pago = false;
    } finally {
      t.cobrando--;
    }
    t = this.torneos.get(t.id) ?? t;
    if (!pago) {
      this.deJugador.delete(jugador);
      return { error: "No te alcanzan las monedas para este torneo", codigo: "saldo" };
    }
    t.inscritos.set(jugador, {
      id: jugador,
      nombre: perfil.nombre,
      rating: perfil.rating,
      visto: this.reloj.ahora(),
    });
    this.tick();
    return this.estado(jugador);
  }

  /** Sale antes de que empiece: se le devuelve la entrada. */
  salir(jugador: string): EstadoTorneo {
    const id = this.deJugador.get(jugador);
    const t = id ? this.torneos.get(id) : undefined;
    if (!t || t.fase !== "inscripcion") return this.estado(jugador);
    this.sacar(t, jugador, null);
    return { estado: "nada" };
  }

  private sacar(t: Torneo, jugador: string, aviso: string | null): void {
    if (!t.inscritos.delete(jugador)) return;
    t.salieron.add(jugador);
    this.deJugador.delete(jugador);
    if (aviso) this.avisos.set(jugador, aviso);
    void this.seguir(
      this.datos
        .devolverTorneo(t.id, t.formato, jugador)
        .catch((e: unknown) => this.alertar(`devolver torneo ${t.id}`, e)),
    );
  }

  estado(jugador: string): EstadoTorneo {
    const id = this.deJugador.get(jugador);
    const t = id ? this.torneos.get(id) : undefined;
    if (!t) {
      const motivo = this.avisos.get(jugador);
      this.avisos.delete(jugador);
      return motivo ? { estado: "nada", motivo } : { estado: "nada" };
    }
    const f = formatoPorId(t.formato)!;
    if (t.fase === "inscripcion" || !t.cuadro) {
      const yo = t.inscritos.get(jugador);
      if (yo) yo.visto = this.reloj.ahora();
      return {
        estado: "inscripcion",
        torneo: t.id,
        modo: t.modo,
        formato: t.formato,
        inscritos: t.inscritos.size,
        tamano: f.tamano,
      };
    }
    const nombre = (x: string | null) => (x === null ? null : (t.inscritos.get(x)?.nombre ?? "?"));
    const c = t.cuadro;
    const puesto = campeon(c) === jugador ? 1 : subcampeon(c) === jugador ? 2 : null;
    const [p1, p2] = premiosTorneo(f);
    const llave = llaveDe(c, jugador);
    const asiento = llave ? (t.asientos.get(jugador) ?? null) : null;
    return {
      estado: t.fase === "terminado" ? "terminado" : "jugando",
      torneo: t.id,
      modo: t.modo,
      formato: t.formato,
      cuadro: c.rondas.map((r) =>
        r.map((l) => ({ a: nombre(l.a), b: nombre(l.b), ganador: nombre(l.ganador) })),
      ),
      eliminado: eliminado(c, jugador),
      partida: asiento,
      puesto,
      premio: puesto === 1 ? p1 : puesto === 2 ? p2 : 0,
    };
  }

  /** Saca a los inscritos que dejaron de preguntar, empieza los llenos y limpia los viejos. Cada segundo. */
  tick(): void {
    const ahora = this.reloj.ahora();
    for (const t of [...this.torneos.values()]) {
      if (t.fase === "inscripcion") {
        for (const i of [...t.inscritos.values()])
          if (ahora - i.visto > INSCRITO_SIN_VER_MS)
            this.sacar(t, i.id, "Saliste del torneo porque dejaste de esperar; te devolvimos la entrada");
        const f = formatoPorId(t.formato)!;
        if (t.inscritos.size >= f.tamano && t.cobrando === 0) this.empezar(t);
      } else if (t.fase === "terminado" && t.terminado !== null && ahora - t.terminado > TORNEO_VISIBLE_MS) {
        this.torneos.delete(t.id);
        for (const j of t.inscritos.keys()) if (this.deJugador.get(j) === t.id) this.deJugador.delete(j);
      }
    }
  }

  private empezar(t: Torneo): void {
    const f = formatoPorId(t.formato)!;
    // Si entraron más de la cuenta (cobros a la vez), los últimos pasan al siguiente torneo.
    const todos = [...t.inscritos.values()];
    const sobran = todos.slice(f.tamano);
    for (const s of sobran) {
      t.inscritos.delete(s.id);
      this.deJugador.delete(s.id);
      this.avisos.set(s.id, "El torneo se llenó justo antes que tú; te devolvimos la entrada");
      void this.seguir(
        this.datos
          .devolverTorneo(t.id, t.formato, s.id)
          .catch((e: unknown) => this.alertar(`devolver torneo ${t.id}`, e)),
      );
    }
    const sembrados = [...t.inscritos.values()].sort((a, b) => b.rating - a.rating).map((i) => i.id);
    t.cuadro = crearCuadro(sembrados);
    t.fase = "jugando";
    t.empezado = this.reloj.ahora();
    for (const l of listas(t.cuadro)) this.abrirLlave(t, l);
  }

  private abrirLlave(t: Torneo, l: Llave): void {
    const a = t.inscritos.get(l.a!)!;
    const b = t.inscritos.get(l.b!)!;
    const { sala, tokens } = this.abrirSala(t.modo, a, b, (s) => this.alTerminarLlave(t, l, s, a.id, b.id));
    sala.plazoParaEmpezar(PLAZO_LLAVE_MS);
    t.asientos.set(a.id, { sala: sala.id, jugador: 0, token: tokens[0], rival: b.nombre });
    t.asientos.set(b.id, { sala: sala.id, jugador: 1, token: tokens[1], rival: a.nombre });
  }

  private alTerminarLlave(t: Torneo, l: Llave, s: Sala, a: string, b: string): void {
    if (!t.cuadro || l.ganador !== null) return;
    // Siempre hay ganador: en un torneo no hay empates (si no, pasa la mejor siembra).
    const ganador = s.ganador === 1 ? b : a;
    t.asientos.delete(a);
    t.asientos.delete(b);
    const sig = anotar(t.cuadro, l.ronda, l.pos, ganador);
    void this.seguir(
      this.datos
        .guardar({
          modo: t.modo,
          sala: `torneo-${t.id}`,
          a,
          b,
          ganador,
          motivo: s.repeticion().motivo,
          repeticion: s.repeticion(),
          clasificatoria: false,
        })
        .catch((e: unknown) => this.alertar(`guardar partida de torneo ${s.id}`, e)),
    );
    if (sig && sig.a !== null && sig.b !== null) this.abrirLlave(t, sig);
    if (campeon(t.cuadro) !== null) this.cerrar(t);
  }

  private cerrar(t: Torneo): void {
    t.fase = "terminado";
    t.terminado = this.reloj.ahora();
    const c = t.cuadro!;
    void this.seguir(
      this.datos
        .cerrarTorneo({
          id: t.id,
          modo: t.modo,
          formato: t.formato,
          jugadores: [...t.inscritos.keys()],
          cuadro: c,
          campeon: campeon(c),
          subcampeon: subcampeon(c),
          empezado: t.empezado,
        })
        .catch((e: unknown) => this.alertar(`cerrar torneo ${t.id}`, e)),
    );
  }
}
