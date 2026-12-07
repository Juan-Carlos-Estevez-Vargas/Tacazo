// Pruebas del llenado de metas al compilar el cliente: node --test "scripts/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { llenarMetas, METAS } from "../apps/client/metas.mjs";

const html = readFileSync(new URL("../apps/client/index.html", import.meta.url), "utf8");

test("cada meta pública existe en el HTML", () => {
  for (const nombre of Object.keys(METAS)) assert.match(html, new RegExp(`<meta name="${nombre}" content=""`));
});

test("llena solo las variables definidas y escapa el valor", () => {
  const out = llenarMetas(html, { TACAZO_URL_API: "https://api.x.app", TACAZO_TURNSTILE_SITIO: '"><script>' });
  assert.match(out, /<meta name="tacazo-api" content="https:\/\/api.x.app"/);
  assert.match(out, /<meta name="tacazo-servidor" content=""/);
  assert.doesNotMatch(out, /"><script>/);
});
