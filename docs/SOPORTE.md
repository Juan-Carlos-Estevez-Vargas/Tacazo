# Soporte y moderación activa

## Canal de soporte

| Canal | Para qué | Dónde |
| --- | --- | --- |
| Página «Ayuda» | Preguntas frecuentes y el correo de contacto | [soporte.html](../apps/client/public/soporte.html), enlazada en el pie del juego |
| Correo de contacto | Fallas, compras que no llegaron, datos personales | El mismo de la política de privacidad (pendiente de llenar) |
| Reportes en el juego | Trampas, nombres ofensivos, abandono, chat | «Partidas» → «Reportar» |
| Apelaciones | Una por sanción, dentro de 14 días | «Partidas» → «Sanciones» |
| Aviso privado en GitHub | Fallas de seguridad | [SECURITY.md](../SECURITY.md) |

Tiempos de respuesta: correo en máximo 5 días hábiles; consultas de datos en
10 días hábiles y reclamos en 15 (Ley 1581); reportes y apelaciones en máximo
5 días.

## Rutina de moderación

Nada se sanciona solo ([MODERACION.md](MODERACION.md)). La rutina:

| Cuándo | Qué | Cómo |
| --- | --- | --- |
| Cada noche (automático) | Señales anti-trampas sobre las clasificatorias de 7 días | [senales.yml](../.github/workflows/senales.yml) |
| Cada día | Revisar casos y reportes pendientes, viendo la repetición | `pnpm --filter @tacazo/api moderar pendientes` |
| Cada día | Resolver apelaciones | `pnpm --filter @tacazo/api moderar apelacion <sanción> aceptar\|rechazar` |
| Cada semana | Panel de monedas (fuentes y sumideros) para ver abusos | `pnpm --filter @tacazo/api monedas` |
| Al recibir un aviso | Errores 500 y caídas llegan al webhook de alertas | `TACAZO_ALERTAS_WEBHOOK` ([DESPLIEGUE.md](DESPLIEGUE.md)) |

## Publicar una versión

1. Fusionar a `main` con CI en verde, con mensajes en Conventional Commits.
2. Revisar y fusionar el PR «chore: publicar la versión X.Y.Z» que abre
   [version.yml](../.github/workflows/version.yml). Sube las versiones y
   escribe el [CHANGELOG](../CHANGELOG.md) solo.
3. Al fusionarlo se crean la etiqueta y el release, se despliegan la web y los
   servidores ([despliegue.yml](../.github/workflows/despliegue.yml)) y se
   firma el AAB de Android ([android.yml](../.github/workflows/android.yml));
   cada paso se salta si le faltan sus credenciales. Detalle en
   [DESPLIEGUE.md](DESPLIEGUE.md#versiones).
4. Si algo sale mal, [volver a la versión anterior](DESPLIEGUE.md#volver-a-la-versión-anterior).
