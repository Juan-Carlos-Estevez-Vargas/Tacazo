import { randomBytes } from "node:crypto";
import { firmarInvitado } from "@tacazo/api/cuentas";
import { comoServidor, type Base } from "@tacazo/api/db";
import { leerMigraciones, migrar } from "@tacazo/api/migrar";
import { comoMonedas, darBienvenida, saldo } from "@tacazo/api/monedas";
import { datosPg } from "@tacazo/api/partidas";
import { baseEnMemoria } from "@tacazo/api/prueba-db";
import type { MensajeServidor } from "@tacazo/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Conexion, Reloj } from "./sala.js";
import { ServidorPartidas } from "./servidor.js";
import { INSCRITO_SIN_VER_MS, PLAZO_LLAVE_MS } from "./torneos.js";

/** Un miércoles a media mañana: sin eventos que den bonos, para que los saldos cuadren. */
const SIN_EVENTO = () => Date.UTC(2026, 0, 7, 15);

class RelojFalso implements Reloj {
  t = 1_000_000;
  private tareas: { en: number; fn: () => void; vivo: boolean }[] = [];
  ahora = () => this.t;
  programar(ms: number, fn: () => void) {
    const tarea = { en: this.t + ms, fn, vivo: true };
    this.tareas.push(tarea);
    return () => {
      tarea.vivo = false;
    };
  }
  avanzar(ms: number) {
    const fin = this.t + ms;
    for (;;) {
      const prox = this.tareas.filter((x) => x.vivo && x.en <= fin).sort((a, b) => a.en - b.en)[0];
      if (!prox) break;
      this.t = prox.en;
      prox.vivo = false;
      prox.fn();
    }
    this.t = fin;
  }
}

const conexion = (): Conexion & { recibidos: MensajeServidor[] } => {
  const recibidos: MensajeServidor[] = [];
  return { recibidos, enviar: (m) => recibidos.push(m), cerrar: () => undefined };
};

// Clave al azar en cada corrida: ninguna clave queda escrita en el repo.
const SECRETO = randomBytes(24).toString("hex");
let base: Base;
let servidor: ServidorPartidas;
let url: string;
const reloj = new RelojFalso();

const nuevoJugador = (nombre: string, region = "sa") =>
  comoServidor(base, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      "INSERT INTO jugadores (nombre, region) VALUES ($1, $2) RETURNING id",
      [nombre, region],
    );
    const id = rows[0]!.id;
    return { id, token: firmarInvitado(id, Date.now() + 3_600_000 + reloj.t, SECRETO) };
  }).then(async (j) => {
    await comoMonedas(base, (c) => darBienvenida(c, j.id));
    return j;
  });

const saldoDe = (j: string) => comoMonedas(base, (c) => saldo(c, j));
const torneo = (metodo: "GET" | "POST" | "DELETE", token?: string, cuerpo?: unknown) =>
  fetch(`${url}/torneo`, {
    method: metodo,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  });

beforeAll(async () => {
  base = await baseEnMemoria();
  await migrar(base, await leerMigraciones());
  servidor = new ServidorPartidas({
    secreto: SECRETO,
    origenes: [],
    reloj,
    datos: datosPg(base, SIN_EVENTO),
  });
  url = `http://127.0.0.1:${await servidor.escuchar(0, "127.0.0.1")}`;
}, 30_000);

afterAll(async () => {
  await servidor.cerrar();
  await base.cerrar();
});

const esperar = () => Promise.all([...servidor.torneos!.pendientes]);

interface Estado {
  estado: string;
  inscritos?: number;
  partida?: { sala: string; jugador: 0 | 1; token: string; rival: string } | null;
  eliminado?: boolean;
  puesto?: 1 | 2 | null;
  premio?: number;
  motivo?: string;
  cuadro?: { a: string | null; b: string | null; ganador: string | null }[][];
}
const estado = async (token: string) => (await (await torneo("GET", token)).json()) as Estado;

