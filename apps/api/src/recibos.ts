/**
 * Validación de recibos en el servidor, contra la tienda que cobró:
 *
 * - Google Play: la app manda el `purchaseToken`; el servidor pregunta a la
 *   Android Publisher API con una cuenta de servicio y luego consume (monedas)
 *   o reconoce (lo demás) la compra, porque si no Google la reembolsa sola a
 *   los 3 días. Los reembolsos llegan por notificaciones en tiempo real
 *   (Pub/Sub), firmadas por Google.
 * - App Store: la app manda la transacción firmada de StoreKit 2 (JWS). Se
 *   verifica la cadena de certificados hasta la raíz de Apple (fijada por su
 *   huella), la firma y el bundle. Los reembolsos llegan por App Store Server
 *   Notifications v2, firmadas igual.
 *
 * Nada de esto tiene secretos en el código: la cuenta de servicio, el paquete
 * y la huella de la raíz vienen de variables de entorno.
 */
import { X509Certificate, createPublicKey } from "node:crypto";
import {
  SignJWT,
  compactVerify,
  createRemoteJWKSet,
  decodeProtectedHeader,
  importPKCS8,
  jwtVerify,
} from "jose";
import type { ReciboValido } from "./tienda.js";

type Fetch = typeof fetch;

export interface VerificadorRecibos {
  google?(sku: string, token: string, consumible: boolean): Promise<ReciboValido>;
  apple?(jws: string): Promise<ReciboValido>;
  /** Notificación de Google (Pub/Sub push): transacción reembolsada, o null si no es un reembolso. */
  avisoGoogle?(autorizacion: string | undefined, cuerpo: unknown): Promise<string | null>;
  /** Notificación de Apple (v2): transacción reembolsada o revocada, o null. */
  avisoApple?(signedPayload: string): Promise<string | null>;
}

export class ReciboRechazado extends Error {}

// ---------- Google Play ----------

export interface OpcionesGoogle {
  /** Nombre del paquete Android (app.tacazo...). */
  readonly paquete: string;
  /** JSON de la cuenta de servicio con acceso a la Play Console. */
  readonly cuentaServicio: { readonly client_email: string; readonly private_key: string };
  /** URL a la que Pub/Sub manda las notificaciones (audiencia del token). */
  readonly audienciaAvisos?: string | undefined;
  /** Correo de la cuenta de servicio con la que firma Pub/Sub. */
  readonly correoAvisos?: string | undefined;
  readonly fetch?: Fetch;
  readonly ahora?: () => number;
  readonly clavesGoogle?: Parameters<typeof jwtVerify>[1];
}

const API_PLAY = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";

export function verificadorGoogle(
  o: OpcionesGoogle,
): Required<Pick<VerificadorRecibos, "google" | "avisoGoogle">> {
  const pedir = o.fetch ?? fetch;
  const ahora = o.ahora ?? Date.now;
  let acceso: { token: string; vence: number } | null = null;

  async function token(): Promise<string> {
    if (acceso && acceso.vence > ahora() + 60_000) return acceso.token;
    const clave = await importPKCS8(o.cuentaServicio.private_key, "RS256");
    const s = Math.floor(ahora() / 1000);
    const aserto = await new SignJWT({ scope: "https://www.googleapis.com/auth/androidpublisher" })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(o.cuentaServicio.client_email)
      .setAudience("https://oauth2.googleapis.com/token")
      .setIssuedAt(s)
      .setExpirationTime(s + 3600)
      .sign(clave);
    const r = await pedir("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: aserto,
      }),
    });
    if (!r.ok) throw new Error(`Google no dio acceso (${r.status})`);
    const d = (await r.json()) as { access_token: string; expires_in: number };
    acceso = { token: d.access_token, vence: ahora() + d.expires_in * 1000 };
    return acceso.token;
  }

  const ruta = (sku: string, t: string) =>
    `${API_PLAY}/${encodeURIComponent(o.paquete)}/purchases/products/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(t)}`;

  return {
    async google(sku, purchaseToken, consumible) {
      const auth = { Authorization: `Bearer ${await token()}` };
      const r = await pedir(ruta(sku, purchaseToken), { headers: auth });
      if (r.status === 404 || r.status === 400) throw new ReciboRechazado("Google no reconoce esa compra");
      if (!r.ok) throw new Error(`Google respondió ${r.status}`);
      const d = (await r.json()) as {
        purchaseState?: number;
        orderId?: string;
        purchaseType?: number;
        acknowledgementState?: number;
        consumptionState?: number;
      };
      if (!d.orderId) throw new ReciboRechazado("La compra no trae número de orden");
      const estado = d.purchaseState === 0 ? "pagada" : d.purchaseState === 2 ? "pendiente" : "reembolsada";
      if (estado === "pagada") {
        // Consumir (se puede volver a comprar) o reconocer; sin esto Google reembolsa a los 3 días.
        const accion = consumible
          ? d.consumptionState === 1
            ? null
            : "consume"
          : d.acknowledgementState === 1
            ? null
            : "acknowledge";
        if (accion) {
          const a = await pedir(`${ruta(sku, purchaseToken)}:${accion}`, { method: "POST", headers: auth });
          if (!a.ok) throw new Error(`Google no confirmó la compra (${a.status})`);
        }
      }
      return { tienda: "google", transaccion: d.orderId, sku, estado, prueba: d.purchaseType === 0 };
    },

    async avisoGoogle(autorizacion, cuerpo) {
      if (!o.audienciaAvisos || !o.correoAvisos) throw new ReciboRechazado("Avisos de Google sin configurar");
      const jwt = autorizacion?.startsWith("Bearer ") ? autorizacion.slice(7) : "";
      if (!jwt) throw new ReciboRechazado("Falta la firma de Google");
      const claves =
        o.clavesGoogle ?? createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
      const { payload } = await jwtVerify(jwt, claves, {
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: o.audienciaAvisos,
      }).catch(() => {
        throw new ReciboRechazado("Firma de Google inválida");
      });
      if (payload.email !== o.correoAvisos || payload.email_verified !== true)
        throw new ReciboRechazado("El aviso no viene de la cuenta esperada");
      const datos = (cuerpo as { message?: { data?: string } } | null)?.message?.data;
      if (typeof datos !== "string") return null;
      const n = JSON.parse(Buffer.from(datos, "base64").toString("utf8")) as {
        packageName?: string;
        voidedPurchaseNotification?: { orderId?: string };
      };
      if (n.packageName !== o.paquete) return null;
      return n.voidedPurchaseNotification?.orderId ?? null;
    },
  };
}

