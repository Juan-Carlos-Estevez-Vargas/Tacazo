/**
 * Puente con la app nativa (Capacitor). En la web no hace nada y el plugin de
 * anuncios ni se descarga: se importa solo dentro de la app.
 *
 * - Anuncio con premio de AdMob con verificación del lado del servidor: se
 *   manda el id del jugador (`ssv.userId`) y el servidor acredita cuando
 *   Google lo confirma. La app nunca dice "ya lo vi" al servidor.
 * - iOS: el permiso de rastreo (ATT) se pide solo si la persona aceptó
 *   anuncios personalizados; si no, ni se pregunta.
 * - Menores o quien eligió anuncios generales: siempre no personalizados.
 * - En el EEE y Reino Unido se muestra además el formulario de Google (UMP).
 */
import { Capacitor } from "@capacitor/core";
import { leerConsentimiento, soloNoPersonalizados, type Consentimiento } from "./politica-anuncios.js";

const meta = (n: string) => document.querySelector<HTMLMetaElement>(`meta[name="${n}"]`)?.content ?? "";

/** Lo que devuelve la tienda del teléfono tras pagar; el servidor lo valida. */
export type ReciboNativo =
  { readonly tienda: "google"; readonly token: string } | { readonly tienda: "apple"; readonly jws: string };

export interface TacazoNativo {
  /** Muestra un anuncio con premio para ese jugador; true si se vio completo. */
  anuncioConPremio(jugador: string): Promise<boolean>;
  /**
   * Abre el pago de Google Play o de la App Store para ese sku. Devuelve el
   * recibo, o null si la persona canceló. Solo existe cuando el plugin de
   * pagos está instalado (después de crear las cuentas de las tiendas).
   */
  comprar?(sku: string): Promise<ReciboNativo | null>;
}

/** Un id de bloque de AdMob válido, o null. */
export const bloqueValido = (id: string): string | null => (/^ca-app-pub-\d+\/\d+$/.test(id) ? id : null);

/** Bloque de AdMob de la plataforma, de las metas `tacazo-admob-premio-android` / `-ios`. */
const bloquePremio = (plataforma: string) => bloqueValido(meta(`tacazo-admob-premio-${plataforma}`));

function consentimiento(): Consentimiento | null {
  try {
    return leerConsentimiento(localStorage.getItem("tacazo.anuncios"));
  } catch {
    return null;
  }
}

/** Instala `window.TacazoNativo` si corre dentro de la app y hay bloque configurado. */
export async function prepararNativo(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const plataforma = Capacitor.getPlatform();
  const bloque = bloquePremio(plataforma);
  if (!bloque) return;
  const { AdMob, MaxAdContentRating, RewardAdPluginEvents } = await import("@capacitor-community/admob");

  let listo: Promise<void> | null = null;
  const iniciar = (c: Consentimiento | null) =>
    (listo ??= (async () => {
      const menor = c?.menor ?? true;
      await AdMob.initialize({
        tagForUnderAgeOfConsent: menor,
        maxAdContentRating: menor ? MaxAdContentRating.Teen : MaxAdContentRating.MatureAudience,
      });
      try {
        const info = await AdMob.requestConsentInfo();
        if (info.isConsentFormAvailable && info.status === "REQUIRED") await AdMob.showConsentForm();
      } catch {
        // Fuera del EEE no hay formulario.
      }
      if (plataforma === "ios" && c && !soloNoPersonalizados(c)) {
        const { status } = await AdMob.trackingAuthorizationStatus();
        if (status === "notDetermined") await AdMob.requestTrackingAuthorization();
      }
    })());

  const nativo: TacazoNativo = {
    async anuncioConPremio(jugador) {
      const c = consentimiento();
      await iniciar(c);
      let premiado = false;
      const escuchas = [
        await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
          premiado = true;
        }),
      ];
      try {
        await AdMob.prepareRewardVideoAd({
          adId: bloque,
          npa: !c || soloNoPersonalizados(c),
          ssv: { userId: jugador },
        });
        await AdMob.showRewardVideoAd();
        return premiado;
      } finally {
        for (const e of escuchas) await e.remove();
      }
    },
  };
  (window as unknown as { TacazoNativo?: TacazoNativo }).TacazoNativo = nativo;
}
