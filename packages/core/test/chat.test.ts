import { describe, expect, it } from "vitest";
import { FRASES, MAX_CHAT, esFrase, limpiarChat, normalizar } from "../src/chat.js";

describe("chat", () => {
  it("deja pasar mensajes normales en los tres idiomas", () => {
    for (const t of [
      "¡Buen tiro!",
      "Qué partida tan buena, conocer gente así da gusto",
      "Nice shot, good game",
      "Boa partida, obrigado",
      "Vamos a la revancha a las 8",
      "Tengo 2 bolas más que tú",
      "Me como una pera en la noche",
    ])
      expect(limpiarChat(t)).toBe(t);
  });

  it("tapa groserías aunque se disfracen", () => {
    expect(limpiarChat("eres un idiota")).toBe("eres un ******");
    expect(limpiarChat("IDI0TAAA")).toBe("********");
    expect(limpiarChat("hp gonorrea")).toBe("hp ********");
    expect(limpiarChat("p u t a")).toBe("*******");
    expect(limpiarChat("p.u.t.o")).toBe("*******");
    expect(limpiarChat("what the fuuuck")).toBe("what the ******");
    expect(limpiarChat("sh1t")).toBe("****");
    expect(limpiarChat("vai se foder")).toBe("vai se *****");
    expect(limpiarChat("Zórrás")).toBe("******");
  });

  it("no deja pasar enlaces, correos ni teléfonos", () => {
    expect(limpiarChat("entra a https://estafa.example/x")).toBe(`entra a ${"*".repeat(24)}`);
    expect(limpiarChat("www.algo.com")).not.toContain("algo");
    expect(limpiarChat("visita monedasgratis.com ya")).not.toContain("monedasgratis");
    expect(limpiarChat("escríbeme a ana@correo.co")).not.toContain("ana@");
    expect(limpiarChat("llámame 300 123 4567")).not.toMatch(/\d{3}/);
    expect(limpiarChat("+57 3001234567")).not.toMatch(/\d{4}/);
  });

  it("recorta, quita invisibles y descarta lo vacío", () => {
    expect(limpiarChat("   ")).toBeNull();
    expect(limpiarChat("​​")).toBeNull();
    expect(limpiarChat("a\u0000b‮c")).toBe("abc");
    expect([...limpiarChat("á".repeat(200))!]).toHaveLength(MAX_CHAT);
    expect(limpiarChat("hola    mundo\n\nya")).toBe("hola mundo ya");
  });

  it("normaliza y reconoce las frases rápidas", () => {
    expect(normalizar("ÁRBOOOL")).toBe("arbol");
    expect(FRASES.every(esFrase)).toBe(true);
    expect(esFrase("insulto")).toBe(false);
    expect(esFrase(3)).toBe(false);
  });
});
