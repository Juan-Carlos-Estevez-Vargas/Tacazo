/**
 * «Social»: amigos por código, club, temporadas y partidas en vivo para mirar
 * con retraso. Las listas públicas (temporadas, clubes, en vivo) no necesitan
 * jugador; amigos y club sí.
 */
import type { Repeticion } from "@tacazo/core";
import { conSesion, invitadoGuardado, json, urlApi, type Invitado } from "./cuenta.js";
import { msg, numero } from "./i18n/index.js";
import { urlServidor } from "./red.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, texto?: string, clase?: string) => {
  const e = document.createElement(tag);
  if (texto !== undefined) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
};
const boton = (texto: string, fn: () => unknown, clase?: string) => {
  const b = el("button", texto, clase);
  b.type = "button";
  b.addEventListener("click", () => void fn());
  return b;
};
const errorTexto = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- API ----------

export interface Amigos {
  readonly codigo: string | null;
  readonly amigos: readonly { codigo: string; nombre: string; pais: string | null }[];
  readonly recibidas: readonly { codigo: string; nombre: string }[];
  readonly enviadas: readonly { codigo: string; nombre: string }[];
}

export interface Club {
  readonly nombre: string;
  readonly codigo: string;
  readonly soyDueno: boolean;
  readonly miembros: readonly { nombre: string; codigo: string; visible: number | null; yo: boolean }[];
}

export interface Temporada {
  readonly id: string;
  readonly mias: readonly { modo: string; visible: number; puesto: number }[];
}

export interface PartidaEnVivo {
  readonly sala: string;
  readonly modo: string;
  readonly jugadores: readonly string[];
  readonly tiros: number;
}

const enviar = (i: Invitado, ruta: string, metodo: string, cuerpo?: unknown) =>
  fetch(`${urlApi()}${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${i.token}`,
      ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  });

/** Respuesta sin cuerpo: solo falla si el servidor dijo que no. */
const sinCuerpo = async (r: Response) => {
  if (!r.ok) await json(r);
};

export const misAmigos = async (i: Invitado) => json<Amigos>(await fetch(`${urlApi()}/amigos`, conSesion(i)));
export const pedirAmistad = async (i: Invitado, codigo: string) =>
  (await json<{ estado: "amigos" | "enviada" }>(await enviar(i, "/amigos", "POST", { codigo }))).estado;
export const quitarAmistad = async (i: Invitado, codigo: string) =>
  sinCuerpo(await enviar(i, `/amigos/${encodeURIComponent(codigo)}`, "DELETE"));

export const miClub = async (i: Invitado, modo: string) =>
  (await json<{ club: Club | null }>(await fetch(`${urlApi()}/clubes/mio?modo=${modo}`, conSesion(i)))).club;
export const crearClub = async (i: Invitado, nombre: string) =>
  json<{ codigo: string }>(await enviar(i, "/clubes", "POST", { nombre }));
export const unirseClub = async (i: Invitado, codigo: string) =>
  sinCuerpo(await enviar(i, `/clubes/${encodeURIComponent(codigo)}/unirse`, "POST"));
export const salirClub = async (i: Invitado) => sinCuerpo(await enviar(i, "/clubes/mio", "DELETE"));
export const tablaClubes = async (modo: string) =>
  json<{ nombre: string; codigo: string; rating: number; miembros: number }[]>(
    await fetch(`${urlApi()}/clubes/ranking/${modo}`),
  );

export const temporadas = async (i: Invitado | null) =>
  json<Temporada[]>(await fetch(`${urlApi()}/temporadas`, i ? conSesion(i) : undefined));
export const tablaTemporada = async (id: string, modo: string) =>
  json<{ puesto: number; visible: number; nombre: string }[]>(
    await fetch(`${urlApi()}/temporadas/${encodeURIComponent(id)}/ranking/${modo}`),
  );

export const enVivo = async () =>
  json<{ salas: PartidaEnVivo[]; retrasoS: number }>(await fetch(`${urlServidor()}/en-vivo`));

export interface LogroVista {
  readonly id: string;
  readonly meta: number;
  readonly valor: number;
  readonly premio: number;
  readonly logrado: boolean;
  readonly cobrado: boolean;
}
export const misLogros = async (i: Invitado) =>
  json<LogroVista[]>(await fetch(`${urlApi()}/yo/logros`, conSesion(i)));
