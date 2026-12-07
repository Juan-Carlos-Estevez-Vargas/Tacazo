// Metas públicas del HTML que se llenan al compilar (ver vite.config.js).
// Sin dependencias, para poder probarlo antes de instalar el monorepo.

/** Meta del HTML → variable de entorno que la llena. */
export const METAS = {
  "tacazo-api": "TACAZO_URL_API",
  "tacazo-servidor": "TACAZO_URL_PARTIDAS",
  "tacazo-turnstile": "TACAZO_TURNSTILE_SITIO",
  "tacazo-adsense": "TACAZO_ADSENSE_CLIENTE",
  "tacazo-adsense-slot": "TACAZO_ADSENSE_BLOQUE",
  "tacazo-admob-premio-android": "TACAZO_ADMOB_PREMIO_ANDROID",
  "tacazo-admob-premio-ios": "TACAZO_ADMOB_PREMIO_IOS",
};

const escapar = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function llenarMetas(html, env) {
  let out = html;
  for (const [nombre, variable] of Object.entries(METAS)) {
    const valor = env[variable];
    if (!valor) continue;
    out = out.replace(
      new RegExp(`(<meta name="${nombre}" content=")[^"]*(")`),
      (_, a, b) => `${a}${escapar(valor)}${b}`,
    );
  }
  return out;
}
