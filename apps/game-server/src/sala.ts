import {
  ENGINE_VERSION,
  MODOS,
  ballsOnTable,
  createRng,
  createWorld,
  puedeTirarDesdeAhi,
  simulateShot,
  worldHash,
  type BallInit,
  limpiarChat,
  type EntradaRepeticion,
  type LineaChat,
  type EstadoReglas,
  type Modo,
  type ModoId,
  type MensajeCliente,
  type MensajeServidor,
  type Repeticion,
  type Snapshot,
  type World,
} from "@tacazo/core";
import { Cubeta } from "./limite.js";

/** Reloj inyectable: en producción es el real; en las pruebas, uno falso. */
export interface Reloj {
  ahora(): number;
  /** Programa `fn` dentro de `ms`; devuelve cómo cancelarlo. */
  programar(ms: number, fn: () => void): () => void;
}

export const relojReal: Reloj = {
  ahora: () => Date.now(),
  programar(ms, fn) {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
};

export interface Conexion {
  enviar(m: MensajeServidor): void;
  cerrar(codigo: number, motivo: string): void;
}

export const TURNO_MS = 30_000;
export const ESPERA_MS = 60_000;
/** Mensajes rechazados que se toleran antes de cerrar la conexión. */
export const MAX_RECHAZOS = 20;
/** Retraso de lo que ve un espectador, para que no sirva para soplarle a un jugador. */
export const RETRASO_ESPECTADOR_MS = 30_000;

type Jugador = 0 | 1;

interface Silla {
  readonly nombre: string;
  conexion: Conexion | null;
  /** Último número de secuencia aceptado. */
  seq: number;
  rechazos: number;
  readonly apuntar: Cubeta;
  /** Chat: una línea cada 2 s, con ráfagas de 3. */
  readonly charla: Cubeta;
  cancelarEspera: (() => void) | null;
}

/**
 * Sala de dos jugadores para cualquier modo. El servidor es la autoridad: recibe la
 * intención del tiro, lo simula con el mismo motor que el cliente, aplica las
 * reglas y manda el resultado con la huella del estado a los dos.
 */
export class Sala {
  private readonly mundo: World;
  private readonly juego: Modo;
  private reglas: EstadoReglas;
  private fase: Snapshot["fase"] = "esperando";
  private readonly sillas: [Silla | null, Silla | null] = [null, null];
  private readonly inicio: BallInit[];
  private readonly entradas: EntradaRepeticion[] = [];
  /** Cuándo pasó cada entrada (para el espectador con retraso). */
  private readonly momentos: number[] = [];
  private readonly chat: (LineaChat & { entrada: number })[] = [];
  private turnoVence: number | null = null;
  private cancelarTurno: (() => void) | null = null;
  readonly creada: number;
  terminadaEn: number | null = null;
  /** Se llama una vez cuando la partida termina (para guardar las clasificatorias). */
  alTerminar: ((s: Sala) => void) | null = null;

  constructor(
    readonly id: string,
    readonly semilla: number,
    private readonly reloj: Reloj = relojReal,
    readonly modo: ModoId = "bola8",
  ) {
    this.juego = MODOS[modo];
    this.reglas = this.juego.nuevo(0);
    this.inicio = this.juego.armar(createRng(semilla));
    this.mundo = createWorld(this.juego.mesa, this.inicio);
    this.creada = reloj.ahora();
  }

  get estadoFase(): Snapshot["fase"] {
    return this.fase;
  }

  /** Reserva una silla (al emitir el token). Devuelve false si ya está ocupada. */
  sentar(jugador: Jugador, nombre: string): boolean {
    if (this.sillas[jugador]) return false;
    this.sillas[jugador] = {
      nombre,
      conexion: null,
      seq: 0,
      rechazos: 0,
      apuntar: new Cubeta(10, 10, this.reloj.ahora()),
      charla: new Cubeta(0.5, 3, this.reloj.ahora()),
      cancelarEspera: null,
    };
    return true;
  }

  /**
   * Plazo para que lleguen los dos (torneos). Si vence con la sala esperando,
   * pierde por abandono quien no se conectó; si no llegó ninguno, el de la
   * silla 1 (la peor siembra).
   */
  plazoParaEmpezar(ms: number): void {
    this.reloj.programar(ms, () => {
      if (this.fase !== "esperando") return;
      const ausente: Jugador = this.sillas[1]?.conexion ? 0 : 1;
      this.fase = "jugando";
      this.abandono(ausente);
    });
  }

  libre(jugador: Jugador): boolean {
    return this.sillas[jugador] === null;
  }

  conectar(jugador: Jugador, c: Conexion): void {
    const s = this.sillas[jugador];
    if (!s) {
      c.cerrar(4004, "No tienes silla en esta sala");
      return;
    }
    if (s.conexion && s.conexion !== c) s.conexion.cerrar(4000, "Te conectaste desde otro lugar");
    s.conexion = c;
    s.cancelarEspera?.();
    s.cancelarEspera = null;
    c.enviar({ t: "bienvenida", jugador, estado: this.snapshot() });
    if (this.fase === "esperando" && this.sillas.every((x) => x?.conexion)) {
      this.fase = "jugando";
      this.iniciarTurno();
    }
    this.difundirEstado();
  }

  desconectar(jugador: Jugador, c: Conexion): void {
    const s = this.sillas[jugador];
    if (!s || s.conexion !== c) return;
    s.conexion = null;
    if (this.fase === "jugando") {
      s.cancelarEspera = this.reloj.programar(ESPERA_MS, () => this.abandono(jugador));
    }
    this.difundirEstado();
  }

  recibir(jugador: Jugador, m: MensajeCliente, c: Conexion): void {
    const s = this.sillas[jugador];
    if (!s || s.conexion !== c) return;
    if (m.t === "apuntar") {
      if (this.fase !== "jugando" || this.reglas.turn !== jugador) return;
      if (!s.apuntar.tomar(this.reloj.ahora())) return;
      this.otro(jugador)?.conexion?.enviar({ t: "apunta", angulo: m.angulo });
      return;
    }
    if (m.t === "tirar") {
      const motivo = this.tirar(jugador, s, m);
      if (motivo) this.rechazar(s, motivo);
      return;
    }
    if (m.t === "chat") {
      this.charlar(jugador, s, m);
      return;
    }
    this.rechazar(s, "Ya saludaste");
  }

  /** Máximo de líneas de chat que se guardan por partida. */
  static readonly MAX_LINEAS_CHAT = 200;

  /** Reenvía una línea de chat a los dos (el texto, ya limpio). Lo que sobra se ignora. */
  private charlar(jugador: Jugador, s: Silla, m: Extract<MensajeCliente, { t: "chat" }>): void {
    if (this.fase === "esperando") return;
    if (!s.charla.tomar(this.reloj.ahora())) return;
    if (this.chat.length >= Sala.MAX_LINEAS_CHAT) return;
    let linea: LineaChat;
    if ("frase" in m) linea = { jugador, frase: m.frase };
    else {
      const texto = limpiarChat(m.texto);
      if (!texto) return;
      linea = { jugador, texto };
    }
    this.chat.push({ ...linea, entrada: this.entradas.length });
    this.difundir({ t: "chat", ...linea });
  }

  private rechazar(s: Silla, motivo: string): void {
    s.rechazos++;
    s.conexion?.enviar({ t: "rechazo", motivo });
    if (s.rechazos > MAX_RECHAZOS) {
      s.conexion?.enviar({ t: "error", codigo: "abuso", mensaje: "Demasiados mensajes inválidos" });
      s.conexion?.cerrar(4008, "Demasiados mensajes inválidos");
    }
  }

  /** Aplica un tiro. Devuelve el motivo del rechazo o null si se aceptó. */
  private tirar(jugador: Jugador, s: Silla, m: Extract<MensajeCliente, { t: "tirar" }>): string | null {
    if (this.fase !== "jugando") return "La partida no está en juego";
    if (this.reglas.turn !== jugador) return "No es tu turno";
    if (m.seq !== s.seq + 1) return "Secuencia repetida o fuera de orden";
    const hand = this.reglas.ballInHand;
    const j = this.juego;
    if (m.blanca) {
      if (hand === "no") return "No tienes bola en mano";
      if (!j.puedeDejar(this.mundo, this.reglas, m.blanca.x, m.blanca.y))
        return "No se puede dejar la blanca ahí";
    } else if (!puedeTirarDesdeAhi(j, this.mundo, this.reglas)) {
      const cue = this.mundo.balls.find((b) => b.id === j.bolaJugador(this.reglas));
      return cue?.onTable ? "La blanca va detrás de la línea" : "Tienes que dejar la blanca en la mesa";
    }
    const on = ballsOnTable(this.mundo);
    if (j.cantar(this.reglas, on) && m.cantar === undefined) return "Canta la tronera";
    if (m.cantar !== undefined && m.cantar >= j.mesa.pockets.length) return "Esa tronera no existe";

    // Aceptado.
    s.seq = m.seq;
    if (m.blanca) j.dejar(this.mundo, this.reglas, m.blanca.x, m.blanca.y);
    const antes = ballsOnTable(this.mundo);
    const res = simulateShot(this.mundo, m.tiro, undefined, j.bolaJugador(this.reglas));
    const v = j.juzgar(this.reglas, antes, res.events, m.cantar ?? null);
    const hash = worldHash(this.mundo);
    for (const id of v.respot) j.reponer(this.mundo, id);
    this.reglas = v.state;
    this.anotar({
      tipo: "tiro",
      jugador,
      seq: m.seq,
      tiro: m.tiro,
      cantar: m.cantar ?? null,
      blanca: m.blanca ?? null,
      hash,
      ms: this.turnoVence === null ? 0 : Math.max(0, TURNO_MS - (this.turnoVence - this.reloj.ahora())),
    });
    if (v.state.phase === "terminada") this.terminar();
    else this.iniciarTurno();
    const resultado: MensajeServidor = {
      t: "resultado",
      jugador,
      seq: m.seq,
      tiro: m.tiro,
      cantar: m.cantar ?? null,
      blanca: m.blanca ?? null,
      veredicto: { fouls: v.fouls, keepsTurn: v.keepsTurn, respot: v.respot, pocketed: v.pocketed },
      hash,
      estado: this.snapshot(),
    };
    this.difundir(resultado);
    return null;
  }

  private anotar(e: EntradaRepeticion): void {
    this.entradas.push(e);
    this.momentos.push(this.reloj.ahora());
  }

  private iniciarTurno(): void {
    this.cancelarTurno?.();
    this.turnoVence = this.reloj.ahora() + TURNO_MS;
    this.cancelarTurno = this.reloj.programar(TURNO_MS, () => this.seAcaboElTiempo());
  }

  private seAcaboElTiempo(): void {
    if (this.fase !== "jugando") return;
    const jugador = this.reglas.turn;
    this.reglas = this.juego.tiempo(this.reglas, ballsOnTable(this.mundo));
    this.anotar({ tipo: "tiempo", jugador });
    if (this.reglas.phase === "terminada") {
      this.terminar();
      this.difundirEstado();
      return;
    }
    this.iniciarTurno();
    this.difundir({ t: "tiempo", jugador, estado: this.snapshot() });
  }

  private abandono(jugador: Jugador): void {
    if (this.fase !== "jugando") return;
    this.reglas = this.juego.abandono(this.reglas, jugador);
    this.anotar({ tipo: "abandono", jugador });
    this.terminar();
    this.difundirEstado();
  }

  private terminar(): void {
    if (this.fase === "terminada") return;
    this.fase = "terminada";
    this.terminadaEn = this.reloj.ahora();
    this.cancelarTurno?.();
    this.cancelarTurno = null;
    this.turnoVence = null;
    for (const s of this.sillas) {
      s?.cancelarEspera?.();
      if (s) s.cancelarEspera = null;
    }
    this.alTerminar?.(this);
  }

  /** Ganador (0 o 1) si la partida terminó con uno. */
  get ganador(): Jugador | null {
    return this.reglas.winner;
  }

  private otro(j: Jugador): Silla | null {
    return this.sillas[j === 0 ? 1 : 0];
  }

  private difundir(m: MensajeServidor): void {
    for (const s of this.sillas) s?.conexion?.enviar(m);
  }

  private difundirEstado(): void {
    this.difundir({ t: "estado", estado: this.snapshot() });
  }

  snapshot(): Snapshot {
    return {
      sala: this.id,
      modo: this.modo,
      fase: this.fase,
      reglas: this.reglas,
      bolas: this.mundo.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, onTable: b.onTable })),
      paso: this.mundo.step,
      jugadores: this.sillas.map((s) => ({ nombre: s?.nombre ?? "", conectado: !!s?.conexion })),
      secuencias: [this.sillas[0]?.seq ?? 0, this.sillas[1]?.seq ?? 0],
      turnoRestante: this.turnoVence === null ? null : Math.max(0, this.turnoVence - this.reloj.ahora()),
    };
  }

  /** Resumen público para la lista de partidas en vivo. */
  get resumen() {
    return {
      sala: this.id,
      modo: this.modo,
      jugadores: this.sillas.map((s) => s?.nombre ?? ""),
      tiros: this.entradas.length,
    };
  }

  /**
   * Lo que ve un espectador: la repetición hasta hace `retraso` ms. El ganador
   * solo aparece cuando ya se vio la última entrada.
   */
  espectador(retraso = RETRASO_ESPECTADOR_MS): Repeticion & { completa: boolean } {
    const limite = this.reloj.ahora() - retraso;
    let n = 0;
    while (n < this.momentos.length && this.momentos[n]! <= limite) n++;
    const completa = this.fase === "terminada" && n === this.entradas.length;
    const r = this.repeticion(false);
    return {
      ...r,
      entradas: this.entradas.slice(0, n),
      ganador: completa ? r.ganador : null,
      motivo: completa ? r.motivo : null,
      completa,
    };
  }

  /** La repetición. El chat solo va en la que se guarda (para moderación), no en la pública. */
  repeticion(conChat = true): Repeticion {
    return {
      formato: 1,
      motor: ENGINE_VERSION,
      modo: this.modo,
      sala: this.id,
      mesa: this.juego.mesa.id,
      semilla: this.semilla,
      inicio: this.inicio,
      jugadores: this.sillas.map((s) => s?.nombre ?? ""),
      entradas: [...this.entradas],
      ganador: this.reglas.winner,
      motivo: this.reglas.loss,
      ...(conChat && this.chat.length ? { chat: [...this.chat] } : {}),
    };
  }
}
