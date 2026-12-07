import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comoJugador, comoServidor, type Base } from "./db.js";
import { leerMigraciones, migrar } from "./migrar.js";
import { baseEnMemoria } from "./prueba-db.js";
import { registrarPartida } from "./ranking.js";
import {
  amigos,
  cerrarTemporadaSiToca,
  compartirPartida,
  crearClub,
  miClub,
  pedirAmistad,
  quitarAmistad,
  reinicioSuave,
  repeticionCompartida,
  salirClub,
  tablaClubes,
  tablaTemporada,
  temporadaAnterior,
  temporadaDe,
  temporadas,
  unirseClub,
} from "./social.js";

let base: Base;

const nuevoJugador = (nombre: string) =>
  comoServidor(base, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      "INSERT INTO jugadores (nombre) VALUES ($1) RETURNING id",
      [nombre],
    );
    return rows[0]!.id;
  });

const codigoDe = (id: string) => comoJugador(base, id, async (c) => (await amigos(c, id)).codigo!);

const jugar = (a: string, b: string) =>
  comoServidor(
    base,
    async (c) =>
      (
        await registrarPartida(c, {
          modo: "bola8",
          sala: "barrio",
          a,
          b,
          ganador: a,
          motivo: null,
          clasificatoria: true,
          motor: 2,
          repeticion: { formato: 1, entradas: [], chat: [{ jugador: 0, texto: "hola", entrada: 0 }] },
        })
      ).id,
  );

beforeAll(async () => {
  base = await baseEnMemoria();
  await migrar(base, await leerMigraciones());
}, 30_000);

afterAll(() => base.cerrar());

describe("temporadas", () => {
  it("son trimestres en hora de Colombia", () => {
    expect(temporadaDe(Date.UTC(2027, 0, 1, 4, 59))).toBe("2026-T4");
    expect(temporadaDe(Date.UTC(2027, 0, 1, 5, 0))).toBe("2027-T1");
    expect(temporadaDe(Date.UTC(2027, 6, 15))).toBe("2027-T3");
    expect(temporadaAnterior("2027-T1")).toBe("2026-T4");
    expect(temporadaAnterior("2027-T3")).toBe("2027-T2");
  });

  it("el reinicio suave acerca a 1500 y sube la incertidumbre", () => {
    expect(reinicioSuave(1900, 60)).toEqual({ r: 1700, rd: 140 });
    expect(reinicioSuave(1100, 300)).toEqual({ r: 1300, rd: 350 });
  });

  it("cierra una vez, guarda la tabla y reinicia ratings", async () => {
    const [a, b] = [await nuevoJugador("Tina"), await nuevoJugador("Toño")];
    for (let i = 0; i < 3; i++) await jugar(a, b);
    const t4 = Date.UTC(2026, 11, 7);
    // Primera vez: solo anota el punto de partida.
    expect(await comoServidor(base, (c) => cerrarTemporadaSiToca(c, t4, 1))).toBeNull();
    const antes = await comoServidor(
      base,
      async (c) =>
        (await c.query<{ r: number }>("SELECT r FROM ratings WHERE jugador = $1 AND modo = 'bola8'", [a]))
          .rows[0]!.r,
    );
    const t1 = Date.UTC(2027, 1, 1);
    expect(await comoServidor(base, (c) => cerrarTemporadaSiToca(c, t1, 1))).toBe("2026-T4");
    expect(await comoServidor(base, (c) => cerrarTemporadaSiToca(c, t1, 1))).toBeNull();
    const despues = await comoServidor(
      base,
      async (c) =>
        (await c.query<{ r: number }>("SELECT r FROM ratings WHERE jugador = $1 AND modo = 'bola8'", [a]))
          .rows[0]!.r,
    );
    expect(despues).toBeCloseTo(1500 + (antes - 1500) / 2, 6);
    const tabla = await comoJugador(base, null, (c) => tablaTemporada(c, "2026-T4", "bola8"));
    expect(tabla.map((f) => (f as { nombre: string }).nombre)).toContain("Tina");
    const mias = await comoJugador(base, a, (c) => temporadas(c, a));
    expect(mias[0]!.id).toBe("2026-T4");
    expect(mias[0]!.mias[0]).toMatchObject({ modo: "bola8", puesto: 1 });
    await expect(comoJugador(base, null, (c) => tablaTemporada(c, "2026-T4", "piramide"))).rejects.toThrow(
      /Modo inválido/,
    );
  });
});

