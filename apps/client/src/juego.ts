import {
  MODOS,
  SNOOKER_BAULK,
  SNOOKER_D,
  ballsOnTable,
  botMove,
  createRng,
  createWorld,
  esModo,
  simulateShot,
  snooker,
  worldHash,
  type BallInit,
  type BotLevel,
  type EntradaRepeticion,
  type EstadoReglas,
  type Modo as ModoJuego,
  type ModoId,
  type Veredicto as VeredictoCompleto,
  type MensajeServidor,
  type Repeticion,
  type Rng,
  type Shot,
  type SimEvent,
  type Snapshot,
  type World,
} from "@tacazo/core";
import type { FederatedPointerEvent } from "pixi.js";
import { trazarGuia, type Guia } from "./guia.js";
import { BOLAS_POOL } from "./marca.js";
import { VistaMesa, type OpcionesMesa, type PuntoMesa } from "./mesa.js";
import {
  aceptarLegal,
  buscarRival,
  cobrarDiario,
  hayInvitado,
  invitado,
  invitadoGuardado,
  legalPendiente,
  monedas,
  sesionJuego,
  type Acepta,
  type Invitado,
} from "./cuenta.js";
import { prepararHistorial } from "./historial.js";
import { prepararTorneo } from "./torneo.js";
import { prepararSocial, repeticionCompartida, textoEvento } from "./social.js";
import { prepararChat, type Chat } from "./chat.js";
import type { Vista3D } from "./vista3d.js";
import { pedirAceptacion, prepararMisDatos } from "./legal.js";
import { Red, asientoGuardado, crearSala, unirseSala, urlServidor, type Asiento } from "./red.js";
import { Grabacion, eventosEnTiempo } from "./reproduccion.js";
import { Musica, volumenes } from "./musica.js";
import type { TacazoNativo } from "./nativo.js";
import { Sonido } from "./sonido.js";
import { Anuncios } from "./anuncios.js";
import { cobrarSinAnuncio, misDerechos, prepararTienda, tienda } from "./tienda.js";
import type { Equipado } from "./cosmeticos.js";
import {
  alCambiarIdioma,
  cambiarIdioma,
  delServidor,
  IDIOMAS,
  idioma,
  msg,
  numero,
  type Idioma,
} from "./i18n/index.js";

type TipoPartida = "bot" | "red" | "repeticion";

/** Puente con la app nativa (fase de apps): AdMob con verificación en el servidor. */
/**
 * apuntando: me toca. animando: se ve un tiro. rival: le toca al otro.
 * esperando: espero al servidor o a que llegue el amigo. fin: terminó.
 */
type Fase = "apuntando" | "animando" | "rival" | "esperando" | "fin";
type Jugador = 0 | 1;

/** Faltas en el idioma activo, separadas por comas. */
const faltas = (fs: readonly string[]): string =>
  fs.map((f) => (msg().faltas as Record<string, string>)[f] ?? f).join(", ");

/** Cómo se ve la mesa de cada modo. */
function opcionesMesa(id: ModoId, m: ModoJuego): OpcionesMesa {
  if (id === "snooker")
    return { estilo: "snooker", d: { centro: { x: SNOOKER_BAULK, y: m.mesa.height / 2 }, radio: SNOOKER_D } };
  if (id === "carambola" || id === "tresbandas") return { estilo: "carambola" };
  return { estilo: "pool" };
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function semilla(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]!;
}

function leerPreferencia(clave: string): string | null {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}

function guardarPreferencia(clave: string, valor: string): void {
  try {
    localStorage.setItem(clave, valor);
  } catch {
    // Sin almacenamiento, la preferencia dura solo esta visita.
  }
}

function leerNombre(): string {
  try {
    return localStorage.getItem("tacazo.nombre") ?? "";
  } catch {
    return "";
  }
}

function guardarNombre(n: string): void {
  try {
    localStorage.setItem("tacazo.nombre", n);
  } catch {
    // Sin almacenamiento: se pedirá otra vez.
  }
}

type Veredicto = Pick<VeredictoCompleto, "fouls" | "keepsTurn" | "respot">;

/** Partida de cualquier modo: contra el bot, contra un amigo por enlace o en repetición. */
export class Juego {
  private mundo!: World;
  private estado!: EstadoReglas;
  private rng!: Rng;
  private modo: TipoPartida = "bot";
  /** Modo de juego elegido en el selector (bola 8, snooker…). */
  private elegido: ModoId = "bola8";
  /** Modo de la partida en curso. */
  private juegoId: ModoId = "bola8";
  private faseActual: Fase = "apuntando";
  private anuncios: Anuncios | null = null;
  private readonly musica = new Musica(() => (this.sonido.activo ? this.sonido.audio : null));
  private misDatos: { actualizar(): void } | null = null;
  private historial: { actualizar(): void } | null = null;
  private torneo: { abrir(): Promise<void> } | null = null;
  private social: { actualizar(): void } | null = null;
  private chat: Chat | null = null;
  private vista3d: Vista3D | null = null;
  private quiere3d = false;
  /** La partida en red es de un torneo (cambia el texto de espera). */
  private enTorneo = false;
  /** Ya se revisó en esta visita que aceptó las versiones vigentes. */
  private legalAlDia = false;
  private yo: Jugador = 0;
  private nombres: [string, string] = [msg().comun.tu, msg().comun.bot];
  private conectados: [boolean, boolean] = [true, true];
  private angulo = 0;
  private potencia = 0;
  private efecto = { side: 0, top: 0 };
  private inclinacion = 0;
  private cantada: number | null = null;
  private moviendoBlanca = false;
  private grabacion: Grabacion | null = null;
  private eventos: { e: SimEvent; t: number }[] = [];
  private reloj = 0;
  private inicioAnimacion = 0;
  private pendiente: (() => void) | null = null;
  private nivel: BotLevel = "medio";
  private readonly reducirMovimiento = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Partida en red.
  private red: Red | null = null;
  private asiento: Asiento | null = null;
  private seq = 0;
  private turnoVence: number | null = null;
  private ultimoApuntado = 0;
  /** Mensajes que llegan mientras se anima un tiro; se aplican al terminar. */
  private cola: MensajeServidor[] = [];
  // Repetición local (contra el bot) o descargada del servidor.
  private inicio: BallInit[] = [];
  private entradas: EntradaRepeticion[] = [];
  private repeticion: {
    rep: Repeticion;
    i: number;
    reglas: EstadoReglas;
    huellasOk: boolean;
    /** Sala que se mira en vivo (con retraso), o null si es una repetición cerrada. */
    vivo: string | null;
    completa: boolean;
  } | null = null;

  constructor(
    private readonly vista: VistaMesa,
    private readonly sonido: Sonido,
  ) {}

  private get fase(): Fase {
    return this.faseActual;
  }

  /** Cambia la fase; la tarjeta de anuncio solo puede verse con la partida terminada. */
  private set fase(f: Fase) {
    this.faseActual = f;
    if (!this.cancelarBusqueda) {
      this.anuncios?.ponerEn(f === "fin" ? "menu" : "mesa");
      // Música solo en menús: al terminar la partida; en la mesa, silencio.
      if (f === "fin") this.musica.tocar("madrugada");
      else this.musica.parar();
    }
  }

