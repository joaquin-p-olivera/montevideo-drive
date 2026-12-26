# F0-91 · Conflictos peatonales en Rivera

**[Ver la escena grupal de 30 segundos](v4-grupo.mp4)** · [Volver a la búsqueda en el contenedor](README.md)

| Toma individual | Duración | Qué mirar |
| --- | ---: | --- |
| [Insistencia](v4-insistencia.mp4) | 6 s | Victoria rechaza el pedido. Ricardo la sigue unos dos metros y ella se da vuelta. |
| [Discusión e intimidación](v4-discusion.mp4) | 6 s | Alternan gestos al hablar. Él acorta la distancia y ella levanta las manos. |
| [Empujón](v4-empujon.mp4) | 4 s | Las manos llegan al torso y Victoria retrocede. |
| [Golpe](v4-golpe.mp4) | 4 s | Ricardo carga el brazo derecho antes del golpe. Victoria se cubre y recupera el equilibrio. |
| [Testigos](v4-testigos.mp4) | 7 s | Malena se da vuelta y sale corriendo. Andrés se acerca y separa a los dos con los brazos extendidos. |
| [Desescalada sin agresión](v4-acuerdo.mp4) | 8 s | La discusión termina con una disculpa. Cada uno sigue su camino. |

Las tomas muestran el controlador del juego en el estudio de Rivera con cámara controlada. Se grabaron a 20 cuadros por segundo. Para ver el diálogo, activá la pista de subtítulos en español en un reproductor compatible. Los clips no llevan voces ni música.

## En el mapa del juego

| Discusión | Empujón | Intervención |
| --- | --- | --- |
| ![Victoria y Ricardo discuten](conflicto-discusion.jpg) | ![Empujón en la vereda](conflicto-empujon.jpg) | ![Andrés separa a la pareja](conflicto-intervencion.jpg) |

Capturas en WebGL con la cámara de inspección y el auto detenido en Buceo. En detalle alto, abrir `play.html?rivera=volume&reparto=conflicto`. El encuentro arranca en el pedido de monedas, junto al contenedor de Rivera en (-115,11 m, 198,73 m). Se activa a menos de 28 m, muestra subtítulos a menos de 22 m y se reinicia al alejarse más de 42 m. Para repetirlo, volver a entrar. El reloj de simulación controla las poses, la carrera y los subtítulos.

La ruta de revisión reproduce la escalada completa para facilitar la inspección. Para probar otras variantes, agregar los parámetros siguientes a la URL.

| Parámetro | Resultado |
| --- | --- |
| `&desenlace=salida` | Se acepta el rechazo de inmediato. |
| `&desenlace=discusion` | Hay insistencia y discusión sin contacto físico. |
| `&desenlace=natural` | Una decisión reproducible por visita. Los pesos iniciales corresponden a 35 % de salida, 50,7 % de discusión y 14,3 % de agresión. |
| `&temperamento=calmo` o `&temperamento=impulsivo` | En modo natural ajusta la insistencia y la probabilidad de agresión una vez que hay insistencia. |
| `&ambiente=tenso` | En modo natural aumenta un 20 % la probabilidad de insistencia, con tope del 100 %. |
| `&pareja=alternativa` | Federico y Daniel ocupan los papeles principales. La ropa y el modelo son independientes de la decisión. |

Se conserva `reparto=calle` con sus dos respuestas al pedido original. El conflicto es una escena opcional preparada para una vereda. No modifica el saldo, la salud, el tráfico ni las rutas generales. La intervención y la reacción al contacto son animaciones dirigidas. Los actores no esquivan obstáculos imprevistos mientras dura el encuentro.

## Presupuesto y reproducción

En detalle alto los dos participantes y los dos testigos comparten el cupo de cuatro peatones cercanos. En medio se muestran los protagonistas y en bajo se desactiva el encuentro. El modo opcional carga los rigs de Andrés y Malena al iniciar y los reutiliza en cada visita. Los personajes que no están en cuadro por su horario de entrada o salida se desactivan.

Desde la raíz del repositorio, con las dependencias de web, Playwright para Python, Chromium y FFmpeg instalados, ejecutar lo siguiente.

```sh
(cd web && npm run build:babylon && node tools/babylon/street-life.test.mjs)
python art/characters/street/capture.py v4
python art/characters/street/capture.py benchmark
```

También se puede pasar un nombre como `v4-golpe` para grabar únicamente ese clip.

### Medición local para PE

Chromium con SwiftShader, WebGL 2, 848 × 480. Se alternaron tres configuraciones sobre los mismos 36 instantes entre los segundos 14 y 19,25. Se descartaron seis cuadros iniciales por configuración. El tiempo abarca la animación, el render y la lectura de un píxel para esperar a WebGL. Se excluyeron la compresión JPEG y el guardado de video.

| Participantes visibles | Mediana por cuadro | Diferencia respecto al estudio vacío |
| --- | ---: | ---: |
| Ninguno | 171,80 ms | — |
| Dos protagonistas | 199,25 ms | +27,45 ms |
| Dos protagonistas y dos testigos | 220,70 ms | +48,90 ms |

Los dos testigos sumaron 21,45 ms frente a la pareja sola en esta corrida. La medición corresponde al estudio con render por software. Para estimar el costo en la ciudad completa hace falta repetir la medición en hardware objetivo con tráfico y peatones de fondo.
