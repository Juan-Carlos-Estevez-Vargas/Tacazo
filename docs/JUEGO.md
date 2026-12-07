# Juego

Tacazo es billar 1 contra 1 en tiempo real. Este documento dice qué modos hay,
cómo se juega cada uno y en qué fase llega.

## Modos

| Modo | Mesa | Fase | Estado |
| --- | --- | --- | --- |
| Bola 8 | Pool de 9 pies, 6 troneras | 1 | Jugable: bot, amigo y clasificatoria |
| Bola 9 | Pool de 9 pies | 7 | Jugable: bot, amigo y clasificatoria |
| Bola 10 | Pool de 9 pies | 7 | Jugable: bot, amigo y clasificatoria |
| Carambola libre | Carambola de 2,84 m, sin troneras | 8 | Jugable: bot, amigo y clasificatoria |
| Carambola a 3 bandas | Carambola de 2,84 m | 8 | Jugable: bot, amigo y clasificatoria |
| Snooker | Snooker de 12 pies, troneras estrechas | 8 | Jugable: bot, amigo y clasificatoria |

Cada modo es una mesa (`TableSpec` en `packages/core`), un juego de bolas y un
motor de reglas propio, unidos en `packages/core/src/modos.ts` (interfaz
`Modo`). La sala del servidor, el cliente, el bot y las repeticiones solo
hablan con esa interfaz. El rating y las colas son por modo. La carambola a
una banda queda fuera por ahora: sale cuando haya jugadores pidiéndola.

## Formas de jugar

