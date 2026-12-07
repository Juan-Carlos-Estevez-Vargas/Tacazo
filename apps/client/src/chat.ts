/**
 * Chat de la partida en línea: frases rápidas (cada uno las ve en su idioma) y
 * texto corto que el servidor ya limpió. Se puede apagar del todo o bloquear a
 * un rival por su nombre; los bloqueos se recuerdan en este dispositivo.
 */
import { FRASES, MAX_CHAT, type LineaChat, type MensajeCliente } from "@tacazo/core";
import { msg } from "./i18n/index.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const CLAVE_ACTIVO = "tacazo.chat";
const CLAVE_BLOQUEADOS = "tacazo.bloqueados";
/** Líneas visibles a la vez. */
const LINEAS = 4;

function leer<T>(clave: string, porDefecto: T): T {
  try {
    const x = localStorage.getItem(clave);
    return x === null ? porDefecto : (JSON.parse(x) as T);
  } catch {
    return porDefecto;
  }
}

function guardar(clave: string, valor: unknown): void {
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // Sin almacenamiento: vale solo por esta visita.
  }
}

/** Lista de nombres bloqueados (sin mayúsculas ni espacios de más). */
export const normalizarNombre = (n: string) => n.trim().toLowerCase();

export interface DependenciasChat {
  enviar(m: MensajeCliente): void;
  nombre(j: 0 | 1): string;
  yo(): 0 | 1;
}

export interface Chat {
  /** Muestra u oculta el chat (solo en partidas en línea). */
  mostrar(v: boolean): void;
  recibir(l: LineaChat): void;
  /** Borra las líneas (partida nueva). */
  limpiar(): void;
}

export function prepararChat(d: DependenciasChat): Chat {
  const caja = $("chat");
  const lineas = $("chat-lineas");
  const frases = $("chat-frases");
  const form = $<HTMLFormElement>("chat-form");
  const texto = $<HTMLInputElement>("chat-texto");
  const bloquear = $<HTMLButtonElement>("chat-bloquear");
  const activo = $<HTMLInputElement>("chat-activo");
  let visible = false;
  let bloqueados = new Set(leer<string[]>(CLAVE_BLOQUEADOS, []));
  activo.checked = leer<boolean>(CLAVE_ACTIVO, true);
  texto.maxLength = MAX_CHAT;

  const rival = () => d.nombre(d.yo() === 0 ? 1 : 0);
  const rivalBloqueado = () => bloqueados.has(normalizarNombre(rival()));

  const pintarFrases = () => {
    frases.replaceChildren(
      ...FRASES.map((f) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = msg().chat.frases[f] ?? f;
        b.addEventListener("click", () => d.enviar({ t: "chat", frase: f }));
        return b;
      }),
    );
  };

  const pintarBloqueo = () => {
    bloquear.textContent = rivalBloqueado() ? msg().chat.desbloquear(rival()) : msg().chat.bloquear(rival());
  };

  const aplicar = () => {
    caja.hidden = !visible || !activo.checked;
    if (!caja.hidden) {
      pintarFrases();
      pintarBloqueo();
    }
  };

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = texto.value.trim();
    if (!t) return;
    d.enviar({ t: "chat", texto: t });
    texto.value = "";
  });

  bloquear.addEventListener("click", () => {
    const n = normalizarNombre(rival());
    if (bloqueados.has(n)) bloqueados.delete(n);
    else {
      bloqueados.add(n);
      // Lo que ya dijo también se oculta.
      for (const el of [...lineas.children])
        if ((el as HTMLElement).dataset.jugador !== String(d.yo())) el.remove();
    }
    bloqueados = new Set(bloqueados);
    guardar(CLAVE_BLOQUEADOS, [...bloqueados]);
    pintarBloqueo();
  });

  activo.addEventListener("change", () => {
    guardar(CLAVE_ACTIVO, activo.checked);
    aplicar();
  });

  return {
    mostrar(v) {
      visible = v;
      aplicar();
    },
    recibir(l) {
      if (!activo.checked) return;
      const mio = l.jugador === d.yo();
      if (!mio && rivalBloqueado()) return;
      const p = document.createElement("p");
      p.dataset.jugador = String(l.jugador);
      const quien = document.createElement("strong");
      quien.textContent = `${mio ? msg().comun.tu : d.nombre(l.jugador)}: `;
      // Siempre como texto: nunca se interpreta HTML que venga de la red.
      const dice = document.createTextNode("frase" in l ? (msg().chat.frases[l.frase] ?? l.frase) : l.texto);
      p.append(quien, dice);
      lineas.append(p);
      while (lineas.children.length > LINEAS) lineas.firstElementChild?.remove();
    },
    limpiar() {
      lineas.replaceChildren();
    },
  };
}
