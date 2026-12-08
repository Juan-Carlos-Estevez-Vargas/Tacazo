# Despliegue

## Requisitos

- Node 22 y pnpm.
- Un proyecto de Neon con PostgreSQL 16 y Neon Auth (Google y correo).
- Un sitio de Cloudflare Turnstile para crear invitados.
- Un servidor para `apps/game-server` (WebSocket) y otro para `apps/api`.

## Variables de entorno

| Variable | Dónde va | Pública | Para qué |
| --- | --- | --- | --- |
| `DATABASE_URL` | API, servidor de partidas y trabajo nocturno | no | Conexión a PostgreSQL (Neon) con el usuario dueño |
| `NEON_AUTH_URL` | API y cliente | sí | URL de Neon Auth, por ejemplo `https://ep-x.aws.neon.tech/neondb/auth` |
| `TACAZO_SECRETO` | API y servidor de partidas | no | Firma tokens de invitado y de partida. 32 bytes al azar; **el mismo** en la API y el servidor de partidas |
| `TURNSTILE_SECRETO` | API | no | Clave secreta de Turnstile; obligatoria en producción |
| `TURNSTILE_SITIO` | Cliente (`meta tacazo-turnstile`) | sí | Clave pública de Turnstile |
| URL de la API y del servidor | Cliente (`meta tacazo-api` y `meta tacazo-servidor`) | sí | Sin ellas, el cliente usa los puertos 3000 y 2567 del mismo host |
| `TACAZO_ORIGENES` | API y servidor de partidas | sí | Orígenes permitidos (CORS y WebSocket), separados por comas |
| `TACAZO_UMBRALES` | Trabajo nocturno | no | Umbrales anti-trampas en JSON ([MODERACION.md](MODERACION.md)) |
| `TACAZO_ALERTAS_WEBHOOK` | API, servidor de partidas y secreto de GitHub | no | Webhook de Discord o Slack para los avisos de errores y caídas; sin él, los errores solo quedan en el log |
| `TACAZO_URL_API` y `TACAZO_URL_PARTIDAS` | Variables del repo en GitHub | sí | URLs públicas que vigila [vigilancia.yml](../.github/workflows/vigilancia.yml) |
| `PUERTO` | API (3000) y servidor de partidas (2567) | sí | Puerto HTTP |
| `TACAZO_TIENDA_REAL` | API | sí | `1` abre la tienda con dinero real (si además hay una tienda configurada) |
| `PLAY_PAQUETE` | API | sí | Nombre del paquete Android |
| `PLAY_CUENTA_SERVICIO` | API | no | JSON de la cuenta de servicio con acceso a la Play Console, en base64 |
| `PLAY_AVISOS_AUDIENCIA` y `PLAY_AVISOS_CORREO` | API | sí | Audiencia (URL `https://<api>/tienda-real/google/avisos`) y correo de la cuenta de servicio de la suscripción push de Pub/Sub |
| `APPLE_BUNDLE` | API | sí | Bundle id de la app de iOS |
| `APPLE_RAIZ_SHA256` | API | sí | Huella SHA-256 de Apple Root CA - G3 (de apple.com/certificateauthority) |
| `APPLE_ACEPTAR_SANDBOX` | API | sí | `1` acepta compras de prueba (solo mientras se prueba en TestFlight) |
| AdSense | Cliente (`meta tacazo-adsense` = `ca-pub-…` y `meta tacazo-adsense-slot` = id del bloque) | sí | Tarjeta de anuncio en menús; sin ellas no hay anuncios |
| Verificación de AdMob | Consola de AdMob, en el bloque con premio | sí | URL `https://<api>/anuncios/admob` para la verificación del lado del servidor |

Las privadas van solo en los secretos del proveedor o de GitHub, nunca en el
repo ni en variables que lleguen al navegador.

## Montarlo desde cero

1. Crear el proyecto en Neon y activar Neon Auth con Google y correo.
2. `DATABASE_URL=... pnpm --filter @tacazo/api migrar` para crear las tablas,
   los roles y la seguridad por fila.
