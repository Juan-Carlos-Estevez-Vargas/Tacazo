/**
 * «Partidas»: las últimas clasificatorias para reportar al rival, y las
 * sanciones propias con su apelación. Nada se sanciona solo: un reporte abre
 * un caso que revisa una persona (docs/MODERACION.md).
 */
import {
  apelarSancion,
  invitadoGuardado,
  misPartidas,
  misSanciones,
  reportar,
  type MotivoReporte,
  type PartidaMia,
  type Sancion,
} from "./cuenta.js";
import { msg, numero } from "./i18n/index.js";
import { compartirEnlace, compartirPartida, enlaceRepeticion } from "./social.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, texto?: string, clase?: string) => {
  const e = document.createElement(tag);
  if (texto !== undefined) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
};
const fecha = (iso: string) => new Date(iso).toLocaleDateString(document.documentElement.lang || "es");

/** Una sanción se puede apelar una vez, dentro de 14 días. */
export const apelable = (s: Sancion, ahora: number): boolean =>
  s.apelacion_estado === null && !s.levantada && ahora - Date.parse(s.desde) <= 14 * 86_400_000;

export function prepararHistorial(): { actualizar(): void } {
  const boton = $<HTMLButtonElement>("historial");
  const d = $<HTMLDialogElement>("dialogo-historial");
  const actualizar = () => {
    boton.hidden = invitadoGuardado() === null;
  };
  boton.addEventListener("click", () => {
    d.showModal();
    void pintar();
  });

  async function pintar(): Promise<void> {
    const i = invitadoGuardado();
    const t = msg().historial;
    const lista = $("historial-partidas");
    const sanc = $("historial-sanciones");
    if (!i) return;
    lista.replaceChildren(el("p", t.cargando, "nota"));
    sanc.replaceChildren();
    try {
      const [ps, ss] = await Promise.all([misPartidas(i), misSanciones(i)]);
      lista.replaceChildren(
        ...(ps.length ? ps.map((p) => filaPartida(p)) : [el("p", t.sinPartidas, "nota")]),
      );
      sanc.replaceChildren(...ss.map((s) => filaSancion(s)));
    } catch (e) {
      lista.replaceChildren(el("p", e instanceof Error ? e.message : String(e), "nota"));
    }
  }

  function filaPartida(p: PartidaMia): HTMLElement {
    const t = msg().historial;
    const fila = el("div", undefined, "fila-historial");
    const res = p.gane === null ? t.empate : p.gane ? t.gane : t.perdi;
    fila.append(el("span", `${fecha(p.terminada)} · ${t.contra(p.rivalNombre)} · ${res}`));
    const rep = el("button", t.reportar);
    rep.type = "button";
    rep.addEventListener("click", () => {
      const form = el("div", undefined, "reporte");
      const motivo = el("select");
      for (const [v, nombre] of Object.entries(t.motivos)) {
        const o = el("option", nombre);
        o.value = v;
        motivo.append(o);
      }
      const detalle = el("input");
      detalle.maxLength = 500;
      detalle.placeholder = t.detalle;
      const enviar = el("button", t.enviar, "principal");
      enviar.type = "button";
      const estado = el("span", "", "nota");
      enviar.addEventListener("click", async () => {
        const i = invitadoGuardado();
        if (!i) return;
        enviar.disabled = true;
        try {
          await reportar(i, p, motivo.value as MotivoReporte, detalle.value.trim());
          form.replaceChildren(el("span", t.reportado, "nota"));
        } catch (e) {
          estado.textContent = e instanceof Error ? e.message : String(e);
          enviar.disabled = false;
        }
      });
      form.append(motivo, detalle, enviar, estado);
      rep.replaceWith(form);
    });
    const compartir = el("button", msg().html.compartirRepeticion);
    compartir.type = "button";
    compartir.addEventListener("click", async () => {
      const i = invitadoGuardado();
      if (!i) return;
      compartir.disabled = true;
      try {
        await compartirPartida(i, p.id);
        const r = await compartirEnlace(enlaceRepeticion(p.id), msg().html.titulo);
        compartir.replaceWith(
          el("span", r === "copiado" ? msg().social.copiado : msg().social.compartido, "nota"),
        );
      } catch (e) {
        compartir.textContent = e instanceof Error ? e.message : String(e);
      }
    });
    fila.append(rep, compartir);
    return fila;
  }

  function filaSancion(s: Sancion): HTMLElement {
    const t = msg().historial;
    const fila = el("div", undefined, "fila-historial");
    const hasta = s.hasta ? t.hasta(fecha(s.hasta)) : s.nivel >= 4 ? t.cerrada : "";
    fila.append(el("span", `${t.nivel(numero(s.nivel))}: ${s.motivo} ${hasta}`.trim()));
    if (s.levantada) fila.append(el("span", t.levantada, "nota"));
    else if (s.apelacion_estado) fila.append(el("span", t.estados[s.apelacion_estado], "nota"));
    else if (apelable(s, Date.now())) {
      const texto = el("textarea");
      texto.maxLength = 1000;
      texto.placeholder = t.porQue;
      const enviar = el("button", t.apelar);
      enviar.type = "button";
      const estado = el("span", "", "nota");
      enviar.addEventListener("click", async () => {
        const i = invitadoGuardado();
        if (!i) return;
        enviar.disabled = true;
        try {
          await apelarSancion(i, s.id, texto.value);
          fila.replaceChildren(el("span", t.estados.pendiente, "nota"));
        } catch (e) {
          estado.textContent = e instanceof Error ? e.message : String(e);
          enviar.disabled = false;
        }
      });
      fila.append(texto, enviar, estado);
    }
    return fila;
  }

  actualizar();
  return { actualizar };
}