  iniciar(): void {
    this.anuncios = new Anuncios();
    this.historial = prepararHistorial();
    this.misDatos = prepararMisDatos(() => {
      this.legalAlDia = false;
      this.historial?.actualizar();
      this.social?.actualizar();
    });
    this.torneo = prepararTorneo({
      sesion: async () => {
        const yo = await this.jugadorListo(msg().html.torneoTitulo);
        return yo ? sesionJuego(yo) : null;
      },
      modo: () => this.elegido,
      salaActual: () => (this.modo === "red" ? (this.asiento?.sala ?? null) : null),
      conectar: (a, rival) => {
        asientoGuardado.guardar(a);
        history.replaceState(null, "", `${location.pathname}?sala=${encodeURIComponent(a.sala)}`);
        $("enlace").hidden = true;
        this.conectarA(a);
        this.enTorneo = true;
        this.aviso(msg().torneo.tuPartida(rival));
      },
      aviso: (t) => this.aviso(t),
    });
    prepararTienda({
      jugador: () => this.jugadorListo(msg().html.tiendaTitulo),
      vestir: (e) => this.vestir(e),
      cambio: () => this.historial?.actualizar(),
    });
    const guardado = invitadoGuardado();
    if (guardado)
      void tienda(guardado)
        .then((t) => this.vestir(t.equipado))
        .catch(() => undefined);
    this.social = prepararSocial({
      jugador: () => this.jugadorListo(msg().social.titulo),
      modo: () => this.elegido,
      mirar: (sala) => void this.mirarSala(sala),
    });
    this.chat = prepararChat({
      enviar: (m) => this.red?.enviar(m),
      nombre: (j) => this.nombres[j],
      yo: () => this.yo,
    });
    this.vista.alAjustar = () => this.redibujar();
    const stage = this.vista.app.stage;
    stage.on("pointerdown", (e) => this.alTocar(e));
    stage.on("pointermove", (e) => this.alMover(e));
    stage.on("pointerup", () => (this.moviendoBlanca = false));
    stage.on("pointerupoutside", () => (this.moviendoBlanca = false));
    this.vista.app.ticker.add(() => {
      this.cuadro();
      this.relojTurno();
    });
    this.controles();
    const q = new URLSearchParams(location.search);
    const sala = q.get("sala");
    const mirar = q.get("mirar");
    const repeticion = q.get("repeticion");
    if (sala) void this.entrarASala(sala);
    else if (mirar) void this.mirarSala(mirar);
    else if (repeticion) void this.verCompartida(repeticion);
    else this.nuevaContraBot();
  }

  private get juego(): ModoJuego {
    return MODOS[this.juegoId];
  }

  /** Cambia el modo de la partida en curso: mesa, bolas y reglas. */
  private ponerModo(id: ModoId): void {
    this.juegoId = id;
    this.vista.cambiarMesa(this.juego.mesa, opcionesMesa(id, this.juego));
    this.vista3d?.cambiarMesa(this.juego.mesa, this.vista.estilo, this.vista.colorPano);
  }

  /** Carga la vista 3D la primera vez que se pide (three.js va en otro archivo). */
  private async preparar3d(): Promise<void> {
    if (this.quiere3d && !this.vista3d) {
      try {
        const { Vista3D } = await import("./vista3d.js");
        const v = new Vista3D($("mesa"));
        v.lienzo.setAttribute("aria-label", msg().html.mesa);
        v.alGirar = (d) => {
          if (!this.miTurno) return;
          this.angulo += d;
          this.enviarApuntado();
          this.redibujar();
        };
        v.cambiarMesa(this.juego.mesa, this.vista.estilo, this.vista.colorPano);
        this.vista3d = v;
      } catch {
        this.quiere3d = false;
        $("vista-3d").setAttribute("aria-pressed", "false");
        this.aviso(msg().juego.sin3d);
        return;
      }
    }
    this.redibujar();
  }

  /**
   * Muestra la vista 3D si se pidió. Para colocar la blanca o cantar tronera se
   * vuelve a la 2D, que es donde se toca la mesa.
   */
  private pintar3d(guia: Guia | null): void {
    const v = this.vista3d;
    if (!v) return;
    const tocarMesa =
      this.miTurno && (this.estado.ballInHand !== "no" || (this.hayQueCantar && this.cantada === null));
    v.visible = this.quiere3d && !tocarMesa;
    if (!v.visible) return;
    v.ponerBolas(this.mundo.balls);
    const c = this.blanca;
    const apuntando = (this.miTurno || this.fase === "rival") && c.onTable;
    v.apuntar(apuntando ? c : null, this.angulo, guia?.fantasma ?? null, this.potencia);
  }

  /** La bola con la que tira el jugador en turno (en carambola, cada uno la suya). */
  private get blanca() {
    const id = this.estado ? this.juego.bolaJugador(this.estado) : 0;
    return this.mundo.balls.find((b) => b.id === id)!;
  }

  private get hayQueCantar(): boolean {
    return this.juego.cantar(this.estado, ballsOnTable(this.mundo));
  }

  /** Bola a la que hay que cantar tronera: la 8, o la más baja en bola 10. */
  private get bolaCantada(): number {
    if (this.juegoId === "bola8") return 8;
    return this.juego.objetivos(this.estado, ballsOnTable(this.mundo))[0] ?? 10;
  }

  private get miTurno(): boolean {
    return (
      !!this.estado && this.fase === "apuntando" && this.estado.turn === this.yo && this.modo !== "repeticion"
    );
  }

  // ---------- Partidas ----------

  nuevaContraBot(): void {
    this.salirDeLaRed();
    this.modo = "bot";
    this.yo = 0;
    this.nombres = [msg().comun.tu, msg().comun.bot];
    this.conectados = [true, true];
    this.rng = createRng(semilla());
    this.ponerModo(this.elegido);
    this.inicio = this.juego.armar(this.rng);
    this.mundo = createWorld(this.juego.mesa, this.inicio);
    this.estado = this.juego.nuevo(0);
    this.entradas = [];
    this.fase = "apuntando";
    this.cantada = null;
    this.angulo = 0;
    this.turnoVence = null;
    this.mostrarRepeticion(false);
    this.aviso(this.textoSaque());
    this.redibujar();
  }

  private textoSaque(): string {
    const t = msg().juego;
    if (this.juegoId === "snooker") return t.saqueSnooker;
    if (this.juegoId === "carambola" || this.juegoId === "tresbandas") return t.saqueCarambola;
    return t.saque;
  }

  private salirDeLaRed(): void {
    this.chat?.mostrar(false);
    this.chat?.limpiar();
    this.red?.cerrar();
    this.red = null;
    this.asiento = null;
    this.cola = [];
    if (location.search) history.replaceState(null, "", location.pathname);
  }

  /** Crea una sala, muestra el enlace para el amigo y se conecta. */
  async jugarConAmigo(nombre: string): Promise<void> {
    try {
      const a = await crearSala(nombre, this.elegido);
      asientoGuardado.guardar(a);
      history.replaceState(null, "", `${location.pathname}?sala=${encodeURIComponent(a.sala)}`);
      this.conectarA(a);
      this.mostrarEnlace(a.sala);
    } catch (e) {
      this.aviso(e instanceof Error ? e.message : msg().juego.noCrear);
    }
  }

  private cancelarBusqueda: (() => void) | null = null;

