/**
 * Texturas del juego hechas con código, sin imágenes: paño, madera, troneras,
 * bolas y taco. Se pintan una vez en un lienzo y luego se reusan, así que no
 * suman peso a la descarga y cambian de color con los cosméticos.
 *
 * Todo es determinista (ruido con semilla): la mesa se ve igual cada vez.
 * La luz viene de una lámpara sobre el centro de la mesa, algo arriba a la
 * izquierda de cada bola, como en las capturas del kit de marca.
 */

/** Dirección de la luz sobre cada bola, en radios (arriba a la izquierda). */
export const LUZ = { x: -0.34, y: -0.38 } as const;

/** Generador pseudoaleatorio con semilla (mulberry32). */
export function azar(semilla: number): () => number {
  let s = semilla >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "#rrggbb" a sus tres canales. */
export function rgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Aclara (f > 0) u oscurece (f < 0) un color; f va de -1 a 1. */
export function tono(hex: string, f: number): string {
  const [r, g, b] = rgb(hex);
  const m = (c: number) => Math.round(f >= 0 ? c + (255 - c) * f : c * (1 + f));
  return `#${[m(r), m(g), m(b)].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** Mezcla dos colores: f = 0 da `a` y f = 1 da `b`. */
export function mezcla(a: string, b: string, f: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return `#${x
    .map((c, i) =>
      Math.round(c + (y[i]! - c) * f)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Color con transparencia, para degradados. */
export function rgba(hex: string, a: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function lienzo(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const g = c.getContext("2d");
  if (!g) throw new Error("sin canvas 2d");
  return [c, g];
}

/**
 * Paño: color de base, fibra fina con pelo hacia el pie de la mesa y la luz
 * de la lámpara (centro más claro, bordes en penumbra).
 */
export function texturaPano(color: string, w: number, h: number, semilla = 7): HTMLCanvasElement {
  const [c, g] = lienzo(w, h);
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const r = azar(semilla);
  // Ruido con un pequeño arrastre horizontal: el pelo del paño va a lo largo.
  let prev = 0;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const n = (r() - 0.5) * 14;
      prev = prev * 0.55 + n * 0.45;
      const v = prev + (r() < 0.004 ? 10 : 0);
      const i = (y * c.width + x) * 4;
      d[i] = Math.max(0, Math.min(255, d[i]! + v));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1]! + v));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2]! + v));
    }
  }
  g.putImageData(img, 0, 0);
  // Lámpara: una elipse de luz sobre el centro.
  const cx = c.width / 2;
  const cy = c.height / 2;
  g.save();
  g.translate(cx, cy);
  g.scale(1, c.height / c.width);
  const luz = g.createRadialGradient(0, 0, 0, 0, 0, c.width * 0.62);
  luz.addColorStop(0, "rgba(255,250,225,0.13)");
  luz.addColorStop(0.45, "rgba(255,250,225,0.05)");
  luz.addColorStop(0.8, "rgba(0,0,0,0.08)");
  luz.addColorStop(1, "rgba(0,0,0,0.32)");
  g.fillStyle = luz;
  g.fillRect(-cx, -c.width / 2, c.width, c.width);
  g.restore();
  // Sombra de las bandas sobre el paño.
  const borde = Math.min(c.width, c.height) * 0.035;
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
    [0, 0, 0, borde, 0, 0, c.width, borde],
    [0, c.height, 0, c.height - borde, 0, c.height - borde, c.width, borde],
    [0, 0, borde, 0, 0, 0, borde, c.height],
    [c.width, 0, c.width - borde, 0, c.width - borde, 0, borde, c.height],
  ] as const) {
    const s = g.createLinearGradient(x0, y0, x1, y1);
    s.addColorStop(0, "rgba(0,0,0,0.35)");
    s.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = s;
    g.fillRect(rx, ry, rw, rh);
  }
  return c;
}

