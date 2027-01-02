import type { TableSpec } from "@tacazo/core";
import { Application, Container, Graphics, Sprite, Texture, type FederatedPointerEvent } from "pixi.js";
import { msg } from "./i18n/index.js";
import { aspectoEquipado, type Aspecto, type Equipado } from "./cosmeticos.js";
import { BOLAS_POOL, COLORES, FUENTES } from "./marca.js";
import type { Guia } from "./guia.js";
import {
  LUZ,
  texturaBola,
  texturaDiamante,
  texturaMarco,
  texturaPano,
  texturaSombra,
  texturaTaco,
  texturaTronera,
  tono,
} from "./texturas.js";

/** Grosor de la banda de madera alrededor del paño, en metros. */
const MARCO = 0.11;

export interface PuntoMesa {
  readonly x: number;
  readonly y: number;
}

/** Cómo se pintan las bolas de cada juego. */
export type EstiloBolas = "pool" | "carambola" | "snooker";

export interface OpcionesMesa {
  readonly estilo: EstiloBolas;
  /** La D del snooker: zona donde se deja la blanca. */
  readonly d?: { readonly centro: PuntoMesa; readonly radio: number };
}

/** Lado máximo, en px, de las texturas grandes (paño y marco). */
const MAX_TEXTURA = 2560;

/** Colores del snooker de la amarilla (16) a la negra (21). */
const COLORES_SNOOKER = ["#e9c21a", "#1d8a4e", "#7a4a26", "#1f4fbf", "#e98aa8", "#111111"] as const;

/** Cómo se ve una bola: color, si es rayada y si lleva número. La usan la vista 2D y la 3D. */
export function aspectoBola(
  id: number,
  estilo: EstiloBolas,
): { color: string; raya: boolean; numero: boolean } {
  if (id === 0) return { color: COLORES.marfil, raya: false, numero: false };
  if (estilo === "carambola") return { color: id === 1 ? "#f2c40f" : "#c8231d", raya: false, numero: false };
  if (estilo === "snooker")
    return { color: id <= 15 ? "#b3201b" : COLORES_SNOOKER[id - 16]!, raya: false, numero: false };
  const raya = id > 8;
  return { color: BOLAS_POOL[(raya ? id - 9 : id - 1) % 8]!, raya, numero: true };
}

/**
 * Dibuja la mesa con PixiJS. Trabaja en metros (origen abajo a la izquierda,
 * y hacia arriba) y convierte a píxeles. En pantallas verticales gira la mesa
 * para que la cabecera quede abajo.
 */
export class VistaMesa {
  readonly app = new Application();
  private readonly marco = new Container();
  private readonly raiz = new Container();
  private readonly capaBolas = new Container();
  private readonly guia = new Graphics();
  private readonly taco = new Container();
  private readonly spriteTaco = new Sprite();
  private readonly sombraTaco = new Sprite();
  private readonly capaSombras = new Container();
  private readonly sombras = new Map<number, Sprite>();
  private readonly marcas = new Graphics();
  private readonly particulas = new Graphics();
  private readonly bolas = new Map<number, Container>();
  private polvo: { x: number; y: number; vx: number; vy: number; vida: number }[] = [];
  /** Píxeles por metro. */
  private k = 400;
  /** Texturas hechas con código, por ranura; se rehacen solo si cambia su clave. */
  private readonly texturas = new Map<string, { clave: string; t: Texture }>();
  private fuentesListas = false;

  private opciones: OpcionesMesa = { estilo: "pool" };
  private aspecto: Aspecto = aspectoEquipado({});

  constructor(private mesa: TableSpec) {}

  /** Cambia de mesa (otro modo de juego) y la vuelve a dibujar. */
  cambiarMesa(mesa: TableSpec, opciones: OpcionesMesa): void {
    if (mesa === this.mesa && opciones.estilo === this.opciones.estilo) return;
    this.mesa = mesa;
    this.opciones = opciones;
    this.ajustar();
  }

  /** Paño, taco y marco que el jugador tiene equipados. */
  vestir(e: Equipado): void {
    this.aspecto = aspectoEquipado(e);
    if (this.app.renderer) this.ajustar();
  }

  get colorPano(): string {
    return this.aspecto.pano;
  }

  get estilo(): EstiloBolas {
    return this.opciones.estilo;
  }

  get tabla(): TableSpec {
    return this.mesa;
  }

