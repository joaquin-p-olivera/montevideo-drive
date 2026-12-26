# Rivera · Red eléctrica y telefónica aérea

[F0-81 · #437](https://github.com/joaquin-p-olivera/montevideo-drive/issues/437) · [Modelos y fuentes](../../../../../art/technical/rivera/overhead/) · [Recorrido](approach.mp4) · [Estadísticas de Babylon](stats.json)

![Poste central y derivación hacia la vereda opuesta](street.jpg)

[Conjunto](network.jpg) · [Planta](plan.jpg) · [Vanos de distribución](span.jpg) · [Cruce telefónico](crossing.jpg)

Ensayo independiente con tres apoyos de distribución y un poste telefónico al otro lado de la calle. Los recursos originales se generaron en metros con texturas procedurales. Las posiciones y medidas ilustran el montaje y están pendientes de contraste con DE y DA. La red municipal de alumbrado de [buildCables](../../../../../web/src/furniture.js) y los [cables de fachada](../utilities/README.md) quedan separados. Confirmar el tipo de red antes de usar estas piezas sobre puntos reales.

## Geometría y presupuesto

| Módulo | Unidades | LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|---:|
| [timber · madera con cruceta](timber.jpg) | 2 | 786 | 404 | 220 |
| [concrete · hormigón con derivación](concrete.jpg) | 1 | 782 | 400 | 228 |
| [service · madera para telefonía](crossing.jpg) | 1 | 120 | 72 | 24 |
| [transformer · cuba y aletas](transformer.jpg) | 1 | 786 | 354 | 132 |
| [phone · caja y reserva](coil.jpg) | 2 | 782 | 290 | 68 |
| [span · cinco conductores](span.jpg) | 2 | 960 | 320 | 120 |
| [crossing · cruce de telefonía](crossing.jpg) | 1 | 192 | 64 | 24 |
| **Triángulos del tendido** | **10** | **6.936** | **2.918** | **1.224** |

21 GLB de una primitiva suman 699.120 bytes. Conservar en el mismo directorio paint.png y surface.png, de 400.831 y 159.976 bytes. Peso total de los modelos y mapas de 1.259.927 bytes. Un material PBR opaco compartido. Los dos atlas de 1024², con rugosidad en G y metalicidad en B del segundo, ocuparían unos 10,67 MiB como RGBA8 con mipmaps completos.

Babylon registró siete llamadas de dibujo para el kit en cada nivel uniforme y 29 con las referencias importadas. Se midió el pase principal sin sombras, asfalto ni rellenos. Las imágenes incluyen esos elementos. El uso de varias distancias simultáneas y las sombras puede incrementar el costo. Visor WebGL en Chromium 156 con SwiftShader. Falta medir en WebGPU sobre M2 con PE.

## Montaje y límites

- Eje X paralelo al cordón, +Y arriba y +Z hacia la calle. Poste, transformador y caja comparten origen al pie del apoyo. Los vanos se anclan por el punto medio en planta a cota de vereda. El modelo presupone apoyos a igual cota.
- En el visor los tres apoyos principales están en X = −10,80 / 0 / 10,80 y Z = 2,58. Dos piezas span se centran en X = ±5,40. El transformador y una caja se montan en el poste central. El poste de servicio y la segunda caja se sitúan en X = 0 y Z = 16,98. El cruce se centra en Z = 9,78 con desplazamiento lateral interno de 19 cm.
- [Cruceta y aisladores](insulators.jpg) sujetan tres líneas a Y = 9,24. Los otros dos cables se apoyan a 7,91 y 6,72 m. Las flechas de referencia se escalan con la longitud y se interpolan con una parábola. Los vanos pasan de 16 a 8 y 4 segmentos con secciones de 6, 4 y 3 lados. Los extremos mantienen el eje. Cambiar juntos los vanos contiguos para que coincida el contorno de cada unión.
- El cruce de 14,40 m tiene anclajes a 6,46 m y flecha de 40 cm. El borde inferior más bajo de los tres niveles está a 6,034 m sobre la vereda y 6,184 m sobre la calzada a Y = −0,15. El tendido longitudinal conserva al menos 6,287 m sobre la vereda. En los 2,20 m inferiores del poste el radio máximo es de 0,217 m. Quedan más de 2,36 m hacia el interior de la vereda y 0,35 m al borde exterior. Son mediciones del ejemplo visual, sin validación normativa ni cambios de colisión.
- Los diámetros visuales se multiplican por 1,14 y 1,42 en los dos niveles lejanos para cuidar la continuidad. El LOD2 omite la reserva de cable y las aletas. Revisar el parpadeo de los conductores contra el cielo y la desaparición de la reserva con las cámaras del juego.

## Comparación

| Distancia horizontal | Desde el frente | Diagonal |
|---|---|---|
| 3 m | [Detalle](front-3.jpg) | [Cruceta](angle-3.jpg) |
| 15 m | [Calle](front-15.jpg) | [Calle](angle-15.jpg) |
| 40 m | [Perfil](front-40.jpg) | [Perfil](angle-40.jpg) |

En las dos vistas frontales lejanas se giró la cámara 10,3° alrededor del poste para evitar la oclusión desde la vereda opuesta. Comparación fija a 10 m en [LOD0](compare-0.jpg), [LOD1](compare-1.jpg) y [LOD2](compare-2.jpg). El video reproduce una pasada de 36 m a 43,2 km/h, con la cámara a 1,30 m sobre la cota de vereda. Los 61 cuadros a 20 fps y 1280 × 720 permiten comparar cambios globales de nivel. La reproducción no mide rendimiento.

## Reproducción

Desde la raíz, con Python, NumPy, Pillow, Playwright, dependencias de web instaladas, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.overhead.overhead
python -m unittest art.technical.rivera.overhead.test_overhead
python -m art.technical.rivera.overhead.capture
python -m art.technical.rivera.overhead.capture --motion
```

Para otros largos, generar fuera de la carpeta publicada y ajustar los pivotes del montaje a la nueva separación. La prueba cubre 6, 19 y 24 m, además de la escena incluida. Verifica regeneración byte a byte, UV, triángulos, centros de anclaje, uniones y alturas.

```sh
python -m art.technical.rivera.overhead.overhead --length 19 --crossing 12 --output /tmp/rivera-overhead
```
