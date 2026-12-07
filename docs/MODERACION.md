# Anti-trampas y moderación

Nada se sanciona de forma automática. Las señales y los reportes abren un
caso, y una persona de moderación decide después de ver las repeticiones. La
rutina diaria y el canal de soporte están en [SOPORTE.md](SOPORTE.md).

## Señales

Código: `apps/api/src/senales.ts`. Se calculan volviendo a jugar las
repeticiones guardadas con el mismo motor, así que solo usan lo que el
servidor ya validó.

| Señal | Qué mide | Por qué |
| --- | --- | --- |
| `punteria` | Error mediano entre el ángulo del tiro y la línea exacta de bola fantasma, en tiros limpios metidos (sin efecto lateral ni inclinación) | Una persona tiene temblor; un programa que calcula el tiro no |
| `cortes` | Proporción de cortes de más de 60° que entran | Meter casi todos los cortes difíciles es raro incluso para los mejores |
| `tiempo` | Desviación del tiempo para pensar, descontando la animación del tiro anterior | Un programa tira siempre al mismo ritmo |

Cada señal exige un mínimo de muestras antes de opinar. El puntaje es la
cantidad de señales activas; desde 2 se abre un caso.

Los umbrales de producción van en la variable privada `TACAZO_UMBRALES`
(JSON), para que nadie los lea en el repo y juegue justo por debajo. Los de
`UMBRALES_EJEMPLO` solo sirven para las pruebas.

## Trabajo nocturno

`pnpm --filter @tacazo/api senales` corre cada noche con `DATABASE_URL` y
`TACAZO_UMBRALES`:

1. Toma las partidas clasificatorias de los últimos 7 días y suma las
   muestras de cada jugador.
2. Abre o actualiza un caso para quien pase el umbral (un solo caso abierto
   por jugador).
3. Abre caso a quien tenga reportes de trampa de 3 personas distintas en
   30 días.

Las repeticiones de otra versión del motor no se miden: la física cambió.

## Reportes

Desde el final de una partida, cada jugador puede reportar al rival una vez
por partida, con motivo `trampa`, `nombre`, `abandono`, `chat` u `otro` y hasta 500
caracteres. Máximo 10 reportes por día. La base solo acepta reportes de
partidas en las que jugaron los dos, y nadie ve reportes ajenos.

## Chat

El chat de partida (`packages/core/src/chat.ts`) tiene frases rápidas y texto
de hasta 80 caracteres. El servidor de partidas limpia cada línea antes de
reenviarla: tapa groserías en español, inglés y portugués (también con letras
repetidas, números en lugar de letras o letras separadas), enlaces, correos y
números de 6 cifras o más. Cada jugador puede mandar una línea cada 2 s (con
ráfagas de 3) y se guardan hasta 200 por partida.

- El chat va en la repetición que se guarda (para revisar un reporte con
  motivo «Chat ofensivo»), pero no en la repetición pública ni en la del
  espectador.
- Cada quien puede apagar el chat o bloquear a un rival por su nombre; el
  bloqueo se recuerda en su dispositivo.
- El filtro es una primera barrera. Lo que se escape se reporta y lo revisa una
  persona, como cualquier otro reporte.

## Sanciones

Cada sanción sube un escalón respecto a las vigentes del último año:

| Nivel | Sanción |
| --- | --- |
| 1 | Aviso |
| 2 | Un día sin clasificatorias |
| 3 | Siete días sin jugar |
| 4 | Cuenta cerrada |

El servidor de partidas consulta `restricciones()` antes de poner a alguien
en la cola.

## Cómo se modera

Los jugadores reportan desde **Partidas** en el juego (sus últimas 20
clasificatorias) y apelan desde la misma pantalla. Moderación trabaja con la
herramienta de línea de comandos, con su propia `DATABASE_URL`:

```bash
pnpm --filter @tacazo/api moderar pendientes
pnpm --filter @tacazo/api moderar sancionar <revisión> <tu-nombre> "Puntería imposible en 40 tiros"
pnpm --filter @tacazo/api moderar descartar <revisión> <tu-nombre> "Racha buena, tiempos humanos"
pnpm --filter @tacazo/api moderar apelacion <sanción> aceptar
```

`pendientes` lista los casos abiertos y las apelaciones sin responder, los más
viejos primero. Antes de sancionar se miran las repeticiones de las partidas
del caso. La meta es responder todo en 48 horas.

## Apelación

El jugador sancionado puede apelar una vez, dentro de 14 días, con al menos
10 caracteres. Si moderación la acepta, la sanción se levanta y deja de
contar para el siguiente escalón.

## Permisos

| Rol | Puede |
| --- | --- |
| `tacazo_api` | Crear y ver sus reportes, ver y apelar sus sanciones |
| `tacazo_partidas` | Leer sanciones |
| `tacazo_moderacion` | Leer partidas y reportes, crear y resolver casos y sanciones |

Detalle del flujo en [DIAGRAMAS.md](DIAGRAMAS.md#moderación).
