# Cambios

Todos los cambios importantes del proyecto. Las notas de cada versión salen de
los commits ([Conventional Commits](https://www.conventionalcommits.org/es/))
y se publican en los
[releases](https://github.com/Juan-Carlos-Estevez-Vargas/Tacazo/releases).

## [Sin publicar]

## [1.0.0] - 2026-12-07

Primera versión completa del juego.

### Juego

- Motor de física determinista (versión 3) con efecto, curva, salto y massé,
  probado con tiros dorados.
- Modos: bola 8, bola 9, bola 10, carambola libre y a 3 bandas, y snooker.
- Práctica contra un bot de 3 niveles, partidas con amigo por enlace, reloj de
  turno, reconexión y repeticiones.
- Vista 3D opcional (se descarga solo al pedirla), música y efectos.
- Interfaz en español, inglés y portugués, y juego con teclado.

### Competitivo y social

- Jugadores invitados y cuentas con Neon Auth; rating Glicko-2 y cola
  clasificatoria por región.
- Torneos de 8 y 16 jugadores con cuadro y premios.
- Temporadas por trimestre, amigos por código, clubes, partidas en vivo para
  mirar con 30 s de retraso y repeticiones para compartir.
- Chat con frases rápidas y texto filtrado (groserías, enlaces y teléfonos),
  bloqueo y reporte.
- Eventos (fin de semana doble, hora feliz) y logros con premio.

### Economía

- Monedas que se ganan jugando, salas por nivel, premio diario y cosméticos
  que solo cambian el aspecto de la mesa.
- Anuncios discretos con consentimiento y anuncio con premio verificado en el
  servidor.
- Tienda con dinero real con recibos de Google Play y App Store validados en
  el servidor y reembolsos; apagada hasta crear las cuentas de las tiendas.

### Moderación, legal y operación

- Señales anti-trampas nocturnas, reportes, sanciones escalonadas y apelación;
  nada se sanciona solo.
- Términos, política de privacidad (Ley 1581), edad mínima, consentimiento con
  prueba, «Mis datos» para bajar o borrar todo, y página de ayuda.
- Base de datos con seguridad por fila, monitoreo, alertas, copias verificadas,
  vuelta atrás, prueba de carga y despliegue por tag a Fly.io y Cloudflare
  Pages, con el AAB de Android firmado para Google Play.

[Sin publicar]: https://github.com/Juan-Carlos-Estevez-Vargas/Tacazo/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Juan-Carlos-Estevez-Vargas/Tacazo/releases/tag/v1.0.0
