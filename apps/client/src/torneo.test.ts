import { describe, expect, it } from "vitest";
import { nombreRonda } from "./torneo.js";

describe("torneo", () => {
  it("nombra las rondas desde la final", () => {
    expect(nombreRonda(2, 3)).toBe("Final");
    expect(nombreRonda(1, 3)).toBe("Semifinal");
    expect(nombreRonda(0, 3)).toBe("Cuartos");
    expect(nombreRonda(0, 4)).toBe("Octavos");
  });
});
