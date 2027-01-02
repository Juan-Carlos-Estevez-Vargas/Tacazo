/**
 * Vista 3D de la mesa con three.js. Dibuja el mismo mundo que la vista 2D (el
 * motor no cambia): las posiciones vienen de la física y aquí solo se pintan.
 * La cámara va detrás de la blanca mirando hacia donde se apunta. Se carga
 * aparte (import dinámico) para no pesar en quien no la usa.
 *
 * Ejes: x de la mesa → x de three; y de la mesa → −z de three; la altura es y.
 */
import * as THREE from "three";
import type { TableSpec } from "@tacazo/core";
import { COLORES } from "./marca.js";
import { aspectoBola, type EstiloBolas, type PuntoMesa } from "./mesa.js";
import { texturaMadera, texturaPano } from "./texturas.js";

/** Textura de lienzo lista para three.js. */
function deLienzo(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const MARCO = 0.11;
const ALTO_GOMA = 0.037;
const ALTO_MARCO = 0.05;

export interface BolaVista {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z?: number;
  readonly onTable: boolean;
}

/** Textura de una bola: color, franja blanca si es rayada y su número. */
function texturaBola(id: number, estilo: EstiloBolas): THREE.Texture | null {
  const a = aspectoBola(id, estilo);
  if (!a.numero && id !== 0) return null;
  const lienzo = document.createElement("canvas");
  lienzo.width = 256;
  lienzo.height = 128;
  const g = lienzo.getContext("2d");
  if (!g) return null;
  if (id === 0) {
    g.fillStyle = COLORES.marfil;
    g.fillRect(0, 0, 256, 128);
    // El punto de tiza del logo, a cada lado.
    g.fillStyle = COLORES.tiza;
    for (const cx of [64, 192]) {
      g.beginPath();
      g.arc(cx, 64, 9, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    g.fillStyle = a.raya ? COLORES.marfil : a.color;
    g.fillRect(0, 0, 256, 128);
    if (a.raya) {
      g.fillStyle = a.color;
      g.fillRect(0, 30, 256, 68);
    }
    for (const cx of [64, 192]) {
      g.fillStyle = COLORES.marfil;
      g.beginPath();
      g.arc(cx, 64, 22, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#111111";
      g.font = "bold 26px ui-monospace, monospace";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(id), cx, 65);
    }
  }
  const t = new THREE.CanvasTexture(lienzo);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Vista3D {
  private readonly render: THREE.WebGLRenderer;
  private readonly escena = new THREE.Scene();
  private readonly camara = new THREE.PerspectiveCamera(50, 1, 0.01, 20);
  private readonly mesaGrupo = new THREE.Group();
  private readonly bolas = new Map<number, THREE.Mesh>();
  private readonly guia: THREE.Line;
  private readonly taco: THREE.Mesh;
  private mesa: TableSpec | null = null;
  private estilo: EstiloBolas = "pool";
  private pano: string = COLORES.pano;
  private arrastre: { x: number; id: number } | null = null;
  private pendiente = 0;
  readonly lienzo: HTMLCanvasElement;
  /** Se llama al arrastrar de lado sobre la vista: cuánto girar el ángulo (radianes). */
  alGirar: ((d: number) => void) | null = null;

  constructor(private readonly contenedor: HTMLElement) {
    this.render = new THREE.WebGLRenderer({ antialias: true });
    this.render.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.render.setClearColor(COLORES.noche);
    this.lienzo = this.render.domElement;
    this.lienzo.className = "vista-3d";
    this.lienzo.setAttribute("role", "img");
    contenedor.appendChild(this.lienzo);

    this.escena.add(new THREE.HemisphereLight("#fff8e8", "#0b1512", 1.1));
    const foco = new THREE.DirectionalLight("#ffffff", 1.6);
    foco.position.set(1.2, 2.5, -0.6);
    this.escena.add(foco, this.mesaGrupo);

    this.guia = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: COLORES.marfil, transparent: true, opacity: 0.8 }),
    );
    this.taco = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0065, 0.014, 1.45, 16),
      new THREE.MeshStandardMaterial({ color: "#c9a26b", roughness: 0.6 }),
    );
    this.escena.add(this.guia, this.taco);

    this.lienzo.addEventListener("pointerdown", (e) => {
      this.arrastre = { x: e.clientX, id: e.pointerId };
      this.lienzo.setPointerCapture(e.pointerId);
    });
    this.lienzo.addEventListener("pointermove", (e) => {
      if (!this.arrastre || this.arrastre.id !== e.pointerId) return;
      const dx = e.clientX - this.arrastre.x;
      this.arrastre.x = e.clientX;
      // Arrastrar hacia la derecha gira el taco a la derecha; fino para apuntar.
      this.alGirar?.(-dx * 0.0025);
    });
    const soltar = () => (this.arrastre = null);
    this.lienzo.addEventListener("pointerup", soltar);
    this.lienzo.addEventListener("pointercancel", soltar);
    new ResizeObserver(() => this.ajustar()).observe(contenedor);
    this.ajustar();
  }

  set visible(v: boolean) {
    this.lienzo.hidden = !v;
    // three.js le pone display: block en línea, que le gana a [hidden].
    this.lienzo.style.display = v ? "block" : "none";
    if (v) this.ajustar();
  }

  get visible(): boolean {
    return !this.lienzo.hidden;
  }

  private ajustar(): void {
    const { clientWidth: w, clientHeight: h } = this.contenedor;
    if (!w || !h) return;
    this.render.setSize(w, h, false);
    this.camara.aspect = w / h;
    this.camara.updateProjectionMatrix();
    this.pintar();
  }

  /** Arma la mesa: paño, gomas, marco y troneras. */
  cambiarMesa(mesa: TableSpec, estilo: EstiloBolas, colorPano: string = COLORES.pano): void {
    if (mesa === this.mesa && estilo === this.estilo && colorPano === this.pano) return;
    this.pano = colorPano;
    this.mesa = mesa;
    this.estilo = estilo;
    for (const b of this.bolas.values()) {
      b.geometry.dispose();
      const m = b.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
      this.escena.remove(b);
    }
    this.bolas.clear();
    this.mesaGrupo.clear();
    const { width: W, height: H } = mesa;
    const pano = new THREE.Mesh(
      new THREE.BoxGeometry(W + 0.06, 0.02, H + 0.06),
      // El paño con su fibra; la luz la pone la escena, no la textura.
      new THREE.MeshStandardMaterial({
        map: deLienzo(texturaPano(this.pano, 1024, Math.round((1024 * H) / W), 7)),
        roughness: 0.95,
      }),
    );
    pano.position.set(W / 2, -0.01, -H / 2);
    this.mesaGrupo.add(pano);
    const madera = new THREE.MeshStandardMaterial({
      map: deLienzo(texturaMadera("#2a1a10", 1024, 64)),
      roughness: 0.45,
    });
    const latón = new THREE.MeshStandardMaterial({ color: COLORES.laton, roughness: 0.4, metalness: 0.6 });
    const ancho = W + 2 * MARCO;
    const largoLado = H + 2 * MARCO;
    for (const [x, z, sx, sz] of [
      [W / 2, MARCO / 2 - 0.005, ancho, MARCO],
      [W / 2, -H - MARCO / 2 + 0.005, ancho, MARCO],
      [-MARCO / 2 + 0.005, -H / 2, MARCO, largoLado],
      [W + MARCO / 2 - 0.005, -H / 2, MARCO, largoLado],
    ] as const) {
      const lado = new THREE.Mesh(new THREE.BoxGeometry(sx, ALTO_MARCO, sz), madera);
      lado.position.set(x, ALTO_MARCO / 2, z);
      this.mesaGrupo.add(lado);
    }
    // Gomas: una caja por segmento, del lado de fuera de la nariz.
    const goma = new THREE.MeshStandardMaterial({ color: "#0b4a39", roughness: 0.9 });
    for (const s of mesa.cushions) {
      const dx = s.b.x - s.a.x;
      const dy = s.b.y - s.a.y;
      const largo = Math.hypot(dx, dy);
      if (largo < 0.02) continue;
      const mx = (s.a.x + s.b.x) / 2;
      const my = (s.a.y + s.b.y) / 2;
      // Normal hacia fuera de la mesa.
      let nx = -dy / largo;
      let ny = dx / largo;
      if ((mx - W / 2) * nx + (my - H / 2) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const g = new THREE.Mesh(new THREE.BoxGeometry(largo, ALTO_GOMA, 0.03), goma);
      g.position.set(mx + nx * 0.015, ALTO_GOMA / 2, -(my + ny * 0.015));
      g.rotation.y = Math.atan2(dy, dx);
      this.mesaGrupo.add(g);
    }
    const negro = new THREE.MeshBasicMaterial({ color: "#050a08" });
    for (const p of mesa.pockets) {
      const t = new THREE.Mesh(new THREE.CircleGeometry(p.radius * 0.85, 32), negro);
      t.rotation.x = -Math.PI / 2;
      t.position.set(p.center.x, 0.001, -p.center.y);
      this.mesaGrupo.add(t);
      const aro = new THREE.Mesh(new THREE.TorusGeometry(p.radius * 0.9, 0.006, 8, 32), latón);
      aro.rotation.x = -Math.PI / 2;
      aro.position.set(p.center.x, ALTO_MARCO, -p.center.y);
      this.mesaGrupo.add(aro);
    }
    // Hasta que alguien apunte: la mesa entera desde la cabecera.
    this.camara.position.set(-0.6, 1.1, -H / 2);
    this.camara.lookAt(W * 0.55, 0, -H / 2);
    this.pedirPintar();
  }

  private bola(id: number): THREE.Mesh {
    const ya = this.bolas.get(id);
    if (ya) return ya;
    const R = this.mesa!.ballRadius;
    const mapa = texturaBola(id, this.estilo);
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(R, 32, 16),
      new THREE.MeshStandardMaterial({
        color: mapa ? "#ffffff" : aspectoBola(id, this.estilo).color,
        map: mapa,
        roughness: 0.25,
        metalness: 0.05,
      }),
    );
    // Que el número mire hacia arriba al empezar.
    m.rotation.set(0, 0, Math.PI / 2);
    this.escena.add(m);
    this.bolas.set(id, m);
    return m;
  }

  /** Coloca las bolas (z es la altura del salto). */
  ponerBolas(bolas: readonly BolaVista[]): void {
    if (!this.mesa) return;
    const R = this.mesa.ballRadius;
    for (const [id, m] of this.bolas) if (!bolas.some((b) => b.id === id)) m.visible = false;
    for (const b of bolas) {
      const m = this.bola(b.id);
      m.visible = b.onTable;
      const antes = m.position.clone();
      m.position.set(b.x, R + (b.z ?? 0), -b.y);
      // Rodar: girar sobre el eje perpendicular al avance.
      const dx = m.position.x - antes.x;
      const dz = m.position.z - antes.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-6 && d < 0.2) m.rotateOnWorldAxis(new THREE.Vector3(dz / d, 0, -dx / d), d / R);
    }
    this.pedirPintar();
  }

  /**
   * Cámara detrás de la blanca, la línea hasta la bola fantasma y el taco.
   * Con `blanca` null (el rival tira o la bola está en vuelo) no se mueve.
   */
  apuntar(blanca: PuntoMesa | null, angulo: number, fantasma: PuntoMesa | null, potencia: number): void {
    if (!this.mesa) return;
    const R = this.mesa.ballRadius;
    this.taco.visible = !!blanca;
    this.guia.visible = !!(blanca && fantasma);
    if (blanca) {
      const dx = Math.cos(angulo);
      const dy = Math.sin(angulo);
      this.camara.position.set(blanca.x - dx * 0.75, 0.32, -(blanca.y - dy * 0.75));
      this.camara.lookAt(blanca.x + dx * 0.6, 0, -(blanca.y + dy * 0.6));
      const atras = 0.73 + 0.02 + potencia * 0.18;
      this.taco.position.set(blanca.x - dx * atras, R + 0.02, -(blanca.y - dy * atras));
      // El cilindro va a lo largo de y: se acuesta y se orienta con el ángulo.
      this.taco.rotation.set(0, 0, 0);
      this.taco.rotateY(angulo);
      this.taco.rotateZ(Math.PI / 2 - 0.05);
      if (fantasma) {
        const g = this.guia.geometry;
        g.setFromPoints([
          new THREE.Vector3(blanca.x, R * 0.3, -blanca.y),
          new THREE.Vector3(fantasma.x, R * 0.3, -fantasma.y),
        ]);
      }
    }
    this.pedirPintar();
  }

  private pedirPintar(): void {
    if (this.pendiente) return;
    this.pendiente = requestAnimationFrame(() => {
      this.pendiente = 0;
      this.pintar();
    });
  }

  private pintar(): void {
    if (this.visible) this.render.render(this.escena, this.camara);
  }

  destruir(): void {
    this.render.dispose();
    this.lienzo.remove();
  }
}