3. Poner las variables de arriba en el proveedor de cada servicio.
4. `pnpm -r build` y arrancar `apps/api` y `apps/game-server` con `pnpm start`.
5. Programar `pnpm --filter @tacazo/api senales` una vez por noche.
6. Revisar cada semana `pnpm --filter @tacazo/api monedas 7` (fuentes y
   sumideros de monedas, ver [ECONOMIA.md](ECONOMIA.md)).

## Despliegue recomendado

| Pieza | Dónde | Archivo |
| --- | --- | --- |
| Cliente (estático) | Cloudflare Pages, proyecto `tacazo` | `apps/client/public/_headers` (CSP y cabeceras de seguridad) |
| API | Fly.io, app `tacazo-api`, región `bog` | [Dockerfile](../Dockerfile) y `fly.api.toml` |
| Servidor de partidas | Fly.io, app `tacazo-partidas`, una máquina siempre encendida | [Dockerfile](../Dockerfile) y `fly.partidas.toml` |
| Señales nocturnas | GitHub Actions, 3:00 de Colombia | [senales.yml](../.github/workflows/senales.yml) |

El mismo `Dockerfile` sirve para los dos servicios con `--build-arg
SERVICIO=api` o `SERVICIO=game-server`. Las imágenes no llevan secretos.

### Publicar una versión

