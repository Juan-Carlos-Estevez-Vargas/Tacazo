import { describe, expect, it } from "vitest";
import { bloqueValido } from "./nativo.js";

describe("puente nativo", () => {
  it("solo acepta ids de bloque de AdMob bien formados", () => {
    expect(bloqueValido("")).toBeNull();
    expect(bloqueValido("ca-app-pub-1234567890123456/9876543210")).toBe(
      "ca-app-pub-1234567890123456/9876543210",
    );
    expect(bloqueValido("ca-app-pub-1234567890123456~9876543210")).toBeNull();
    expect(bloqueValido("javascript:alert(1)")).toBeNull();
  });
});
