/**
 * Tienda con dinero real. Nada de lo que se vende da ventaja en la mesa: son
 * monedas (que también se ganan jugando), cosméticos, el pase de temporada y
 * quitar los anuncios de banner. El precio que se muestra es el total, con IVA.
 *
 * El cliente nunca dice "ya pagué": manda el recibo de Google Play o de la App
 * Store y el servidor lo valida con la tienda (`recibos.ts`) antes de acreditar.
 * Todo corre con el rol `tacazo_monedas` y la misma transacción no se acredita
 * dos veces. Un reembolso revierte lo que dio.
 */
import type { Consulta } from "./db.js";
import { diaLocal, mover, pagar, saldo } from "./monedas.js";
import { temporadaDe } from "./social.js";

export type Tienda = "google" | "apple";

export type Producto =
  | { readonly id: string; readonly tipo: "monedas"; readonly precioCop: number; readonly monedas: number }
  | { readonly id: string; readonly tipo: "objeto"; readonly precioCop: number; readonly objeto: string }
  | { readonly id: string; readonly tipo: "pase"; readonly precioCop: number }
  | { readonly id: string; readonly tipo: "sin-anuncios"; readonly precioCop: number };

/** Precios totales en pesos colombianos (IVA incluido). */
export const PRODUCTOS: readonly Producto[] = [
  { id: "monedas-1000", tipo: "monedas", precioCop: 4900, monedas: 1000 },
  { id: "monedas-3000", tipo: "monedas", precioCop: 12900, monedas: 3000 },
  { id: "monedas-7000", tipo: "monedas", precioCop: 24900, monedas: 7000 },
  { id: "taco-dorado", tipo: "objeto", precioCop: 5900, objeto: "taco_dorado" },
  { id: "pano-noche", tipo: "objeto", precioCop: 5900, objeto: "pano_noche" },
  { id: "pase-temporada", tipo: "pase", precioCop: 9900 },
  { id: "sin-anuncios", tipo: "sin-anuncios", precioCop: 7900 },
];

export const productoPorId = (id: string) => PRODUCTOS.find((p) => p.id === id);

/** Id del producto en Google Play y en la App Store (el mismo en las dos). */
export const sku = (p: Producto) => `tacazo_${p.id.replace(/-/g, "_")}`;
export const productoPorSku = (s: string) => PRODUCTOS.find((p) => sku(p) === s);

/** IVA del 19 % que va dentro del precio total. */
export const ivaIncluido = (total: number) => total - Math.round(total / 1.19);

/** El pase vale hasta el fin de la temporada en que se compra. */
export function finDeTemporada(ms: number): number {
  const [a, t] = temporadaDe(ms).split("-T").map(Number) as [number, number];
  // Primer día del trimestre siguiente, 00:00 en Colombia (05:00 UTC).
  return Date.UTC(t === 4 ? a + 1 : a, t === 4 ? 0 : t * 3, 1, 5);
}

/** Lo que la tienda confirmó del recibo. */
export interface ReciboValido {
  readonly tienda: Tienda;
  readonly transaccion: string;
  readonly sku: string;
  readonly estado: "pagada" | "reembolsada" | "pendiente";
  /** Compra de prueba (sandbox o cuenta de pruebas). */
  readonly prueba: boolean;
}

export class CompraInvalida extends Error {}

/**
 * Acredita una compra ya validada. Devuelve "nueva" o "ya" (el mismo recibo
 * llegó otra vez). Corre como `tacazo_monedas`.
 */
