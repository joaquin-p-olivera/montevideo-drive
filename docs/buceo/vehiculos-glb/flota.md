# Flota urbana de Buceo

La referencia anterior es `a311121`. En PC, con calidad Alta o Ultra, la furgoneta se elige desde el menú o con `?quality=ultra&vehicle=van`. La pickup y la familiar aparecen en el tráfico y el estacionamiento. El ómnibus conserva su servicio de Rivera. Son diseños originales, sin atribuirlos a un fabricante ni a una línea verificada.

| Modelo | Jugador | Tráfico cercano |
| --- | ---: | ---: |
| Pickup | — | 9.262 |
| Familiar | — | 9.132 |
| Furgoneta | 55.312 | 10.000 |
| Ómnibus | — | 7.176 |

Los números cuentan triángulos con cuatro ruedas, sin la sombra de contacto ni el cartel de destino. El ómnibus pasa a 1.266 triángulos a 65 m. El tráfico de autos usa la silueta simplificada al alejarse más de 55 m y vuelve al modelo cercano al aproximarse a menos de 48 m. Las ruedas lejanas de los autos quedan fijas. El taxi comparte carrocería con el compacto.

## Comprobaciones desde web

```sh
npm ci
npm run build
node tools/coachwork/build.mjs
node --test tools/coachwork.test.mjs tools/distant-cars.test.mjs tools/urban-bus-model.test.mjs
node tools/check-vehicles.mjs
node tools/check-fleet-green.mjs
```

Para la prueba de siluetas se proyectan las mallas cercanas y lejanas desde el costado, a 45 grados y de frente sobre una grilla de 2,5 cm. La intersección dividida por la unión debe superar el 90 % en cada vista. La prueba también verifica el apoyo de los cuatro neumáticos.

Pages ejecuta `node tools/coachwork/pack.mjs public` en su copia de despliegue. El script agrega al HTML un índice de archivos gzip con nombres derivados del contenido. No se debe ejecutar sobre el HTML versionado de trabajo. En desarrollo se usan directamente los GLB. Si el navegador carece de descompresión nativa o falla una descarga comprimida, solo ese archivo se carga en formato original.

## Comparación de conducción

El workflow `Buceo fleet in motion` prueba ambas revisiones con el mismo script de conducción. Graba 22 cuadros de cada recorrido en Ultra a 1280 × 720, con la furgoneta del jugador y la cámara de seguimiento. El primer tramo recorre Solano López hacia Rivera a las 14 h y el segundo recorre Rivera tras la lluvia a las 16 h. La entrada de acelerador se aplica a 30 Hz y se guarda un cuadro cada tres pasos. La cadencia de captura de 10 Hz no mide los FPS del juego.

Para comparar dos copias locales, instalar Pillow y Playwright, compilar ambas y ejecutar el mismo script desde el directorio web de cada una. Reemplazar HEAD_WEB por la ruta absoluta al web de la revisión nueva y OUT por un destino distinto para cada copia.

```sh
PYTHONPATH=tools python "$HEAD_WEB/tools/coachwork/drive.py" "$OUT" north
PYTHONPATH=tools python "$HEAD_WEB/tools/coachwork/drive.py" "$OUT" rivera
python "$HEAD_WEB/tools/motion-compare.py" "$BASE_OUT" "$HEAD_OUT" "$VIDEOS" --shots north rivera
```

El comparador comprueba cámara, posición, velocidad, hora y clima antes de codificar los videos. El artefacto `buceo-fleet-720p` contiene ambas versiones y las métricas por cuadro. Los montajes vertical y horizontal se publican por separado. Las llamadas de dibujo y los triángulos incluyen las pasadas auxiliares. Hace falta una GPU física para medir el tiempo de cuadro en un equipo de juego.
