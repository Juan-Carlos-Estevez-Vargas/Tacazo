/**
 * «Tienda»: cosméticos con monedas (o desbloqueados jugando) y, solo dentro de
 * la app y cuando el servidor la abre, compras con dinero real. El cliente
 * nunca acredita nada: manda el recibo de la tienda y el servidor lo valida.
 */
import { conSesion, invitadoGuardado, json, urlApi, type Invitado } from "./cuenta.js";
import type { Equipado } from "./cosmeticos.js";
import { bcp47 } from "./i18n/idiomas.js";
import { idioma, msg, numero } from "./i18n/index.js";
import type { ReciboNativo, TacazoNativo } from "./nativo.js";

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

// ---------- API ----------

export interface ObjetoTienda {
  readonly id: string;
  readonly ranura: "taco" | "pano" | "marco";
  readonly nombre: string;
  readonly precio?: number;
  readonly partidas?: number;
  readonly soloTienda?: true;
}

export interface Tienda {
  readonly catalogo: readonly ObjetoTienda[];
  readonly tiene: readonly string[];
  readonly equipado: Equipado;
  readonly partidas: number;
  readonly saldo: number;
}

export interface ProductoReal {
  readonly id: string;
  readonly sku: string;
  readonly tipo: string;
  readonly precioCop: number;
  readonly ivaCop: number;
}