| Forma | Cuesta monedas | Mueve el rating |
| --- | --- | --- |
| Práctica contra bot (3 niveles) | No | No |
| Partida con amigo por enlace | No | No |
| Clasificatoria por sala | Sí, la entrada de la sala | Sí |
| Torneo de 8 o 16 (ver [ECONOMIA.md](ECONOMIA.md#torneos)) | Sí, la entrada de su sala | No; tiene su propio premio |

## Reglas

Las reglas se escriben aquí cuando se implementa cada modo, con un enlace a
sus pruebas.

### Bola 8

Código: `packages/core/src/reglas/bola8.ts`. Pruebas: `bola8.test.ts`, una por
falta. Las reglas no simulan nada: reciben los eventos de la física (choques,
bandas, troneras) y deciden faltas, turno y ganador.

| Situación | Qué pasa |
| --- | --- |
| Saque | Blanca en la cabecera. Es legal si cae una bola o al menos 4 bolas tocan banda. Después del saque la mesa sigue abierta |
| Saque ilegal o blanca en tronera en el saque | Turno al rival con bola en mano detrás de la línea de cabecera |
| La 8 cae en el saque | Vuelve al punto de pie; no se pierde |
| Mesa abierta | Se puede tocar primero cualquier bola menos la 8. La primera bola metida sin falta decide el grupo (lisas 1-7 o rayadas 9-15) |
| Sigue tirando | Si mete una de su grupo sin falta |
| Faltas | Blanca en tronera, no tocar ninguna bola, tocar primero una bola que no es suya, o que tras el contacto nada caiga ni toque banda |
| Después de una falta | Turno al rival con bola en mano en cualquier lugar |
| La 8 | Cuando ya no quedan bolas de su grupo. Hay que cantar la tronera |
| Gana | Mete la 8 en la tronera cantada sin falta |
| Pierde | Mete la 8 antes de tiempo, en otra tronera, sin cantar o con falta |

### Bola 9 y bola 10

Código: `packages/core/src/reglas/bola9.ts`. Pruebas: `bola9.test.ts`.

| Situación | Qué pasa |
| --- | --- |
| Armado | Bola 9: rombo con la 1 en la punta y la 9 en el centro. Bola 10: triángulo con la 10 en el centro |
| Saque | Hay que tocar la 1. Es legal si cae una bola o 4 bolas tocan banda |
| Siempre | Hay que tocar primero la bola más baja de la mesa |
| Bola 9 | Gana quien mete la 9 sin falta, también en el saque o en combinación |
| Bola 10 | Se canta tronera en cada tiro. Sigue quien mete la más baja en la tronera cantada; las demás que caen se quedan fuera. La 10 solo gana cuando es la más baja y va a la tronera cantada; si cae antes, vuelve al punto |
| Faltas | Las de bola 8. Bola en mano en toda la mesa para el rival. La bola final que cae con falta vuelve al punto |
| Tres faltas seguidas | Pierde la partida |
| Simplificado | Sin "push out" ni cantar seguridad |

### Carambola libre y a tres bandas

Código: `packages/core/src/reglas/carambola.ts`. Pruebas: `carambola.test.ts`.

| Situación | Qué pasa |
| --- | --- |
| Bolas | Blanca (jugador que sale), amarilla (el otro) y roja |
| Salida | Roja en el punto de pie, amarilla en el de cabecera y blanca en la línea de cabecera a un lado. Hay que tocar primero la roja |
| Punto (libre) | La bola del jugador toca las otras dos |
| Punto (tres bandas) | Además, toca banda al menos 3 veces antes de tocar la segunda bola |
| Turno | Quien hace punto sigue; si no, cuenta la entrada y pasa |
| Fin | Gana quien llega primero a 25 (libre) o 10 (tres bandas). Si se acaban las entradas (30 o 40), gana quien lleve más; con empate se sigue |

### Snooker

Código: `packages/core/src/reglas/snooker.ts`. Pruebas: `snooker.test.ts`.

| Situación | Qué pasa |
| --- | --- |
| Bolas | 15 rojas (1 punto) y amarilla 2, verde 3, marrón 4, azul 5, rosa 6, negra 7 |
| Saque | Desde la D, hay que tocar una roja |
| Con rojas | Roja y luego un color. El color que se toca primero es el elegido; solo vale meter ese y vuelve a su punto |
| Sin rojas | Los colores en orden, de amarilla a negra, y se quedan fuera |
| Faltas | Blanca en tronera, no tocar, tocar primero otra bola o meter la que no es. El rival suma lo mayor entre 4 y el valor de las bolas en juego |
| Blanca en tronera | El rival la deja dentro de la D |
| Fin | Al caer la negra final gana quien tenga más puntos; con empate, la negra vuelve y se sigue |
| Simplificado | Sin "free ball" ni "miss" |

### Tiros dorados por mesa

Los tiros dorados (`packages/core/test/tiros-dorados.json`) tienen 50 tiros de
pool, 10 de carambola y 10 de snooker. Si un cambio de física mueve un bit en
cualquiera de las tres mesas, la prueba falla.

### Jugar en el navegador

`pnpm --filter @tacazo/client dev` abre una partida de práctica contra el bot.

| Acción | Cómo |
| --- | --- |
| Apuntar | Mover el ratón o arrastrar el dedo sobre la mesa. Flechas ← → para afinar (con Mayús, más fino) |
| Tirar | Arrastrar la barra de potencia y soltar |
| Efecto | Tocar en la bola pequeña dónde le pega el taco; doble toque vuelve al centro |
| Curva | Subir la inclinación del taco y poner efecto lateral |
| Bola en mano | Arrastrar la blanca; detrás de la línea en el saque |
| Cantar la 8 | Tocar la tronera; queda marcada en latón |

En pantallas verticales la mesa gira y la cabecera queda abajo. Los sonidos se
sintetizan con Web Audio a partir de la velocidad de cada choque, y con
"reducir movimiento" no sale el polvo de tiza.

### Jugar con un amigo

Con el servidor de partidas encendido, **Jugar con un amigo** crea una sala y
muestra un enlace para copiar o compartir. Quien lo abre escribe su nombre y
se sienta. Los dos ven el tiro del otro, el reloj de turno y los avisos de
conexión. Si alguien recarga la página, vuelve a su silla. Al final, **Ver
repetición** repite la partida tiro a tiro. El detalle técnico está en
[MULTIJUGADOR.md](MULTIJUGADOR.md).

### Bot de práctica

Código: `packages/core/src/bot.ts`. Busca tiros con la bola fantasma, simula
los candidatos con el mismo motor y elige el mejor según las reglas. Con bola
en mano deja la blanca detrás de un tiro recto.

| Nivel | Tiros que prueba | Error de puntería |
| --- | --- | --- |
| Fácil | 6 | ±2,5° |
| Medio | 18 | ±0,8° |
| Difícil | 40 | ±0,15° |

Es determinista: con la misma semilla juega igual. Las pruebas juegan partidas
enteras y comprueban que el difícil le gana al fácil.

## Turno

- El reloj de turno vive en el servidor: 30 s. Si se acaba, es falta y el
  rival tiene bola en mano.
- Si alguien se desconecta, la sala lo espera 60 s; después pierde por abandono.

## Social

Código: `apps/api/src/social.ts`, `apps/client/src/social.ts` y el
espectador en `apps/game-server/src/sala.ts`.

- **Temporadas**: trimestrales (hora de Colombia). Al empezar una nueva, el
  trabajo nocturno guarda la tabla final de cada modo (quienes jugaron 10 o más
  clasificatorias) y aplica un reinicio suave: `r = 1500 + (r − 1500) / 2` y la
  incertidumbre sube 80 (hasta 350). Correrlo dos veces no cambia nada.
- **Amigos**: cada jugador tiene un código de 8 caracteres. La amistad se crea
  solo cuando los dos la piden; la base lo exige con seguridad por fila, así que
  nadie se agrega solo a la lista de otro.
- **Clubes**: un club por jugador, hasta 50 miembros, con código de 6
  caracteres para unirse. El rating del club es el promedio de sus 5 mejores en
  el modo. Si el dueño sale, el club pasa al miembro más antiguo; si no queda
  nadie, se cierra.
- **Espectador**: cualquier partida en juego se puede mirar desde «Social → En
  vivo» o con el enlace `?mirar=<sala>`. Se ve con 30 s de retraso para que no
  sirva para soplarle al jugador; el ganador aparece cuando el espectador llega
  al final. La repetición completa de una sala solo se entrega cuando termina.
- **Repeticiones compartidas**: en «Partidas», quien jugó una clasificatoria
  puede compartirla. Desde entonces es pública en `?repeticion=<id>`.

## Estudio de referencia del género

Para que Tacazo se sienta familiar, el género se estudia **jugando y
observando** al menos cinco juegos de billar en línea (#9). No se descompila
ningún juego, no se captura su tráfico y no se copian su arte, sonidos, textos,
pantallas ni valores internos.

| Qué esperan los jugadores | Visto en | Cómo lo resuelve Tacazo |
| --- | --- | --- |
| | | |