export async function acreditar(
  c: Consulta,
  jugador: string,
  r: ReciboValido,
  ahora: number,
): Promise<"nueva" | "ya"> {
  const p = productoPorSku(r.sku);
  if (!p) throw new CompraInvalida("Ese producto no existe");
  if (r.estado !== "pagada") throw new CompraInvalida("Esa compra no está pagada");
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO compras (jugador, tienda, producto, transaccion, precio_cop, prueba)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (tienda, transaccion) DO NOTHING RETURNING id`,
    [jugador, r.tienda, p.id, r.transaccion, p.precioCop, r.prueba],
  );
  if (!rows[0]) {
    const { rows: ya } = await c.query<{ jugador: string }>(
      "SELECT jugador FROM compras WHERE tienda = $1 AND transaccion = $2",
      [r.tienda, r.transaccion],
    );
    if (ya[0]?.jugador !== jugador) throw new CompraInvalida("Ese recibo ya se usó con otro jugador");
    return "ya";
  }
  const compra = rows[0].id;
  if (p.tipo === "monedas")
    await mover(c, {
      clave: `real:${r.tienda}:${r.transaccion}`,
      tipo: "real",
      asientos: pagar(jugador, p.monedas, "emision"),
    });
  else if (p.tipo === "objeto")
    await c.query("INSERT INTO inventario (jugador, objeto) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
      jugador,
      p.objeto,
    ]);
  else {
    const derecho = p.tipo === "pase" ? `pase:${temporadaDe(ahora)}` : "sin-anuncios";
    const hasta = p.tipo === "pase" ? new Date(finDeTemporada(ahora)).toISOString() : null;
    await c.query(
      `INSERT INTO derechos (jugador, derecho, hasta, compra) VALUES ($1, $2, $3, $4)
       ON CONFLICT (jugador, derecho) DO UPDATE SET hasta = EXCLUDED.hasta, compra = EXCLUDED.compra`,
      [jugador, derecho, hasta, compra],
    );
  }
  return "nueva";
}

/**
 * Reembolso avisado por la tienda: marca la compra y quita lo que dio. Si ya
 * gastó las monedas, se le quitan las que le queden (el saldo nunca queda en
 * negativo). Devuelve false si la compra no existe o ya estaba reembolsada.
 */
export async function reembolsar(c: Consulta, tienda: Tienda, transaccion: string): Promise<boolean> {
  const { rows } = await c.query<{ id: string; jugador: string; producto: string }>(
    `UPDATE compras SET estado = 'reembolsada', reembolsada = now()
     WHERE tienda = $1 AND transaccion = $2 AND estado = 'pagada' RETURNING id, jugador, producto`,
    [tienda, transaccion],
  );
  const r = rows[0];
  if (!r) return false;
  const p = productoPorId(r.producto);
  if (p?.tipo === "monedas") {
    const quitar = Math.min(p.monedas, await saldo(c, r.jugador));
    if (quitar > 0)
      await mover(c, {
        clave: `reembolso:${tienda}:${transaccion}`,
        tipo: "reembolso",
        asientos: [
          { jugador: r.jugador, monto: -quitar },
          { sistema: "emision", monto: quitar },
        ],
      });
  } else if (p?.tipo === "objeto")
    await c.query("DELETE FROM inventario WHERE jugador = $1 AND objeto = $2", [r.jugador, p.objeto]);
  else await c.query("DELETE FROM derechos WHERE compra = $1", [r.id]);
  return true;
}

/** Derechos vigentes de un jugador (`sin-anuncios`, `pase:2027-T1`). */
export async function derechosVigentes(c: Consulta, jugador: string, ahora: number): Promise<string[]> {
  const { rows } = await c.query<{ derecho: string }>(
    "SELECT derecho FROM derechos WHERE jugador = $1 AND (hasta IS NULL OR hasta > $2) ORDER BY derecho",
    [jugador, new Date(ahora).toISOString()],
  );
  return rows.map((r) => r.derecho);
}

/** Premio diario extra mientras el pase está vigente. */
export const EXTRA_DIARIO_PASE = 100;

/** Paga el extra diario del pase (una vez por día local). */
export const cobrarExtraPase = (c: Consulta, jugador: string, ahora: number) =>
  mover(c, {
    clave: `pase-diario:${jugador}:${diaLocal(ahora)}`,
    tipo: "diario",
    asientos: pagar(jugador, EXTRA_DIARIO_PASE, "emision"),
  });

/** Catálogo para mostrar: precio total y cuánto de él es IVA. */
export const catalogoReal = () =>
  PRODUCTOS.map((p) => ({ ...p, sku: sku(p), ivaCop: ivaIncluido(p.precioCop) }));