describe("torneos", () => {
  it("lista los formatos con entrada y premios", async () => {
    const r = (await (await fetch(`${url}/torneos?modo=bola9`)).json()) as {
      disponibles: boolean;
      formatos: { id: string; entrada: number; premios: number[] }[];
    };
    expect(r.disponibles).toBe(true);
    expect(r.formatos.find((f) => f.id === "barrio-8")).toMatchObject({ entrada: 50, premios: [240, 110] });
  });

  it("pide sesión y formato válido", async () => {
    expect((await torneo("POST", undefined, { modo: "bola8", formato: "barrio-8" })).status).toBe(401);
    const { token } = await nuevoJugador("Nadie");
    expect((await torneo("POST", token, { modo: "bola8", formato: "mundial" })).status).toBe(400);
  });

  it("salir antes de empezar devuelve la entrada y no deja volver al mismo torneo", async () => {
    const j = await nuevoJugador("Sale");
    const r = await torneo("POST", j.token, { modo: "snooker", formato: "barrio-8" });
    expect(((await r.json()) as Estado).estado).toBe("inscripcion");
    expect(await saldoDe(j.id)).toBe(450);
    await torneo("DELETE", j.token);
    await esperar();
    expect(await saldoDe(j.id)).toBe(500);
    expect((await torneo("POST", j.token, { modo: "snooker", formato: "barrio-8" })).status).toBe(409);
  });

  it("quien deja de preguntar sale con su entrada devuelta", async () => {
    const j = await nuevoJugador("Dormido");
    await torneo("POST", j.token, { modo: "tresbandas", formato: "barrio-8" });
    reloj.avanzar(INSCRITO_SIN_VER_MS + 1000);
    servidor.emparejar();
    await esperar();
    expect(await saldoDe(j.id)).toBe(500);
    const e = await estado(j.token);
    expect(e.estado).toBe("nada");
    expect(e.motivo).toMatch(/devolvimos/);
  });

  it("8 jugadores: cuadro, llaves por no presentarse, premios una sola vez y torneo guardado", async () => {
    const js = [];
    for (let i = 0; i < 8; i++) js.push(await nuevoJugador(`T${i}`));
    for (const j of js) {
      const r = await torneo("POST", j.token, { modo: "bola9", formato: "barrio-8" });
      expect(r.status).toBe(200);
    }
    await esperar();
    servidor.emparejar();
    const antes = await Promise.all(js.map((j) => estado(j.token)));
    expect(antes.every((e) => e.estado === "jugando" && e.partida)).toBe(true);
    for (const j of js) expect(await saldoDe(j.id)).toBe(450);

    // En cada llave solo se conecta la silla 0: gana por no presentación del rival.
    for (let ronda = 0; ronda < 3; ronda++) {
      const estados = await Promise.all(js.map((j) => estado(j.token)));
      for (const e of estados) {
        if (!e.partida || e.partida.jugador !== 0) continue;
        servidor.salas.get(e.partida.sala)!.conectar(0, conexion());
      }
      reloj.avanzar(PLAZO_LLAVE_MS + 1000);
      await esperar();
    }
    const fin = await Promise.all(js.map((j) => estado(j.token)));
    expect(fin.every((e) => e.estado === "terminado")).toBe(true);
    const primero = js[fin.findIndex((e) => e.puesto === 1)]!;
    const segundo = js[fin.findIndex((e) => e.puesto === 2)]!;
    expect(await saldoDe(primero.id)).toBe(450 + 240);
    expect(await saldoDe(segundo.id)).toBe(450 + 110);
    expect(fin.filter((e) => e.eliminado).length).toBe(7);
    // Los nombres van en el cuadro; los ids nunca.
    expect(JSON.stringify(fin[0]!.cuadro)).not.toContain(js[0]!.id);

    const filas = await comoServidor(base, async (c) => {
      const t = await c.query<{ campeon: string; jugadores: string[] }>(
        "SELECT campeon, jugadores FROM torneos",
      );
      const p = await c.query<{ n: string }>(
        "SELECT count(*) AS n FROM partidas WHERE sala LIKE 'torneo-%' AND NOT clasificatoria",
      );
      return { t: t.rows, n: Number(p.rows[0]!.n) };
    });
    expect(filas.t).toHaveLength(1);
    expect(filas.t[0]!.campeon).toBe(primero.id);
    expect(filas.n).toBe(7);
    // Ningún rating se movió.
    const ratings = await comoServidor(base, async (c) => (await c.query("SELECT * FROM ratings")).rows);
    expect(ratings).toHaveLength(0);
  }, 60_000);
});
