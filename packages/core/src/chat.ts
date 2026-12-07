/**
 * Chat de partida. Hay frases rápidas (cada cliente las muestra en su idioma)
 * y texto libre corto que el servidor limpia antes de reenviarlo: groserías,
 * enlaces, correos y números de teléfono se tapan con asteriscos. El filtro es
 * una primera barrera; lo que se escape se reporta y lo revisa una persona.
 */

/** Frases rápidas: el id viaja por la red, el texto lo pone cada cliente. */
export const FRASES = [
  "hola",
  "suerte",
  "buenTiro",
  "uy",
  "gracias",
  "perdon",
  "pensando",
  "buenaPartida",
] as const;
export type Frase = (typeof FRASES)[number];
export const esFrase = (x: unknown): x is Frase =>
  typeof x === "string" && (FRASES as readonly string[]).includes(x);

/** Largo máximo del texto libre, en caracteres. */
export const MAX_CHAT = 80;

/**
 * Raíces que se tapan (es, en, pt). Se comparan ya normalizadas (minúsculas,
 * sin tildes, sin letras repetidas) contra el inicio de cada palabra, así que
 * cubren plurales y conjugaciones.
 */
const PREFIJOS = [
  // Español
  "hijuep",
  "malpar",
  "gonorr",
  "pirob",
  "marica",
  "mierd",
  "cabron",
  "pendej",
  "verga",
  "culer",
  "chimba",
  "careverga",
  "imbecil",
  "idiota",
  "estupid",
  "subnormal",
  "retrasad",
  "malnacid",
  "sapoperr",
  "joder",
  "jodid",
  "follar",
  "matate",
  "suicidat",
  // Inglés
  "fuck",
  "shit",
  "bitch",
  "bastard",
  "asshole",
  "motherf",
  "retard",
  "whore",
  "slut",
  "killyourself",
  // Portugués
  "caralh",
  "foder",
  "fodas",
  "buceta",
  "arrombad",
  "otario",
  "babaca",
  "cuzao",
  "desgracad",
  "vadia",
  "merda",
];

/** Palabras cortas o ambiguas: solo se tapan si son la palabra entera (o su plural). */
const EXACTAS = [
  "hdp",
  "puta",
  "puto",
  "zorra",
  "mongol",
  "fck",
  "fuk",
  "dick",
  "cunt",
  "twat",
  "wank",
  "fag",
  "nigga",
  "kys",
  "porra",
  "viado",
  "piranha",
];

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
};

/** Normaliza una palabra para compararla: minúsculas, sin tildes, leet y sin letras repetidas. */
export function normalizar(palabra: string): string {
  const base = palabra
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[013457@$]/g, (c) => LEET[c] ?? c)
    .replace(/[^a-zñ]/g, "");
  return base.replace(/(.)\1+/g, "$1");
}

const PREFIJOS_N = PREFIJOS.map(normalizar);
const EXACTAS_N = new Set(EXACTAS.flatMap((p) => [normalizar(p), normalizar(`${p}s`), normalizar(`${p}es`)]));

/** Si una palabra (ya normalizada) es grosera. */
export const esGroseria = (n: string): boolean =>
  !!n && (EXACTAS_N.has(n) || PREFIJOS_N.some((r) => n.startsWith(r)));

const tapar = (s: string) => "*".repeat(s.length);

/**
 * Limpia un mensaje de chat. Devuelve el texto listo para mostrar, o null si
 * queda vacío. Nunca lanza.
 */
export function limpiarChat(texto: string): string | null {
  let t = texto
    // Espacios seguidos a uno; caracteres de control e invisibles fuera.
    .replace(/\s+/g, " ")
    // eslint-disable-next-line no-control-regex -- justo lo que se quiere quitar.
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "")
    .trim();
  if (!t) return null;
  t = [...t].slice(0, MAX_CHAT).join("");
  // Enlaces y correos.
  t = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, tapar);
  t = t.replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, tapar);
  t = t.replace(/\b[\w-]+\.(?:com|net|org|co|io|gg|me|ly|app|xyz|br|mx|es)\b\S*/gi, tapar);
  // Teléfonos y otros números largos (6 cifras o más, con o sin separadores).
  t = t.replace(/(?:\+?\d[\s.-]?){6,}/g, tapar);
  // Letras sueltas separadas (p u t a, p.u.t.a): se juntan y se revisan.
  t = t.replace(/(?<!\p{L})(?:\p{L}[\s._-]+){2,}\p{L}(?!\p{L})/gu, (m) =>
    esGroseria(normalizar(m)) ? tapar(m) : m,
  );
  // Groserías, palabra por palabra.
  t = t.replace(/[\p{L}\p{N}@$]+/gu, (palabra) =>
    esGroseria(normalizar(palabra)) ? tapar(palabra) : palabra,
  );
  return t.trim() || null;
}
