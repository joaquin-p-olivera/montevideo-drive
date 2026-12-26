# Rivera · Azoteas y equipamiento de edificios

[F0-79 · #433](https://github.com/joaquin-p-olivera/montevideo-drive/issues/433) · [Fuentes y modelos](../../../../../art/technical/rivera/roofs/) · [Cámara de conducción](approach.mp4) · [Mediciones](stats.json)

![Tres azoteas de ensayo](skyline.jpg)

[Desde la calzada](street.jpg) · [Distribución en planta](plan.jpg)

Las tres composiciones muestran cómo cambia el perfil de una cubierta baja con equipos de distinta altura y retiro. Son ensayos originales para la biblioteca, sin correspondencia con inmuebles relevados. Se reutilizan las fachadas de prueba, ventanas, accesos, garajes, plantas y veredas de Rivera. El visor es independiente del juego.

## Piezas y triángulos por unidad

| Pieza | Instancias | LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|---:|
| [Tanque de polietileno con nervaduras](tank.jpg) | 3 | 952 | 216 | 116 |
| [Depósito de hormigón elevado con escalera](front-3.jpg) | 1 | 472 | 228 | 116 |
| [Antena de televisión](aerial.jpg) | 2 | 204 | 96 | 52 |
| [Parabólica con receptor](dish.jpg) | 2 | 392 | 248 | 100 |
| [Chimenea de parrillero](flue.jpg) | 2 | 108 | 96 | 60 |
| [Caseta de acceso con ventilación](access.jpg) | 2 | 228 | 168 | 60 |
| [Tramo de pretil](parapet.jpg) | 60 | 36 | 24 | 12 |
| [Panel fotovoltaico](pv.jpg) | 2 | 120 | 96 | 64 |
| [Calefón solar con acumulador](heater.jpg) | 1 | 812 | 256 | 112 |
| **Total de las tres cubiertas** | **75** | **8.404** | **3.980** | **1.968** |

El primer nivel representa tubos individuales, nervaduras del tanque y escalera. El segundo simplifica herrajes, reduce segmentos y sustituye los tubos por un colector continuo. El tercero conserva los volúmenes principales, la curvatura de la parabólica, el hueco del remate de la chimenea y la altura del pretil.

## Implantación

- Metros, +Y arriba y +Z hacia la calle. Origen sobre el plano de apoyo. La puerta de la caseta y la cara útil del panel miran hacia +Z. Girar el equipo completo según la orientación del sitio.
- Cada losa mide 10,80 × 7,60 m. Las cotas de ensayo son 4,06, 4,38 y 4,70 m sobre la vereda. El [archivo de montaje](../../../../../art/technical/rivera/roofs/layout.json) guarda nombre, X relativo al centro del frente y Z en coordenadas del visor.
- Pretil de 1,80 × 0,56 m, profundidad máxima de 0,20 m. Seis tramos por frente y fondo, cuatro por lateral girados 90°. Los laterales se apoyan entre los extremos de los frentes. Verificar con PE si la cubierta ya tiene pretil antes de instanciar.
- El ensayo reserva un metro adicional frente al volumen de la caseta y verifica en planta que los equipos no se solapen ni invadan la banda perimetral. Las puertas son estáticas. No se modificaron colisiones ni navegación.
- Para situar las piezas, confirmar con DE la huella plana y cota de losa, con DA la presencia y densidad de equipos, y con GE los accesos. Evitar sumar la altura del tanque dos veces si ya está incluida en la cota geográfica.

## Material y presupuesto

Los 27 GLB suman 548.612 bytes y usan un material PBR opaco compartido. Conservar paint.png y surface.png junto a ellos. El primero aporta color, con manchas de humedad y óxido generadas por semilla. El segundo codifica rugosidad en G y metalicidad en B. La base se oscurece por color de vértice. Geometría y texturas generadas en el proyecto, sin fotos ni modelos externos.

Los PNG de 1024 × 1024 suman 495.329 bytes. Total de recursos de juego de 1.043.941 bytes sin documentación ni visor. Si ambos mapas se expanden a RGBA8 y se comparten con mipmaps completos, ocupan aproximadamente 10,67 MiB de GPU.

Se midieron nueve llamadas de dibujo de azoteas en cada nivel uniforme con thin instances y 31 para el conjunto importado. El contador excluye sombras, terreno y rellenos de fachada. Las imágenes sí los incluyen. Combinar niveles y activar sombras puede aumentar las llamadas. Validación en Chromium 156 con Babylon WebGL y SwiftShader. Quedan pendientes el perfil WebGPU en M2 y la comprobación de estabilidad de las varillas finas en el juego.

## Cámaras

| Distancia horizontal al depósito | Frontal | Diagonal elevada |
|---|---|---|
| 3 m | [Escalera](front-3.jpg) | [Apoyo](angle-3.jpg) |
| 15 m | [Desde calle](front-15.jpg) | [Perfil](angle-15.jpg) |
| 40 m | [Desde calle](front-40.jpg) | [Conjunto](angle-40.jpg) |

Comparar a cámara fija de 10 m [LOD0](compare-0.jpg), [LOD1](compare-1.jpg) y [LOD2](compare-2.jpg). El video desplaza la cámara 36 m en paralelo a la calle, a 1,30 m sobre la vereda. Son 61 cuadros a 20 fps y 1280 × 720, equivalentes a 43,2 km/h. Los niveles cambian a la vez para facilitar la revisión. La reproducción no mide FPS de juego.

## Reproducir desde la raíz

Usar Python con NumPy, Pillow y Playwright, las dependencias instaladas de web, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.roofs.roofs
python -m unittest art.technical.rivera.roofs.test_roofs
python -m art.technical.rivera.roofs.capture
python -m art.technical.rivera.roofs.capture --motion
```

Las pruebas regeneran los 29 archivos de recursos, comparan bytes, verifican UV y triángulos, revisan el apoyo y el espacio de cada equipo en los tres niveles.