/** Vetas de madera horizontales en un lienzo de w por h. */
function vetas(g: CanvasRenderingContext2D, w: number, h: number, base: string, semilla: number): void {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const r = azar(semilla);
  const lineas = Math.max(12, Math.round(h / 2.2));
  for (let i = 0; i < lineas; i++) {
    const y0 = r() * h;
    const amp = 0.6 + r() * 2.4;
    const frec = (0.6 + r() * 2) / Math.max(w, 1);
    const fase = r() * Math.PI * 2;
    const claro = r() < 0.45;
    g.strokeStyle = claro ? mezcla(base, "#a8703c", 0.2 + r() * 0.25) : tono(base, -0.3 - r() * 0.35);
    g.globalAlpha = claro ? 0.15 + r() * 0.3 : 0.3 + r() * 0.45;
    g.lineWidth = 0.5 + r() * 1.6;
    g.beginPath();
    for (let x = 0; x <= w; x += 6) {
      const y =
        y0 + Math.sin(x * frec * Math.PI * 2 + fase) * amp + Math.sin(x * 0.013 + fase * 3) * amp * 0.4;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  // Nudos y poros sueltos.
  g.globalAlpha = 0.35;
  g.fillStyle = tono(base, -0.45);
  for (let i = 0; i < (w * h) / 140; i++) g.fillRect(r() * w, r() * h, 1.2 + r() * 2.5, 0.6);
  g.globalAlpha = 1;
}

/** Tabla de madera con veta a lo largo, para la vista 3D. */
export function texturaMadera(madera: string, w: number, h: number, semilla = 11): HTMLCanvasElement {
  const [c, g] = lienzo(w, h);
  vetas(g, c.width, c.height, mezcla(madera, "#7a4a24", 0.18), semilla);
  return c;
}

/**
 * Marco de madera barnizada con la veta siguiendo cada banda (ingletes en las
 * esquinas), brillo de barniz y filo de latón. `marco` es el grosor en px.
 */
export function texturaMarco(
  madera: string,
  filo: string,
  w: number,
  h: number,
  marco: number,
  radio: number,
): HTMLCanvasElement {
  const [c, g] = lienzo(w, h);
  const W = c.width;
  const H = c.height;
  const [hor, gh] = lienzo(W, marco);
  vetas(gh, W, marco, mezcla(madera, "#7a4a24", 0.18), 11);
  const [ver, gv] = lienzo(H, marco);
  vetas(gv, H, marco, mezcla(madera, "#7a4a24", 0.18), 23);
  g.save();
  g.beginPath();
  g.roundRect(0, 0, W, H, radio);
  g.clip();
  // Arriba y abajo: veta horizontal; a los lados, la misma girada.
  const lados: [number, number][][] = [
    [
      [0, 0],
      [W, 0],
      [W - marco, marco],
      [marco, marco],
    ],
    [
      [0, H],
      [W, H],
      [W - marco, H - marco],
      [marco, H - marco],
    ],
    [
      [0, 0],
      [marco, marco],
      [marco, H - marco],
      [0, H],
    ],
    [
      [W, 0],
      [W - marco, marco],
      [W - marco, H - marco],
      [W, H],
    ],
  ];
  lados.forEach((poli, i) => {
    g.save();
    g.beginPath();
    poli.forEach(([x, y], j) => (j ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.clip();
    if (i === 0) g.drawImage(hor, 0, 0);
    else if (i === 1) {
      g.translate(0, H);
      g.scale(1, -1);
      g.drawImage(hor, 0, 0);
    } else {
      g.translate(i === 2 ? 0 : W, 0);
      g.rotate(Math.PI / 2);
      if (i === 2) g.scale(1, -1);
      g.drawImage(ver, 0, 0);
    }
    g.restore();
  });
  // Barniz: luz por fuera, penumbra hacia el paño, en cada banda.
  const barniz = (x0: number, y0: number, x1: number, y1: number) => {
    const b = g.createLinearGradient(x0, y0, x1, y1);
    b.addColorStop(0, "rgba(255,214,160,0.05)");
    b.addColorStop(0.22, "rgba(255,214,160,0.16)");
    b.addColorStop(0.42, "rgba(255,214,160,0.02)");
    b.addColorStop(1, "rgba(0,0,0,0.40)");
    return b;
  };
  g.fillStyle = barniz(0, 0, 0, marco);
  g.fillRect(0, 0, W, marco);
  g.fillStyle = barniz(0, H, 0, H - marco);
  g.fillRect(0, H - marco, W, marco);
  g.fillStyle = barniz(0, 0, marco, 0);
  g.fillRect(0, marco, marco, H - 2 * marco);
  g.fillStyle = barniz(W, 0, W - marco, 0);
  g.fillRect(W - marco, marco, marco, H - 2 * marco);
  // Juntas de los ingletes.
  g.strokeStyle = "rgba(0,0,0,0.45)";
  g.lineWidth = 1;
  for (const [x0, y0, x1, y1] of [
    [0, 0, marco, marco],
    [W, 0, W - marco, marco],
    [0, H, marco, H - marco],
    [W, H, W - marco, H - marco],
  ] as const) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  }
  g.restore();
  // Filo de latón con brillo.
  const lw = Math.max(1.5, marco * 0.055);
  const laton = g.createLinearGradient(0, 0, W, H);
  laton.addColorStop(0, tono(filo, 0.35));
  laton.addColorStop(0.5, filo);
  laton.addColorStop(1, tono(filo, -0.3));
  g.strokeStyle = laton;
  g.lineWidth = lw;
  g.beginPath();
  g.roundRect(lw / 2, lw / 2, W - lw, H - lw, Math.max(0, radio - lw / 2));
  g.stroke();
  return c;
}

/** Diamante de nácar de la banda, de lado `s` px. */
export function texturaDiamante(s: number): HTMLCanvasElement {
  const [c, g] = lienzo(s, s);
  const m = s / 2;
  const d = g.createLinearGradient(0, 0, s, s);
  d.addColorStop(0, "#fffaf0");
  d.addColorStop(0.45, "#e9e1cf");
  d.addColorStop(0.6, "#cfd8e6");
  d.addColorStop(1, "#a99f8c");
  g.fillStyle = d;
  g.beginPath();
  g.moveTo(m, 0);
  g.lineTo(s, m);
  g.lineTo(m, s);
  g.lineTo(0, m);
  g.closePath();
  g.fill();
  g.strokeStyle = "rgba(0,0,0,0.35)";
  g.lineWidth = Math.max(0.5, s * 0.06);
  g.stroke();
  return c;
}

/** Tronera vista desde arriba: agujero con fondo y borde de cuero. Radio r px. */
export function texturaTronera(r: number): HTMLCanvasElement {
  const s = Math.ceil(r * 2 + 4);
  const [c, g] = lienzo(s, s);
  const m = s / 2;
  const cuero = g.createRadialGradient(m, m, r * 0.8, m, m, r);
  cuero.addColorStop(0, "#1c1410");
  cuero.addColorStop(0.6, "#2e2119");
  cuero.addColorStop(1, "#120c09");
  g.fillStyle = cuero;
  g.beginPath();
  g.arc(m, m, r, 0, Math.PI * 2);
  g.fill();
  // Fondo: más negro hacia el lado de la luz (el borde tapa la lámpara).
  const hueco = g.createRadialGradient(m + r * 0.15, m + r * 0.18, r * 0.1, m, m, r * 0.86);
  hueco.addColorStop(0, "#000000");
  hueco.addColorStop(0.75, "#050504");
  hueco.addColorStop(1, "#15110e");
  g.fillStyle = hueco;
  g.beginPath();
  g.arc(m, m, r * 0.86, 0, Math.PI * 2);
  g.fill();
  // Brillo del borde del cuero, del lado de la luz.
  g.strokeStyle = "rgba(255,235,200,0.18)";
  g.lineWidth = Math.max(1, r * 0.05);
  g.beginPath();
  g.arc(m, m, r * 0.93, Math.PI * 1.05, Math.PI * 1.6);
  g.stroke();
  return c;
}

export interface AspectoBolaTextura {
  readonly color: string;
  readonly raya: boolean;
  readonly numero: number | null;
  /** Punto de tiza de la blanca (el logo). */
  readonly punto?: string | undefined;
}

/**
 * Bola vista desde arriba, de radio r px: color o franja, placa con número,
 * sombreado de esfera, reflejo de la lámpara y luz rebotada del paño.
 */
export function texturaBola(
  a: AspectoBolaTextura,
  r: number,
  colorPano: string,
  fuente: string,
  marfil: string,
): HTMLCanvasElement {
  const s = Math.ceil(r * 2 + 2);
  const [c, g] = lienzo(s, s);
  const m = s / 2;
  g.save();
  g.beginPath();
  g.arc(m, m, r, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = a.raya ? marfil : a.color;
  g.fillRect(0, 0, s, s);
  if (a.raya) {
    // La franja se curva un poco hacia los polos, como sobre una esfera.
    g.fillStyle = a.color;
    g.beginPath();
    g.moveTo(m - r, m - r * 0.5);
    g.quadraticCurveTo(m, m - r * 0.62, m + r, m - r * 0.5);
    g.lineTo(m + r, m + r * 0.5);
    g.quadraticCurveTo(m, m + r * 0.62, m - r, m + r * 0.5);
    g.closePath();
    g.fill();
  }
  if (a.numero !== null) {
    g.fillStyle = marfil;
    g.beginPath();
    g.arc(m, m, r * 0.47, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#111111";
    g.font = `700 ${Math.round(r * (a.numero > 9 ? 0.52 : 0.6))}px ${fuente}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(a.numero), m, m + r * 0.04);
  }
  if (a.punto) {
    g.fillStyle = a.punto;
    g.beginPath();
    g.arc(m - r * 0.3, m + r * 0.32, r * 0.15, 0, Math.PI * 2);
    g.fill();
  }
  // Sombreado de esfera: luz arriba a la izquierda, borde en penumbra.
  const lx = m + LUZ.x * r;
  const ly = m + LUZ.y * r;
  const esfera = g.createRadialGradient(lx, ly, r * 0.05, m, m, r * 1.02);
  esfera.addColorStop(0, "rgba(255,255,255,0.22)");
  esfera.addColorStop(0.35, "rgba(255,255,255,0)");
  esfera.addColorStop(0.72, "rgba(0,0,0,0.12)");
  esfera.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = esfera;
  g.fillRect(0, 0, s, s);
  // Luz rebotada del paño en el borde de abajo a la derecha.
  const rebote = g.createRadialGradient(m - LUZ.x * r * 1.6, m - LUZ.y * r * 1.6, 0, m, m, r * 1.3);
  rebote.addColorStop(0, rgba(tono(colorPano, 0.35), 0.35));
  rebote.addColorStop(0.5, rgba(colorPano, 0));
  g.fillStyle = rebote;
  g.fillRect(0, 0, s, s);
  g.restore();
  // Reflejo de la lámpara: un punto duro y un halo suave.
  const halo = g.createRadialGradient(lx, ly, 0, lx, ly, r * 0.42);
  halo.addColorStop(0, "rgba(255,255,255,0.55)");
  halo.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = halo;
  g.beginPath();
  g.arc(lx, ly, r * 0.42, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.beginPath();
  g.ellipse(lx, ly, r * 0.12, r * 0.08, -Math.PI / 4, 0, Math.PI * 2);
  g.fill();
  return c;
}

/** Sombra suave de una bola sobre el paño, de radio r px. */
export function texturaSombra(r: number): HTMLCanvasElement {
  const s = Math.ceil(r * 3);
  const [c, g] = lienzo(s, s);
  const m = s / 2;
  const sombra = g.createRadialGradient(m, m, r * 0.2, m, m, r * 1.45);
  sombra.addColorStop(0, "rgba(0,0,0,0.55)");
  sombra.addColorStop(0.55, "rgba(0,0,0,0.3)");
  sombra.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = sombra;
  g.fillRect(0, 0, s, s);
  return c;
}

/**
 * Taco acostado, de la suela (x = 0) a la contera (x = largo): suela azul,
 * virola blanca, fuste de arce con leve conicidad, unión de latón, flechas
 * de madera en la culata, empuñadura de lino y contera negra. `grueso` es el
 * diámetro en la culata; la punta mide un 60 %.
 */
export function texturaTaco(
  fuste: string,
  mango: string,
  tiza: string,
  largo: number,
  grueso: number,
): HTMLCanvasElement {
  const [c, g] = lienzo(largo, grueso + 2);
  const L = c.width;
  const m = c.height / 2;
  const radio = (x: number) => (grueso / 2) * (0.6 + 0.4 * Math.min(1, x / (L * 0.62)));
  // Silueta cónica.
  const silueta = () => {
    g.beginPath();
    g.moveTo(0, m - radio(0));
    for (let x = 0; x <= L; x += L / 40) g.lineTo(x, m - radio(x));
    g.lineTo(L, m + radio(L));
    for (let x = L; x >= 0; x -= L / 40) g.lineTo(x, m + radio(x));
    g.closePath();
  };
  g.save();
  silueta();
  g.clip();
  const tramo = (x0: number, x1: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(x0 * L, 0, (x1 - x0) * L + 1, c.height);
  };
  tramo(0, 0.012, tiza);
  tramo(0.012, 0.035, "#f3efe4");
  // Fuste de arce con veta larga.
  tramo(0.035, 0.6, fuste);
  const r = azar(5);
  g.globalAlpha = 0.3;
  for (let i = 0; i < 10; i++) {
    g.strokeStyle = tono(fuste, r() < 0.5 ? -0.18 : 0.12);
    g.lineWidth = 0.6;
    const y = m + (r() - 0.5) * grueso * 0.5;
    g.beginPath();
    g.moveTo(0.035 * L, y);
    g.lineTo(0.6 * L, y + (r() - 0.5) * 2);
    g.stroke();
  }
  g.globalAlpha = 1;
  tramo(0.6, 0.612, "#c9a24a");
  // Culata: madera del mango con flechas del color del fuste.
  tramo(0.612, 0.8, mango);
  g.fillStyle = tono(fuste, -0.05);
  for (const lado of [-1, 1]) {
    g.beginPath();
    g.moveTo(0.612 * L, m + lado * grueso * 0.5);
    g.lineTo(0.612 * L, m + lado * grueso * 0.12);
    g.lineTo(0.74 * L, m + lado * grueso * 0.5);
    g.closePath();
    g.fill();
  }
  g.beginPath();
  g.moveTo(0.612 * L, m - grueso * 0.08);
  g.lineTo(0.7 * L, m);
  g.lineTo(0.612 * L, m + grueso * 0.08);
  g.closePath();
  g.fill();
  tramo(0.8, 0.806, "#c9a24a");
  // Empuñadura de lino: trenzado fino.
  tramo(0.806, 0.93, "#1b1b1d");
  g.strokeStyle = "rgba(255,255,255,0.09)";
  g.lineWidth = 1;
  for (let x = 0.806 * L; x < 0.93 * L; x += 3) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + grueso * 0.5, c.height);
    g.stroke();
  }
  tramo(0.93, 0.936, "#c9a24a");
  tramo(0.936, 0.985, mango);
  tramo(0.985, 1, "#0c0c0c");
  // Volumen de cilindro: luz arriba, sombra abajo.
  const vol = g.createLinearGradient(0, m - grueso / 2, 0, m + grueso / 2);
  vol.addColorStop(0, "rgba(0,0,0,0.25)");
  vol.addColorStop(0.28, "rgba(255,255,255,0.45)");
  vol.addColorStop(0.42, "rgba(255,255,255,0.05)");
  vol.addColorStop(1, "rgba(0,0,0,0.5)");
  g.fillStyle = vol;
  g.fillRect(0, 0, L, c.height);
  g.restore();
  return c;
}
