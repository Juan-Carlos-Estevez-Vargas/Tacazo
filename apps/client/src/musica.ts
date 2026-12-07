/**
 * Música propia para los menús, compuesta aquí mismo y sintetizada con Web
 * Audio: no hay archivos de audio ni licencias de terceros. Cada pista es una
 * progresión de acordes, un bajo y una melodía que se repiten con pequeñas
 * variaciones. Suena solo en menús (fin de partida, buscando rival) y se
 * apaga con un fundido al volver a la mesa.
 */

export interface Pista {
  readonly id: "salon" | "neon" | "madrugada";
  readonly bpm: number;
  /** Nota raíz (MIDI) de la tonalidad. */
  readonly raiz: number;
  /** Acordes por compás, en semitonos sobre la raíz. */
  readonly acordes: readonly (readonly number[])[];
  /** Melodía por compás: grados (semitonos sobre la raíz) por corchea; null es silencio. */
  readonly melodia: readonly (readonly (number | null)[])[];
  readonly timbre: OscillatorType;
}

/** Tres pistas originales (licencia del proyecto). */
export const PISTAS: readonly Pista[] = [
  {
    id: "salon",
    bpm: 92,
    raiz: 57, // La menor, tranquila, de salón de billar.
    acordes: [
      [0, 3, 7, 10],
      [5, 8, 12, 15],
      [-2, 2, 5, 9],
      [-5, -1, 2, 5],
    ],
    melodia: [
      [12, null, 15, 14, 12, null, 10, null],
      [17, null, 15, null, 12, 14, 15, null],
      [14, null, 12, 10, 9, null, 10, 12],
      [11, null, null, 14, 12, null, null, null],
    ],
    timbre: "triangle",
  },
  {
    id: "neon",
    bpm: 112,
    raiz: 50, // Re menor, más movida, para buscar rival.
    acordes: [
      [0, 3, 7],
      [-4, 0, 3],
      [-7, -3, 0],
      [-2, 2, 5],
    ],
    melodia: [
      [12, 15, 19, 15, 12, null, 15, 17],
      [15, null, 12, 8, 12, null, null, 10],
      [12, 10, 9, 5, 9, null, 12, null],
      [14, null, 17, 14, 10, 12, 14, null],
    ],
    timbre: "square",
  },
  {
    id: "madrugada",
    bpm: 76,
    raiz: 53, // Fa mayor, lenta, para el final de la noche.
    acordes: [
      [0, 4, 7, 11],
      [-3, 0, 4, 7],
      [2, 5, 9, 12],
      [-5, -1, 2, 7],
    ],
    melodia: [
      [16, null, null, 14, 12, null, null, null],
      [12, null, 9, null, 7, null, 9, null],
      [14, null, 17, null, 16, 14, 12, null],
      [11, null, null, null, 14, null, null, null],
    ],
    timbre: "sine",
  },
];

export interface Nota {
  /** Inicio en pulsos (negras) desde el comienzo del compás. */
  readonly t: number;
  /** Duración en pulsos. */
  readonly dur: number;
  readonly midi: number;
  readonly voz: "acorde" | "bajo" | "melodia";
}

/**
 * Notas de un compás (4 pulsos). Cada cuatro vueltas la melodía sube una
 * octava y en la tercera vuelta descansa, para que no canse. Función pura.
 */
export function notasDelCompas(p: Pista, compas: number): Nota[] {
  const i = compas % p.acordes.length;
  const vuelta = Math.floor(compas / p.acordes.length) % 4;
  const acorde = p.acordes[i]!;
  const notas: Nota[] = acorde.map((s) => ({ t: 0, dur: 4, midi: p.raiz + s, voz: "acorde" as const }));
  const bajo = p.raiz - 12 + acorde[0]!;
  notas.push({ t: 0, dur: 1.5, midi: bajo, voz: "bajo" }, { t: 2, dur: 1.5, midi: bajo + 7, voz: "bajo" });
  if (vuelta !== 2) {
    const octava = vuelta === 3 ? 12 : 0;
    p.melodia[i]!.forEach((g, k) => {
      if (g !== null) notas.push({ t: k / 2, dur: 0.45, midi: p.raiz + g + octava, voz: "melodia" });
    });
  }
  return notas;
}

export const frecuencia = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

