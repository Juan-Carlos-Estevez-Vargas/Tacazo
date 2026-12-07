// Configuración de Vite. Las metas públicas del HTML (URLs de la API y del
// servidor de partidas, claves públicas de Turnstile, AdSense y AdMob) se
// llenan al compilar con variables de entorno, así el mismo código sirve para
// cualquier despliegue sin editar el HTML:
//
//   TACAZO_URL_API=https://api.ejemplo.app TACAZO_URL_PARTIDAS=https://partidas.ejemplo.app pnpm build
//
// Solo valores públicos: nada de esto es secreto.
import { defineConfig } from "vite";
import { llenarMetas } from "./metas.mjs";

export default defineConfig({
  plugins: [{ name: "tacazo-metas", transformIndexHtml: (html) => llenarMetas(html, process.env) }],
});