  async iniciar(contenedor: HTMLElement): Promise<void> {
    await this.app.init({
      resizeTo: contenedor,
      antialias: true,
      background: COLORES.noche,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    this.app.canvas.setAttribute("aria-label", msg().html.mesa);
    this.app.canvas.dataset.tAria = "html.mesa";
    contenedor.appendChild(this.app.canvas);
    this.app.stage.addChild(this.marco);
    this.marco.addChild(this.raiz);
    this.app.stage.eventMode = "static";
    this.app.stage.hitArea = this.app.screen;
    this.ajustar();
    // Pixi solo se redimensiona con la ventana; si cambia el contenedor (por
    // ejemplo, aparece un aviso arriba) hay que pedírselo.
    new ResizeObserver(() => {
      this.app.resize();
      this.ajustar();
    }).observe(contenedor);
    this.app.ticker.add((t) => this.animarPolvo(t.deltaMS / 1000));
    this.taco.addChild(this.sombraTaco, this.spriteTaco);
    this.taco.visible = false;
    // Los números de las bolas usan la fuente de la marca: al cargar, se repintan.
    void document.fonts?.ready.then(() => {
      this.fuentesListas = true;
      this.ajustar();
    });
  }

  /** Escala y gira la mesa para que quepa en la pantalla. */
  private ajustar(): void {
    const { width: sw, height: sh } = this.app.screen;
    if (sw === 0 || sh === 0) return;
    const vertical = sh > sw * 1.15;
    const anchoM = this.mesa.width + 2 * MARCO;
    const altoM = this.mesa.height + 2 * MARCO;
    const [w, h] = vertical ? [altoM, anchoM] : [anchoM, altoM];
    this.k = Math.min((sw - 8) / w, (sh - 8) / h);
    this.marco.position.set(sw / 2, sh / 2);
    this.marco.rotation = vertical ? -Math.PI / 2 : 0;
    this.raiz.pivot.set((this.mesa.width * this.k) / 2, (this.mesa.height * this.k) / 2);
    this.dibujarMesa();
  }

  private px(p: PuntoMesa): { x: number; y: number } {
    return { x: p.x * this.k, y: (this.mesa.height - p.y) * this.k };
  }

  /** Punto de la pantalla a metros de la mesa. */
  aMesa(e: FederatedPointerEvent): PuntoMesa {
    const local = this.raiz.toLocal(e.global);
    return { x: local.x / this.k, y: this.mesa.height - local.y / this.k };
  }

  /** Densidad de píxeles con la que se pintan las texturas. */
  private get densidad(): number {
    return this.app.renderer?.resolution ?? 1;
  }

  /** Textura de una ranura: la reusa si la clave no cambió y si no, la rehace. */
  private textura(ranura: string, clave: string, hacer: () => HTMLCanvasElement): Texture {
    const ya = this.texturas.get(ranura);
    if (ya?.clave === clave) return ya.t;
    ya?.t.destroy(true);
    const t = Texture.from(hacer());
    this.texturas.set(ranura, { clave, t });
    return t;
  }

  /** Sprite que ocupa w por h px de la mesa, aunque la textura tenga más densidad. */
  private sprite(t: Texture, x: number, y: number, w: number, h: number): Sprite {
    const s = new Sprite(t);
    s.position.set(x, y);
    s.width = w;
    s.height = h;
    return s;
  }

  private dibujarMesa(): void {
    this.raiz.removeChildren();
    const { width: W, height: H } = this.mesa;
    const k = this.k;
    const fondo = new Container();
    // Texturas grandes: a la densidad de la pantalla, sin pasar de MAX_TEXTURA.
    const anchoTotal = (W + 2 * MARCO) * k;
    const d = Math.min(this.densidad, MAX_TEXTURA / anchoTotal);
    const cm = (v: number) => Math.round(v * 1000);
    const { madera, filo } = this.aspecto.marco;
    const tMarco = this.textura("marco", `${madera}${filo}${cm(k * d)}`, () =>
      texturaMarco(
        madera,
        filo,
        anchoTotal * d,
        (H + 2 * MARCO) * k * d,
        (MARCO - 0.035) * k * d,
        0.05 * k * d,
      ),
    );
    fondo.addChild(this.sprite(tMarco, -MARCO * k, -MARCO * k, anchoTotal, (H + 2 * MARCO) * k));
    // Paño: cubre también la parte de arriba de las gomas.
    const pano = this.aspecto.pano;
    const tPano = this.textura("pano", `${pano}${cm(k * d)}`, () =>
      texturaPano(pano, (W + 0.07) * k * d, (H + 0.07) * k * d),
    );
    fondo.addChild(this.sprite(tPano, -0.035 * k, -0.035 * k, (W + 0.07) * k, (H + 0.07) * k));
    const lineas = new Graphics();
    // La parte de arriba de la goma queda un poco más oscura que la cama.
    lineas
      .rect(-0.035 * k, -0.035 * k, (W + 0.07) * k, (H + 0.07) * k)
      .rect(0, 0, W * k, H * k)
      .fill({ color: "#000000", alpha: 0.18 });
    // Diamantes de nácar en la banda.
    const lado = 0.022 * k;
    const tDiamante = this.textura("diamante", `${cm(lado * this.densidad)}`, () =>
      texturaDiamante(lado * this.densidad),
    );
    const diamante = (x: number, y: number) =>
      fondo.addChild(this.sprite(tDiamante, x - lado / 2, y - lado / 2, lado, lado));
    const diamantes: [number, number][] = [];
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      for (const y of [-MARCO / 2 - 0.01, H + MARCO / 2 + 0.01])
        diamantes.push([((W * i) / 8) * k, (H - y) * k]);
    }
    for (let i = 1; i < 4; i++)
      for (const x of [-MARCO / 2 - 0.01, W + MARCO / 2 + 0.01])
        diamantes.push([x * k, (H - (H * i) / 4) * k]);
    // Línea de cabecera (en snooker, con la D) y punto de pie.
    const cab = this.mesa.headStringX * k;
    lineas
      .moveTo(cab, 0)
      .lineTo(cab, H * k)
      .stroke({ width: 1, color: "#ffffff", alpha: 0.12 });
    const dd = this.opciones.d;
    if (dd) {
      const c = this.px(dd.centro);
      lineas
        .arc(c.x, c.y, dd.radio * k, Math.PI / 2, (3 * Math.PI) / 2)
        .stroke({ width: 1, color: "#ffffff", alpha: 0.18 });
    }
    const pie = this.px(this.mesa.footSpot);
    lineas.circle(pie.x, pie.y, 0.006 * k).fill({ color: "#ffffff", alpha: 0.25 });
    // Gomas: sombra hacia la cama, cuerpo del color del paño y brillo en la nariz.
    const goma = tono(pano, -0.3);
    const brillo = tono(pano, 0.28);
    for (const s of this.mesa.cushions) {
      const a = this.px(s.a);
      const b = this.px(s.b);
      lineas
        .moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: 0.02 * k, color: "#000000", alpha: 0.22, cap: "round" });
      lineas
        .moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: 0.012 * k, color: goma, cap: "round" });
      lineas
        .moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: Math.max(1, 0.0025 * k), color: brillo, alpha: 0.55, cap: "round" });
    }
    fondo.addChild(lineas);
    for (const [x, y] of diamantes) diamante(x, y);
    // Las troneras se dibujan algo más chicas que su zona de captura, que
    // está corrida hacia fuera de la esquina.
    for (const p of this.mesa.pockets) {
      const c = this.px(p.center);
      const r = p.radius * 0.85 * k;
      const t = this.textura(`tronera${cm(p.radius)}`, `${cm(r * this.densidad)}`, () =>
        texturaTronera(r * this.densidad),
      );
      const s = new Sprite(t);
      s.anchor.set(0.5);
      s.position.set(c.x, c.y);
      s.scale.set(1 / this.densidad);
      fondo.addChild(s);
    }
    this.raiz.addChild(
      fondo,
      this.marcas,
      this.guia,
      this.capaSombras,
      this.capaBolas,
      this.particulas,
      this.taco,
    );
    // Las bolas se vuelven a crear con el nuevo tamaño.
    for (const c of this.bolas.values()) c.destroy({ children: true });
    this.bolas.clear();
    for (const s of this.sombras.values()) s.destroy();
    this.sombras.clear();
    this.alAjustar?.();
  }

  /** Se llama cuando cambia el tamaño, para volver a dibujar bolas y guía. */
  alAjustar: (() => void) | null = null;

  private crearBola(id: number): Container {
    const R = this.mesa.ballRadius * this.k;
    const estilo = this.opciones.estilo;
    const d = this.densidad;
    const a = aspectoBola(id, estilo);
    const pano = this.aspecto.pano;
    const t = this.textura(
      `bola${id}`,
      `${estilo}${pano}${Math.round(R * d * 100)}${this.fuentesListas}`,
      () =>
        texturaBola(
          {
            color: a.color,
            raya: a.raya,
            numero: a.numero ? id : null,
            punto: id === 0 ? COLORES.tiza : undefined,
          },
          R * d,
          pano,
          FUENTES.numeros,
          COLORES.marfil,
        ),
    );
    const c = new Container();
    const s = new Sprite(t);
    s.anchor.set(0.5);
    s.scale.set(1 / d);
    c.addChild(s);
    this.capaBolas.addChild(c);
    this.bolas.set(id, c);
    const tS = this.textura("sombra", `${Math.round(R * d * 100)}`, () => texturaSombra(R * d));
    const sombra = new Sprite(tS);
    sombra.anchor.set(0.5);
    this.capaSombras.addChild(sombra);
    this.sombras.set(id, sombra);
    return c;
  }

  /** Coloca las bolas. Las que no están en la mesa se esconden. */
  ponerBolas(bolas: readonly { id: number; x: number; y: number; z?: number; onTable: boolean }[]): void {
    // Las bolas de otro modo de juego (que ya no existen) también se esconden.
    for (const [id, c] of this.bolas)
      if (!bolas.some((b) => b.id === id)) {
        c.visible = false;
        const s = this.sombras.get(id);
        if (s) s.visible = false;
      }
    const R = this.mesa.ballRadius * this.k;
    const { width: W, height: H } = this.mesa;
    const giro = -this.marco.rotation;
    // La luz de la pantalla viene de arriba a la izquierda: la sombra cae al revés.
    const lx = -LUZ.x * 0.35 * R;
    const ly = -LUZ.y * 0.35 * R;
    const sx = lx * Math.cos(giro) - ly * Math.sin(giro);
    const sy = lx * Math.sin(giro) + ly * Math.cos(giro);
    for (const b of bolas) {
      const c = this.bolas.get(b.id) ?? this.crearBola(b.id);
      c.visible = b.onTable;
      const p = this.px(b);
      c.position.set(p.x, p.y);
      // En el aire (salto) se ve más grande, como más cerca de la cámara.
      const alto = Math.min(0.6, (b.z ?? 0) / (4 * this.mesa.ballRadius));
      c.scale.set(1 + alto);
      // Las bolas no giran con la mesa: los números se leen siempre derechos.
      c.rotation = giro;
      // Sombra: se aleja de la lámpara (centro de la mesa) y se abre al saltar.
      const s = this.sombras.get(b.id)!;
      s.visible = b.onTable;
      const fx = ((b.x - W / 2) / W) * 0.5 * R;
      const fy = ((H / 2 - b.y) / H) * 0.5 * R;
      const lejos = 1 + alto * 3;
      s.position.set(p.x + (sx + fx) * lejos, p.y + (sy + fy) * lejos);
      s.scale.set((1 / this.densidad) * (1 + alto * 0.8));
      s.alpha = 1 - alto * 0.9;
    }
  }

  /** Línea de apuntado, bola fantasma y salidas. */
  dibujarGuia(blanca: PuntoMesa, g: Guia | null): void {
    this.guia.clear();
    if (!g) return;
    const k = this.k;
    const R = this.mesa.ballRadius * k;
    const a = this.px(blanca);
    const f = this.px(g.fantasma);
    this.guia.moveTo(a.x, a.y).lineTo(f.x, f.y).stroke({ width: 2, color: COLORES.marfil, alpha: 0.8 });
    this.guia.circle(f.x, f.y, R).stroke({ width: 2, color: COLORES.marfil, alpha: 0.8 });
    const largo = 0.25 * k;
    if (g.salidaBola) {
      const o = { x: f.x + g.salidaBola.x * 2 * R, y: f.y - g.salidaBola.y * 2 * R };
      this.guia
        .moveTo(o.x, o.y)
        .lineTo(o.x + g.salidaBola.x * largo, o.y - g.salidaBola.y * largo)
        .stroke({ width: 2, color: COLORES.tizaOscuro, alpha: 0.9 });
    }
    if (g.salidaBlanca) {
      this.guia
        .moveTo(f.x, f.y)
        .lineTo(f.x + g.salidaBlanca.x * largo * 0.6, f.y - g.salidaBlanca.y * largo * 0.6)
        .stroke({ width: 1.5, color: COLORES.marfil, alpha: 0.45 });
    }
  }

  /** El taco detrás de la blanca, más atrás cuanta más potencia. */
  dibujarTaco(blanca: PuntoMesa | null, angulo: number, potencia: number): void {
    this.taco.visible = !!blanca;
    if (!blanca) return;
    const k = this.k;
    const d = this.densidad;
    const largo = 1.3 * k;
    const grueso = 0.022 * k;
    const { fuste, mango } = this.aspecto.taco;
    const t = this.textura("taco", `${fuste}${mango}${Math.round(largo * d)}`, () =>
      texturaTaco(fuste, mango, COLORES.tiza, largo * d, grueso * d),
    );
    const p = this.px(blanca);
    const dx = Math.cos(angulo);
    const dy = -Math.sin(angulo);
    const sep = (this.mesa.ballRadius + 0.01 + potencia * 0.22) * k;
    const rot = Math.atan2(-dy, -dx);
    for (const s of [this.spriteTaco, this.sombraTaco]) {
      s.texture = t;
      s.anchor.set(0, 0.5);
      s.scale.set(1 / d);
      s.rotation = rot;
      s.position.set(p.x - dx * sep, p.y - dy * sep);
    }
    // La sombra del taco cae sobre el paño, corrida como la de las bolas.
    this.sombraTaco.tint = 0x000000;
    this.sombraTaco.alpha = 0.32;
    this.sombraTaco.position.x += 0.012 * k;
    this.sombraTaco.position.y += 0.016 * k;
  }

  /**
   * Marcas sobre la mesa: dónde se puede dejar la blanca, la tronera cantada
   * y las troneras que se pueden cantar.
   */
  dibujarMarcas(opc: {
    zonaCabecera?: boolean;
    blancaValida?: boolean | null;
    blanca?: PuntoMesa | null;
    troneras?: boolean;
    cantada?: number | null;
  }): void {
    const m = this.marcas;
    m.clear();
    const k = this.k;
    const { height: H, ballRadius: R } = this.mesa;
    const d = this.opciones.d;
    if (opc.zonaCabecera && d) {
      const c = this.px(d.centro);
      m.moveTo(c.x, c.y)
        .arc(c.x, c.y, d.radio * k, Math.PI / 2, (3 * Math.PI) / 2)
        .closePath()
        .fill({ color: "#ffffff", alpha: 0.08 });
    } else if (opc.zonaCabecera)
      m.rect(0, 0, this.mesa.headStringX * k, H * k).fill({ color: "#ffffff", alpha: 0.05 });
    if (opc.blanca && opc.blancaValida !== null && opc.blancaValida !== undefined) {
      const p = this.px(opc.blanca);
      m.circle(p.x, p.y, R * k * 1.45).stroke({
        width: 2,
        color: opc.blancaValida ? COLORES.tizaOscuro : "#e05252",
      });
    }
    if (opc.troneras || opc.cantada !== null) {
      this.mesa.pockets.forEach((p, i) => {
        const c = this.px(p.center);
        if (i === opc.cantada)
          m.circle(c.x, c.y, p.radius * k * 1.1).stroke({ width: 3, color: COLORES.latonOscuro });
        else if (opc.troneras)
          m.circle(c.x, c.y, p.radius * k * 1.1).stroke({
            width: 2,
            color: COLORES.latonOscuro,
            alpha: 0.45,
          });
      });
    }
  }

  /** Polvo de tiza al golpear. */
  polvoDeTiza(en: PuntoMesa, angulo: number): void {
    const p = this.px(en);
    for (let i = 0; i < 14; i++) {
      const a = -angulo + Math.PI + (Math.random() - 0.5) * 1.6;
      const v = 40 + Math.random() * 90;
      this.polvo.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vida: 0.35 + Math.random() * 0.2,
      });
    }
  }

  private animarPolvo(dt: number): void {
    this.particulas.clear();
    if (!this.polvo.length) return;
    this.polvo = this.polvo.filter((q) => (q.vida -= dt) > 0);
    for (const q of this.polvo) {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vx *= 0.9;
      q.vy *= 0.9;
      this.particulas
        .circle(q.x, q.y, 1.6)
        .fill({ color: COLORES.tizaOscuro, alpha: Math.min(1, q.vida * 3) });
    }
  }

  /** Índice de la tronera más cercana al punto, si está a menos de 12 cm. */
  troneraCerca(p: PuntoMesa): number | null {
    let mejor: number | null = null;
    let dist = 0.12 * 0.12;
    this.mesa.pockets.forEach((t, i) => {
      const d = (t.center.x - p.x) ** 2 + (t.center.y - p.y) ** 2;
      if (d < dist) {
        dist = d;
        mejor = i;
      }
    });
    return mejor;
  }
}
