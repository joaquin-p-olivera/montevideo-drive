# F0-122 · Suelo seco de Rivera y Donizetti

> [Ajuste posterior del cordón de TaTa pedido por DA](cordon/README.md). Las láminas y las pasadas de esta página conservan el control original.
[Pedido de DA](https://github.com/joaquin-p-olivera/montevideo-drive/issues/544) · [Criterios de revisión](https://github.com/joaquin-p-olivera/montevideo-drive/pull/543)

Control `1cc78be` tras #536 y propuesta `868d9ce`. Capturas de Play WebGPU a las 12, despejado, exposición fija, calidad alta y asfalto 4096. Ambas series conservan la luz de la misma base, sin incorporar #540. El modo de prueba fija las cámaras. En Play detallado el acabado se aplica directamente, sin un selector nuevo.

## Revisión por posición

Cada lámina conserva 1280 × 720 por lado. Izquierda para el control, derecha para la propuesta.

| Tramo | A pie · 3 m | 3 m a 45° | A pie · 15 m | GT · aprox. 40 m |
| --- | --- | --- | --- | --- |
| Rivera y Solano López | [TaTa](r03.jpg) | [Apoyo y esquina](r45.jpg) | [Acceso](r15.jpg) | [Aproximación](r40.jpg) |
| Donizetti entre Rivera y Verdi | [Vereda](d03.jpg) | [Canto](d45.jpg) | [Calzada](d15.jpg) | [Aproximación](d40.jpg) |

![Apoyo de la columna y esquina](r45.jpg)

La base gris estaba suspendida en las dos vistas. En las coordenadas de juego (−108,63 m, 187,68 m) la cota original era 16,00 m y la vereda tras la corrección de terreno quedaba a 14,952 m. La brida ahora arranca en 14,94 m, con 12 mm de asiento. Se mantiene la planta y el giro. No se agregó geometría al rebaje ni se cambió su pendiente. El semáforo verde conserva su posición. Las colisiones peatonales de #523 corresponden a GE.

![Reparación y doble amarilla](road.jpg)

Los parches son ejemplos de mantenimiento, sin atribuir daños reales a estos puntos. Las secciones se miden en metros desde un origen del juego, con eje longitudinal y desplazamiento positivo a la derecha. Cada borde tiene su propio ajuste lineal. La máscara pierde intensidad en los 2,4 m extremos y queda en cero al mojar el pavimento. El acabado de Donizetti usa los mismos materiales con otro ancho de vía, orientación de los bordes y corte. Los autos estacionados limitan la vista de la vereda desde el centro de esa calle.

## Muestras y canales

![Regla de un metro y cuatro muestras sin luz](muestras.jpg)

La lámina ilustra el acabado con los fragmentos GLSL del mismo módulo sobre muestras planas de 2 × 0,8 m. La ganancia por muestra, las líneas de prueba y el fondo gris facilitan la lectura de la escala. Las capturas WebGPU de arriba incluyen el compuesto completo, la oclusión y la luz de Play.

| Uso | Metros y UV | Origen y canales |
| --- | --- | --- |
| Mezcla seca | 3 m por repetición. Reparación de 4,70 × 1,52 m en Rivera y 2,60 × 1,09 m en Donizetti. Dos rodadas a 79 cm del eje de corte. | Asphalt 02, Rob Tuytel. Albedo sRGB, normal GL +Y lineal sobre los mismos UV, sin invertir el verde. Se conserva la reparación de la misma zona en color, normal y rugosidad. En hormigón se conserva Gravel Concrete. ORM lineal a 12 m con oclusión en R, rugosidad en G, control metálico en B y desgaste en A. Rugosidad seca 0,72–0,90. |
| Pintura | Máscara de 12 m y pérdidas centimétricas. Se conserva la cobertura y el eje de cada línea. | RGB sRGB de la máscara original de fracturas con color por vértice. Se conserva el alfa de cobertura. Rugosidad 0,52–0,73. |
| Baldosa | 6 piezas por 1,85 m, compuesto de 5,55 m. Junta nominal de 5 mm y lotes de 10 × 7. | Concrete Tiles con árido de Concrete Pavement. Color sRGB, normales y ORM lineales. Rugosidad 0,62–0,83. |
| Cordón y cuneta | UV de 1,8 m longitudinales y 1/12 de V por cara de 15 cm. Junta de tramo cada 1,25 m. | Concrete Pavement. Albedo sRGB, normal y rugosidad G lineales. Canto de 14 cm sobre la vereda con desgaste y bisel por normal en el frente. Rugosidad 0,70–0,89. |

[Créditos de los escaneos CC0](../../../../../../web/public/textures/CREDITS.md). Máscaras y acabado procedural originales del proyecto bajo [MIT](../../../../../../LICENSE). Sin fotos de calle ni píxeles de los conceptos de DA.

## Costo en el mismo equipo

- `public/babylon/game.js` pasa de 9.077.277 a 9.081.942 bytes. Con gzip nivel 9 pasa de 2.249.453 a 2.251.235 bytes (+1.782). La descarga real depende de la compresión del servidor.
- Los cinco materiales de suelo conservan los mismos mapas y mipmaps. El cambio requiere 0 bytes de texturas adicionales, 0 samplers y 0 triángulos nuevos. Suma un escalar por material y operaciones en fragmento. No se midió la memoria privada del controlador.
- [Contadores por vista](views.csv). El contador de bytes residentes corresponde a geometría, separado del recuento de texturas.

Las nueve vistas dan las mismas llamadas e índices activos en ambos lados. A pie se registraron de 631 a 857 llamadas, desde el GT 999 en Rivera y 694 en Donizetti. La primera toma arrojó 208 frente a 210 texturas de escena durante la carga. En las otras ocho el recuento coincide y el máximo es 214 en ambas series.

### Lectura de la doble amarilla

En la aproximación del GT a TaTa, la separación de brillo entre la marca y el asfalto contiguo pasó de **55,1 a 65,7** sobre 255. La pintura mantiene un promedio de 200 en ambos lados. El asfalto adyacente baja de 144,9 a 134,3.

Medición sobre los JPEG originales de `r40`, antes de armar la lámina. En el control se seleccionaron 1.601 píxeles entre x 420–559 e y 470–599 con R−B > 50, R > 170 y G > 149. Se reutilizaron las mismas coordenadas en la propuesta y se comparó cada punto con el situado 70 píxeles a la izquierda. La métrica es la media de diferencias de luma codificada (0,2126 R + 0,7152 G + 0,0722 B), limitada a esa zona y a esa luz.

## Recorrido y límites de la medición

[Pasadas del GT con HUD](gt.mp4) · [Resultados por posición](gt.csv)

El video compara tres salidas reproducibles desde el mismo punto de Rivera. La izquierda muestra el control y la derecha, la propuesta. Son 12 fotogramas por pasada de 4 s simulados, con el auto acelerando hasta recorrer 39,1 m. La frecuencia de muestreo de 3 Hz permite comparar posiciones pero no descarta parpadeos breves. Se mantienen el HUD, la cámara de seguimiento y los mismos tiempos de simulación en ambos lados.

Protocolo local en Chromium 156, SwiftShader WebGPU, 640 × 360. Se calienta la salida una vez, se espera a la cola anterior, se cronometra un cuadro de `study.frame` y se espera a que la GPU termine. Incluye restaurar la salida y avanzar la simulación hasta la posición. La captura JPEG queda fuera del tiempo. Se informa p95 por rango más cercano de 36 cuadros por versión. Sirve para detectar regresiones grandes con el mismo protocolo. Quedan pendientes con GE y PE el tiempo de cuadro continuo y la validación de 30 FPS en M2.

| Medición de las tres pasadas | Control | Propuesta |
| --- | ---: | ---: |
| Llamadas, mediana / máximo | 924 / 937 | 924 / 937 |
| Tiempo mediano, ms | 3.569,2 | 3.700,2 |
| p95, ms | 5.213,4 | 4.007,8 |

La mediana subió un 3,7 %. El control tuvo varios picos mayores de 4,5 s que no se repitieron en la propuesta. Con renderizado por software y esta cantidad de muestras, la caída del p95 no permite atribuir una mejora al material. La coincidencia de posiciones del GT se comprobó con tolerancia de 1 mm.

## Reproducción

En cada revisión, hacer `npm ci && npm run build` dentro de `web` y conservar `public` en un directorio independiente. Ejecutar desde la raíz de la propuesta con Playwright, Pillow, Chromium, DejaVu Sans, Node y FFmpeg. El primer argumento de las capturas es el directorio que contiene `public`.

```sh
for serie in antes despues
do
  python -m art.technical.rivera.integration.dry_ground "/tmp/$serie" "/tmp/fijas-$serie"
  MOTION=1 python -m art.technical.rivera.integration.dry_ground "/tmp/$serie" "/tmp/gt-$serie"
done
python -m art.technical.rivera.integration.ground_swatches /tmp/muestras.jpg
ffmpeg -framerate 3 -i /tmp/gt-antes/%02d.jpg -framerate 3 -i /tmp/gt-despues/%02d.jpg \
  -filter_complex hstack -an -c:v libx264 -crf 16 -pix_fmt yuv420p /tmp/gt.mp4
```

## Revisión solicitada

1. DA y PE pueden señalar de forma independiente la puerta en el [control sin rótulos](control.jpg) y distinguir reparación y pintura en [Rivera](road.jpg). Registrar las respuestas en el PR antes de dar la revisión por cerrada.
2. Revisar a velocidad real el canto del cordón, el desgaste de la doble amarilla y las juntas de la vereda. En la luz de control se distingue mejor el canto superior. El pie del cordón sigue oscuro, sobre todo frente a TaTa.
3. Repetir con la fase de luz de PE estabilizada al mediodía, 18:30 y mediodía cubierto. La revisión de lluvia corresponde a la fase 3.
