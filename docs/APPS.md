# Apps de Android e iOS

Las apps envuelven el cliente web compilado con
[Capacitor](https://capacitorjs.com) 8. El código del juego es el mismo; lo
único nativo es el anuncio con premio de AdMob y el permiso de rastreo de iOS.

```
apps/movil/
  capacitor.config.json   id app.tacazo.juego, webDir ../client/dist
  android/                proyecto de Android Studio
  ios/                    proyecto de Xcode
```

## Compilar en tu computador

```bash
pnpm install
pnpm --filter @tacazo/movil android   # compila el cliente, sincroniza y abre Android Studio
pnpm --filter @tacazo/movil ios       # lo mismo con Xcode (necesita un Mac)
```

Las URLs de la API y del servidor de partidas se ponen como en la web, con las
variables `TACAZO_URL_API` y `TACAZO_URL_PARTIDAS` al compilar el cliente.

## Anuncios con premio (AdMob)

- `src/nativo.ts` instala `window.TacazoNativo` solo dentro de la app; en la
  web el plugin ni se descarga.
- El anuncio manda el id del jugador en `ssv.userId`; Google llama a
  `https://<api>/anuncios/admob` y el servidor acredita solo si la firma es
  válida ([ECONOMIA.md](ECONOMIA.md)).
- Menores o quien eligió anuncios generales: `npa` (no personalizados) y
  `tagForUnderAgeOfConsent`.
- En el EEE y Reino Unido se muestra el formulario de Google (UMP).
- iOS: el permiso de rastreo (ATT) se pide solo si la persona aceptó anuncios
  según sus intereses. El texto está en `Info.plist`
  (`NSUserTrackingUsageDescription`).

Los ids de la app vienen de fuera del repo:

| Dato | Android | iOS |
| --- | --- | --- |
| Id de la app (`~`) | Propiedad de Gradle `TACAZO_ADMOB_APP_ID` | Ajuste de compilación `TACAZO_ADMOB_APP_ID` en Xcode |
| Bloque con premio (`/`) | Variable `TACAZO_ADMOB_PREMIO_ANDROID` | Variable `TACAZO_ADMOB_PREMIO_IOS` |

Sin ellos se usan los ids de prueba públicos de Google y el botón de premio no
aparece.

## Builds firmadas

- **Android**: [android.yml](../.github/workflows/android.yml) compila el AAB
  firmado en cada versión publicada si existen los secretos
  `TACAZO_ANDROID_ALMACEN_BASE64`, `TACAZO_ANDROID_ALMACEN_CLAVE`,
  `TACAZO_ANDROID_ALIAS` y `TACAZO_ANDROID_ALIAS_CLAVE`. El AAB queda como
  artefacto del flujo para subirlo a Play Console. El `versionCode` es el
  número de corrida del flujo.
- **iOS**: se firma en Xcode con tu cuenta de Apple Developer (Product →
  Archive → Distribute App).

## Fichas de tienda

Lo que piden las tiendas y de dónde sale:

| Campo | Valor |
| --- | --- |
| Nombre | Tacazo |
| Descripción corta | Billar en línea gratis: bola 8, 9 y 10, carambola y snooker |
| Categoría | Juegos → Deportes |
| Clasificación | 12+ (anuncios, interacción entre usuarios) |
| Política de privacidad | `https://<tu-dominio>/legal/privacidad.html` |
| Seguridad de los datos (Play) / Privacidad (App Store) | Nombre de juego, país, partidas, identificador de publicidad (solo con anuncios personalizados); nada se vende |
| Capturas | 1080 × 1920 de la mesa, la clasificatoria, la tienda y una repetición |
