import { execFileSync } from "node:child_process";
import { generateKeyPairSync, X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CompactSign, createLocalJWKSet, exportJWK, generateKeyPair, importPKCS8, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReciboRechazado, verificadorApple, verificadorGoogle, verificarJwsApple } from "./recibos.js";

/**
 * Cadena de certificados de prueba con la misma forma que la de Apple (raíz,
 * intermedio y hoja ES256 con los OID de la App Store). Se genera en cada
 * corrida con openssl: ninguna clave queda en el repo.
 */
let dir: string;
let cadena: { raiz: string; intermedio: string; hoja: string; claveHoja: string; huella: string };
let ajena: typeof cadena;

function generarCadena(nombre: string, oids = true): typeof cadena {
  const ssl = (...a: string[]) => execFileSync("openssl", a, { cwd: dir, stdio: "pipe" });
  const p = (f: string) => join(dir, `${nombre}-${f}`);
  const ec = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];
  ssl(
    "req",
    "-x509",
    ...ec,
    "-keyout",
    p("raiz.key"),
    "-out",
    p("raiz.pem"),
    "-days",
    "30",
    "-subj",
    "/CN=Raiz",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
  );
  const firmar = (hijo: string, padre: string, ext: string, serie: string) => {
    ssl("req", "-new", ...ec, "-keyout", p(`${hijo}.key`), "-out", p(`${hijo}.csr`), "-subj", `/CN=${hijo}`);
    writeFileSync(p(`${hijo}.ext`), ext);
    ssl(
      "x509",
      "-req",
      "-in",
      p(`${hijo}.csr`),
      "-CA",
      p(`${padre}.pem`),
      "-CAkey",
      p(`${padre}.key`),
      "-set_serial",
      serie,
      "-days",
      "30",
      "-out",
      p(`${hijo}.pem`),
      "-extfile",
      p(`${hijo}.ext`),
    );
  };
  firmar(
    "intermedio",
    "raiz",
    `basicConstraints=critical,CA:TRUE\n${oids ? "1.2.840.113635.100.6.2.1=ASN1:NULL\n" : ""}`,
    "2",
  );
  firmar(
    "hoja",
    "intermedio",
    `basicConstraints=CA:FALSE\n${oids ? "1.2.840.113635.100.6.11.1=ASN1:NULL\n" : ""}`,
    "3",
  );
  const der = (f: string) => new X509Certificate(readFileSync(p(f))).raw.toString("base64");
  return {
    raiz: der("raiz.pem"),
    intermedio: der("intermedio.pem"),
    hoja: der("hoja.pem"),
    claveHoja: readFileSync(p("hoja.key"), "utf8"),
    huella: new X509Certificate(readFileSync(p("raiz.pem"))).fingerprint256,
  };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "tacazo-recibos-"));
  cadena = generarCadena("buena");
  ajena = generarCadena("ajena", false);
}, 30_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function jws(datos: object, c = cadena, x5c = [c.hoja, c.intermedio, c.raiz]): Promise<string> {
  const clave = await importPKCS8(c.claveHoja, "ES256");
  return new CompactSign(new TextEncoder().encode(JSON.stringify(datos)))
    .setProtectedHeader({ alg: "ES256", x5c })
    .sign(clave);
}

const transaccion = (extra: object = {}) => ({
  transactionId: "2000000123",
  productId: "tacazo_monedas_1000",
  bundleId: "app.tacazo",
  environment: "Production",
  ...extra,
});

describe("App Store", () => {
  const opciones = () => ({ bundle: "app.tacazo", raizSha256: cadena.huella });

  it("acepta una transacción firmada por la cadena fijada", async () => {
    const v = verificadorApple(opciones());
    expect(await v.apple(await jws(transaccion()))).toEqual({
      tienda: "apple",
      transaccion: "2000000123",
      sku: "tacazo_monedas_1000",
      estado: "pagada",
      prueba: false,
    });
  });

  it("rechaza otra raíz, otra app, sandbox y firmas cambiadas", async () => {
    const v = verificadorApple(opciones());
    await expect(v.apple(await jws(transaccion(), ajena))).rejects.toThrow("no viene de Apple");
    await expect(v.apple(await jws(transaccion({ bundleId: "otra.app" })))).rejects.toThrow("otra app");
    await expect(v.apple(await jws(transaccion({ environment: "Sandbox" })))).rejects.toThrow("prueba");
    const bueno = await jws(transaccion());
    const [h, , f] = bueno.split(".");
    const cambiado = `${h}.${Buffer.from(JSON.stringify(transaccion({ productId: "tacazo_monedas_7000" }))).toString("base64url")}.${f}`;
    await expect(v.apple(cambiado)).rejects.toThrow("Firma de Apple inválida");
    await expect(v.apple("no.es.jws")).rejects.toThrow(ReciboRechazado);
    // Sandbox solo si se pide.
    const sandbox = verificadorApple({ ...opciones(), aceptarSandbox: true });
    expect((await sandbox.apple(await jws(transaccion({ environment: "Sandbox" })))).prueba).toBe(true);
  });

  it("exige los OID de la App Store aunque la raíz coincida", async () => {
    const sinOid = { bundle: "app.tacazo", raizSha256: ajena.huella };
    await expect(verificarJwsApple(await jws(transaccion(), ajena), sinOid)).rejects.toThrow(
      "no es de la App Store",
    );
  });

  it("rechaza certificados vencidos", async () => {
    const v = verificadorApple({ ...opciones(), ahora: () => Date.now() + 90 * 86_400_000 });
    await expect(v.apple(await jws(transaccion()))).rejects.toThrow("vencido");
  });

  it("lee los avisos de reembolso", async () => {
    const v = verificadorApple(opciones());
    const aviso = async (tipo: string) =>
      v.avisoApple(
        await jws({
          notificationType: tipo,
          data: {
            bundleId: "app.tacazo",
            signedTransactionInfo: await jws(transaccion({ revocationDate: 1 })),
          },
        }),
      );
    expect(await aviso("REFUND")).toBe("2000000123");
    expect(await aviso("CONSUMPTION_REQUEST")).toBeNull();
  });
});