// ---------- App Store ----------

export interface OpcionesApple {
  readonly bundle: string;
  /** Huella SHA-256 (hex) de Apple Root CA - G3, tomada de apple.com/certificateauthority. */
  readonly raizSha256: string;
  /** Aceptar compras del sandbox (pruebas). En producción, solo si se revisa en TestFlight. */
  readonly aceptarSandbox?: boolean;
  readonly ahora?: () => number;
}

// OID de Apple en el certificado de la hoja (1.2.840.113635.100.6.11.1) y en el intermedio (…6.2.1), en DER.
const OID_HOJA = Buffer.from("060a2a864886f76364060b01", "hex");
const OID_INTERMEDIO = Buffer.from("060a2a864886f76364060201", "hex");

/** Verifica un JWS firmado por la App Store y devuelve su contenido. */
export async function verificarJwsApple(jws: string, o: OpcionesApple): Promise<Record<string, unknown>> {
  let x5c: string[] | undefined;
  try {
    x5c = decodeProtectedHeader(jws).x5c;
  } catch {
    throw new ReciboRechazado("Recibo de Apple ilegible");
  }
  if (!x5c || x5c.length !== 3) throw new ReciboRechazado("Recibo de Apple sin cadena de certificados");
  const [hoja, intermedio, raiz] = x5c.map((c) => new X509Certificate(Buffer.from(c, "base64")));
  const ahora = new Date((o.ahora ?? Date.now)());
  const huella = raiz!.fingerprint256.replace(/:/g, "").toLowerCase();
  if (huella !== o.raizSha256.replace(/:/g, "").toLowerCase())
    throw new ReciboRechazado("El recibo no viene de Apple");
  for (const c of [hoja!, intermedio!, raiz!])
    if (new Date(c.validFrom) > ahora || new Date(c.validTo) < ahora)
      throw new ReciboRechazado("Certificado de Apple vencido");
  if (!hoja!.verify(intermedio!.publicKey) || !intermedio!.verify(raiz!.publicKey) || !intermedio!.ca)
    throw new ReciboRechazado("Cadena de certificados de Apple inválida");
  if (!hoja!.raw.includes(OID_HOJA) || !intermedio!.raw.includes(OID_INTERMEDIO))
    throw new ReciboRechazado("El certificado no es de la App Store");
  try {
    const { payload } = await compactVerify(
      jws,
      createPublicKey(hoja!.publicKey.export({ type: "spki", format: "pem" })),
      {
        algorithms: ["ES256"],
      },
    );
    return JSON.parse(new TextDecoder().decode(payload)) as Record<string, unknown>;
  } catch {
    throw new ReciboRechazado("Firma de Apple inválida");
  }
}

export function verificadorApple(
  o: OpcionesApple,
): Required<Pick<VerificadorRecibos, "apple" | "avisoApple">> {
  const transaccion = (t: Record<string, unknown>): ReciboValido => {
    if (t.bundleId !== o.bundle) throw new ReciboRechazado("La compra es de otra app");
    const prueba = t.environment !== "Production";
    if (prueba && !o.aceptarSandbox) throw new ReciboRechazado("Compra de prueba no aceptada");
    if (typeof t.transactionId !== "string" || typeof t.productId !== "string")
      throw new ReciboRechazado("Recibo de Apple incompleto");
    return {
      tienda: "apple",
      transaccion: t.transactionId,
      sku: t.productId,
      estado: t.revocationDate ? "reembolsada" : "pagada",
      prueba,
    };
  };
  return {
    async apple(jws) {
      return transaccion(await verificarJwsApple(jws, o));
    },
    async avisoApple(signedPayload) {
      const n = await verificarJwsApple(signedPayload, o);
      if (n.notificationType !== "REFUND" && n.notificationType !== "REVOKE") return null;
      const datos = n.data as { bundleId?: string; signedTransactionInfo?: string } | undefined;
      if (datos?.bundleId !== o.bundle || !datos.signedTransactionInfo) return null;
      const t = await verificarJwsApple(datos.signedTransactionInfo, o);
      return transaccion(t).transaccion;
    },
  };
}
