import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comoJugador, comoServidor, type Base } from "./db.js";
import { cobrados, cobrarLogro, logroPorId, medir, progreso } from "./logros.js";
import { leerMigraciones, migrar } from "./migrar.js";
import { comoMonedas, saldo } from "./monedas.js";
import { baseEnMemoria } from "./prueba-db.js";
import { registrarPartida } from "./ranking.js";
import { compartirPartida, crearClub } from "./social.js";

let base: Base;

const nuevoJugador = (nombre: string) =>
  comoServidor(base, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      "INSERT INTO jugadores (nombre) VALUES ($1) RETURNING id",
      [nombre],
    );
    return rows[0]!.id;
  });

beforeAll(async () => {
  base = await baseEnMemoria();
  await migrar(base, await leerMigraciones());
}, 30_000);

afterAll(() => base.cerrar());

describe("logros", () => {
  it("mide el progreso y paga cada logro una sola vez", async () => {
    const [a, b] = [await nuevoJugador("Lina"), await nuevoJugador("Mario")];
    const p = await comoServidor(
      base,
      async (c) =>
        (
          await registrarPartida(c, {
            modo: "bola9",
            sala: "barrio",
            a,
            b,
            ganador: a,
            motivo: null,
            clasificatoria: true,
            motor: 2,
            repeticion: { formato: 1 },
          })
        ).id,
    );
    await comoJugador(base, a, (c) => compartirPartida(c, p));
    await comoJugador(base, a, (c) => crearClub(c, a, "Las Lisas"));
    const m = await comoJugador(base, a, (c) => medir(c, a));
    expect(m).toEqual({
      victorias: 1,
      partidas: 1,
      modos: 1,
      torneos: 0,
      amigos: 0,
      club: 1,
      compartidas: 1,
    });
    const lista = progreso(m, await comoMonedas(base, (c) => cobrados(c, a)));
    expect(lista.filter((l) => l.logrado).map((l) => l.id)).toEqual([
      "primera-victoria",
      "en-club",
      "compartir",
    ]);
    expect(lista.find((l) => l.id === "diez-victorias")).toMatchObject({
      valor: 1,
      meta: 10,
      logrado: false,
    });
    // Mario perdió: no tiene la primera victoria.
    expect((await comoJugador(base, b, (c) => medir(c, b))).victorias).toBe(0);

    const l = logroPorId("primera-victoria")!;
    expect(await comoMonedas(base, (c) => cobrarLogro(c, a, l))).toBe(true);
    expect(await comoMonedas(base, (c) => cobrarLogro(c, a, l))).toBe(false);
    expect(await comoMonedas(base, (c) => saldo(c, a))).toBe(l.premio);
    expect([...(await comoMonedas(base, (c) => cobrados(c, a)))]).toEqual(["primera-victoria"]);
  });
});
