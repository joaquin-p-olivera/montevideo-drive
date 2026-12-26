# F0-102 · Reparto urbano en Play

Abrí `play.html` y elegí **Jugar** o **Continuar**. A pie, **J** recorre las vistas de hasta dos peatones cercanos. La URL de prueba anterior con `rivera=volume&reparto=8` sigue usando la pareja del estudio de Rivera. Para comprobar esta integración, quitá esos parámetros. `civilian=0` permite volver a la representación anterior.

[Acercamiento desde 80 m](80m.mp4) · [Registro por cuadro](track.csv) · [Captura al pulsar Jugar](play.jpg)

## Qué se comprueba

- En Chromium se abrió `play.html` sin parámetros. El navegador pasó a WebGL 2 por falta de adaptador WebGPU. Se pulsó **Jugar** y se verificó la descarga del catálogo y 11 GLB en esa partida, sin excepciones de JavaScript. La captura muestra a Ana en la vereda derecha. La cantidad de modelos solicitados depende de la densidad, la hora y la ubicación.
- El video usa el mismo arranque con `test=1&hour=15` para controlar la cámara y el reloj del tránsito. El modo de prueba omite el ajuste horario de densidad. La cámara sigue a Ana mientras camina en Buceo. El rótulo informa su distancia horizontal y el nivel de detalle enviado al modelo. El CSV registra el identificador del peatón, la variante, la posición, el nodo de Babylon y los triángulos del GLB por cuadro.
- Son 90 capturas consecutivas a 18 cuadros por segundo de simulación. La reproducción no mide el rendimiento en tiempo real. Falta medir tiempos de cuadro y memoria en hardware WebGPU, en particular en M2.

| Detalle | Al aparecer | Triángulos de Ana | Rango en las 32 variantes |
| --- | --- | ---: | ---: |
| LOD 2 | 40 a 105 m | 1.064 | 674 a 1.242 |
| LOD 1 | 15 a menos de 40 m | 3.731 | 2.604 a 4.193 |
| LOD 0 | Menos de 15 m | 8.896 | 6.434 a 9.832 |

Al acercarse se cambia por debajo de 38 y 14 m. Al alejarse se cambia a los 16 y 42 m. Ese margen evita alternancias al detenerse en un límite. Se cambian índices de geometría y se ocultan accesorios lejanos. El cuerpo mantiene su esqueleto, materiales y ciclo de marcha.

## Carga y límites

La identidad se asigna antes de filtrar por densidad. Se utilizan las 32 apariencias antes de repetirlas. Cada peatón visible tiene su propia pose. Al salir del radio se libera la instancia para otro peatón con esa apariencia. Al volver puede cambiar el nodo, pero conserva la variante.

Se reutilizan los cuatro atlas y los GLB del catálogo existente (40,7 MiB en total). Se importan hasta tres modelos en paralelo, priorizando impactos y proximidad. Play espera al primer lote. Los demás aparecen al finalizar la carga. Si falla un modelo, queda disponible el peatón procedural. Los recursos cargados se retienen durante la partida.

Las poses secundarias se actualizan hasta 10 veces por segundo a distancia y 20 a media distancia, además de los cambios de nivel. El desplazamiento sigue al tránsito en cada actualización. Los perfiles Normal, Alta, Ultra, Extrema y 4K reservan respectivamente 2, 4, 6, 8 y 4 plazas para sombras dinámicas y ajuste de pies al suelo.

## Reproducción local

Con Node, Chromium, Playwright para Python, Pillow, DejaVu Sans y FFmpeg instalados, ejecutá estos comandos desde la raíz del repositorio.

```sh
cd web
npm ci
npm run build:babylon
npm run lint
node --test tools/babylon/urban-cast.test.mjs tools/babylon/streaming.test.mjs
cd ..
python3 art/characters/diversity/approach.py
```