describe("amigos", () => {
  it("la amistad necesita que los dos la pidan", async () => {
    const [a, b] = [await nuevoJugador("Ana"), await nuevoJugador("Beto")];
    const [ca, cb] = [await codigoDe(a), await codigoDe(b)];
    expect(ca).toMatch(/^[0-9A-F]{8}$/);
    expect(await comoJugador(base, a, (c) => pedirAmistad(c, a, cb.toLowerCase()))).toBe("enviada");
    const deB = await comoJugador(base, b, (c) => amigos(c, b));
    expect(deB.recibidas.map((x) => x.nombre)).toEqual(["Ana"]);
    expect(await comoJugador(base, b, (c) => pedirAmistad(c, b, ca))).toBe("amigos");
    const deA = await comoJugador(base, a, (c) => amigos(c, a));
    expect(deA.amigos.map((x) => x.nombre)).toEqual(["Beto"]);
    expect(deA.enviadas).toEqual([]);
    await expect(comoJugador(base, a, (c) => pedirAmistad(c, a, cb))).rejects.toThrow(/Ya son amigos/);
    await expect(comoJugador(base, a, (c) => pedirAmistad(c, a, ca))).rejects.toThrow(/es el tuyo/);
    await expect(comoJugador(base, a, (c) => pedirAmistad(c, a, "00000000"))).rejects.toThrow(
      /ningún jugador/,
    );
    await comoJugador(base, b, (c) => quitarAmistad(c, b, ca));
    expect((await comoJugador(base, a, (c) => amigos(c, a))).amigos).toEqual([]);
  });

  it("nadie se agrega como amigo sin solicitud", async () => {
    const [a, b] = [await nuevoJugador("Caro"), await nuevoJugador("Dani")];
    const [x, y] = a < b ? [a, b] : [b, a];
    await expect(
      comoJugador(base, a, (c) => c.query("INSERT INTO amistades (a, b) VALUES ($1, $2)", [x, y])),
    ).rejects.toThrow(/row-level security/);
    // Tampoco se inventa una solicitud a nombre de otro.
    await expect(
      comoJugador(base, a, (c) =>
        c.query("INSERT INTO solicitudes_amistad (de, para) VALUES ($1, $2)", [b, a]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("clubes", () => {
  it("crear, unirse, ceder y cerrar", async () => {
    const [a, b, d] = [await nuevoJugador("Eva"), await nuevoJugador("Fito"), await nuevoJugador("Gabo")];
    await jugar(a, b);
    const { codigo } = await comoJugador(base, a, (c) => crearClub(c, a, "  Los Tacos "));
    expect(codigo).toMatch(/^[0-9A-F]{6}$/);
    await expect(comoJugador(base, d, (c) => crearClub(c, d, "los tacos"))).rejects.toThrow(/ya existe/);
    await expect(comoJugador(base, d, (c) => crearClub(c, d, "ab"))).rejects.toThrow(/3 a 24/);
    await comoJugador(base, b, (c) => unirseClub(c, b, codigo.toLowerCase()));
    await expect(comoJugador(base, b, (c) => unirseClub(c, b, codigo))).rejects.toThrow(/Ya estás/);
    const club = await comoJugador(base, b, (c) => miClub(c, b));
    expect(club).toMatchObject({ nombre: "Los Tacos", soyDueno: false });
    expect(club!.miembros).toHaveLength(2);
    const tabla = await comoJugador(base, null, (c) => tablaClubes(c, "bola8"));
    expect(tabla).toContainEqual(expect.objectContaining({ nombre: "Los Tacos", miembros: 2 }));
    // Un miembro no cierra el club ajeno.
    await comoJugador(base, b, (c) => c.query("DELETE FROM clubes WHERE codigo = $1", [codigo]));
    expect(await comoJugador(base, a, (c) => miClub(c, a))).not.toBeNull();
    // El dueño sale: el club pasa a Fito.
    await comoJugador(base, a, (c) => salirClub(c, a));
    expect(await comoJugador(base, a, (c) => miClub(c, a))).toBeNull();
    expect(await comoJugador(base, b, (c) => miClub(c, b))).toMatchObject({ soyDueno: true });
    // Fito sale y el club se cierra.
    await comoJugador(base, b, (c) => salirClub(c, b));
    await expect(comoJugador(base, d, (c) => unirseClub(c, d, codigo))).rejects.toThrow(/ningún club/);
  });
});

describe("repeticiones compartidas", () => {
  it("solo quien jugó la comparte, y entonces cualquiera la ve", async () => {
    const [a, b, d] = [await nuevoJugador("Hugo"), await nuevoJugador("Iris"), await nuevoJugador("Juan")];
    const p = await jugar(a, b);
    expect(await comoJugador(base, null, (c) => repeticionCompartida(c, p))).toBeNull();
    expect(await comoJugador(base, d, (c) => compartirPartida(c, p))).toBe(false);
    expect(await comoJugador(base, b, (c) => compartirPartida(c, p))).toBe(true);
    const r = await comoJugador(base, null, (c) => repeticionCompartida(c, p));
    expect(r).toMatchObject({ modo: "bola8", repeticion: { formato: 1 } });
    // El chat se guarda para moderación pero no se publica.
    expect((r!.repeticion as { chat?: unknown }).chat).toBeUndefined();
  });
});