  /** Entra a la cola clasificatoria y, al encontrar rival, se sienta en la sala. */
  async jugarClasificatoria(): Promise<void> {
    if (this.cancelarBusqueda) return;
    let nombre = msg().comun.invitado;
    let acepta: Acepta | null = null;
    if (!hayInvitado()) {
      const n = await this.pedirNombre(msg().cola.titulo);
      if (n === null) return;
      nombre = n;
      acepta = await pedirAceptacion();
      if (!acepta) return;
    }
    const panel = $("buscando");
    const texto = $("buscando-texto");
    const terminar = () => {
      this.cancelarBusqueda = null;
      panel.hidden = true;
      if (this.fase !== "fin") this.musica.parar();
      this.anuncios?.ponerEn(this.fase === "fin" ? "menu" : "mesa");
    };
    try {
      texto.textContent = msg().cola.preparando;
      panel.hidden = false;
      this.cancelarBusqueda = terminar;
      const yo = await invitado(nombre, acepta);
      panel.hidden = true;
      this.misDatos?.actualizar();
      this.historial?.actualizar();
      this.social?.actualizar();
      // Si cambió una versión de los textos legales, se pide aceptar otra vez.
      if (acepta) this.legalAlDia = true;
      if (!this.legalAlDia && (await legalPendiente(yo))) {
        const nueva = await pedirAceptacion(true);
        if (!nueva) return terminar();
        await aceptarLegal(yo, nueva);
      }
      this.legalAlDia = true;
      const sala = await this.elegirSala(yo);
      if (sala === null || !this.cancelarBusqueda) return terminar();
      texto.textContent = msg().cola.entrando;
      panel.hidden = false;
      // Mientras espera rival está en un menú: aquí sí puede ir la tarjeta y la música.
      this.anuncios?.ponerEn("menu");
      this.musica.tocar("neon");
      const token = await sesionJuego(yo);
      if (!this.cancelarBusqueda) return;
      const inicio = performance.now();
      this.cancelarBusqueda = (() => {
        const cancelar = buscarRival(
          token,
          sala,
          (e) => {
            if (e.estado === "buscando") {
              const s = Math.round((performance.now() - inicio) / 1000);
              texto.textContent = msg().cola.buscando(s);
              return;
            }
            terminar();
            const a = { sala: e.sala, jugador: e.jugador, token: e.token };
            asientoGuardado.guardar(a);
            history.replaceState(null, "", `${location.pathname}?sala=${encodeURIComponent(a.sala)}`);
            $("enlace").hidden = true;
            this.conectarA(a);
            this.aviso(msg().cola.encontrado(e.rival));
          },
          (motivo) => {
            terminar();
            this.aviso(motivo);
          },
          this.elegido,
        );
        return () => {
          cancelar();
          terminar();
        };
      })();
    } catch (e) {
      terminar();
      this.aviso(e instanceof Error ? e.message : msg().cola.noBuscar);
    }
  }

  /**
   * Se asegura de que haya jugador con sesión y con los textos legales
   * vigentes aceptados. Devuelve null si la persona canceló.
   */
  private async jugadorListo(titulo: string): Promise<Invitado | null> {
    let nombre = msg().comun.invitado;
    let acepta: Acepta | null = null;
    if (!hayInvitado()) {
      const n = await this.pedirNombre(titulo);
      if (n === null) return null;
      nombre = n;
      acepta = await pedirAceptacion();
      if (!acepta) return null;
    }
    try {
      const yo = await invitado(nombre, acepta);
      this.misDatos?.actualizar();
      this.historial?.actualizar();
      this.social?.actualizar();
      if (acepta) this.legalAlDia = true;
      if (!this.legalAlDia && (await legalPendiente(yo))) {
        const nueva = await pedirAceptacion(true);
        if (!nueva) return null;
        await aceptarLegal(yo, nueva);
      }
      this.legalAlDia = true;
      return yo;
    } catch (e) {
      this.aviso(e instanceof Error ? e.message : msg().cola.noBuscar);
      return null;
    }
  }

  private async entrarASala(sala: string): Promise<void> {
    const guardado = asientoGuardado.leer(sala);
    if (guardado) {
      this.conectarA(guardado);
      return;
    }
    const nombre = await this.pedirNombre(msg().juego.invitacion);
    if (nombre === null) {
      this.nuevaContraBot();
      return;
    }
    try {
      const a = await unirseSala(sala, nombre);
      asientoGuardado.guardar(a);
      this.conectarA(a);
    } catch (e) {
      this.nuevaContraBot();
      this.aviso(e instanceof Error ? e.message : msg().juego.noEntrar);
    }
  }

  private conectarA(a: Asiento): void {
    this.red?.cerrar();
    this.enTorneo = false;
    this.modo = "red";
    this.asiento = a;
    this.yo = a.jugador;
    this.seq = 0;
    this.fase = "esperando";
    this.mostrarRepeticion(false);
    this.aviso("Conectando…");
    this.red = new Red(
      a,
      (m) => this.alMensaje(m),
      (e, motivo) => {
        if (e === "caida") this.aviso(msg().juego.reconectando);
        if (e === "cerrada" && motivo) this.aviso(motivo);
      },
    );
    this.red.conectar();
  }

  private alMensaje(m: MensajeServidor): void {
    // El chat no espera a que termine la animación.
    if (m.t === "chat") {
      this.chat?.recibir(m);
      return;
    }
    if (this.fase === "animando" && m.t !== "apunta") {
      this.cola.push(m);
      return;
    }
    switch (m.t) {
      case "bienvenida":
        this.yo = m.jugador;
        this.cargar(m.estado);
        // Al volver a entrar, la secuencia sigue donde la dejó el servidor.
        this.seq = m.estado.secuencias[this.yo];
        break;
      case "estado":
        this.cargar(m.estado);
        break;
      case "apunta":
        if (this.fase === "rival") {
          this.angulo = m.angulo;
          this.redibujar(true);
        }
        break;
      case "resultado":
        this.verResultado(m);
        break;
      case "tiempo":
        this.cargar(m.estado);
        this.sonido.falta();
        this.aviso(
          `${msg().juego.seAcaboTiempo(m.jugador === this.yo ? null : this.nombres[m.jugador])} ${this.textoTurno()}`,
        );
        break;
      case "rechazo":
        if (this.fase === "esperando" && this.estado.turn === this.yo) {
          this.seq--;
          this.fase = "apuntando";
        }
        this.aviso(delServidor(m.motivo));
        this.redibujar();
        break;
      case "error":
        this.fase = "fin";
        this.aviso(delServidor(m.mensaje, m.codigo));
        if (m.codigo === "version") $("version").hidden = false;
        break;
    }
  }

  /** Toma el estado del servidor como verdad. */
  private cargar(e: Snapshot): void {
    if (e.modo !== this.juegoId) this.ponerModo(esModo(e.modo) ? e.modo : "bola8");
    this.mundo = createWorld(this.juego.mesa, e.bolas);
    for (const b of this.mundo.balls) b.onTable = e.bolas.find((x) => x.id === b.id)!.onTable;
    this.mundo.step = e.paso;
    this.estado = e.reglas;
    this.nombres = [
      e.jugadores[0]?.nombre || msg().comun.jugador(1),
      e.jugadores[1]?.nombre || msg().comun.esperando,
    ];
    if (this.modo === "red") this.chat?.mostrar(true);
    // Una silla vacía no cuenta como desconectada.
    const conectado = (j: Snapshot["jugadores"][number] | undefined) => !j?.nombre || j.conectado;
    this.conectados = [conectado(e.jugadores[0]), conectado(e.jugadores[1])];
    this.turnoVence = e.turnoRestante === null ? null : performance.now() + e.turnoRestante;
    if (e.fase === "esperando") {
      this.fase = "esperando";
      this.aviso(this.enTorneo ? msg().torneo.esperandoRival : msg().juego.esperandoAmigo);
    } else if (e.fase === "terminada") {
      this.fase = "fin";
      this.anunciarFin(e.reglas, null);
    } else {
      this.fase = e.reglas.turn === this.yo ? "apuntando" : "rival";
      if (this.estado.ballInHand !== "no" && this.fase === "apuntando") this.dejarBlanca();
      const caido = this.conectados[this.yo === 0 ? 1 : 0] ? "" : `${msg().juego.rivalCaido} `;
      this.aviso(caido + this.textoTurno());
      $("enlace").hidden = true;
    }
    this.redibujar();
  }

