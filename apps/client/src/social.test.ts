import { describe, expect, it } from "vitest";
import { enlaceMirar, enlaceRepeticion } from "./social.js";

describe("enlaces sociales", () => {
  it("arma enlaces de repetición y de espectador escapando el id", () => {
    expect(enlaceRepeticion("abc-1", "https://tacazo.app/")).toBe("https://tacazo.app/?repeticion=abc-1");
    expect(enlaceMirar("a/b", "https://tacazo.app/")).toBe("https://tacazo.app/?mirar=a%2Fb");
  });
});
