# F0-74 · Toldos y cartelería de Rivera

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[Modelos y fuentes](../../../../../art/technical/rivera/awnings/) · [Aproximación en movimiento](approach.mp4) · [Mediciones](stats.json)

| La Orilla · librería | El Ceibo · café y bar |
|---|---|
| ![Frente verde](books.jpg) | ![Frente rojo](coffee.jpg) |
| ![Lona y caída recta](books-top.jpg) | ![Franjas y ondas](coffee-top.jpg) |
| ![Libro abierto](books-blade.jpg) | ![Taza](coffee-blade.jpg) |
| ![Herraje corto](books-frame.jpg) | ![Brazos del café](coffee-frame.jpg) |

Cada local tiene tres piezas independientes. El **toldo** incluye el perfil de fijación, la lona con caída, los brazos, la articulación y el borde cosido. El **friso** lleva chapa pintada, filetes en relieve y letras crema. La **banderola** se monta del lado de la puerta, perpendicular a la fachada, con un pictograma visible desde ambos sentidos. Las marcas ficticias y los colores siguen el [criterio de DA](../../../direction/rivera/storefront.md). Los pictogramas de libro y taza se dibujan con primitivas propias. Las letras usan [DejaVu Serif Bold y Sans Bold](https://dejavu-fonts.github.io/License.html) rasterizadas. No se distribuyen fuentes ni fotos.

## Lectura a pie y desde el auto

| Distancia | Librería frontal | Librería a 45° | Café frontal | Café a 45° |
|---|---|---|---|---|
| 3 m · LOD 0 | ![Librería](books-3-0.jpg) | ![Acceso derecho](books-3-45.jpg) | ![Café](coffee-3-0.jpg) | ![Acceso izquierdo](coffee-3-45.jpg) |
| 15 m · LOD 1 | ![Librería](books-15-0.jpg) | ![Diagonal](books-15-45.jpg) | ![Café](coffee-15-0.jpg) | ![Diagonal](coffee-15-45.jpg) |
| 40 m · LOD 2 | ![Librería](books-40-0.jpg) | ![Diagonal](books-40-45.jpg) | ![Café](coffee-40-0.jpg) | ![Diagonal](coffee-40-45.jpg) |

Mismo protocolo de [F0-50](../README.md), con cámara a 1,65 m de altura y campo vertical de 1,28 radianes. Distancias horizontales al frente. Las oblicuas cercanas encuadran el acceso y recortan el local contiguo. A 15 m se mantienen el lado de la puerta y la diferencia entre lona lisa y rayada. A 40 m evaluar las masas de color y la silueta. El rubro pequeño pierde legibilidad.

Comparar a 9 m con [LOD 0](compare-0.jpg), [LOD 1](compare-1.jpg) y [LOD 2](compare-2.jpg). El nivel medio reduce curvatura, herrajes y ondas. El lejano conserva la banda, los pictogramas y el vuelo, con faldón recto y brazos omitidos. La [pasada](approach.mp4) recorre 40 m a 36 km/h con cámara a 1,30 m y eje a 6,40 m de la fachada. Los cambios forzados de toda la escena se producen en los cuadros 24 y 56, contando desde cero. El encuadre sigue el centro del conjunto. El video se compone a 20 fps fuera de tiempo real.

## Montaje para PE

Usar el origen de F0-50, en el centro del frente al nivel del piso. X va a la derecha mirando desde la calle, Y hacia arriba y +Z hacia la vereda. El generador compartido expone `build_shell(shop, lod, width)` para producir la base sin la cartelería y la cubierta originales. El visor genera esas bases en un directorio temporal. Superponer los nuevos accesorios al GLB completo anterior duplicaría los toldos. La ruta anterior `build` conserva sus seis GLB byte por byte.

- Elegir `books` o `coffee` y agregar al mismo pivote los archivos `{shop}-{canopy|fascia|blade}-{lod}.glb` que correspondan. Mantener paint.png y surface.png junto a los accesorios. La base usa su propio par de mapas en el directorio padre.
- Frente de ensayo de 5,40 × 3,60 m. Se prueban también anchos de 4,20 y 6,40 m. El texto central conserva 3,60 m de ancho. El friso ocupa Y = 2,91–3,51 m. No hay apoyos sobre la vereda.
- La lona verde deja 2,505 m libres y la rayada al menos 2,447 m. Incluida la banderola, el saliente máximo es 0,841 m en la librería y 0,852 m en el café. Ambos entran en la reserva de diseño de 0,87 m.
- La reserva previa sobre Solano, edificio 879, usa una altura propuesta de 3,60 m. El tramo anterior del modelo mide 3,07 m. Revisar altura, ochava, pendiente, perfiles existentes y acceso con PE y DE antes de colocar. La escena repite cuatro comercios para comparar instancias. No asigna marcas a padrones. Falta cotejo fotográfico desde la misma pose y aprobación en calle.

## Costo por pieza

| Modelo | Triángulos 0 / 1 / 2 | Bytes GLB 0 / 1 / 2 |
|---|---|---|
| books-canopy | 338 / 206 / 80 | 33192 / 20780 / 8932 |
| books-fascia | 110 / 62 / 14 | 11756 / 7240 / 2716 |
| books-blade | 136 / 64 / 52 | 14152 / 7384 / 6256 |
| coffee-canopy | 872 / 434 / 128 | 83352 / 42176 / 13404 |
| coffee-fascia | 110 / 62 / 14 | 11756 / 7244 / 2720 |
| coffee-blade | 136 / 64 / 52 | 14156 / 7388 / 6256 |

Los 18 GLB pesan 300 860 bytes. Los atlas de 1024² añaden 558 972 bytes de color sRGB y 493 528 de rugosidad G y metalicidad B lineales. **Total de 1 353 360 bytes**. Estimación de 10,67 MiB con ambos mapas en RGBA8 compartidos y mipmaps. Un material PBR opaco, un primitivo por pieza y oclusión en COLOR_0. Los dos lados de la lona usan geometría explícita.

Cuatro frentes con dos ejemplares de cada diseño mediante thin instances suman 3404 / 1784 / 680 triángulos de accesorios y seis llamadas por nivel. Babylon registra 13 llamadas incluyendo bases, ventanas y veredas, antes de sombras, asfalto y relleno. Combinar niveles puede aumentar las llamadas. Se usó Chromium WebGL con SwiftShader. Falta medir WebGPU en M2 y validar transiciones con PE.

## Reproducción desde la raíz

Dependencias de web instaladas, Python 3.12, NumPy 2.3.5, Pillow 13.0.0, DejaVu en /usr/share/fonts/truetype/dejavu, Playwright 1.62.0, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.awnings.awnings
python -m unittest art.technical.rivera.awnings.test_awnings
python -m art.technical.rivera.awnings.capture
python -m art.technical.rivera.awnings.capture --motion
python -m art.technical.rivera.awnings.awnings --width 4.2 --output /tmp/rivera-420
```

Las pruebas verifican regeneración, los originales de F0-50, dimensiones, orientaciones de los pictogramas, UV, triángulos, reducción de detalle y separación entre la articulación y la lona. Las capturas publicadas usan el ancho predeterminado.