describe("Google Play", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cuentaServicio = {
    client_email: "tacazo@proyecto.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };

  function tiendaFalsa(compra: object) {
    const llamadas: string[] = [];
    const fetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      llamadas.push(`${init?.method ?? "GET"} ${u}`);
      if (u.startsWith("https://oauth2.googleapis.com/token"))
        return Response.json({ access_token: "acceso", expires_in: 3600 });
      if (u.includes("/tokens/desconocido")) return new Response("", { status: 404 });
      if (init?.method === "POST") return new Response(null, { status: 204 });
      return Response.json(compra);
    }) as typeof globalThis.fetch;
    return { fetch, llamadas };
  }

  it("valida y consume monedas; solo pide el token de acceso una vez", async () => {
    const t = tiendaFalsa({ purchaseState: 0, orderId: "GPA.1", consumptionState: 0, purchaseType: 0 });
    const v = verificadorGoogle({ paquete: "app.tacazo", cuentaServicio, fetch: t.fetch });
    expect(await v.google("tacazo_monedas_1000", "token-1", true)).toEqual({
      tienda: "google",
      transaccion: "GPA.1",
      sku: "tacazo_monedas_1000",
      estado: "pagada",
      prueba: true,
    });
    await v.google("tacazo_monedas_1000", "token-1", true);
    expect(t.llamadas.filter((l) => l.includes("oauth2"))).toHaveLength(1);
    expect(t.llamadas.filter((l) => l.endsWith(":consume"))).toHaveLength(2);
  });

  it("reconoce lo que no es consumible y no toca lo pendiente", async () => {
    const t = tiendaFalsa({ purchaseState: 0, orderId: "GPA.2", acknowledgementState: 0 });
    const v = verificadorGoogle({ paquete: "app.tacazo", cuentaServicio, fetch: t.fetch });
    await v.google("tacazo_sin_anuncios", "token-2", false);
    expect(t.llamadas.some((l) => l.endsWith(":acknowledge"))).toBe(true);

    const p = tiendaFalsa({ purchaseState: 2, orderId: "GPA.3" });
    const vp = verificadorGoogle({ paquete: "app.tacazo", cuentaServicio, fetch: p.fetch });
    expect((await vp.google("tacazo_monedas_1000", "token-3", true)).estado).toBe("pendiente");
    expect(p.llamadas.some((l) => l.startsWith("POST") && !l.includes("oauth2"))).toBe(false);
  });

  it("rechaza tokens que Google no conoce", async () => {
    const t = tiendaFalsa({});
    const v = verificadorGoogle({ paquete: "app.tacazo", cuentaServicio, fetch: t.fetch });
    await expect(v.google("tacazo_monedas_1000", "desconocido", true)).rejects.toThrow(ReciboRechazado);
  });

  it("solo acepta avisos firmados por la cuenta de Pub/Sub", async () => {
    const { publicKey, privateKey: firma } = await generateKeyPair("RS256");
    const claves = createLocalJWKSet({
      keys: [{ ...(await exportJWK(publicKey)), kid: "g1", alg: "RS256" }],
    });
    const v = verificadorGoogle({
      paquete: "app.tacazo",
      cuentaServicio,
      audienciaAvisos: "https://api.tacazo.app/tienda-real/google/avisos",
      correoAvisos: "pubsub@proyecto.iam.gserviceaccount.com",
      clavesGoogle: claves,
    });
    const token = (email: string) =>
      new SignJWT({ email, email_verified: true })
        .setProtectedHeader({ alg: "RS256", kid: "g1" })
        .setIssuer("https://accounts.google.com")
        .setAudience("https://api.tacazo.app/tienda-real/google/avisos")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(firma);
    const cuerpo = (n: object) => ({ message: { data: Buffer.from(JSON.stringify(n)).toString("base64") } });
    const reembolso = cuerpo({ packageName: "app.tacazo", voidedPurchaseNotification: { orderId: "GPA.9" } });

    expect(
      await v.avisoGoogle(`Bearer ${await token("pubsub@proyecto.iam.gserviceaccount.com")}`, reembolso),
    ).toBe("GPA.9");
    expect(
      await v.avisoGoogle(
        `Bearer ${await token("pubsub@proyecto.iam.gserviceaccount.com")}`,
        cuerpo({ packageName: "app.tacazo", testNotification: {} }),
      ),
    ).toBeNull();
    await expect(v.avisoGoogle(`Bearer ${await token("otro@x.com")}`, reembolso)).rejects.toThrow(
      ReciboRechazado,
    );
    await expect(v.avisoGoogle(undefined, reembolso)).rejects.toThrow(ReciboRechazado);
  });
});