export const cobrarLogro = async (i: Invitado, id: string) =>
  json<{ monto: number; saldo: number }>(
    await enviar(i, `/yo/logros/${encodeURIComponent(id)}/cobrar`, "POST"),
  );

interface EventoVista {
  readonly id: string;
  readonly desde: number;
  readonly hasta: number;
}
export const eventos = async () =>
  json<{ activos: EventoVista[]; proximo: EventoVista | null }>(await fetch(`${urlApi()}/eventos`));

/** Texto del evento activo (o del próximo); vacío si la API no responde. */
export async function textoEvento(): Promise<string> {
  try {
    const e = await eventos();
    const t = msg().eventos;
    const nombre = (id: string) => t.nombres[id] ?? id;
    if (e.activos.length) return t.activo(e.activos.map((x) => nombre(x.id)).join(" + "));
    if (e.proximo) {
      const cuando = new Date(e.proximo.desde).toLocaleString(document.documentElement.lang || "es", {
        weekday: "long",
        hour: "numeric",
        minute: "2-digit",
      });
      return t.proximo(nombre(e.proximo.id), cuando);
    }
  } catch {
    // Sin API: no se muestra nada.
  }
  return "";
}

export const compartirPartida = async (i: Invitado, id: string) =>
  sinCuerpo(await enviar(i, `/yo/partidas/${encodeURIComponent(id)}/compartir`, "POST"));
export const repeticionCompartida = async (id: string) =>
  json<{ modo: string; repeticion: Repeticion }>(
    await fetch(`${urlApi()}/repeticiones/${encodeURIComponent(id)}`),
  );

/** Enlace público de una repetición compartida. */
export const enlaceRepeticion = (id: string, base = `${location.origin}${location.pathname}`) =>
  `${base}?repeticion=${encodeURIComponent(id)}`;

/** Enlace para mirar una sala en vivo (con retraso). */
export const enlaceMirar = (sala: string, base = `${location.origin}${location.pathname}`) =>
  `${base}?mirar=${encodeURIComponent(sala)}`;

/** Comparte con la hoja del sistema si existe; si no, copia al portapapeles. */
export async function compartirEnlace(url: string, titulo: string): Promise<"compartido" | "copiado"> {
  if ("share" in navigator) {
    try {
      await navigator.share({ title: titulo, url });
      return "compartido";
    } catch {
      // Cancelado: se copia como respaldo.
    }
  }
  await navigator.clipboard.writeText(url);
  return "copiado";
}

// ---------- Interfaz ----------

export interface DependenciasSocial {
  /** Jugador con sesión (lo crea si hace falta), o null si se canceló. */
  jugador(): Promise<Invitado | null>;
  modo(): string;
  mirar(sala: string): void;
}

type Pestana = "amigos" | "club" | "temporadas" | "vivo" | "logros";

