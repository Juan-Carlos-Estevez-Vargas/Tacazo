import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { LEGAL } from "@tacazo/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApi } from "./app.js";
import { comoServidor, type Base } from "./db.js";
import { leerMigraciones, migrar } from "./migrar.js";
import { comoMonedas, mover, PREMIO_DIARIO, saldo, BIENVENIDA } from "./monedas.js";
import { baseEnMemoria } from "./prueba-db.js";
import { ReciboRechazado } from "./recibos.js";
import {
  acreditar,
  CompraInvalida,
  derechosVigentes,
  EXTRA_DIARIO_PASE,
  finDeTemporada,
  ivaIncluido,
  productoPorId,
  reembolsar,
  sku,
  type ReciboValido,
} from "./tienda.js";

let base: Base;

beforeAll(async () => {
  base = await baseEnMemoria();
  await migrar(base, await leerMigraciones());
}, 30_000);

afterAll(async () => {
  await base.cerrar();
});

const nuevoJugador = (nombre: string) =>
  comoServidor(base, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      "INSERT INTO jugadores (nombre) VALUES ($1) RETURNING id",
      [nombre],
    );
    return rows[0]!.id;
  });

let tx = 0;
const recibo = (producto: string, extra: Partial<ReciboValido> = {}): ReciboValido => ({
  tienda: "google",
  transaccion: `GPA.prueba-${++tx}`,
  sku: sku(productoPorId(producto)!),
  estado: "pagada",
  prueba: true,
  ...extra,
});

const AHORA = Date.UTC(2027, 1, 10, 15);
const m = <T>(fn: Parameters<typeof comoMonedas<T>>[1]) => comoMonedas(base, fn);

describe("precios", () => {
  it("muestra el total con el IVA dentro", () => {
    expect(ivaIncluido(4900)).toBe(782);
    expect(ivaIncluido(11900)).toBe(1900);
  });

  it("el pase dura hasta el fin del trimestre (hora de Colombia)", () => {
    expect(new Date(finDeTemporada(AHORA)).toISOString()).toBe("2027-04-01T05:00:00.000Z");
    expect(new Date(finDeTemporada(Date.UTC(2027, 10, 30))).toISOString()).toBe("2028-01-01T05:00:00.000Z");
  });

  it("todos los productos tienen sku de tienda", () => {
    expect(sku(productoPorId("monedas-1000")!)).toBe("tacazo_monedas_1000");
  });
});

describe("acreditar y reembolsar", () => {
  it("acredita monedas una sola vez por transacción", async () => {
    const j = await nuevoJugador("Compra");
    const r = recibo("monedas-1000");
    expect(await m((c) => acreditar(c, j, r, AHORA))).toBe("nueva");
    expect(await m((c) => acreditar(c, j, r, AHORA))).toBe("ya");
    expect(await m((c) => saldo(c, j))).toBe(1000);
  });

  it("no deja usar el recibo de otro", async () => {
    const a = await nuevoJugador("A");
    const b = await nuevoJugador("B");
    const r = recibo("monedas-3000");
    await m((c) => acreditar(c, a, r, AHORA));
    await expect(m((c) => acreditar(c, b, r, AHORA))).rejects.toThrow(CompraInvalida);
    expect(await m((c) => saldo(c, b))).toBe(0);
  });

  it("rechaza compras sin pagar o de productos que no existen", async () => {
    const j = await nuevoJugador("Pendiente");
    await expect(
      m((c) => acreditar(c, j, recibo("monedas-1000", { estado: "pendiente" }), AHORA)),
    ).rejects.toThrow(CompraInvalida);
    await expect(
      m((c) => acreditar(c, j, { ...recibo("monedas-1000"), sku: "tacazo_nada" }, AHORA)),
    ).rejects.toThrow(CompraInvalida);
  });

  it("al reembolsar quita las monedas que queden, sin dejar el saldo negativo", async () => {
    const j = await nuevoJugador("Reembolso");
    const r = recibo("monedas-1000");
    await m((c) => acreditar(c, j, r, AHORA));
    // Gasta 700 en la tienda de cosméticos.
    await m((c) =>
      mover(c, {
        clave: `gasto-prueba:${j}`,
        tipo: "compra",
        asientos: [
          { jugador: j, monto: -700 },
          { sistema: "tienda", monto: 700 },
        ],
      }),
    );
    expect(await m((c) => reembolsar(c, "google", r.transaccion))).toBe(true);
    expect(await m((c) => saldo(c, j))).toBe(0);
    expect(await m((c) => reembolsar(c, "google", r.transaccion))).toBe(false);
    // Un recibo reembolsado no se vuelve a acreditar.
    expect(await m((c) => acreditar(c, j, r, AHORA))).toBe("ya");
    expect(await m((c) => saldo(c, j))).toBe(0);
  });

  it("objetos, pase y sin anuncios se dan y se quitan", async () => {
    const j = await nuevoJugador("Cosas");
    const taco = recibo("taco-dorado");
    const pase = recibo("pase-temporada");
    const sin = recibo("sin-anuncios", { tienda: "apple" });
    for (const r of [taco, pase, sin]) await m((c) => acreditar(c, j, r, AHORA));
    expect(await m((c) => derechosVigentes(c, j, AHORA))).toEqual(["pase:2027-T1", "sin-anuncios"]);
    // El pase vence con la temporada; quitar anuncios no vence.
    expect(await m((c) => derechosVigentes(c, j, finDeTemporada(AHORA)))).toEqual(["sin-anuncios"]);
    const tiene = async () =>
      (
        await m((c) => c.query<{ objeto: string }>("SELECT objeto FROM inventario WHERE jugador = $1", [j]))
      ).rows.map((r) => r.objeto);
    expect(await tiene()).toContain("taco_dorado");

    await m((c) => reembolsar(c, "google", taco.transaccion));
    await m((c) => reembolsar(c, "apple", sin.transaccion));
    expect(await tiene()).not.toContain("taco_dorado");
    expect(await m((c) => derechosVigentes(c, j, AHORA))).toEqual(["pase:2027-T1"]);
  });

  it("el reembolso de una transacción desconocida no hace nada", async () => {
    expect(await m((c) => reembolsar(c, "apple", "no-existe"))).toBe(false);
  });
});