Cada versión que publica [version.yml](../.github/workflows/version.yml) (ver
[Versiones](#versiones)) llama a [despliegue.yml](../.github/workflows/despliegue.yml),
que hace, en orden:

1. **Migraciones** con el secreto `DATABASE_URL`.
2. **Servidores**: `flyctl deploy` de la API y del servidor de partidas con
   el secreto `FLY_API_TOKEN`.
3. **Web**: compila el cliente con las variables públicas del repo y lo sube
   a Pages con el secreto `CLOUDFLARE_API_TOKEN` y la variable
   `CLOUDFLARE_ACCOUNT_ID`.

Cada paso se salta solo si le falta su credencial, así que el flujo no falla
antes de tener las cuentas. [android.yml](../.github/workflows/android.yml)
compila y firma la app de Android en la misma versión (ver [APPS.md](APPS.md)).
Los dos también se pueden correr a mano desde la pestaña Actions.

### Variables públicas del cliente

Se ponen en GitHub (Settings → Secrets and variables → Actions → Variables) y
`apps/client/vite.config.js` las escribe en las metas del HTML al compilar:

| Variable del repo | Meta |
| --- | --- |
| `TACAZO_URL_API` | `tacazo-api` |
| `TACAZO_URL_PARTIDAS` | `tacazo-servidor` |
| `TACAZO_TURNSTILE_SITIO` | `tacazo-turnstile` |
| `TACAZO_ADSENSE_CLIENTE` y `TACAZO_ADSENSE_BLOQUE` | `tacazo-adsense` y `tacazo-adsense-slot` |
| `TACAZO_ADMOB_PREMIO_ANDROID` y `TACAZO_ADMOB_PREMIO_IOS` | `tacazo-admob-premio-android` y `-ios` |

## Capacidad y prueba de carga

El servidor de partidas usa un solo núcleo (Node). Medido el 13-11-2026 con
`cli-carga`: bots que tiran al azar en un contenedor de 4 núcleos, con los bots
en la misma máquina, así que el resultado es conservador.

| Salas a la vez | Tiros por segundo | Respuesta al tiro p50 · p95 | Errores |
| --- | --- | --- | --- |
| 50 | 95 | 9 ms · 45 ms | 0 |
| 100 | 155 | 91 ms · 371 ms | 0 |
| 200 | 143 | 728 ms · 1.105 ms | 0 |

Un núcleo aguanta unos **150 tiros por segundo**; por encima, la respuesta se
alarga pero no se pierde nada. En los bots cada tiro llega a los 0,5 s; una
persona tarda unos 10 s en apuntar, así que un núcleo da para **unas 1.500
salas reales**. Si el p95 pasa de 300 ms en producción, toca otro proceso u
otra máquina.

Para repetirla:

```bash
TACAZO_SALAS_POR_MINUTO=100000 pnpm --filter @tacazo/game-server start   # otra terminal
pnpm --filter @tacazo/game-server carga -- --salas 100 --segundos 60
```

`TACAZO_SALAS_POR_MINUTO` sube el límite de salas por IP y se ignora con
`NODE_ENV=production`.

El cliente completo pesa unos 650 KB (200 KB comprimido). `pnpm run check` corre
`scripts/check-peso.mjs`, que falla si pasa de 3 MB.

## Versiones

Todo es automático y sigue [SemVer](https://semver.org/lang/es/) a partir de
los commits (ver [CONTRIBUTING.md](../CONTRIBUTING.md#mensajes-de-commit)).
Nadie crea etiquetas a mano.

1. Con cada fusión a `main`, [version.yml](../.github/workflows/version.yml)
   corre [release-please](https://github.com/googleapis/release-please), que
   abre o actualiza un PR «chore: publicar la versión X.Y.Z». Ese PR sube la
   versión en todos los `package.json`, en `versionName` de Android y en
   `MARKETING_VERSION` de iOS, y escribe las notas en el
   [CHANGELOG](../CHANGELOG.md).
2. Al fusionar ese PR se crean la etiqueta `vX.Y.Z` y el release, y el mismo
   flujo llama a `despliegue.yml` y `android.yml`.
3. Si la versión del manifiesto (`.release-please-manifest.json`) todavía no
   tiene etiqueta, el flujo la crea con las notas del CHANGELOG. Así salió la
   1.0.0.

La configuración está en `release-please-config.json`. Para que funcione hay
que activar en GitHub **Settings → Actions → General → Workflow permissions →
Allow GitHub Actions to create and approve pull requests**. El PR de versión
lo abre `GITHUB_TOKEN`, que no dispara el CI; si se quiere CI en ese PR, se
guarda un token fino en el secreto `RELEASE_PLEASE_TOKEN` (permisos Contents y
Pull requests de lectura y escritura sobre este repo).

Diagrama en [DIAGRAMAS.md](DIAGRAMAS.md#versiones-y-releases).

## Calidad y dependencias

- **SonarQube Cloud** ([calidad.yml](../.github/workflows/calidad.yml)): en cada
  PR, en cada fusión y los lunes corre las pruebas con cobertura y sube el
  análisis. Necesita el secreto `SONAR_TOKEN`; la organización y la clave del
  proyecto salen de las variables `SONAR_ORGANIZATION` y `SONAR_PROJECT_KEY`
  (por defecto `juan-carlos-estevez-vargas` y
  `Juan-Carlos-Estevez-Vargas_Tacazo`). En SonarQube Cloud hay que apagar
  *Automatic Analysis* para que no choque con el del flujo. Lo que se analiza
  está en `sonar-project.properties`.
- **Veracode** (mismo flujo): Pipeline Scan del código de `apps/` y `packages/`;
  falla con hallazgos de severidad alta o muy alta. Necesita los secretos
  `VERACODE_API_ID` y `VERACODE_API_KEY`.
- **Dependabot** ([dependabot.yml](../.github/dependabot.yml)): revisa npm cada
  semana y las acciones, Docker y Gradle cada mes. Las dependencias de
  producción salen como `fix(deps)` y publican un parche; las de desarrollo y
  las acciones salen como `chore(deps)`.
  [dependabot-fusion.yml](../.github/workflows/dependabot-fusion.yml) fusiona
  solos los PR minor y patch cuando el CI termina en verde; los major quedan
  para revisión.

Los dos análisis se saltan sin fallar mientras no estén sus secretos.

## Monitoreo

- **Salud.** `GET /salud` en la API hace `SELECT 1` y responde 503 si la base
  no contesta. En el servidor de partidas devuelve además las salas abiertas,
  los jugadores en cola, la memoria y el tiempo encendido.
- **Vigilancia.** [vigilancia.yml](../.github/workflows/vigilancia.yml) pide
  `/salud` a los dos servicios cada 10 minutos. Si uno falla o tarda más de
  3 s, el flujo queda en rojo (GitHub avisa por correo) y manda un mensaje al
  webhook. Se puede correr a mano desde la pestaña Actions.
- **Errores.** Los 500 de la API, los fallos al cobrar, devolver o pagar
  monedas y los errores sin atrapar salen en el log como una línea JSON
  (`"nivel":"error"`) y van al webhook. El mismo error se avisa una vez cada
  10 minutos y como mucho 20 avisos por hora. Un error sin atrapar reinicia el
  proceso, así que el proveedor tiene que reiniciarlo solo.

## Volver a la versión anterior

Cada despliegue sale de una etiqueta `vX.Y.Z`, así que volver es desplegar la
etiqueta anterior.

1. **Cliente.** En el proveedor del sitio estático, volver al despliegue
   anterior (casi todos tienen un botón). Si no, `git checkout vX.Y.Z`,
   `pnpm --filter @tacazo/client build` y subir `apps/client/dist`.
2. **API y servidor de partidas.** Desplegar la etiqueta anterior. Si entre las
   dos versiones cambió `PROTOCOLO` o `ENGINE_VERSION`, hay que volver el
   cliente al mismo tiempo: el servidor rechaza clientes de otra versión.
3. **Servidor de partidas.** Las salas viven en memoria; reiniciarlo corta las
   partidas en curso. Las entradas que queden sin liquidar se devuelven solas
   unas 3 horas después (el servidor lo revisa al arrancar y cada hora).
   Mejor hacerlo en la hora con menos jugadores.
4. **Base de datos.** Las migraciones solo van hacia adelante y no se editan.
   Una migración mala se corrige con otra nueva. Si se dañaron datos, se
   restaura como dice la sección siguiente.
5. Anotar qué pasó y por qué en el [CHANGELOG](../CHANGELOG.md).

## Copias de seguridad

- **Qué:** toda la base de Neon (jugadores, partidas, monedas, moderación). El
  código está en git y los secretos en el proveedor; no hace falta copiarlos.
- **Cada cuánto:** Neon guarda el historial continuo de la base (restauración
  a cualquier momento dentro de la ventana de historial; en el plan gratuito
  son pocas horas, en los de pago hasta 30 días). Además, una copia lógica
  semanal fuera de Neon, cifrada:

  ```bash
  pg_dump -Fc "$DATABASE_URL" | age -r <clave-pública> > tacazo-AAAA-MM-DD.dump.age
  ```

  Se guardan las últimas 8 en un lugar distinto de Neon (por ejemplo un bucket
  privado). Tienen datos personales: nunca en el repo ni en artefactos
  públicos.
- **Cómo se restaura:**
  1. En Neon, crear una rama desde el momento anterior al daño (Branches →
     Create branch → *Past data*), o restaurar el dump en una base vacía con
     `pg_restore -d <base-vacía> --no-owner tacazo.dump`.
  2. Revisar la copia antes de usarla:

     ```bash
     DATABASE_URL=<copia> ORIGEN_URL=<producción> pnpm --filter @tacazo/api comprobar-copia
     ```

     Mira que estén todas las migraciones y tablas, que cada movimiento de
     monedas sume cero, que nadie quede con saldo negativo y que la copia no
     tenga más filas que el origen. Sale con 1 si algo no cuadra.
  3. Si pasa, apuntar `DATABASE_URL` de la API y del servidor de partidas a la
     rama restaurada (o promoverla a principal en Neon) y reiniciarlos.
- **Simulacro:** una vez al mes, restaurar en una rama de prueba y correr
  `comprobar-copia`. Una copia que nunca se probó no cuenta como copia.