export function prepararSocial(d: DependenciasSocial): { actualizar(): void } {
  const dialogo = $<HTMLDialogElement>("dialogo-social");
  const cuerpo = $("social-cuerpo");
  const pestanas = [...dialogo.querySelectorAll<HTMLButtonElement>("[data-pestana]")];
  let actual: Pestana = "amigos";

  $("social").addEventListener("click", () => {
    dialogo.showModal();
    void pintar();
  });
  for (const p of pestanas)
    p.addEventListener("click", () => {
      actual = p.dataset.pestana as Pestana;
      void pintar();
    });

  async function pintar(): Promise<void> {
    for (const p of pestanas) p.setAttribute("aria-selected", String(p.dataset.pestana === actual));
    cuerpo.replaceChildren(el("p", msg().historial.cargando, "nota"));
    try {
      const nodos =
        actual === "amigos"
          ? await pintarAmigos()
          : actual === "club"
            ? await pintarClub()
            : actual === "temporadas"
              ? await pintarTemporadas()
              : actual === "logros"
                ? await pintarLogros()
                : await pintarVivo();
      cuerpo.replaceChildren(...nodos);
    } catch (e) {
      cuerpo.replaceChildren(el("p", errorTexto(e), "nota"));
    }
  }

  /** Corre una acción, muestra su error en `estado` y vuelve a pintar. */
  const accion = (estado: HTMLElement, fn: () => Promise<unknown>) => async () => {
    estado.textContent = "";
    try {
      await fn();
      await pintar();
    } catch (e) {
      estado.textContent = errorTexto(e);
    }
  };

  /** Sin jugador: botón para crearlo (amigos y club lo necesitan). */
  const sinJugador = () => [
    el("p", msg().social.necesitaJugador, "nota"),
    boton(
      msg().social.crearJugador,
      async () => {
        if (await d.jugador()) await pintar();
      },
      "principal",
    ),
  ];

  async function pintarAmigos(): Promise<HTMLElement[]> {
    const i = invitadoGuardado();
    if (!i) return sinJugador();
    const t = msg().social;
    const a = await misAmigos(i);
    const estado = el("p", "", "nota");
    estado.setAttribute("role", "status");
    const codigo = el("input");
    codigo.maxLength = 8;
    codigo.placeholder = t.codigoAmigo;
    codigo.autocapitalize = "characters";
    codigo.setAttribute("aria-label", t.codigoAmigo);
    const agregar = boton(
      t.agregar,
      accion(estado, async () => {
        const r = await pedirAmistad(i, codigo.value.trim());
        estado.textContent = r === "amigos" ? t.yaAmigos : t.solicitudEnviada;
      }),
      "principal",
    );
    const fila = (texto: string, ...botones: HTMLElement[]) => {
      const f = el("div", undefined, "fila-historial");
      f.append(el("span", texto), ...botones);
      return f;
    };
    const out: HTMLElement[] = [
      el("p", t.tuCodigo(a.codigo ?? "—")),
      (() => {
        const f = el("div", undefined, "reporte");
        f.append(codigo, agregar);
        return f;
      })(),
      estado,
    ];
    if (a.recibidas.length) {
      out.push(el("h3", t.recibidas));
      for (const r of a.recibidas)
        out.push(
          fila(
            r.nombre,
            boton(
              t.aceptar,
              accion(estado, () => pedirAmistad(i, r.codigo)),
              "principal",
            ),
            boton(
              t.rechazar,
              accion(estado, () => quitarAmistad(i, r.codigo)),
            ),
          ),
        );
    }
    out.push(el("h3", t.tusAmigos));
    if (!a.amigos.length) out.push(el("p", t.sinAmigos, "nota"));
    for (const x of a.amigos)
      out.push(
        fila(
          x.nombre,
          boton(
            t.quitar,
            accion(estado, () => quitarAmistad(i, x.codigo)),
          ),
        ),
      );
    if (a.enviadas.length) {
      out.push(el("h3", t.enviadas));
      for (const x of a.enviadas)
        out.push(
          fila(
            x.nombre,
            boton(
              t.cancelar,
              accion(estado, () => quitarAmistad(i, x.codigo)),
            ),
          ),
        );
    }
    return out;
  }

  async function pintarClub(): Promise<HTMLElement[]> {
    const t = msg().social;
    const modo = d.modo();
    const i = invitadoGuardado();
    const estado = el("p", "", "nota");
    estado.setAttribute("role", "status");
    const out: HTMLElement[] = [];
    if (!i) out.push(...sinJugador());
    else {
      const club = await miClub(i, modo);
      if (club) {
        out.push(el("h3", `${club.nombre} · ${t.codigoClub(club.codigo)}`));
        for (const m of club.miembros) {
          const f = el("div", undefined, "fila-historial");
          f.append(el("span", `${m.nombre}${m.yo ? ` (${msg().comun.tu})` : ""}`));
          f.append(el("span", m.visible === null ? "—" : numero(Math.round(m.visible)), "nota"));
          out.push(f);
        }
        out.push(
          boton(
            t.salirClub,
            accion(estado, () => salirClub(i)),
          ),
          estado,
        );
      } else {
        const nombre = el("input");
        nombre.maxLength = 24;
        nombre.placeholder = t.nombreClub;
        nombre.setAttribute("aria-label", t.nombreClub);
        const codigo = el("input");
        codigo.maxLength = 6;
        codigo.placeholder = t.codigoDeClub;
        codigo.setAttribute("aria-label", t.codigoDeClub);
        const crear = el("div", undefined, "reporte");
        crear.append(
          nombre,
          boton(
            t.crearClub,
            accion(estado, () => crearClub(i, nombre.value)),
            "principal",
          ),
        );
        const unirse = el("div", undefined, "reporte");
        unirse.append(
          codigo,
          boton(
            t.unirse,
            accion(estado, () => unirseClub(i, codigo.value.trim())),
          ),
        );
        out.push(el("p", t.sinClub, "nota"), crear, unirse, estado);
      }
    }
    out.push(el("h3", t.mejoresClubes));
    const tabla = await tablaClubes(modo);
    if (!tabla.length) out.push(el("p", t.vacio, "nota"));
    tabla.slice(0, 20).forEach((c, n) => {
      const f = el("div", undefined, "fila-historial");
      f.append(
        el("span", `${numero(n + 1)}. ${c.nombre}`),
        el("span", t.miembros(c.miembros, c.rating), "nota"),
      );
      out.push(f);
    });
    return out;
  }

  async function pintarTemporadas(): Promise<HTMLElement[]> {
    const t = msg().social;
    const modo = d.modo();
    const lista = await temporadas(invitadoGuardado());
    const out: HTMLElement[] = [el("p", t.temporadasNota, "nota")];
    if (!lista.length) return [...out, el("p", t.sinTemporadas, "nota")];
    for (const temp of lista) {
      const mia = temp.mias.find((m) => m.modo === modo);
      const f = el("div", undefined, "fila-historial");
      f.append(el("span", temp.id));
      if (mia) f.append(el("span", t.tuPuesto(mia.puesto, Math.round(mia.visible)), "nota"));
      const ver = boton(t.verTabla, async () => {
        const filas = await tablaTemporada(temp.id, modo);
        const caja = el("div", undefined, "historial");
        for (const x of filas.slice(0, 50))
          caja.append(el("span", `${numero(x.puesto)}. ${x.nombre} · ${numero(Math.round(x.visible))}`));
        if (!filas.length) caja.append(el("span", t.vacio, "nota"));
        ver.replaceWith(caja);
      });
      f.append(ver);
      out.push(f);
    }
    return out;
  }

  async function pintarVivo(): Promise<HTMLElement[]> {
    const t = msg().social;
    const { salas, retrasoS } = await enVivo();
    const out: HTMLElement[] = [el("p", t.vivoNota(retrasoS), "nota")];
    if (!salas.length) out.push(el("p", t.nadieJugando, "nota"));
    for (const s of salas) {
      const f = el("div", undefined, "fila-historial");
      const modo = (msg().modos as Record<string, string>)[s.modo] ?? s.modo;
      f.append(el("span", `${s.jugadores.join(" vs ")} · ${modo}`));
      f.append(
        boton(
          t.mirar,
          () => {
            dialogo.close();
            d.mirar(s.sala);
          },
          "principal",
        ),
      );
      out.push(f);
    }
    return out;
  }

  async function pintarLogros(): Promise<HTMLElement[]> {
    const i = invitadoGuardado();
    if (!i) return sinJugador();
    const t = msg().logros;
    const lista = await misLogros(i);
    const estado = el("p", "", "nota");
    estado.setAttribute("role", "status");
    const out: HTMLElement[] = [el("p", await textoEvento(), "nota")];
    for (const l of lista) {
      const f = el("div", undefined, "fila-historial");
      const nombre = t.nombres[l.id] ?? l.id;
      f.append(el("span", `${l.logrado ? "★" : "☆"} ${nombre}`));
      f.append(el("span", `${numero(l.valor)}/${numero(l.meta)} · ${t.premio(numero(l.premio))}`, "nota"));
      if (l.cobrado) f.append(el("span", t.cobrado, "nota"));
      else if (l.logrado)
        f.append(
          boton(
            t.cobrar,
            accion(estado, async () => {
              const r = await cobrarLogro(i, l.id);
              estado.textContent = t.cobradoAhora(numero(r.monto));
            }),
            "principal",
          ),
        );
      out.push(f);
    }
    out.push(estado);
    return out;
  }

  return {
    actualizar() {
      if (dialogo.open) void pintar();
    },
  };
}
