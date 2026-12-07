import { ENGINE_VERSION } from "@tacazo/core";
import { crearAlertas, vigilarProceso } from "./alertas.js";
import { crearApi } from "./app.js";
import { turnstile, verificadorNeon } from "./cuentas.js";
import { basePg } from "./db.js";
import { verificadorApple, verificadorGoogle, type VerificadorRecibos } from "./recibos.js";

const env = process.env;
const produccion = env.NODE_ENV === "production";
const falta = (k: string) => {
  console.error(`Falta la variable ${k}`);
  process.exit(1);
};

const url = env.DATABASE_URL ?? falta("DATABASE_URL");
const neonAuth = env.NEON_AUTH_URL ?? falta("NEON_AUTH_URL");
const secreto = env.TACAZO_SECRETO ?? (produccion ? falta("TACAZO_SECRETO") : "solo-para-desarrollo");
if (produccion && !env.TURNSTILE_SECRETO) falta("TURNSTILE_SECRETO");

const alertar = crearAlertas({ servicio: "api", webhook: env.TACAZO_ALERTAS_WEBHOOK });
vigilarProceso(alertar);

/**
 * Tienda con dinero real: apagada salvo TACAZO_TIENDA_REAL=1, y cada tienda
 * solo se abre si están sus variables (ver docs/ECONOMIA.md).
 */
function recibos(): VerificadorRecibos | undefined {
  if (env.TACAZO_TIENDA_REAL !== "1") return undefined;
  const v: VerificadorRecibos = {};
  if (env.PLAY_PAQUETE && env.PLAY_CUENTA_SERVICIO) {
    const cuenta = JSON.parse(Buffer.from(env.PLAY_CUENTA_SERVICIO, "base64").toString("utf8")) as {
      client_email: string;
      private_key: string;
    };
    Object.assign(
      v,
      verificadorGoogle({
        paquete: env.PLAY_PAQUETE,
        cuentaServicio: cuenta,
        audienciaAvisos: env.PLAY_AVISOS_AUDIENCIA,
        correoAvisos: env.PLAY_AVISOS_CORREO,
      }),
    );
  }
  if (env.APPLE_BUNDLE && env.APPLE_RAIZ_SHA256)
    Object.assign(
      v,
      verificadorApple({
        bundle: env.APPLE_BUNDLE,
        raizSha256: env.APPLE_RAIZ_SHA256,
        aceptarSandbox: env.APPLE_ACEPTAR_SANDBOX === "1",
      }),
    );
  if (!v.google && !v.apple) console.warn("TACAZO_TIENDA_REAL=1 pero no hay ninguna tienda configurada");
  return v;
}

const app = await crearApi({
  recibos: recibos(),
  alertar,
  base: await basePg(url!),
  secreto: secreto!,
  verificarCuenta: verificadorNeon(neonAuth!),
  verificarHumano: env.TURNSTILE_SECRETO ? turnstile(env.TURNSTILE_SECRETO) : null,
  origenes: (env.TACAZO_ORIGENES ?? "http://localhost:5173").split(",").map((s) => s.trim()),
});
const puerto = Number(env.PUERTO ?? 3000);
await app.listen({ port: puerto, host: "0.0.0.0" });
console.log(`API Tacazo en :${puerto} · motor v${ENGINE_VERSION}`);
