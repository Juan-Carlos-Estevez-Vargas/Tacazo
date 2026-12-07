import { describe, expect, it } from "vitest";
import type { Sancion } from "./cuenta.js";
import { apelable } from "./historial.js";

const s = (o: Partial<Sancion>): Sancion => ({
  id: "x",
  nivel: 2,
  motivo: "Tiempos de máquina",
  desde: "2026-12-01T00:00:00Z",
  hasta: null,
  apelacion_estado: null,
  levantada: false,
  ...o,
});
const DIA = 86_400_000;
const desde = Date.parse("2026-12-01T00:00:00Z");

describe("apelaciones", () => {
  it("se apela una vez, dentro de 14 días, si sigue vigente", () => {
    expect(apelable(s({}), desde + 13 * DIA)).toBe(true);
    expect(apelable(s({}), desde + 15 * DIA)).toBe(false);
    expect(apelable(s({ apelacion_estado: "pendiente" }), desde + DIA)).toBe(false);
    expect(apelable(s({ levantada: true }), desde + DIA)).toBe(false);
  });
});