export interface TiendaReal {
  readonly abierta: boolean;
  readonly tiendas: { readonly google: boolean; readonly apple: boolean };
  readonly productos: readonly ProductoReal[];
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

export const tienda = async (i: Invitado) => json<Tienda>(await fetch(`${urlApi()}/tienda`, conSesion(i)));
export const conseguir = async (i: Invitado, objeto: string) =>
  json<{ saldo: number }>(await enviar(i, `/tienda/${encodeURIComponent(objeto)}`, "POST"));
export const equipar = async (i: Invitado, cambio: Equipado) =>
  json<{ equipado: Equipado }>(await enviar(i, "/yo/equipado", "PATCH", cambio));
export const tiendaReal = async () => json<TiendaReal>(await fetch(`${urlApi()}/tienda-real`));
export const misDerechos = async (i: Invitado) =>
  (await json<{ derechos: string[] }>(await fetch(`${urlApi()}/yo/derechos`, conSesion(i)))).derechos;
export const cobrarSinAnuncio = async (i: Invitado) =>
  json<{ monto: number; saldo: number }>(await enviar(i, "/monedas/sin-anuncio", "POST"));

/** Manda el recibo de la tienda del teléfono para que el servidor lo valide y acredite. */
export async function canjear(
  i: Invitado,
  sku: string,
  r: ReciboNativo,
): Promise<{ resultado: "nueva" | "ya" | "pendiente"; saldo?: number }> {
  const cuerpo = r.tienda === "google" ? { sku, token: r.token } : { jws: r.jws };
  return json(await enviar(i, `/tienda-real/${r.tienda}`, "POST", cuerpo));
}

/** Precio total en pesos con el formato del idioma ($ 4.900). */
export const pesos = (n: number) =>
  new Intl.NumberFormat(bcp47(idioma()), {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(n);

// ---------- Interfaz ----------

export interface DependenciasTienda {
  jugador(): Promise<Invitado | null>;
  /** Se llama cuando cambia lo equipado (para pintar la mesa). */
  vestir(e: Equipado): void;
  /** Se llama tras una compra (para actualizar saldo y derechos). */
  cambio(): void;
}

const nativo = () => (window as unknown as { TacazoNativo?: TacazoNativo }).TacazoNativo;

export function prepararTienda(d: DependenciasTienda): void {
  const dialogo = $<HTMLDialogElement>("dialogo-tienda");
  const cuerpo = $("tienda-cuerpo");

  $("tienda").addEventListener("click", () => {
    void (async () => {
      const i = invitadoGuardado() ?? (await d.jugador());
      if (!i) return;
      dialogo.showModal();
      await pintar(i);
    })();
  });

  async function pintar(i: Invitado): Promise<void> {
    cuerpo.replaceChildren(el("p", msg().historial.cargando, "nota"));
    try {
      const [t, real] = await Promise.all([tienda(i), tiendaReal().catch(() => null)]);
      d.vestir(t.equipado);
      cuerpo.replaceChildren(...cosmeticos(i, t, real?.abierta ?? false), ...conDinero(i, real));
    } catch (e) {
      cuerpo.replaceChildren(el("p", e instanceof Error ? e.message : String(e), "nota"));
    }
  }

  function cosmeticos(i: Invitado, t: Tienda, abierta: boolean): HTMLElement[] {
    const m = msg().tienda;
    const estado = el("p", "", "nota");
    estado.setAttribute("role", "status");
    const hacer = (fn: () => Promise<unknown>) => async () => {
      estado.textContent = "";
      try {
        await fn();
        await pintar(i);
      } catch (e) {
        estado.textContent = e instanceof Error ? e.message : String(e);
      }
    };
    const out: HTMLElement[] = [el("p", m.saldo(numero(t.saldo)), "saldo"), el("p", m.soloAspecto, "nota")];
    for (const ranura of ["taco", "pano", "marco"] as const) {
      out.push(el("h3", m.ranuras[ranura] ?? ranura));
      for (const o of t.catalogo.filter((x) => x.ranura === ranura)) {
        const tiene = t.tiene.includes(o.id);
        // Lo que solo se vende con dinero real no se muestra mientras esa tienda esté cerrada.
        if (o.soloTienda && !tiene && !abierta) continue;
        const f = el("div", undefined, "fila-historial");
        f.append(el("span", m.objetos[o.id] ?? o.nombre));
        if (t.equipado[ranura] === o.id || (!t.equipado[ranura] && o.precio === 0))
          f.append(el("span", m.equipado, "nota"));
        else if (tiene)
          f.append(
            boton(
              m.equipar,
              hacer(async () => d.vestir((await equipar(i, { [ranura]: o.id })).equipado)),
            ),
          );
        else if (o.soloTienda) f.append(el("span", m.soloTienda, "nota"));
        else if (o.partidas !== undefined)
          f.append(
            t.partidas >= o.partidas
              ? boton(
                  m.desbloquear,
                  hacer(() => conseguir(i, o.id)),
                  "principal",
                )
              : el("span", m.desbloquea(o.partidas), "nota"),
          );
        else if (o.precio !== undefined)
          f.append(
            boton(
              m.comprar(numero(o.precio)),
              hacer(() => conseguir(i, o.id)),
              "principal",
            ),
          );
        out.push(f);
      }
    }
    out.push(estado);
    return out;
  }

  function conDinero(i: Invitado, real: TiendaReal | null): HTMLElement[] {
    const m = msg().tienda;
    if (!real?.abierta) return [];
    const n = nativo();
    const out: HTMLElement[] = [el("h3", m.real), el("p", m.realNota, "nota")];
    if (!n?.comprar) {
      out.push(el("p", m.soloApp, "nota"));
      return out;
    }
    const comprar = n.comprar.bind(n);
    const estado = el("p", "", "nota");
    estado.setAttribute("role", "status");
    for (const p of real.productos) {
      const f = el("div", undefined, "fila-historial");
      f.append(el("span", m.productos[p.id] ?? p.id));
      f.append(el("span", `${pesos(p.precioCop)} · ${m.iva(pesos(p.ivaCop))}`, "nota"));
      f.append(
        boton(
          pesos(p.precioCop),
          async () => {
            estado.textContent = "";
            try {
              const recibo = await comprar(p.sku);
              if (!recibo) {
                estado.textContent = m.cancelada;
                return;
              }
              const r = await canjear(i, p.sku, recibo);
              estado.textContent = r.resultado === "pendiente" ? m.pendiente : m.listo;
              d.cambio();
              await pintar(i);
              estado.textContent = r.resultado === "pendiente" ? m.pendiente : m.listo;
            } catch (e) {
              estado.textContent = e instanceof Error ? e.message : String(e);
            }
          },
          "principal",
        ),
      );
      out.push(f);
    }
    out.push(estado);
    return out;
  }
}
