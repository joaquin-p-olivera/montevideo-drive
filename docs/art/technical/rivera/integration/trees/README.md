# TA-2 · Arbolado de Rivera y Donizetti

[Integración progresiva, F0-128](https://github.com/joaquin-p-olivera/montevideo-drive/issues/558) · [Kit de origen](../../trees/README.md) · [Generador](../../../../../../art/technical/rivera/trees/trees.py)

## Antes y después

A la izquierda se ve cbb49ae y a la derecha TA-2. Cada mitad contiene el cuadro completo a 1280 × 720. La franja de títulos queda fuera de la imagen.

![Tipa de Donizetti desde la vereda](tipa.jpg)

| Zona | Vistas |
| --- | --- |
| Desde el GT | [Rivera a 8 km/h](rivera.jpg) · [Donizetti a 7 km/h](crossing.jpg) |
| Tipa | [Bifurcación](fork.jpg) · [Base y vereda](tipa-root.jpg) |
| Rivera | [Fresnos](ash.jpg) · [Base](base.jpg) · [Copa](crown.jpg) · [Aproximación](avenue.jpg) |
| Noche | [Tipa](night-tree.jpg) · [Copa](night-crown.jpg) · [Control de palmeras](night-palm.jpg) |

A las 23 h se distingue la bifurcación de la tipa contra el cielo. En el control de palmeras la separación de las hojas oscuras respecto del cielo sigue siendo baja en ambas versiones. Queda para revisión con PE.

## Qué se ve jugando

En Rivera se mantienen los fresnos frente a El Ceibo. En Donizetti la tipa 172 sustituye al ejemplar genérico en el mismo punto. Se usa la especie y la posición después de la poda y correcciones del juego. El número del archivo es una referencia histórica del generador, no un índice válido en la lista filtrada. La tipa parte de la cota 19,89 m en props.json. El [cotejo municipal solicitado a DE](https://github.com/joaquin-p-olivera/montevideo-drive/issues/558#issuecomment-8223978698) sigue pendiente. La geometría de los cortes, los huecos, las ramas y las raíces es una interpretación artística. No hay escaneo individual.

| Ejemplar | X / Y de proyecto en m | Altura | Radio después de poda | Altura libre exigida al follaje |
| --- | --- | ---: | ---: | ---: |
| Tipa 172 | −203,27 / 121,72 | 13,4 m | 4,6 m | 4,40 m |
| Fresno 273 | −80,44 / 187,66 | 10,4 m | 4,6 m | 5,68 m |
| Fresno 297 | −84,17 / 192,70 | 10,1 m | 4,6 m | 6,12 m |

- Los tres ejemplares conservan 480 planos de ramillas por nivel. Cambia el color por grupo de hojas, con tonos más fríos en la tipa. Cada árbol tiene tres cortes con borde de corteza e interior hundido. El nivel cercano incluye seis raíces secundarias. En los tres niveles el pie se une a la vereda con tierra irregular. La escala UV de la corteza compensa el estiramiento del tronco y la poda. Las hojas coinciden entre niveles.
- Seis árboles próximos a la esquina reutilizan la geometría compartida de `street.glb`. El ajuste abre la silueta, modula la luz en grupos de ramas, varía el color de la corteza y ensancha el pie con cinco contrafuertes y tierra irregular en el mismo lote. La base es un remate visual, sin excavar la vereda ni suponer la presencia de canteros municipales sin verificar.
- En el arbolado general se ajustan las agrupaciones, los huecos y los tonos de las copas en ambos niveles. Palmas, inventario, suelo, colisión y algoritmo de sombras siguen sin cambios. Las sombras usan la geometría y el recorte alfa existentes.

## Costo

| LOD | Entrada | Triángulos por árbol | GLB de autoría | Partes |
| --- | --- | ---: | ---: | ---: |
| 0 | hasta 26 m | 4.720 | 248.100–248.108 B | 2 |
| 1 | hasta 62 m | 2.562 | 173.108–173.116 B | 2 |
| 2 | hasta 210 m | 2.076 | 153.236–153.240 B | 2 |

La histéresis de salida sigue en 5 m. Los tres niveles del kit se cargan al inicio. Los GLB publicados con referencias KTX2 pasan de 1.087.504 a 1.724.484 bytes. La diferencia comprimida con gzip nivel 6 es 329.053 bytes, estimación local sin contar cabeceras. El JS comprimido crece 869 bytes. No se agrega ningún mapa al atlas de corteza y hojas. En los seis ejemplares de proximidad se agregan 240 triángulos por base y colores de vértices compartidos por las instancias. El ajuste de copa del distrito no agrega triángulos.

### Trabajo del cuadro en Play

| Cámara | Llamadas antes → después | Triángulos activos antes → después | Texturas antes → después |
| --- | ---: | ---: | ---: |
| GT Rivera | 929 → 929 | 2.923.394 → 2.927.102 | 215 → 215 |
| GT Donizetti | 689 → 695 | 1.664.192 → 1.671.278 | 216 → 216 |
| A pie junto a la tipa | 705 → 711 | 1.635.144 → 1.642.230 | 217 → 217 |
| A pie frente a los fresnos | 885 → 885 | 2.463.622 → 2.467.402 | 218 → 218 |

[Contadores por vista](views.csv). Los cuadros del GT se tomaron con la misma posición y velocidad en las dos versiones. Los triángulos activos se calculan como índices activos del cuadro divididos entre tres, incluyendo pasadas. Son muestras puntuales de la escena completa. La carga por sectores puede variar entre ejecuciones, como ocurre junto a la base de Rivera (810 → 828 llamadas y 220 → 218 texturas). El contador de bytes residentes de Play cubre solo los recursos que registra el motor. Los modelos ajustados del distrito pasan de 46.810 a 57.848 triángulos residentes entre los tres niveles.

## Repetir la captura

Desde la raíz del proyecto con dependencias de web instaladas, Python, NumPy, Pillow, Playwright y Chromium. La primera línea solo es necesaria para regenerar los modelos. Compilar cada versión por separado y conservar una copia de `web/public` de cbb49ae en `/tmp/ta2base/public` antes de compilar la propuesta.

```sh
python -m art.technical.rivera.trees.trees
(cd web && npm run build)
python -m art.technical.rivera.integration.tree_review /tmp/ta2base /tmp/ta2before
ROUTE=rivera python -m art.technical.rivera.integration.tree_review /tmp/ta2base /tmp/ta2before
ROUTE=crossing python -m art.technical.rivera.integration.tree_review /tmp/ta2base /tmp/ta2before
NIGHT=1 python -m art.technical.rivera.integration.tree_review /tmp/ta2base /tmp/ta2before
python -m art.technical.rivera.integration.tree_review web /tmp/ta2after
ROUTE=rivera python -m art.technical.rivera.integration.tree_review web /tmp/ta2after
ROUTE=crossing python -m art.technical.rivera.integration.tree_review web /tmp/ta2after
NIGHT=1 python -m art.technical.rivera.integration.tree_review web /tmp/ta2after
python -m art.technical.rivera.integration.tree_review --compare /tmp/ta2before /tmp/ta2after /tmp/ta2pairs
```

El cambio se activa en Play WebGPU sin parámetros. La herramienta usa el modo de prueba para situar la cámara y fijar el clima, la exposición y la hora. Comparación en alta, 1280 × 720, 12 h y 23 h, despejado, Chromium con SwiftShader en Linux. Las mediciones de vistas fijas no permiten confirmar 30 FPS en M2.