describe("tienda real por HTTP", () => {
  let app: FastifyInstance;
  let cerrada: FastifyInstance;
  const reembolsados: string[] = [];

  beforeAll(async () => {
    const comun = {
      base,
      secreto: randomBytes(24).toString("hex"),
      verificarCuenta: async () => null,
      verificarHumano: null,
      origenes: ["http://localhost:5173"],
      limite: 1000,
      ahora: () => AHORA,
    };
    app = await crearApi({
      ...comun,
      recibos: {
        async google(s, token) {
          if (token === "malo-malo-malo") throw new ReciboRechazado("Google no reconoce esa compra");
          return {
            tienda: "google",
            transaccion: `GPA.${token}`,
            sku: s,
            estado: token.startsWith("pend") ? "pendiente" : "pagada",
            prueba: true,
          };
        },
        async avisoGoogle(auth) {
          if (auth !== "Bearer bueno") throw new ReciboRechazado("Firma de Google inválida");
          const t = reembolsados.shift();
          return t ?? null;
        },
      },
    });
    cerrada = await crearApi(comun);
  });

  afterAll(async () => {
    await app.close();
    await cerrada.close();
  });

  const invitado = async (a: FastifyInstance, edad: "18+" | "14-17" = "18+") => {
    const r = await a.inject({
      method: "POST",
      url: "/invitados",
      payload: { nombre: "Cliente", acepta: { ...LEGAL, edad, autorizacion: true } },
    });
    expect(r.statusCode).toBe(201);
    return (r.json() as { token: string }).token;
  };
  const post = (a: FastifyInstance, url: string, token: string, payload: object) =>
    a.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${token}` } });

  it("cerrada si no hay tiendas configuradas", async () => {
    const r = await cerrada.inject({ method: "GET", url: "/tienda-real" });
    expect(r.json()).toEqual({ abierta: false, tiendas: { google: false, apple: false }, productos: [] });
    const t = await invitado(cerrada);
    const c = await post(cerrada, "/tienda-real/google", t, {
      sku: "tacazo_monedas_1000",
      token: "a".repeat(20),
    });
    expect(c.statusCode).toBe(404);
  });

  it("lista los productos con su precio total y el IVA", async () => {
    const r = (await app.inject({ method: "GET", url: "/tienda-real" })).json() as {
      abierta: boolean;
      productos: { sku: string; precioCop: number; ivaCop: number }[];
    };
    expect(r.abierta).toBe(true);
    expect(r.productos.find((p) => p.sku === "tacazo_monedas_1000")).toMatchObject({
      precioCop: 4900,
      ivaCop: 782,
    });
  });

  it("acredita, no repite y reembolsa por aviso", async () => {
    const t = await invitado(app);
    const compra = { sku: "tacazo_monedas_1000", token: "token-uno-de-prueba" };
    const r = await post(app, "/tienda-real/google", t, compra);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ resultado: "nueva", saldo: BIENVENIDA + 1000 });
    expect((await post(app, "/tienda-real/google", t, compra)).json()).toMatchObject({ resultado: "ya" });

    const compras = await app.inject({
      method: "GET",
      url: "/yo/compras",
      headers: { authorization: `Bearer ${t}` },
    });
    expect(compras.json()).toEqual([expect.objectContaining({ producto: "monedas-1000", precioCop: 4900 })]);

    const falso = await app.inject({ method: "POST", url: "/tienda-real/google/avisos", payload: {} });
    expect(falso.statusCode).toBe(402);
    reembolsados.push("GPA.token-uno-de-prueba");
    const aviso = await app.inject({
      method: "POST",
      url: "/tienda-real/google/avisos",
      payload: {},
      headers: { authorization: "Bearer bueno" },
    });
    expect(aviso.statusCode).toBe(204);
    const d = await app.inject({ method: "GET", url: "/monedas", headers: { authorization: `Bearer ${t}` } });
    expect((d.json() as { saldo: number }).saldo).toBe(BIENVENIDA);
  });

  it("rechaza recibos falsos, menores de edad y deja pendientes sin acreditar", async () => {
    const t = await invitado(app);
    const malo = await post(app, "/tienda-real/google", t, {
      sku: "tacazo_monedas_1000",
      token: "malo-malo-malo",
    });
    expect(malo.statusCode).toBe(402);
    const pend = await post(app, "/tienda-real/google", t, {
      sku: "tacazo_monedas_1000",
      token: "pendiente-123",
    });
    expect(pend.json()).toMatchObject({ resultado: "pendiente" });
    const otro = await post(app, "/tienda-real/google", t, {
      sku: "tacazo_nada",
      token: "token-de-prueba-2",
    });
    expect(otro.statusCode).toBe(409);

    const menor = await invitado(app, "14-17");
    const r = await post(app, "/tienda-real/google", menor, {
      sku: "tacazo_monedas_1000",
      token: "token-menor-123",
    });
    expect(r.statusCode).toBe(403);
  });

  it("el pase suma al premio diario", async () => {
    const t = await invitado(app);
    await post(app, "/tienda-real/google", t, { sku: "tacazo_pase_temporada", token: "token-pase-123" });
    const der = await app.inject({
      method: "GET",
      url: "/yo/derechos",
      headers: { authorization: `Bearer ${t}` },
    });
    expect(der.json()).toEqual({ derechos: ["pase:2027-T1"] });
    const d = await post(app, "/monedas/diario", t, {});
    expect(d.json()).toMatchObject({ extra: EXTRA_DIARIO_PASE });
    expect((d.json() as { monto: number }).monto).toBeGreaterThanOrEqual(PREMIO_DIARIO + EXTRA_DIARIO_PASE);
  });
});

describe("sin anuncios", () => {
  it("cobra el premio del anuncio sin verlo, con las mismas reglas", async () => {
    const app = await crearApi({
      base,
      secreto: randomBytes(24).toString("hex"),
      verificarCuenta: async () => null,
      verificarHumano: null,
      origenes: [],
      limite: 1000,
      recibos: {
        google: async (s, token) => ({
          tienda: "google",
          transaccion: token,
          sku: s,
          estado: "pagada",
          prueba: true,
        }),
      },
    });
    const r = await app.inject({
      method: "POST",
      url: "/invitados",
      payload: { nombre: "SinAnuncios", acepta: { ...LEGAL, edad: "18+" } },
    });
    const { token, jugador } = r.json() as { token: string; jugador: string };
    const post = (url: string, payload: object = {}) =>
      app.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${token}` } });
    expect((await post("/monedas/sin-anuncio")).statusCode).toBe(403);
    await post("/tienda-real/google", { sku: "tacazo_sin_anuncios", token: `sin-${jugador}` });
    // Con la bienvenida tiene saldo: no aplica.
    expect((await post("/monedas/sin-anuncio")).statusCode).toBe(409);
    await m((c) =>
      mover(c, {
        clave: `vaciar:${jugador}`,
        tipo: "ajuste",
        asientos: [
          { jugador, monto: -BIENVENIDA },
          { sistema: "emision", monto: BIENVENIDA },
        ],
      }),
    );
    const ok = await post("/monedas/sin-anuncio");
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as { saldo: number }).saldo).toBeGreaterThan(0);
    await app.close();
  });
});