const VOLUMEN_VOZ = { acorde: 0.05, bajo: 0.12, melodia: 0.09 } as const;

/** Reproductor con programación anticipada (el reloj de Web Audio, no setTimeout). */
export class Musica {
  private salida: GainNode | null = null;
  private pista = 0;
  private compas = 0;
  private proximo = 0;
  private reloj: ReturnType<typeof setInterval> | null = null;
  private volumenActual = 0.5;

  constructor(private readonly contexto: () => AudioContext | null) {}

  get volumen(): number {
    return this.volumenActual;
  }

  set volumen(v: number) {
    this.volumenActual = Math.max(0, Math.min(1, v));
    const ctx = this.contexto();
    if (this.salida && ctx) this.salida.gain.setTargetAtTime(this.volumenActual, ctx.currentTime, 0.1);
  }

  get sonando(): boolean {
    return this.reloj !== null;
  }

  /** Empieza (o sigue) la pista indicada con un fundido de entrada. */
  tocar(id: Pista["id"]): void {
    const ctx = this.contexto();
    if (!ctx || this.volumenActual <= 0) return;
    const n = PISTAS.findIndex((p) => p.id === id);
    if (this.reloj && n === this.pista) return;
    this.parar(0.3);
    this.pista = Math.max(0, n);
    this.compas = 0;
    const salida = ctx.createGain();
    salida.gain.setValueAtTime(0, ctx.currentTime);
    salida.gain.linearRampToValueAtTime(this.volumenActual, ctx.currentTime + 1.5);
    salida.connect(ctx.destination);
    this.salida = salida;
    this.proximo = ctx.currentTime + 0.1;
    this.reloj = setInterval(() => this.programar(), 100);
    this.programar();
  }

  /** Para con un fundido de salida. */
  parar(fundido = 1): void {
    const ctx = this.contexto();
    if (this.reloj) clearInterval(this.reloj);
    this.reloj = null;
    const s = this.salida;
    this.salida = null;
    if (!s || !ctx) return;
    s.gain.cancelScheduledValues(ctx.currentTime);
    s.gain.setValueAtTime(s.gain.value, ctx.currentTime);
    s.gain.linearRampToValueAtTime(0, ctx.currentTime + fundido);
    setTimeout(() => s.disconnect(), fundido * 1000 + 200);
  }

  private programar(): void {
    const ctx = this.contexto();
    const salida = this.salida;
    if (!ctx || !salida) return;
    const p = PISTAS[this.pista]!;
    const pulso = 60 / p.bpm;
    // Se programa lo que va a sonar en los próximos 0,5 s.
    while (this.proximo < ctx.currentTime + 0.5) {
      for (const n of notasDelCompas(p, this.compas)) this.nota(ctx, salida, p, n, this.proximo, pulso);
      this.proximo += 4 * pulso;
      this.compas++;
    }
  }

  private nota(ctx: AudioContext, salida: GainNode, p: Pista, n: Nota, inicio: number, pulso: number): void {
    const t = inicio + n.t * pulso;
    const fin = t + n.dur * pulso;
    const osc = ctx.createOscillator();
    osc.type = n.voz === "melodia" ? p.timbre : n.voz === "bajo" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(frecuencia(n.midi), t);
    const g = ctx.createGain();
    const v = VOLUMEN_VOZ[n.voz];
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, fin);
    osc.connect(g).connect(salida);
    osc.start(t);
    osc.stop(fin + 0.05);
  }
}

/** Volúmenes guardados en el navegador (0 a 1). */
export const volumenes = {
  leer(): { efectos: number; musica: number } {
    try {
      const x = JSON.parse(localStorage.getItem("tacazo.volumenes") ?? "null") as unknown;
      if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        const v = (k: string, d: number) =>
          typeof o[k] === "number" && Number.isFinite(o[k]) ? Math.max(0, Math.min(1, o[k] as number)) : d;
        return { efectos: v("efectos", 0.8), musica: v("musica", 0.5) };
      }
    } catch {
      // Sin almacenamiento: valores por defecto.
    }
    return { efectos: 0.8, musica: 0.5 };
  },
  guardar(v: { efectos: number; musica: number }): void {
    try {
      localStorage.setItem("tacazo.volumenes", JSON.stringify(v));
    } catch {
      // Nada que hacer.
    }
  },
};
