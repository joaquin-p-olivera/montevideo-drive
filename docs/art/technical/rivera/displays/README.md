# Rivera · Vidrieras y accesos comerciales

[F0-99 · #471](https://github.com/joaquin-p-olivera/montevideo-drive/issues/471) · [Fuentes y 15 GLB](../../../../../art/technical/rivera/displays/) · [Mediciones de Babylon](stats.json)

![Aproximación oblicua desde una altura de 1,32 m](approach.jpg)

La [revisión de DA](../../../direction/rivera/integrated/README.md) señaló exhibiciones repetidas en GT 305 y un acceso difícil de distinguir en GT 460. Para probar ambas cosas, la fila alterna la posición del acceso, cambia la silueta sobre la vereda y separa el vidrio de la mercadería. El cartel de abierto, el tirador y el umbral ayudan a reconocer la puerta a pie.

Los nombres y la fila son ilustrativos. El ensayo se basa en el encastre del kit de Rivera y en capturas del juego. Falta contrastar cada frente con medidas y fotografías verificadas antes de vincularlo a un padrón. Estas cámaras pertenecen al visor aislado y no reproducen las poses de GT en el mapa.

[Comparar el almacén original y la variante de detalle](../grocer/README.md). Ver también la [comparación de los otros cuatro comercios](../shops/README.md). Los costos de esta página corresponden a la fila original.

## Cinco módulos de sustitución

| Almacén · cajones y toldo corto | Farmacia · exhibidor escalonado y cruz lateral |
|---|---|
| [![Almacén](market.jpg)](market.jpg) | [![Farmacia](pharmacy.jpg)](pharmacy.jpg) |
| **Panadería · bandejas y persiana** | **Café · barra alta y toldo a franjas** |
| [![Panadería](bakery.jpg)](bakery.jpg) | [![Café](cafe.jpg)](cafe.jpg) |
| **Indumentaria · dos bustos y ropa doblada** | **Detalle oblicuo de la vidriera** |
| [![Indumentaria](fashion.jpg)](fashion.jpg) | [![Detalle](detail.jpg)](detail.jpg) |

Cada módulo incluye estructura, fondo, puerta y vidriera. Sustituir el vano completo. Superponerlo a open-coffee o al interior anterior duplicaría paredes y cristales. Los muebles de los cuatro primeros rubros reutilizan los métodos del [kit de interiores](../interiors/README.md). El quinto forma prendas con secciones elípticas, mangas, cintura, cuello y pliegues.

- Unidades en metros. Origen al centro del frente sobre el suelo, +Y hacia arriba y +Z hacia la calle. Ancho 5,40, altura 3,60, fondo 3,38. Proyección máxima 1,01 en la cruz de farmacia. El toldo del café llega a 0,925. Revisar interferencias con árboles, columnas y señales en cada implantación.
- Vidrio a 0,17 del plano de fachada y puerta cerrada a 0,636, con 1,06 de ancho nominal entre jambas. La prueba geométrica reserva un metro de ancho detrás de la puerta. El conjunto es visual, sin apertura animada, navegación ni colisión.
- La clase Bay acepta una caída de persiana en metros entre 0 y 0,95. Cero deja libre la parte alta. Las lamas y los herrajes se simplifican a distancia. La iluminación interior usa oclusión y realces precalculados en los vértices de los opacos. No requiere luces dinámicas adicionales ni simula emisión nocturna.
- Para PE, conservar el material transparente Pane separado del opaco Shell y compartir por familia y material. Probar el ajuste de vidrio de rivera-block.js antes de adoptarlo porque reemplaza el tinte del GLB. Evitar aplicar otra capa azul. El visor usa los materiales del modelo.

## Presupuesto

| Archivo base | Triángulos L0 / L1 / L2 | GLB en kB decimales L0 / L1 / L2 |
|---|---:|---:|
| market | 4782 / 2552 / 964 | 452 / 242 / 93 |
| pharmacy | 3050 / 1780 / 902 | 289 / 169 / 87 |
| bakery | 5960 / 1966 / 840 | 562 / 187 / 81 |
| cafe | 2636 / 1978 / 1108 | 250 / 188 / 106 |
| fashion | 3072 / 2292 / 1242 | 291 / 218 / 119 |
| **Fila de cinco** | **19.500 / 10.568 / 5056** | **1843 / 1004 / 486** |

[3 m · L0](front-3.jpg) · [15 m · L1](front-15.jpg) · [40 m · L2](front-40.jpg). Niveles forzados para inspección. Ajustar las transiciones en movimiento con PE.

Dos materiales y dos llamadas de dibujo por módulo en el pase principal. Se midieron diez llamadas en la fila sin vereda, fondo ni pase de sombras. Ensayo a 1600 × 900 con Chromium 156, Babylon 9.40 y WebGL SwiftShader. Falta perfilar WebGPU en M2.

Ambos atlas son originales de TA, 1024², con inscripciones en DejaVu. Los GLB base usan PNG. La entrega mixta opcional usa ETC1S sRGB en color y UASTC lineal en rugosidad G y metalicidad B, con 11 niveles por textura. Los dos archivos bajan de 1.005.248 a 209.047 bytes únicos (79,2 %), sin contar geometría, worker ni transporte. Babylon confirmó ETC2 RGB y ASTC 4×4. Los mipmaps transcodificados suman 2 MiB si ambas texturas se comparten. Ver [métricas](../ktx2/metrics.json).

## Reproducir

Desde la raíz con Python, NumPy, Pillow, fuentes DejaVu, Playwright, Chromium en /usr/bin/chromium y dependencias instaladas en web. Usar la [configuración de Basis y Babylon](../ktx2/README.md) para definir work y BASISU. Si se modifican los atlas, ejecutar también encode y select_maps como se indica allí antes de exportar. La captura prepara solo estos 15 archivos en un directorio temporal con subset y comprueba la carga de los dos KTX2 en cada nivel.

```sh
python -m art.technical.rivera.displays.displays
python -m unittest art.technical.rivera.displays.test_displays
python -m art.technical.rivera.displays.capture "$work/node_modules"
```
