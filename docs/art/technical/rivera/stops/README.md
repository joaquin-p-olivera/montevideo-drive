# F0-72 · Paradas y refugios de Rivera

> [Integración en Play y capturas comparativas](play/README.md) · F0-110

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[Generador y modelos](../../../../../art/technical/rivera/stops/) · [Inventario](inventory.json) · [Mediciones](stats.json)

| Madera de Solano López | Acero y vidrio |
|---|---|
| ![Refugio de madera con chapa verde](solano.jpg) | ![Refugio metálico](shelter.jpg) |
| ![Cubierta y cumbrera](roof.jpg) | ![Vidrio y franjas de contraste](pane.jpg) |
| ![Banco de tablas](bench.jpg) | ![Placa de dos caras](plate.jpg) |

El kit conserva los ejes, los tipos y la ubicación relativa de las placas de [busstops.js](../../../../../web/src/busstops.js). El generador construye geometría, veta, desgaste de herrajes y pictograma propios. Las dos caras de la señal miran a lo largo del cordón. Se omiten horarios, líneas y publicidad.

## Correspondencia local

[Inventario reproducible](inventory.json) de web/public/assets/props.json en 300 × 300 m alrededor de (−97,92, 201,60). Los índices corresponden al arreglo original. Se conservan cota y rumbo. El ejemplo visual usa posiciones sintéticas.

| Índice | XY local en m | Tipo | Modelo |
|---|---|---|---|
| 3 | −124,89 / 176,66 | 0 | pole · poste con base, collar y placa azul |
| 4 | −124,98 / 223,54 | 2 | metal · cubierta de 3,80 m con voladizo, riostras, banco y paño transparente |
| 6 | −81,99 / 219,28 | 1 | timber · cuatro pies, listones de madera y cubierta verde a dos aguas de 3,70 m |

Se toma como referencia la [revisión visual previa del proyecto](../../../../buceo/manzanas/README.md) y su [referencia de Mapillary para Solano](https://www.mapillary.com/app/?pKey=1868023060875418). Las medidas son aproximadas. Queda pendiente una comparación fotográfica nueva desde la misma cámara. No se incluyen fotografías. El refugio abierto de Asturias y la variante con publicidad quedan fuera de estos tres casos. Si el catálogo regional indica shelterWithheld, conservar la restricción hasta validar el espacio.

## Lectura y niveles de detalle

| Modelo | 3 m · LOD 0 | 15 m · LOD 1 | 40 m · LOD 2 |
|---|---|---|---|
| Poste | ![Poste](pole-3.jpg) | ![Poste medio](pole-15.jpg) | ![Poste lejano](pole-40.jpg) |
| Madera | ![Madera](timber-3.jpg) | ![Madera media](timber-15.jpg) | ![Madera lejana](timber-40.jpg) |
| Metal | ![Metal](metal-3.jpg) | ![Metal medio](metal-15.jpg) | ![Metal lejano](metal-40.jpg) |

Distancias horizontales del visor. Los primeros planos priorizan la estructura. Las dos vistas completas de portada están a 5,85 m. Comparar desde la [aproximación de conducción](approach.jpg) y con cámara fija a 8 m en [LOD 0](compare-0.jpg), [LOD 1](compare-1.jpg) y [LOD 2](compare-2.jpg). El nivel medio simplifica pernos, nervaduras y asiento. El lejano reduce apoyos y unifica el asiento, conservando placa, paño de vidrio y silueta.

## Paso, espera y ascenso

| Paso detrás del refugio | Vista superior |
|---|---|
| ![Paso posterior](passage.jpg) | ![Zona de ascenso](boarding.jpg) |

Metros, Y hacia arriba, +X hacia calzada, Z paralelo al cordón. El pivote está en el suelo en el centro del refugio o al pie del poste individual. Señal en (X, Z) = (1, 2,10) para madera y (1, −2,30) para metal.

- Ensayo en vereda plana de 5 m con los refugios a 2,55 m de la línea de fachada. El borde trasero de la cubierta de madera deja más de 1,50 m. Los apoyos están más cerca del eje. El poste individual está a 4,35 m de la fachada.
- En ambos refugios la prueba contrasta las cajas de los triángulos con un volumen de espera de 1 × 1 × 2 m sugerido por P3D. Centro local X = 0,37 y Z = −1,02. La altura del asiento es 0,487 m.
- Queda libre una franja hacia el cordón de 1,50 m de ancho y 2,10 m de alto, desde X = 0 hasta 2,45 y desde Z = −0,45 hasta 1,05. El [adulto de P3D](../../../characters/README.md) sirve de escala en una pose fija de marcha. Derivado de Microsoft Rocketbox ([licencia](../../../../../art/characters/ROCKETBOX-LICENSE.md)).
- Falta verificar veredas, pendientes, accesos, puertas y espejos del ómnibus en cada ubicación antes de integrar. El ensayo no simula apertura, pasajeros en movimiento ni maniobras de vehículos.

## Presupuesto

| Modelo | Triángulos 0 / 1 / 2 | Bytes GLB 0 / 1 / 2 |
|---|---|---|
| pole | 232 / 128 / 26 | 23180 / 13400 / 3804 |
| timber | 1648 / 728 / 338 | 156292 / 69808 / 33140 |
| metal | 1100 / 480 / 174 | 105544 / 47256 / 18484 |

Los nueve GLB ocupan 470 908 bytes. Conservar en el mismo directorio paint.png (570 135 bytes, sRGB) y surface.png (568 471 bytes, rugosidad G y metalicidad B lineales). Total de **1 609 514 bytes**. Dos atlas de 1024² compartidos, unos 10,67 MiB en RGBA8 con mipmaps. Shell es opaco con oclusión en COLOR_0. Pane usa mezcla alfa de 0,32 y dos caras opuestas, cuatro triángulos en total. No proyecta sombras en el visor. Revisar orden de transparencias al integrar con PE.

El ensayo con dos instancias de cada modelo suma 5960 / 2672 / 1076 triángulos del kit y cuatro llamadas de dibujo por nivel. Babylon mide 15 llamadas incluyendo veredas, ventanas, accesos y garaje. Se excluyen sombras, peatón, relleno y suelo auxiliar. Para las capturas se muestra una instancia por tipo. Mezclar niveles puede elevar el número de llamadas. Validación visual WebGL en Chromium con SwiftShader. Pendiente medir WebGPU en M2.

## Reproducción desde la raíz

Usar dependencias de web instaladas, Python 3.12, NumPy 2.3.5, Pillow 13.0.0, Playwright 1.62.0 y Chromium en /usr/bin/chromium.

```sh
python -m art.technical.rivera.stops.stops
python -m art.technical.rivera.stops.inventory
python -m unittest art.technical.rivera.stops.test_stops
python -m art.technical.rivera.stops.capture
```