  private textoTurno(): string {
    if (this.estado.turn === this.yo) {
      const t = msg().juego;
      const partes = [
        this.estado.ballInHand !== "no" ? t.bolaEnMano : "",
        this.hayQueCantar ? (this.juegoId === "bola8" ? t.cantaOcho : t.cantaTronera(this.bolaCantada)) : "",
      ].filter(Boolean);
      return partes.length ? partes.join(" ") : t.tuTurno;
    }
    return msg().juego.turnoDe(this.nombres[this.estado.turn]);
  }

  // ---------- Entrada ----------

  private alTocar(e: FederatedPointerEvent): void {
    this.sonido.despertar();
    if (!this.miTurno) return;
    const p = this.vista.aMesa(e);
    const c = this.blanca;
    const R = this.juego.mesa.ballRadius;
    if (this.estado.ballInHand !== "no" && (p.x - c.x) ** 2 + (p.y - c.y) ** 2 < (R * 2.5) ** 2) {
      this.moviendoBlanca = true;
      return;
    }
    if (this.hayQueCantar) {
      const t = this.vista.troneraCerca(p);
      if (t !== null) {
        this.cantada = t;
        this.aviso(msg().juego.cantada);
        this.redibujar();
        return;
      }
    }
    this.apuntarA(p);
  }

  private alMover(e: FederatedPointerEvent): void {
    if (!this.miTurno) return;
    const p = this.vista.aMesa(e);
    if (this.moviendoBlanca) {
      if (this.juego.puedeDejar(this.mundo, this.estado, p.x, p.y))
        this.juego.dejar(this.mundo, this.estado, p.x, p.y);
      this.redibujar();
      return;
    }
    if (e.buttons > 0 || e.pointerType === "mouse") this.apuntarA(p);
  }

  private apuntarA(p: PuntoMesa): void {
    const c = this.blanca;
    if (Math.abs(p.x - c.x) + Math.abs(p.y - c.y) < 0.01) return;
    this.angulo = Math.atan2(p.y - c.y, p.x - c.x);
    this.enviarApuntado();
    this.redibujar();
  }

  private enviarApuntado(): void {
    if (this.modo !== "red") return;
    const ahora = performance.now();
    if (ahora - this.ultimoApuntado < 120) return;
    this.ultimoApuntado = ahora;
    this.red?.enviar({ t: "apuntar", angulo: this.angulo });
  }

  private controles(): void {
    const barra = $("potencia");
    const relleno = $("potencia-relleno");
    const leer = (e: PointerEvent) => {
      const r = barra.getBoundingClientRect();
      const vertical = r.height > r.width;
      const v = vertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      this.potencia = Math.max(0, Math.min(1, v));
      relleno.style.setProperty("--p", String(this.potencia));
      barra.setAttribute("aria-valuenow", String(Math.round(this.potencia * 100)));
      this.redibujar();
    };
    barra.addEventListener("pointerdown", (e) => {
      this.sonido.despertar();
      if (!this.miTurno) return;
      barra.setPointerCapture(e.pointerId);
      leer(e);
    });
    barra.addEventListener("pointermove", (e) => {
      if (barra.hasPointerCapture(e.pointerId)) leer(e);
    });
    barra.addEventListener("pointerup", (e) => {
      if (!barra.hasPointerCapture(e.pointerId)) return;
      barra.releasePointerCapture(e.pointerId);
      const p = this.potencia;
      this.potencia = 0;
      relleno.style.setProperty("--p", "0");
      if (p >= 0.03) this.tirar(p);
      else this.redibujar();
    });

    // Teclado: con la barra enfocada, mantener Espacio o Enter carga la fuerza y
    // soltar tira. Flechas arriba y abajo la ajustan sin tirar; Escape la anula.
    let cargando = 0;
    const ponerPotencia = (v: number) => {
      this.potencia = Math.max(0, Math.min(1, v));
      relleno.style.setProperty("--p", String(this.potencia));
      barra.setAttribute("aria-valuenow", String(Math.round(this.potencia * 100)));
      this.redibujar();
    };
    const parar = () => {
      clearInterval(cargando);
      cargando = 0;
    };
    barra.addEventListener("keydown", (e) => {
      if (!this.miTurno) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (e.repeat || cargando) return;
        this.sonido.despertar();
        ponerPotencia(0);
        // Llega al máximo en 1,5 s, sin importar cada cuánto corra el temporizador.
        const desde = performance.now();
        cargando = window.setInterval(() => ponerPotencia((performance.now() - desde) / 1500), 30);
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        ponerPotencia(this.potencia + (e.key === "ArrowUp" ? 0.05 : -0.05));
      } else if (e.key === "Escape") {
        parar();
        ponerPotencia(0);
      }
    });
    barra.addEventListener("keyup", (e) => {
      if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      const p = this.potencia;
      parar();
      ponerPotencia(0);
      if (p >= 0.03 && this.miTurno) this.tirar(p);
    });
    barra.addEventListener("blur", () => {
      parar();
      ponerPotencia(0);
    });

    const bola = $("efecto");
    const punto = $("efecto-punto");
    const ponerEfecto = (e: PointerEvent) => {
      const r = bola.getBoundingClientRect();
      let x = ((e.clientX - r.left) / r.width) * 2 - 1;
      let y = -(((e.clientY - r.top) / r.height) * 2 - 1);
      const l = Math.hypot(x, y);
      if (l > 0.95) {
        x = (x / l) * 0.95;
        y = (y / l) * 0.95;
      }
      this.efecto = { side: x, top: y };
      punto.style.left = `${50 + x * 50}%`;
      punto.style.top = `${50 - y * 50}%`;
    };
    bola.addEventListener("pointerdown", (e) => {
      bola.setPointerCapture(e.pointerId);
      ponerEfecto(e);
    });
    bola.addEventListener("pointermove", (e) => {
      if (bola.hasPointerCapture(e.pointerId)) ponerEfecto(e);
    });
    bola.addEventListener("dblclick", () => {
      this.efecto = { side: 0, top: 0 };
      punto.style.left = punto.style.top = "50%";
    });

    const inc = $<HTMLInputElement>("inclinacion");
    inc.addEventListener("input", () => (this.inclinacion = Number(inc.value)));

    const modoJuego = $<HTMLSelectElement>("modo-juego");
    const guardado = leerPreferencia("tacazo.modo");
    if (esModo(guardado)) this.elegido = guardado;
    modoJuego.value = this.elegido;
    modoJuego.addEventListener("change", () => {
      if (!esModo(modoJuego.value)) return;
      this.elegido = modoJuego.value;
      guardarPreferencia("tacazo.modo", this.elegido);
      // Contra el bot, cambiar de modo empieza otra partida; en red, vale para la siguiente.
      if (this.modo !== "red") this.nuevaContraBot();
    });

