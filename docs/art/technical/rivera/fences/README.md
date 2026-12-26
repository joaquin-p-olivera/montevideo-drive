# Rivera · Cerramientos residenciales

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[F0-78 · #430](https://github.com/joaquin-p-olivera/montevideo-drive/issues/430) · [GLB y fuentes](../../../../../art/technical/rivera/fences/) · [Recorrido desde la calzada](approach.mp4) · [Mediciones](stats.json)

![Acceso de madera, portillo y reja sobre ladrillo](front-3.jpg)

| Revoque e hierro pintado | Ladrillo y aros de hierro | Tejido galvanizado |
|---|---|---|
| ![Casa 1](render.jpg) | ![Casa 2](brick.jpg) | ![Casa 3](wire.jpg) |
| [Zócalo y remates](render-detail.jpg) | [Aros y coronamiento](brick-detail.jpg) | [Encuentro del tejido](wire-detail.jpg) |

[Buzón, timbre, placa y manija](mail.jpg) · [Planta](plan.jpg) · [Conjunto](street.jpg)

## Montaje

Tres viviendas de ensayo de 10,80 m de frente con 3,60 m de retiro. Combinan accesos, ventanas, garajes, plantas y veredas de la biblioteca. Las dimensiones, terminaciones y numeraciones son ilustrativas. Falta contrastarlas con DE y DA antes de situarlas en Rivera. Geometría y texturas originales generadas para el proyecto, sin fotos ni recursos externos.

Metros, sistema diestro, +Y arriba, +Z hacia la calle. Pivote en el suelo sobre el eje central de cada pieza. La hoja cerrada empieza 55 mm por encima del suelo. Usar los siguientes desplazamientos respecto del centro de cada lote. En el visor la fachada está en Z = −3,60 y todo el cerramiento en Z = −0,24.

| Pieza de izquierda a derecha | X (m) | Ancho reservado (m) |
|---|---:|---:|
| Pilar simple | −5,25 | 0,30 |
| Paño | −3,90 | 2,40 |
| Pilar simple | −2,55 | 0,30 |
| Portillo | −1,80 | 1,20 |
| Pilar con buzón | −1,05 | 0,30 |
| Paño | 0,30 | 2,40 |
| Pilar simple | 1,65 | 0,30 |
| Espacio para garaje | 3,60 | 3,60 |

El saliente máximo del buzón deja 27 mm hasta la vereda. La luz entre pilares mide 1,20 m. El portillo es estático y ocupa ese vano. GE debe definir apertura y colisiones si se habilita el paso. Para prolongar el muro, repetir paño y pilar cada 2,70 m sin duplicar el pilar compartido. Para cambiar la numeración, editar los dígitos del atlas en el generador. Los tres pilares numerados sólo difieren en UV.

## Geometría y costo

| Módulo | Cantidad en escena | LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|---:|
| render | 2 | 576 | 204 | 50 |
| brick | 2 | 1.140 | 216 | 50 |
| wire | 2 | 122 | 86 | 74 |
| post | 9 | 60 | 48 | 24 |
| mail1, mail2, mail3 por unidad | 3 | 170 | 122 | 50 |
| wicket | 3 | 348 | 172 | 66 |
| **Triángulos de cerramientos** | **21** | **5.770** | **2.326** | **912** |
| Todos los módulos importados | | 32.140 | 13.218 | 5.538 |

24 GLB de una primitiva suman 433.920 bytes. Conservar junto a ellos paint.png (335.009 bytes) y surface.png (281.613 bytes). Los 1.050.542 bytes totales excluyen el visor y las referencias. Los dos atlas de 1024² pesan unos 10,67 MiB si se expanden a RGBA8 con mipmaps y se comparten. El tamaño PNG sólo representa almacenamiento y transferencia.

Dos materiales PBR compartidos en el visor, Shell opaco y Screen de doble cara con recorte a 0,24. Rugosidad en G y metalicidad en B. El tejido es una lámina recortada entre montantes. Los barrotes tienen sección en LOD0 y LOD1. A distancia pasan a una lámina. Los aros planos, remates y herrajes finos se simplifican primero. Revisar con PE la cobertura de los rombos y las sombras al reducirse por debajo de un píxel.

Con un nivel uniforme, ocho grupos de instancias de cerramiento aportan ocho llamadas por pase principal. Babylon registró 30 para el conjunto importado sin sombras, terreno ni relleno de edificios. Las capturas sí incluyen esos elementos. Combinar distintos niveles visibles y generar sombras puede aumentar las llamadas. Visor independiente en Chromium 156, WebGL con SwiftShader. Falta medir WebGPU en M2 con el juego completo.

## Comparación visual

| Distancia horizontal | Frontal | Oblicua |
|---|---|---|
| 3 m | [Detalle](front-3.jpg) | [Herrajes](angle-3.jpg) |
| 15 m | [Fachada](front-15.jpg) | [Aproximación](angle-15.jpg) |
| 40 m | [Conjunto](front-40.jpg) | [Perfil](angle-40.jpg) |

A cámara fija de 7 m se puede comparar [LOD0](compare-0.jpg), [LOD1](compare-1.jpg) y [LOD2](compare-2.jpg). A esa distancia se nota la pérdida de los aros y después de las puntas superiores. El video de 1280 × 720 simula una pasada a 39,6 km/h con cámara a 1,30 m sobre la cota de vereda. Son 61 cuadros a 20 fps con cambios globales de nivel para inspección. La velocidad de reproducción no mide rendimiento.

## Reproducción desde la raíz

Usar Python con NumPy 2.3.5, Pillow 13.0.0 y Playwright. El visor necesita las dependencias instaladas de web, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.fences.fences
python -m unittest art.technical.rivera.fences.test_fences
python -m art.technical.rivera.fences.capture
python -m art.technical.rivera.fences.capture --motion
```

La prueba regenera los archivos y compara bytes, comprueba UV, triángulos, recorte, apoyo y encastres en cada nivel. No modifica el motor ni los datos geográficos.
