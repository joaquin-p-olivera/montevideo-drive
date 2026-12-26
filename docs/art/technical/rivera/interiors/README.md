# Rivera · Interiores comerciales tras vidrio

[F0-85 · #446](https://github.com/joaquin-p-olivera/montevideo-drive/issues/446) · [Generador y modelos](../../../../../art/technical/rivera/interiors/) · [Pasada a 43,2 km/h](approach.mp4) · [Mediciones](stats.json)

![Cuatro variantes en la misma calle](street.jpg)

| Almacén La Esquina | Farmacia del Parque |
|---|---|
| ![Almacén](market.jpg) | ![Farmacia](pharmacy.jpg) |
| [Heladera](market-detail.jpg) · [Góndola y caja en diagonal](market-side.jpg) | [Mostrador y caja](pharmacy-detail.jpg) · [Estantes en diagonal](pharmacy-side.jpg) |
| **Panadería La Espiga** | **El Ceibo, café bar** |
| ![Panadería](bakery.jpg) | ![Cafetería](cafe.jpg) |
| [Exhibidor de pan](bakery-detail.jpg) · [Vista lateral](bakery-side.jpg) | [Mesas y cafetera](cafe-detail.jpg) · [Vista lateral](cafe-side.jpg) |

[Frente completo](row.jpg) · [Vidriera original](../README.md)

Son cuatro composiciones ficticias para evaluar profundidad, legibilidad y oclusión desde la calle. El Ceibo continúa la identidad de F0-50. La gráfica, los productos y la geometría son originales. Los rótulos se rasterizan con DejaVu Sans Bold. Las fotos de los comercios reales y las ubicaciones del piloto quedan fuera del ensayo.

## Montaje con F0-50

- Unidades en metros, centro del frente al nivel de vereda, +Y vertical y +Z hacia la calle. El visor usa el frente coffee de 5,40 m de ancho, entrada a la izquierda y dos paños de vidrio. Cada interior se coloca con la misma transformación que el frente. Las medidas de fondo son de prueba.
- Usar el [generador de la vidriera](../../../../../art/technical/rivera/generate.py) con la opción de interior vacío. Se conservan la puerta, el umbral, los montantes y el vidrio. Se omiten el fondo a Z = −0,98, la celosía alta, los productos y las lámparas anteriores. El visor genera esa envolvente en una carpeta temporal. Los seis GLB de F0-50 mantienen su contenido original y ya incluyen exhibición, por lo que taparían estas piezas.
- El interior incluye laterales, cielorraso, piso y pared posterior. Reservar 3,38 m de profundidad desde la fachada, un ancho interior máximo de 5,08 m y una altura de 2,80 m. El vidrio de exposición queda a Z = −0,175 y la pieza más cercana a Z = −0,296. El rótulo se divide en dos para dejar libre el montante central.
- Se reserva el tramo de entrada entre X = −2,40 y −1,31 hasta Z = −2,10, desde el piso hasta 2,18 m de altura. Las puertas son estáticas. Los locales son decorados visibles desde el exterior y no se habilita el ingreso.
- Para otras combinaciones, editar los métodos market, pharmacy, bakery y cafe de Room. Comparten rutinas de estantes, mostrador, caja y lámparas. Los muebles se agrupan al exportar para mantener una primitiva por local. Los rótulos y los productos se editan en atlas. La hilera de fondo de cada estante se resuelve en textura y los objetos próximos, como botellas, panes, tazas y frascos, tienen volumen.
- Antes de integrar, confirmar con PE el volumen disponible, la exposición tras vidrio y la convivencia con los reflejos. Validar rubros y densidad con DE y DA. El PR no cambia el renderer, los datos de edificios ni las colisiones.

Ejemplo para generar el frente vacío desde la raíz, con paint.png y surface.png de F0-50 junto al GLB en su propio directorio. Mantener separados los mapas del interior, que usan los mismos nombres.

```python
from art.technical.rivera.generate import build_shell

shell = build_shell("coffee", 0, 5.4, furnished=False)
shell.save("empty-coffee-0")
```

## Presupuesto gráfico

| Interior | LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|
| Almacén | 2.628 | 1.202 | 516 |
| Farmacia | 1.948 | 1.218 | 478 |
| Panadería | 4.598 | 1.164 | 532 |
| Café | 1.442 | 1.228 | 552 |
| **Triángulos interiores** | **10.616** | **4.812** | **2.078** |

Los 12 GLB ocupan 1.662.680 bytes. Los dos mapas de 1024 × 1024 suman 314.546 bytes. El total de interiores es de 1.977.226 bytes sin la envolvente, el visor ni las capturas. Un único material PBR opaco compartido con color, rugosidad en G, metalicidad en B y sombreado en vértices. Si ambos mapas se expanden a RGBA8 con mipmaps completos, requieren unos 10,67 MiB compartidos en GPU.

El visor midió cuatro llamadas de dibujo para los cuatro interiores a nivel uniforme y siete incluyendo el frente, vidrio y veredas instanciados. No se incluyen sombras ni calzada en el contador. Las capturas sí los incluyen. Las lámparas son geometría sin luces dinámicas adicionales. Chromium 156, Babylon WebGL y SwiftShader. Falta perfilar el juego en WebGPU sobre M2.

## Validación visual y reproducción

| Distancia horizontal | Frontal | Diagonal |
|---|---|---|
| 3 m | [Panadería](front-3.jpg) | [Farmacia](angle-3.jpg) |
| 15 m | [Frentes](front-15.jpg) | [Calle](angle-15.jpg) |
| 40 m | [Conjunto](front-40.jpg) | [Perfil](angle-40.jpg) |

Comparación a cámara fija de 3,22 m en [LOD0](compare-0.jpg), [LOD1](compare-1.jpg) y [LOD2](compare-2.jpg). Observar la sustitución de botellas por gráfica y la simplificación de luminarias. El video simula una pasada de 36 m a 1,30 m de altura sobre la vereda. Se renderizan 61 cuadros de 1280 × 720 a 20 fps con cambios de nivel globales para inspección. La velocidad del video no mide FPS del juego.

Desde la raíz con Python, NumPy, Pillow, las fuentes DejaVu de Linux, Playwright, Chromium en /usr/bin/chromium, FFmpeg con libx264 y dependencias de web instaladas.

```sh
python -m art.technical.rivera.interiors.interiors
python -m unittest art.technical.rivera.interiors.test_interiors art.technical.rivera.awnings.test_awnings
python -m art.technical.rivera.interiors.capture
python -m art.technical.rivera.interiors.capture --motion
```

Las pruebas verifican regeneración byte a byte, regresión del frente original, UV, triángulos, envolvente y despeje del acceso.