    const nivel = $<HTMLSelectElement>("nivel");
    nivel.addEventListener("change", () => (this.nivel = nivel.value as BotLevel));
    $("nueva").addEventListener("click", () => this.nuevaContraBot());
    $("amigo").addEventListener("click", () => {
      void this.pedirNombre(msg().html.conAmigo).then((n) => {
        if (n !== null) void this.jugarConAmigo(n);
      });
    });
    $("clasificatoria").addEventListener("click", () => void this.jugarClasificatoria());
    $("torneo").addEventListener("click", () => void this.torneo?.abrir());
    $("cancelar-busqueda").addEventListener("click", () => this.cancelarBusqueda?.());
    $("ver-repeticion").addEventListener("click", () => void this.verRepeticion());
    $("copiar-enlace").addEventListener("click", () => {
      const url = $<HTMLInputElement>("enlace-url").value;
      if (navigator.share)
        void navigator.share({ title: "Tacazo", text: msg().juego.compartirTexto, url }).catch(() => {});
      else void navigator.clipboard?.writeText(url).then(() => this.aviso(msg().juego.enlaceCopiado));
    });
    // Volúmenes separados de efectos y música, guardados en el navegador.
    const vol = volumenes.leer();
    this.sonido.volumen = vol.efectos;
    this.musica.volumen = vol.musica;
    const efectos = $<HTMLInputElement>("vol-efectos");
    const musica = $<HTMLInputElement>("vol-musica");
    efectos.value = String(Math.round(vol.efectos * 100));
    musica.value = String(Math.round(vol.musica * 100));
    const guardarVol = () => {
      this.sonido.volumen = Number(efectos.value) / 100;
      this.musica.volumen = Number(musica.value) / 100;
      if (this.musica.volumen === 0) this.musica.parar(0.3);
      volumenes.guardar({ efectos: this.sonido.volumen, musica: this.musica.volumen });
    };
    efectos.addEventListener("input", guardarVol);
    musica.addEventListener("input", guardarVol);
    // Probar la música al moverla, si estamos en un menú.
    musica.addEventListener("change", () => {
      this.sonido.despertar();
      if (this.fase === "fin") this.musica.tocar("madrugada");
    });

    const sonido = $<HTMLButtonElement>("sonido");
    sonido.addEventListener("click", () => {
      this.sonido.activo = !this.sonido.activo;
      if (!this.sonido.activo) this.musica.parar(0.3);
      sonido.setAttribute("aria-pressed", String(!this.sonido.activo));
      sonido.textContent = msg().comun.sonido(this.sonido.activo);
    });
    const pintarSonido = () => (sonido.textContent = msg().comun.sonido(this.sonido.activo));
    pintarSonido();
    alCambiarIdioma(() => {
      pintarSonido();
      this.redibujar();
    });

    // Idioma: selector nativo, se recuerda en el navegador.
    const selector = $<HTMLSelectElement>("idioma");
    selector.replaceChildren(
      ...IDIOMAS.map((i) => {
        const o = document.createElement("option");
        o.value = i.codigo;
        o.lang = i.codigo;
        o.textContent = `🌐 ${i.nombre}`;
        return o;
      }),
    );
    selector.value = idioma();
    selector.addEventListener("change", () => void cambiarIdioma(selector.value as Idioma));

    // Bolas con número en el marcador (ayuda a quien confunde colores).
    const boton3d = $<HTMLButtonElement>("vista-3d");
    const pintarBoton3d = () => boton3d.setAttribute("aria-pressed", String(this.quiere3d));
    boton3d.addEventListener("click", () => {
      this.quiere3d = !this.quiere3d;
      guardarPreferencia("tacazo.vista3d", this.quiere3d ? "1" : "0");
      pintarBoton3d();
      void this.preparar3d();
    });
    this.quiere3d = leerPreferencia("tacazo.vista3d") === "1";
    pintarBoton3d();
    if (this.quiere3d) void this.preparar3d();

    const daltonico = $<HTMLInputElement>("daltonico");
    daltonico.checked = leerPreferencia("tacazo.daltonico") === "1";
    document.body.classList.toggle("daltonico", daltonico.checked);
    daltonico.addEventListener("change", () => {
      document.body.classList.toggle("daltonico", daltonico.checked);
      guardarPreferencia("tacazo.daltonico", daltonico.checked ? "1" : "0");
    });

