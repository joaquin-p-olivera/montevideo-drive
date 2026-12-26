# Rivera · Compresión selectiva KTX2

[F0-92](https://github.com/joaquin-p-olivera/montevideo-drive/issues/460) · [Paquete y herramientas](../../../../../art/technical/rivera/ktx2/) · [Resultados por mapa](metrics.json) · [Archivos y formatos en Babylon](scenes.json)

Con [F0-103](../residential/README.md), el catálogo completo tiene **399 GLB y 65 mapas**, 40 seleccionados para KTX2. El paquete mixto suma 19,74 MB de texturas únicas frente a 40,45 MB de originales. El exportador incorpora KHR_texture_basisu opcional en 357 GLB. Las medidas siguientes corresponden al ensayo inicial.

## Referencia original de F0-92

La variante mixta reduce las texturas de **21,57 a 13,41 MB** (37,8 %). Se suman una vez los archivos referenciados por los 351 GLB. Las cifras excluyen el transporte HTTP, la geometría y el decodificador. El repositorio conserva los originales y crece en 7.677.549 bytes de mapas nuevos, además de herramientas y evidencia.

[Auditoría de texturas del juego y modelos externos](audit.md) · 21 ensayos adicionales fuera del paquete.

[Exportar el subconjunto de Showcase y probar el asfalto 4K](showcase.md) · F0-96.

### Entrega inicial

El exportador prepara un directorio independiente. De 351 modelos, 309 reciben referencias opcionales KHR_texture_basisu que añaden 58.836 bytes a sus cabeceras en conjunto. Los otros 42 se copian sin cambios. Los GLB mantienen sus índices de imagen PNG, materiales y bloques binarios. Los originales y el cargador del juego quedan intactos.

- **18 colores opacos** en ETC1S con calidad 200, filtrado sRGB y mipmaps hasta 1 × 1.
- **10 superficies y 2 normales** en UASTC con Zstandard. El filtrado es lineal y las normales se renormalizan al reducirlas.
- **21 PNG conservados como primera opción**. En 17 casos KTX2 ocupaba tanto o más. El color de veredas excedió el límite de error (14,10). Las transparencias de cercos, jardines y copas de árboles se reservan hasta validar cobertura en movimiento a distancia. La máscara auxiliar de desgaste no se referencia en los GLB y queda fuera de los 51 mapas.

Los umbrales de este ensayo son error cuadrático medio expresado como raíz (RMSE) de hasta 12 sobre 255 en RGB visible, hasta 6 por canal en rugosidad G y metalicidad B y error angular de normales de hasta 7° en el percentil 95. Los peores valores seleccionados fueron 7,00 en color, 3,01 en rugosidad, 0,49 en metal y 4,53° en normales. Se comparó el nivel base decodificado a RGBA con el PNG. La transcodificación final de la GPU puede introducir diferencias adicionales.

### Memoria de textura según capacidades

| Ruta | MiB con mipmaps | Reducción frente a RGBA8 |
|---|---:|---:|
| PNG o salida íntegra RGBA8 | 244 | — |
| Paquete mixto con BC7 | 127 | 48,0 % |
| Paquete mixto con ASTC 4×4 y ETC2 | 114 | 53,3 % |

Se sumaron los bytes de todos los niveles que devolvió el decodificador de Babylon 9.40.0 para tres perfiles de capacidades. Los PNG restantes se cuentan como RGBA8. Se supone que cada mapa está residente una sola vez. Quedan fuera alineación del dispositivo, copias temporales, cachés y duplicación de recursos entre GLB. Es una estimación del contenido, sin medición de memoria física ni FPS en la M2.

## Comparación visual

Chromium 156, WebGL con SwiftShader, 1440 × 810, misma luz, encuadre y nivel cercano. El visor confirmó carga local, texturas listas y formatos 37492 (ETC2 RGB) y 37808 (ASTC 4×4). Las diferencias se midieron en los píxeles RGB del lienzo antes de guardar los JPEG. El grano fino en el portal de ladrillo es la comparación más exigente del conjunto.

| PNG | Mixto |
|---|---|
| ![Garaje original](gate-png.jpg) | ![Garaje mixto](gate-mixed.jpg) |
| ![Torre desde el auto](drive-png.jpg) | ![Torre desde el auto con KTX2](drive-mixed.jpg) |
| ![Portal original](brick-png.jpg) | ![Portal mixto](brick-mixed.jpg) |
| ![Refugio original](stop-png.jpg) | ![Refugio mixto](stop-mixed.jpg) |

| Cámara | Original | Revisión | RMSE RGB sobre 255 |
|---|---|---|---:|
| Portón a 3 m | [PNG](gate-png.jpg) | [Mixto](gate-mixed.jpg) | 2,782 |
| Calle a 14 m | [PNG](street-png.jpg) | [Mixto](street-mixed.jpg) | 0,830 |
| Apartamentos desde el auto | [PNG](drive-png.jpg) | [Mixto](drive-mixed.jpg) | 1,969 |
| Portal de ladrillo | [PNG](brick-png.jpg) | [Mixto](brick-mixed.jpg) | 3,275 |
| Parada | [PNG](stop-png.jpg) | [Mixto](stop-mixed.jpg) | 1,439 |
| Banco de madera | [PNG](bench-png.jpg) | [Mixto](bench-mixed.jpg) | 1,864 |

### Primera carga por escena

Bytes de archivos únicos servidos en cada escena, sin compresión HTTP. Se incluyen GLB, texturas y los módulos JS y WASM solicitados por el decodificador, sin el visor común. Las escenas se midieron por separado. La caché compartida podría amortizar el decodificador. Menos bytes no garantiza una carga más rápida.

| Visor | PNG | Mixto | De ellos, decodificador | Llamadas en ambas versiones |
|---|---:|---:|---:|---:|
| Garajes | 5.382.650 | 4.964.602 | 585.356 | 8 |
| Apartamentos | 7.663.404 | 6.564.402 | 543.912 | 4 |
| Paradas | 8.258.109 | 6.877.568 | 585.356 | 15 |

## Entrega a PE

1. Para probar los archivos ya generados, desde la raíz ejecutar los comandos siguientes. El destino debe estar vacío y fuera del árbol de Rivera.

   ```sh
   python -m art.technical.rivera.ktx2.pack /tmp/rivera-mixed
   python -m unittest art.technical.rivera.ktx2.test_ktx2
   ```
2. Servir los archivos conservando carpetas y nombres, con MIME image/ktx2. El manifiesto comprueba la huella de cada PNG seleccionado al exportar. Regenerar si cambia un original.
3. Configurar el decodificador antes de cargar el primer GLB. El ejemplo local.js y el visor capture.py sirven todo desde el mismo origen, sin CDN. Revisar permisos de workers y WASM, licencias del paquete y caché por URL. Compartir atlas entre instancias sin mezclar carpetas.
4. Un lector sin KHR_texture_basisu puede usar la referencia PNG estándar. Si Babylon reconoce la extensión pero falla el worker, no asumir recuperación automática. Elegir la ruta original antes de importar cuando falte el decodificador o reintentar el GLB original. Evitar precargar ambos juegos de texturas.
5. Antes de habilitar en el motor, medir carga fría y caliente, memoria y tiempos de cuadro en WebGPU M2 con la ruta de PE. Comprobar colores, costuras de atlas y transiciones. El ensayo no altera el mapa ni requiere cambios de DE.

## Reproducir la selección y las capturas

Linux x64, Node 24, Python con NumPy, Pillow y Playwright, Chromium en /usr/bin/chromium y dependencias de web instaladas. El paquete npm basisu 1.16.3 contiene el ejecutable que informa versión 1.15. Las dependencias de prueba se instalan fuera del repositorio. El codificador procesa hasta tres archivos en paralelo, cada uno en un hilo.

```sh
work=$(mktemp -d)
npm install --prefix "$work" --ignore-scripts --no-audit --no-fund basisu@1.16.3 @babylonjs/core@9.40.0 @babylonjs/ktx2decoder@9.40.0
export BASISU="$work/node_modules/basisu/bin/linux/x64/basisu"
python -m art.technical.rivera.ktx2.encode "$work/candidates"
python -m art.technical.rivera.ktx2.select_maps "$work/candidates" "$work/node_modules"
python -m art.technical.rivera.ktx2.capture "$work/node_modules"
python -m unittest art.technical.rivera.ktx2.test_ktx2
```
