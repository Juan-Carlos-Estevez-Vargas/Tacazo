# Economía

Tacazo es **gratis**. Todo se gana jugando; las monedas son virtuales y nunca se
cambian por dinero. El juego se sostiene con anuncios muy discretos y una
[tienda con dinero real](#tienda-con-dinero-real) opcional, apagada hasta tener
cuentas en Google Play y la App Store, que no vende nada que dé ventaja en la mesa.

## Reglas

| Punto | Cómo |
| --- | --- |
| Libro contable | Cada movimiento es una fila de doble entrada; el saldo se calcula, no se edita |
| Solo el servidor mueve monedas | El cliente pide acciones ("entrar a sala 3"), nunca envía montos |
| Idempotencia | Cada cobro y premio con una clave única |
| Salas por nivel | Entrada fija; premio menor que el doble para frenar la inflación |
| Nadie se queda sin jugar | Premio diario; práctica y partidas con amigos no cuestan |
| Sin transferencias | No se regalan monedas entre cuentas |
| Sin cajas sorpresa | No se usan |

## Montos

| Fuente o sumidero | Monedas | Cuándo |
| --- | --- | --- |
| Bienvenida | +500 | Una vez, al crear el jugador |
| Premio del día | +100 | Una vez por día de Colombia (cambia a medianoche UTC−5) |
| Entrada a sala | −50 · −200 · −1.000 | Al encontrar rival, a los dos a la vez |
| Premio de sala | +90 · +360 · +1.800 | Al ganador; el resto de las dos entradas sale de circulación |
| Devolución | + la entrada | Si la partida termina sin ganador o alguien cancela mientras se cobra |
| Cosméticos | −600 a −5.000 | Compra única; no dan ventaja en la mesa |

| Sala | Entrada | Premio | Sumidero por partida |
| --- | --- | --- | --- |
| Billar de barrio | 50 | 90 | 10 |
| Club | 200 | 360 | 40 |
| Campeonato | 1.000 | 1.800 | 200 |

Los montos viven en `apps/api/src/monedas.ts`. Si el panel muestra que la masa
crece mucho, se ajustan ahí (por ejemplo, bajar el premio diario o subir el
sumidero de las salas altas).

## Torneos

Eliminación directa de 8 o 16 jugadores, en cualquier modo. Código:
`apps/api/src/torneos.ts` (formatos y premios) y
`apps/game-server/src/torneos.ts` (inscripción, cuadro y salas).

| Formato | Entrada | Campeón | Subcampeón | Sale de circulación |
| --- | --- | --- | --- | --- |
| Barrio, 8 | 50 | 240 | 110 | 50 |
| Barrio, 16 | 50 | 480 | 220 | 100 |
| Club, 8 | 200 | 960 | 440 | 200 |
| Club, 16 | 200 | 1.920 | 880 | 400 |

- La entrada se cobra al inscribirse (`entrada:torneo-<id>:<jugador>`). Quien
  sale antes de que empiece, o deja de esperar 30 s, recibe la devolución.
- El cuadro se siembra por rating del modo. Las partidas de torneo se guardan
  (para reportes) pero no mueven el rating.
- Quien no se conecta a su partida en 90 s la pierde.
- Los dos premios van en un solo movimiento (`premio:torneo-<id>`): repetirlo
  no paga dos veces. Si el servidor se reinicia a mitad de torneo, las
  entradas se devuelven solas a las 12 horas.

## Eventos y logros

Los eventos se repiten cada semana en hora de Colombia y no necesitan
configuración (`apps/api/src/eventos.ts`):

| Evento | Cuándo | Qué da |
| --- | --- | --- |
| Fin de semana | Sábado 00:00 a domingo 23:59 | Premio diario doble |
| Hora feliz | Todos los días, 19:00 a 21:00 | El ganador de una clasificatoria recibe 25 % del premio de la sala extra |

El bono de la hora feliz sale de emisión con la clave `bono:<partida>`, así que
no se paga dos veces. Los logros (`apps/api/src/logros.ts`) se miden con lo que
ya está en la base y su premio se cobra una vez con la clave
`logro:<id>:<jugador>`:

| Logro | Meta | Premio |
| --- | --- | --- |
| Primera victoria | 1 clasificatoria ganada | 100 |
| Diez victorias | 10 | 300 |
| Cincuenta victorias | 50 | 800 |
| Cien partidas | 100 clasificatorias | 500 |
| Juega los seis modos | Una clasificatoria en cada modo | 300 |
| Campeón de torneo | 1 torneo ganado | 500 |
| Cinco amigos | 5 amistades | 150 |
| Únete a un club | Estar en un club | 100 |
| Comparte una repetición | 1 | 50 |

Los dos son fuentes de monedas: el panel de fuentes y sumideros los muestra
como `evento` y `logro`.

## Cosméticos

| Objeto | Cómo se consigue |
| --- | --- |
| Taco de roble, paño verde, marco de madera | Gratis desde el inicio |
| Taco con virola de latón | 600 monedas |
| Paño azul petróleo, paño vino | 800 monedas |
| Taco de ébano | 2.500 monedas |
| Marco de oro | 5.000 monedas |
| Marco de bronce | 10 clasificatorias jugadas |
| Paño de torneo | 50 clasificatorias jugadas |
| Taco del veterano | 100 clasificatorias jugadas |
| Taco dorado, paño noche | Solo en la tienda con dinero real (no se muestran mientras esté cerrada) |

El catálogo está en el código; la base solo guarda qué tiene cada jugador
(`inventario`) y qué lleva puesto (`jugadores.equipado`). Los colores de cada
objeto están en `apps/client/src/cosmeticos.ts`; la mesa 2D y la 3D se pintan
con lo equipado. Se compran y equipan en «Tienda».

## Cómo funciona el libro

- `movimientos` tiene una fila por operación con su **clave única**
  (`entrada:<partida>:<jugador>`, `premio:<partida>`, `diario:<jugador>:<día>`…).
  Repetir la petición choca con la clave y no hace nada.
- `asientos` tiene las líneas: cada una toca a un jugador o a una cuenta del
  sistema (`emision`, `mesa`, `tienda`). Las de un movimiento suman cero.
- Al cerrar la transacción, un disparador diferido revisa que cada movimiento
  cuadre y que ningún jugador quede en negativo; si no, se deshace todo.
- Nadie puede editar ni borrar asientos, ni siquiera el dueño de las tablas.
  Un error se corrige con otro movimiento de tipo `ajuste`.
- Para cobrar, el servidor bloquea las filas de los jugadores en orden
  (`FOR UPDATE`): dos cobros a la vez al mismo jugador van uno detrás del otro.
- Solo el rol `tacazo_monedas` escribe en el libro. Cada jugador lee solo sus
  asientos y su saldo (seguridad por fila).

## Panel de fuentes y sumideros

```bash
DATABASE_URL=... pnpm --filter @tacazo/api monedas 30
```

Muestra por tipo cuánto entró y salió en los últimos N días, el neto y las
monedas en circulación. Un neto positivo sostenido es inflación.

## Límites conocidos

- Si el servidor de partidas se reinicia en plena partida, las entradas
  cobradas quedan en la cuenta `mesa` sin premio ni devolución. Falta un
  trabajo que las devuelva (partidas con entrada y sin premio ni devolución
  después de unas horas).

## Anuncios

| Punto | Cómo |
| --- | --- |
| Dónde | Solo en menús: una tarjeta pequeña en la sala de espera o en resultados, sin sonido y cerrable |
| Dónde no | Nunca en la mesa, entre tiros ni a pantalla completa sin pedirlo |
| Anuncio con premio | Si el saldo no alcanza para la sala más barata, la persona puede elegir ver un anuncio y recibir monedas, con límite diario |
| Premio verificado | Las monedas se acreditan solo cuando la red de anuncios confirma al servidor que se vio completo |
| Privacidad | Consentimiento antes de cargar anuncios; permiso de rastreo en iOS; a menores solo anuncios no personalizados |
| Redes | AdSense en la web (tarjeta en menús); AdMob en las apps (tarjeta y anuncio con premio) |

### Cómo está hecho

- **Consentimiento** (`apps/client/src/anuncios.ts` y `politica-anuncios.ts`).
  No se carga ningún script de anuncios hasta que la persona elige entre
  «Anuncios generales» y «Según mis intereses». Se pregunta la primera vez
  que llega a un menú, no al abrir el juego, y se cambia en **Privacidad**.
  Quien marca «Tengo menos de 18 años» recibe siempre anuncios no
  personalizados (`requestNonPersonalizedAds`). La elección lleva versión: si
  cambia el texto, se vuelve a preguntar.
- **Tarjeta**: `#anuncio`, de 60 a 100 px de alto, con la etiqueta
  «Publicidad» y una ×. Se ve solo mientras se busca rival y con la partida
  terminada. Al volver a la mesa se oculta. Sin las metas `tacazo-adsense` y
  `tacazo-adsense-slot` no aparece nada, ni el botón Privacidad.
- **Anuncio con premio** (`apps/api/src/anuncios.ts`): +50 monedas, máximo 3
  por día de Colombia, y solo si el saldo no alcanza para la entrada más
  barata (50). AdMob llama a `GET /anuncios/admob` firmado con ECDSA; el
  servidor verifica la firma con las claves públicas de Google (guardadas
  24 h) y acredita con la clave `anuncio:<transaction_id>`, así un reintento
  de AdMob no paga dos veces. El `user_id` del anuncio es el id del jugador.
- **En la web no hay anuncio con premio**: AdSense no avisa al servidor que el
  anuncio se vio, así que no se puede verificar. El botón aparece solo dentro
  de la app (puente `window.TacazoNativo.anuncioConPremio`, que llega con las
  apps en la fase 6), junto con el permiso de rastreo de iOS.

```mermaid
sequenceDiagram
  actor J as Jugador
  participant App
  participant AdMob
  participant API as apps/api
  J->>App: «Ver un anuncio y ganar 50»
  App->>AdMob: anuncio con premio (user_id = jugador)
  AdMob-->>J: anuncio completo
  AdMob->>API: GET /anuncios/admob?…&signature&key_id
  API->>API: verifica la firma, saldo < 50 y límite diario
  API-->>AdMob: 200 (acreditado, repetido, límite…)
  App->>API: GET /monedas hasta ver el saldo nuevo
```

## Tienda con dinero real

Está **apagada**: la API solo la abre con `TACAZO_TIENDA_REAL=1` y las
variables de al menos una tienda ([DESPLIEGUE.md](DESPLIEGUE.md#variables-de-entorno)).
Además, el botón de pagar solo aparece dentro de la app cuando el puente nativo
trae `comprar` (el plugin de pagos se instala al crear las cuentas). En la web
nunca se cobra.

| Producto | sku en las tiendas | Precio total (IVA incluido) | Da |
| --- | --- | --- | --- |
| 1.000 monedas | `tacazo_monedas_1000` | $4.900 | Monedas (consumible) |
| 3.000 monedas | `tacazo_monedas_3000` | $12.900 | Monedas (consumible) |
| 7.000 monedas | `tacazo_monedas_7000` | $24.900 | Monedas (consumible) |
| Taco dorado | `tacazo_taco_dorado` | $5.900 | Cosmético |
| Paño noche | `tacazo_pano_noche` | $5.900 | Cosmético |
| Pase de temporada | `tacazo_pase_temporada` | $9.900 | +100 monedas en el premio diario hasta el fin del trimestre |
| Sin anuncios | `tacazo_sin_anuncios` | $7.900 | Cobrar el premio por anuncio sin ver el anuncio (mismas reglas y límite) |

Los precios están en `apps/api/src/tienda.ts`; en las consolas de las tiendas
se crean los productos con esos sku y los mismos precios.

### Reglas

- **El cliente nunca dice «ya pagué»**: manda el recibo y el servidor lo valida
  con la tienda antes de acreditar (`apps/api/src/recibos.ts`).
  - Google Play: con una cuenta de servicio consulta la compra en la Android
    Publisher API y la consume (monedas) o la reconoce (lo demás); si no, Google
    la reembolsa sola a los 3 días. Los pagos pendientes no se acreditan hasta
    que se confirmen.
  - App Store: verifica la transacción firmada de StoreKit 2 (cadena de
    certificados hasta Apple Root CA G3, fijada por su huella SHA-256; OID de
    la App Store; firma ES256) y el bundle. Las compras del sandbox solo con
    `APPLE_ACEPTAR_SANDBOX=1`.
- La misma transacción no se acredita dos veces ni a otro jugador.
- Solo mayores de edad (el último rango declarado debe ser 18+).
- Se muestra siempre el precio total, con cuánto de él es IVA.
- **Reembolsos**: Google avisa por Pub/Sub (`POST /tienda-real/google/avisos`,
  firmado con OIDC por la cuenta configurada) y Apple por App Store Server
  Notifications v2 (`POST /tienda-real/apple/avisos`, firmado como las
  transacciones). Se quitan las monedas que le queden (el saldo nunca queda
  negativo), el cosmético o el derecho.
- Todo corre con el rol `tacazo_monedas`. Las compras quedan en `compras` (por
  contabilidad, aunque se borre la cuenta) y lo que da el pase y «sin
  anuncios» en `derechos`.

```mermaid
sequenceDiagram
  participant App
  participant Tienda as Google Play / App Store
  participant API
  App->>Tienda: comprar(sku)
  Tienda-->>App: recibo (purchaseToken o JWS)
  App->>API: POST /tienda-real/google o /apple
  API->>Tienda: valida (Android Publisher API o firma de Apple)
  API->>API: acredita una vez (tacazo_monedas)
  API-->>App: resultado y saldo
  Tienda-->>API: aviso de reembolso
  API->>API: quita lo que dio
```
