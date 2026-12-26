# Rivera · Mobiliario urbano menor

[F0-83 · #443](https://github.com/joaquin-p-olivera/montevideo-drive/issues/443) · [Fuentes y modelos](../../../../../art/technical/rivera/furniture/) · [Pasada desde la calzada](approach.mp4) · [Mediciones](stats.json)

![Conjunto en la vereda](street.jpg)

| Banco de madera y hierro | Bicicletero individual |
|---|---|
| ![Banco](bench.jpg) | ![U con señal de bicicleta](rack.jpg) |
| [Respaldo](back.jpg) · [Apoyabrazos y fijaciones](joint.jpg) | [Barrera peatonal](rail.jpg) |

| Bolardo metálico | Bolardo de hormigón | Macetero |
|---|---|---|
| ![Metal](bollard.jpg) | ![Hormigón](stone.jpg) | ![Macetero](planter.jpg) |

## Montaje

[Planta](plan.jpg) · [Paso a pie](walk.jpg) · [Posiciones del ensayo](../../../../../art/technical/rivera/furniture/layout.json)

Piezas originales generadas en metros con +Y vertical y pivote al nivel del suelo. Cada fila de layout.json contiene modelo, X, Z y rotación en grados alrededor de Y. Las ubicaciones son ilustrativas y esperan confirmación de DE y DA. El visor reutiliza fachadas de ensayo, veredas, accesos, garajes, ventanas y plantas de la biblioteca.

- **Banco.** Longitud de 1,70 m en Z, superficie de asiento a 46,5 cm y frente hacia +X, siguiendo la convención del banco de [furniture.js](../../../../../web/src/furniture.js). En el ensayo se gira −90° para mirar a la calle. Las tablas tienen biseles longitudinales de 5 mm de cerca, vetas, pernos y bastidor con apoyabrazos. LOD2 agrupa tablas y omite los apoyabrazos.
- **Bicicletero.** U invertida en el plano XY con centro de los pies a ±39 cm en X y altura de 88,7 cm. Incluye placa azul con pictograma propio. Es una unidad individual. El modelo del juego agrupa cuatro arcos, por lo que PE debe comprobar cuántas unidades corresponden a cada punto y evitar duplicados. El paso se midió con el soporte vacío.
- **Bolardos.** Acero pintado de 93,4 cm con banda amarilla y anclajes, y cuerpo de hormigón de 45,3 cm con ancho máximo de 48 cm. La banda usa color sin emisión.
- **Macetero.** Cuerpo troncocónico de hormigón con borde, tierra y planta de hojas plegadas. Las hojas se reducen de 34 a 17 y 9. La huella se comprueba con el follaje incluido.
- **Barrera.** Tubo curvado con diagonales, dos pies y medallón central. Separación entre ejes de 1,774 m y altura de 1,016 m. Es una pieza visual sin colisión.

En la vereda de 3,15 m el extremo más cercano al interior queda a más de 1,65 m y el borde exterior del mobiliario a más de 27 cm del límite. La prueba proyecta todos los vértices transformados en planta para los tres niveles, verifica que los objetos no se solapen y excluye los 2,40 m frente a cada módulo de entrada y los 3,60 m de cada garaje. Estas cotas corresponden a la escena aislada con los bancos vacíos. Validar con GE y PE antes de colocar las piezas en el juego.

## Presupuesto

| Pieza | Unidades | Triángulos LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|---:|
| bench | 2 | 796 | 348 | 160 |
| rack | 1 | 408 | 196 | 108 |
| bollard | 2 | 504 | 232 | 144 |
| stone | 2 | 288 | 140 | 72 |
| planter | 1 | 1.104 | 452 | 180 |
| rail | 1 | 492 | 280 | 112 |
| **Total del kit** | **9** | **5.180** | **2.368** | **1.152** |

Los 18 GLB de una primitiva pesan 590.496 bytes. Los dos atlas de 1024 × 1024 suman 657.106 bytes. Conservar paint.png y surface.png junto a los GLB. Total de recursos de ejecución de 1.247.602 bytes. El visor comparte un material PBR opaco, con rugosidad en G y metalicidad en B. Si se expanden a RGBA8, los dos mapas compartidos con mipmaps completos requieren unos 10,67 MiB en GPU.

Con un nivel uniforme, Babylon registra seis llamadas de dibujo para las nueve instancias y 27 incluyendo los módulos de referencia. Se mide el pase principal sin sombras, terreno ni relleno de fachadas. Las capturas incluyen esos elementos. Varios niveles simultáneos y las sombras pueden aumentar el costo. Ensayo en Chromium 156 con WebGL y SwiftShader. Falta medir WebGPU en M2 dentro del juego.

## Comparación y reproducción

| Distancia horizontal | Banco de frente | Macetero y bolardos en diagonal |
|---|---|---|
| 3 m | [Cerca](front-3.jpg) | [Cerca](angle-3.jpg) |
| 15 m | [Calle](front-15.jpg) | [Calle](angle-15.jpg) |
| 40 m | [Conjunto](front-40.jpg) | [Conjunto](angle-40.jpg) |

Comparar desde la misma cámara a 2,25 m [LOD0](compare-0.jpg), [LOD1](compare-1.jpg) y [LOD2](compare-2.jpg). El recorrido de 36 m simula 43,2 km/h con la cámara a 1,30 m sobre la cota de vereda. Son 61 cuadros de 1280 × 720 a 20 fps con cambios globales de nivel para revisión. La reproducción no mide FPS del juego.

Ejecutar desde la raíz con Python, NumPy, Pillow, Playwright y dependencias de web instaladas. Las capturas requieren Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.furniture.furniture
python -m unittest art.technical.rivera.furniture.test_furniture
python -m art.technical.rivera.furniture.capture
python -m art.technical.rivera.furniture.capture --motion
```

Las pruebas también comprueban regeneración byte a byte, dimensiones de atlas, UV, triángulos, contacto con el suelo y orientación del banco.