    window.addEventListener("keydown", (e) => {
      const etiqueta = (e.target as HTMLElement).tagName;
      if (!this.miTurno || etiqueta === "INPUT" || etiqueta === "SELECT") return;
      // Teclas 1 a 6: cantar tronera sin ratón.
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= this.juego.mesa.pockets.length) {
        if (!this.hayQueCantar) return;
        this.cantada = n - 1;
        this.aviso(msg().juego.cantada);
        this.redibujar();
        return;
      }
      const paso = e.shiftKey ? 0.001 : 0.01;
      if (e.key === "ArrowLeft") this.angulo += paso;
      else if (e.key === "ArrowRight") this.angulo -= paso;
      else return;
      e.preventDefault();
      this.enviarApuntado();
      this.redibujar();
    });
  }

  /** Pinta la mesa (2D y 3D) con los cosméticos equipados. */
  private vestir(e: Equipado): void {
    this.vista.vestir(e);
    this.vista3d?.cambiarMesa(this.juego.mesa, this.vista.estilo, this.vista.colorPano);
  }

  /** Muestra el saldo y las salas; devuelve la sala elegida o null. */
  private async elegirSala(yo: Invitado): Promise<string | null> {
    const m = await monedas(yo);
    const d = $<HTMLDialogElement>("dialogo-sala");
    void textoEvento().then((x) => ($("evento-texto").textContent = x));
    const fmt = numero;
    const t = msg().sala;
    const pintarSaldo = (s: number) => {
      const [antes, cifra, despues] = t.saldo(fmt(s));
      const fuerte = document.createElement("strong");
      fuerte.textContent = cifra;
      $("saldo-texto").replaceChildren(antes, fuerte, despues);
      for (const b of d.querySelectorAll<HTMLButtonElement>("button[data-entrada]"))
        b.disabled = s < Number(b.dataset.entrada);
    };
    $("salas").replaceChildren(
      ...m.salas.map((s) => {
        const b = document.createElement("button");
        b.value = s.id;
        b.dataset.entrada = String(s.entrada);
        b.className = "sala";
        const n = document.createElement("strong");
        n.textContent = t.nombres[s.id] ?? s.nombre;
        const precio = document.createElement("span");
        precio.textContent = t.precio(fmt(s.entrada), fmt(s.premio));
        b.append(n, precio);
        return b;
      }),
    );
    const diario = $<HTMLButtonElement>("diario");
    const horas = Math.ceil(m.diario.enMs / 3_600_000);
    diario.disabled = !m.diario.disponible;
    diario.textContent = m.diario.disponible ? t.cobrarDiario(fmt(m.diario.monto)) : t.diarioCobrado(horas);
    diario.onclick = () => {
      diario.disabled = true;
      void cobrarDiario(yo)
        .then((s) => {
          pintarSaldo(s);
          diario.textContent = t.premioCobrado;
        })
        .catch((e: unknown) => {
          diario.textContent = e instanceof Error ? e.message : t.noCobrar;
        });
    };
    const anuncio = $<HTMLButtonElement>("anuncio-premio");
    const nativo = (window as unknown as { TacazoNativo?: TacazoNativo }).TacazoNativo;
    // Con «Sin anuncios» comprado, el premio se cobra sin ver el anuncio (también en la web).
    const sinAnuncios =
      m.anuncio.disponible && (await misDerechos(yo).catch((): string[] => [])).includes("sin-anuncios");
    if (sinAnuncios) {
      anuncio.hidden = false;
      anuncio.disabled = false;
      anuncio.textContent = msg().tienda.sinAnuncio(fmt(m.anuncio.monto));
      anuncio.onclick = () => {
        anuncio.disabled = true;
        void cobrarSinAnuncio(yo)
          .then((r) => {
            pintarSaldo(r.saldo);
            anuncio.textContent = t.listo(fmt(r.monto));
          })
          .catch((e: unknown) => {
            anuncio.textContent = e instanceof Error ? e.message : t.noAnuncio;
          });
      };
    } else {
      // En la web no hay forma de que la red confirme el anuncio al servidor: solo en la app.
      anuncio.hidden = !nativo || !m.anuncio.disponible;
      anuncio.textContent = t.verAnuncio(fmt(m.anuncio.monto), m.anuncio.restantes);
      anuncio.onclick = () => {
        if (!nativo) return;
        anuncio.disabled = true;
        anuncio.textContent = t.cargandoAnuncio;
        void nativo
          .anuncioConPremio(yo.jugador)
          .then(async (visto) => {
            if (!visto) {
              anuncio.textContent = t.anuncioIncompleto;
              return;
            }
            // El premio llega cuando la red de anuncios avisa al servidor.
            anuncio.textContent = t.esperandoConfirmacion;
            for (let i = 0; i < 8; i++) {
              await new Promise((r) => setTimeout(r, 1000));
              const s = (await monedas(yo)).saldo;
              if (s > m.saldo) {
                pintarSaldo(s);
                anuncio.textContent = t.listo(fmt(s - m.saldo));
                return;
              }
            }
            anuncio.textContent = t.premioLlegara;
          })
          .catch(() => {
            anuncio.textContent = t.noAnuncio;
          });
      };
      anuncio.disabled = false;
    }
    pintarSaldo(m.saldo);
    d.returnValue = "";
    d.showModal();
    return new Promise((ok) => {
      d.addEventListener(
        "close",
        () => ok(m.salas.some((s) => s.id === d.returnValue) ? d.returnValue : null),
        { once: true },
      );
    });
  }

  private pedirNombre(titulo: string): Promise<string | null> {
    const d = $<HTMLDialogElement>("dialogo-nombre");
    const input = $<HTMLInputElement>("nombre");
    $("dialogo-titulo").textContent = titulo;
    input.value = leerNombre();
    d.showModal();
    return new Promise((ok) => {
      d.addEventListener(
        "close",
        () => {
          if (d.returnValue !== "ok") return ok(null);
          const n = input.value.trim().slice(0, 20) || msg().comun.invitado;
          guardarNombre(n);
          ok(n);
        },
        { once: true },
      );
    });
  }

  private mostrarEnlace(sala: string): void {
    const url = `${location.origin}${location.pathname}?sala=${encodeURIComponent(sala)}`;
    $<HTMLInputElement>("enlace-url").value = url;
    $("copiar-enlace").textContent = "share" in navigator ? msg().html.compartir : msg().html.copiarEnlace;
    $("enlace").hidden = false;
  }

  private mostrarRepeticion(v: boolean): void {
    $("ver-repeticion").hidden = !v;
  }

  // ---------- Tiros ----------

  private tirar(potencia: number): void {
    if (this.hayQueCantar && this.cantada === null) {
      const t = msg().juego;
      this.aviso(this.juegoId === "bola8" ? t.cantaOchoTocar : t.cantaTroneraTocar(this.bolaCantada));
      return;
    }
    const shot: Shot = {
      angle: this.angulo,
      power: Math.max(0.02, potencia),
      side: this.efecto.side,
      top: this.efecto.top,
      elevation: this.inclinacion,
    };
    const call = this.cantada === null ? {} : { pocket: this.cantada };
    if (this.modo === "red") {
      const c = this.blanca;
      this.seq++;
      this.fase = "esperando";
      this.red?.enviar({
        t: "tirar",
        seq: this.seq,
        tiro: shot,
        ...(this.cantada === null ? {} : { cantar: this.cantada }),
        ...(this.estado.ballInHand !== "no" ? { blanca: { x: c.x, y: c.y } } : {}),
      });
      this.redibujar();
      return;
    }
    this.tiroLocal(
      shot,
      call,
      this.estado.ballInHand !== "no" ? { x: this.blanca.x, y: this.blanca.y } : null,
    );
  }

  /** Tiro contra el bot: se simula y se juzga aquí mismo. */
  private tiroLocal(
    shot: Shot,
    call: { readonly pocket?: number },
    blanca: { x: number; y: number } | null,
  ): void {
    const jugador = this.estado.turn;
    const antes = ballsOnTable(this.mundo);
    const events = this.animar(shot, () => {
      const v = this.juego.juzgar(this.estado, antes, events, call.pocket ?? null);
      this.entradas.push({
        tipo: "tiro",
        jugador,
        seq: this.entradas.length + 1,
        tiro: shot,
        cantar: call.pocket ?? null,
        blanca,
        hash: worldHash(this.mundo),
      });
      for (const id of v.respot) this.juego.reponer(this.mundo, id);
      this.despues(v, v.state, jugador);
    });
  }

  /** Tiro que decidió el servidor: se anima igual y al final manda su estado. */
  private verResultado(m: Extract<MensajeServidor, { t: "resultado" }>): void {
    if (m.blanca) {
      const c = this.blanca;
      c.x = m.blanca.x;
      c.y = m.blanca.y;
      c.onTable = true;
    }
    this.animar(m.tiro, () => {
      if (worldHash(this.mundo) !== m.hash)
        console.warn("La simulación local no coincide con la del servidor");
      const quien = m.jugador;
      this.cargar(m.estado);
      this.mensajeVeredicto(m.veredicto, m.estado.reglas, quien);
      this.vaciarCola();
    });
  }

  /** Simula el tiro sobre el mundo actual, lo graba y lo reproduce. Devuelve los eventos. */
  private animar(shot: Shot, alTerminar: () => void): SimEvent[] {
    const primerPaso = this.mundo.step;
    const blanca = { x: this.blanca.x, y: this.blanca.y };
    const grab = new Grabacion(this.mundo);
    const res = simulateShot(this.mundo, shot, (w) => grab.grabar(w), this.juego.bolaJugador(this.estado));
    this.grabacion = grab;
    this.eventos = eventosEnTiempo(res.events, primerPaso - 1);
    this.reloj = 0;
    this.inicioAnimacion = performance.now();
    this.fase = "animando";
    this.sonido.taco(shot.power);
    if (!this.reducirMovimiento) this.vista.polvoDeTiza(blanca, shot.angle);
    this.vista.dibujarGuia(blanca, null);
    this.vista.dibujarTaco(null, 0, 0);
    this.vista.dibujarMarcas({});
    this.pendiente = alTerminar;
    return [...res.events];
  }

  private vaciarCola(): void {
    const cola = this.cola;
    this.cola = [];
    for (const m of cola) this.alMensaje(m);
  }

  private nombreDe(j: Jugador): string {
    return j === this.yo ? msg().comun.tu : this.nombres[j];
  }

  private mensajeVeredicto(v: Veredicto, nuevo: EstadoReglas, quien: Jugador): void {
    const t = msg().juego;
    const partes: string[] = [];
    if (v.fouls.length) {
      this.sonido.falta();
      partes.push(t.falta(faltas(v.fouls)));
    }
    if (this.juegoId === "bola8" && v.respot.includes(8)) partes.push(t.ochoAlPunto);
    else if (this.juegoId !== "snooker") for (const id of v.respot) partes.push(t.bolaAlPunto(id));
    if (nuevo.phase === "terminada") return;
    if (nuevo.turn === this.yo) this.sonido.turno();
    const turno = this.textoTurno();
    if (!partes.length && v.keepsTurn && quien === this.yo) partes.push(t.sigues);
    if (!(partes.includes(t.sigues) && turno === t.tuTurno)) partes.push(turno);
    this.aviso(partes.join(" "));
  }

  private despues(v: Veredicto, nuevo: EstadoReglas, quien: Jugador): void {
    this.estado = nuevo;
    this.cantada = null;
    if (nuevo.phase === "terminada") {
      this.fase = "fin";
      this.anunciarFin(nuevo, quien);
      this.redibujar();
      return;
    }
    if (nuevo.ballInHand !== "no") this.dejarBlanca();
    this.mensajeVeredicto(v, nuevo, quien);
    if (nuevo.turn === this.yo) this.fase = "apuntando";
    else {
      this.fase = "rival";
      setTimeout(() => this.turnoBot(), 900);
    }
    this.redibujar();
  }

  private anunciarFin(r: EstadoReglas, quien: Jugador | null): void {
    this.cantada = null;
    this.turnoVence = null;
    const gane = r.winner === this.yo;
    if (gane) this.sonido.victoria();
    else this.sonido.falta();
    const perdedor = r.winner === null ? null : r.winner === 0 ? 1 : 0;
    const t = msg().juego;
    const culpa =
      r.loss && perdedor !== null
        ? ` ${t.culpa(this.nombreDe(quien ?? perdedor), (msg().derrotas as Record<string, string>)[r.loss] ?? r.loss)}`
        : "";
    const quienGana = gane ? t.ganaste : t.gano(r.winner === null ? null : this.nombres[r.winner]);
    this.aviso(`${quienGana}${culpa}`);
    this.mostrarRepeticion(true);
  }

  /** Si la blanca cayó o quedó donde no vale, la deja en un sitio válido para que se pueda mover. */
  private dejarBlanca(): void {
    const c = this.blanca;
    const j = this.juego;
    if (c.onTable && j.puedeDejar(this.mundo, this.estado, c.x, c.y)) return;
    const { headStringX, height, width } = j.mesa;
    const hand = this.estado.ballInHand;
    for (let i = 0; i < 400; i++) {
      const x =
        hand === "cabecera" ? headStringX * (0.5 + 0.45 * Math.sin(i)) : width * ((i % 20) / 20 + 0.02);
      const y = height * (0.5 + 0.4 * Math.cos(i * 1.7));
      if (j.puedeDejar(this.mundo, this.estado, x, y)) {
        j.dejar(this.mundo, this.estado, x, y);
        return;
      }
    }
  }

  private turnoBot(): void {
    if (this.fase !== "rival" || this.modo !== "bot") return;
    const m = botMove(this.mundo, this.estado, this.nivel, this.rng, this.juego);
    if (m.place) this.juego.dejar(this.mundo, this.estado, m.place.x, m.place.y);
    this.angulo = m.shot.angle;
    this.cantada = m.call.pocket ?? null;
    this.redibujar(true);
    setTimeout(() => this.tiroLocal(m.shot, m.call, m.place ?? null), 700);
  }

  // ---------- Repetición ----------

  private async verRepeticion(): Promise<void> {
    let rep: Repeticion;
    if (this.modo === "red" && this.asiento) {
      try {
        const r = await fetch(`${urlServidor()}/salas/${encodeURIComponent(this.asiento.sala)}/repeticion`);
        if (!r.ok) throw new Error();
        rep = (await r.json()) as Repeticion;
      } catch {
        this.aviso(msg().repeticion.noDescargar);
        return;
      }
    } else if (this.repeticion) rep = this.repeticion.rep;
    else {
      rep = {
        formato: 1,
        motor: 0,
        modo: this.juegoId,
        sala: "local",
        mesa: this.juego.mesa.id,
        semilla: 0,
        inicio: this.inicio,
        jugadores: [...this.nombres],
        entradas: this.entradas,
        ganador: this.estado.winner,
        motivo: this.estado.loss,
      };
    }
    this.reproducir(rep, null);
  }

  /**
   * Reproduce una repetición. Con `vivo` (id de sala) es una partida en juego
   * que se mira con retraso: cuando se acaban las entradas, pide más.
   */
  reproducir(rep: Repeticion, vivo: string | null, consulta?: string): void {
    this.salirDeLaRed();
    if (consulta) history.replaceState(null, "", `${location.pathname}?${consulta}`);
    this.modo = "repeticion";
    this.yo = 0;
    this.nombres = [rep.jugadores[0] || msg().comun.jugador(1), rep.jugadores[1] || msg().comun.jugador(2)];
    this.ponerModo(rep.modo ?? "bola8");
    this.mundo = createWorld(this.juego.mesa, rep.inicio);
    this.estado = this.juego.nuevo(0);
    this.repeticion = { rep, i: 0, reglas: this.estado, huellasOk: true, vivo, completa: !vivo };
    this.turnoVence = null;
    this.mostrarRepeticion(false);
    this.aviso(vivo ? msg().social.mirando(this.nombres[0], this.nombres[1]) : msg().repeticion.titulo);
    this.redibujar();
    setTimeout(() => this.siguienteDeRepeticion(), 800);
  }

  /** Pide al servidor las entradas nuevas de la partida que se mira en vivo. */
  private async pedirMas(): Promise<void> {
    const r = this.repeticion;
    if (!r?.vivo || this.modo !== "repeticion") return;
    try {
      const res = await fetch(`${urlServidor()}/salas/${encodeURIComponent(r.vivo)}/espectador`);
      if (res.status === 404) r.completa = true;
      else if (res.ok) {
        const nueva = (await res.json()) as Repeticion & { completa: boolean };
        if (nueva.entradas.length > r.rep.entradas.length) r.rep = nueva;
        r.completa = nueva.completa;
        if (nueva.completa) r.rep = nueva;
      }
    } catch {
      // Sin conexión: se vuelve a intentar.
    }
    if (this.repeticion !== r) return;
    if (r.i < r.rep.entradas.length || r.completa) this.siguienteDeRepeticion();
    else setTimeout(() => void this.pedirMas(), 4000);
  }

  /** Mira una partida en juego con retraso (enlace `?mirar=`). */
  async mirarSala(sala: string): Promise<void> {
    try {
      const r = await fetch(`${urlServidor()}/salas/${encodeURIComponent(sala)}/espectador`);
      if (!r.ok) throw new Error();
      const rep = (await r.json()) as Repeticion & { completa: boolean };
      this.reproducir(rep, rep.completa ? null : sala, `mirar=${encodeURIComponent(sala)}`);
    } catch {
      this.nuevaContraBot();
      this.aviso(msg().social.noMirar);
    }
  }

  /** Abre una repetición compartida (enlace `?repeticion=`). */
  async verCompartida(id: string): Promise<void> {
    try {
      const { repeticion } = await repeticionCompartida(id);
      this.reproducir(repeticion, null, `repeticion=${encodeURIComponent(id)}`);
    } catch (e) {
      this.nuevaContraBot();
      this.aviso(e instanceof Error ? e.message : msg().repeticion.noDescargar);
    }
  }

  private siguienteDeRepeticion(): void {
    const r = this.repeticion;
    if (!r || this.modo !== "repeticion") return;
    const e = r.rep.entradas[r.i++];
    if (!e && !r.completa) {
      r.i--;
      this.fase = "rival";
      this.aviso(msg().social.esperandoTiro);
      void this.pedirMas();
      return;
    }
    if (!e) {
      this.fase = "fin";
      this.aviso(`${msg().repeticion.fin}${r.huellasOk ? ` ${msg().repeticion.huellas}` : ""}`);
      this.mostrarRepeticion(true);
      this.redibujar();
      return;
    }
    if (e.tipo !== "tiro") {
      this.estado =
        e.tipo === "tiempo"
          ? this.juego.tiempo(this.estado, ballsOnTable(this.mundo))
          : this.juego.abandono(this.estado, e.jugador);
      const nombre = this.nombres[e.jugador];
      this.aviso(e.tipo === "tiempo" ? msg().repeticion.tiempo(nombre) : msg().repeticion.abandono(nombre));
      this.redibujar();
      setTimeout(() => this.siguienteDeRepeticion(), 1200);
      return;
    }
    if (e.blanca) this.juego.dejar(this.mundo, this.estado, e.blanca.x, e.blanca.y);
    this.angulo = e.tiro.angle;
    this.fase = "rival";
    this.redibujar(true);
    setTimeout(() => {
      const antes = ballsOnTable(this.mundo);
      const events = this.animar(e.tiro, () => {
        if (worldHash(this.mundo) !== e.hash) r.huellasOk = false;
        const v = this.juego.juzgar(this.estado, antes, events, e.cantar);
        for (const id of v.respot) this.juego.reponer(this.mundo, id);
        this.estado = v.state;
        this.fase = "rival";
        this.aviso(msg().repeticion.tiro(this.nombres[e.jugador], v.fouls.length ? faltas(v.fouls) : null));
        this.redibujar();
        setTimeout(() => this.siguienteDeRepeticion(), 700);
      });
    }, 600);
  }

  // ---------- Dibujo ----------

  /** Avanza la animación según el reloj real, aunque el navegador dibuje pocos cuadros. */
  private cuadro(): void {
    if (this.fase !== "animando" || !this.grabacion) return;
    const antes = this.reloj;
    this.reloj = (performance.now() - this.inicioAnimacion) / 1000;
    for (const { e, t } of this.eventos) {
      if (t <= antes || t > this.reloj) continue;
      if (e.kind === "ball") this.sonido.choque(e.speed);
      else if (e.kind === "cushion") this.sonido.banda(e.speed);
      else this.sonido.tronera();
    }
    const cuadro = this.grabacion.en(this.reloj);
    this.vista.ponerBolas(cuadro);
    if (this.vista3d?.visible) this.vista3d.ponerBolas(cuadro);
    if (this.reloj >= this.grabacion.duracion) {
      this.grabacion = null;
      const fin = this.pendiente;
      this.pendiente = null;
      fin?.();
    }
  }

  private relojTurno(): void {
    const el = $("reloj");
    if (this.turnoVence === null || this.modo !== "red" || this.fase === "fin") {
      el.hidden = true;
      return;
    }
    const s = Math.max(0, Math.ceil((this.turnoVence - performance.now()) / 1000));
    el.hidden = false;
    el.textContent = `${s} s`;
    el.classList.toggle("poco", s <= 10);
  }

  private redibujar(verRival = false): void {
    if (!this.mundo) return;
    if (this.fase === "animando" && this.grabacion) return;
    this.vista.ponerBolas(this.mundo.balls);
    const c = this.blanca;
    const apuntando = this.miTurno || verRival;
    const visibles = this.mundo.balls.filter((b) => b.onTable && b.id !== c.id);
    const guia = apuntando && c.onTable ? trazarGuia(this.juego.mesa, c, this.angulo, visibles) : null;
    this.vista.dibujarGuia(c, guia);
    this.pintar3d(guia);
    this.vista.dibujarTaco(apuntando && c.onTable ? c : null, this.angulo, this.potencia);
    const on = ballsOnTable(this.mundo);
    const mano = this.miTurno && this.estado.ballInHand !== "no";
    this.vista.dibujarMarcas({
      zonaCabecera: mano && this.estado.ballInHand === "cabecera",
      blanca: mano ? c : null,
      blancaValida: mano ? true : null,
      troneras: this.miTurno && this.hayQueCantar,
      cantada: this.cantada,
    });
    this.marcador(on);
  }

  private marcador(on: number[]): void {
    for (const p of [0, 1] as const) {
      const el = $(`j${p}`);
      el.classList.toggle("activo", this.estado.turn === p && this.fase !== "fin");
      el.classList.toggle("caido", !this.conectados[p]);
      $(`j${p}-nombre`).textContent =
        this.modo === "red" && p === this.yo ? msg().comun.tuMarca(this.nombres[p]) : this.nombres[p];
      const bolas = $(`j${p}-bolas`);
      bolas.replaceChildren();
      const t = msg().marcador;
      const grupo = $(`j${p}-grupo`);
      if (this.juegoId !== "bola8") {
        grupo.textContent = this.textoMarcador(p, on);
        continue;
      }
      const g = this.estado.groups?.[p] ?? null;
      const ids = g === null ? [] : g === "lisas" ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
      for (const id of ids) {
        const s = document.createElement("span");
        s.className = `ficha${id > 8 ? " raya" : ""}${on.includes(id) ? "" : " fuera"}`;
        s.style.setProperty("--c", BOLAS_POOL[(id > 8 ? id - 9 : id - 1) % 8]!);
        s.title = msg().comun.bola(id);
        s.textContent = String(id);
        bolas.appendChild(s);
      }
      grupo.textContent = g === null ? t.abierta : g === "lisas" ? t.lisas : t.rayadas;
    }
  }

  /** Texto del marcador en los modos sin grupos: puntos, entradas o bola a tocar. */
  private textoMarcador(p: Jugador, on: readonly number[]): string {
    const t = msg().marcador;
    const s = this.estado;
    const turno = s.turn === p && s.phase !== "terminada";
    if (this.juegoId === "carambola" || this.juegoId === "tresbandas") {
      const base = t.puntos(s.puntos?.[p] ?? 0, s.entradas?.[p] ?? 0);
      return turno && (s.serie ?? 0) > 1 ? `${base} · ${t.serie(s.serie ?? 0)}` : base;
    }
    if (this.juegoId === "snooker") {
      const base = t.pts(s.puntos?.[p] ?? 0);
      if (!turno) return base;
      const o = s.objetivo;
      const que =
        o === "roja"
          ? t.roja
          : o === "color"
            ? t.color
            : o === undefined
              ? ""
              : `${t.color} ${snooker.valor(o)}`;
      return que ? `${base} · ${que}` : base;
    }
    // Bola 9 y 10: a quien le toca, la bola más baja.
    const baja = this.juego.objetivos(s, on)[0];
    return turno && baja !== undefined ? t.toca(baja) : "";
  }

  private aviso(texto: string): void {
    $("aviso").textContent = texto;
  }
}
