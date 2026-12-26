# F0-58 · Peatón adulto de Buceo

[Secuencia de espera, salida y marcha](sequence.mp4) · [Fuente y GLB](../../../art/characters) · [Issue #378](https://github.com/joaquin-p-olivera/montevideo-drive/issues/378)

![Remera terracota con chino y campera petróleo con jean a tres metros](review.png)

Prototipo aislado sobre `f846d71`. El [concepto #367](../direction/rivera/concept/README.md) orienta la escala de lectura en la vereda. Siguiendo la [auditoría #372](../direction/rivera/audit/README.md) y la [guía](../direction/rivera/README.md), el contraste se concentra en cuello, pliegues y suela. Las mangas y el cuello cambian de geometría. Se conservan la cabeza, las proporciones y los apoyos. Las cotas son de diseño. El rostro, los dedos y los pliegues son simplificados.

## Inspección en Babylon

Desde la raíz, con Node 24, Python 3.12 y NumPy 2.3.5. Los GLB están incluidos. Los dos comandos Python permiten regenerarlos y probarlos.

```sh
(cd web && npm ci)
cd art/characters
python3 generate.py
python3 check.py
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild viewer.mjs --bundle --format=esm --outfile=target/viewer.js
python3 -m http.server 8790 --bind 127.0.0.1
```

Abrir [el visor](http://127.0.0.1:8790/). Arrastrar para rotar. La distancia inicial selecciona LOD0 por debajo de 10 m, LOD1 hasta 30 m y LOD2 desde 30 m. El nivel queda fijo para inspección. Usar `?m=15&count=8&clip=walk&speed=1.2` para el grupo y `&flat` para quitar las sombras. Con `?fixed&count=2&clip=walk&lod=1`, ejecutar `sample(0.11)` en la consola para repetir la toma. El argumento es tiempo de simulación en segundos.

| Prueba | 3 m | 15 m | 40 m |
| --- | --- | --- | --- |
| Campera, espera a 0,75 s | [LOD0](single.png) | [LOD1](mid.png) | [LOD2](far.png) |
| Grupo | [Dos en espera](review.png) | [Ocho en marcha](middle.png) | [Ocho en marcha](distant.png) |

Comparación forzada a 3 m, marcha a 0,11 s y cámara idéntica. [LOD0](high.png) conserva cordones, dedos y detalles de la cara. [LOD1](medium.png) mantiene la expresión básica y pierde los dedos individuales. [LOD2](low.png) conserva la separación de brazos y piernas a distancia, con cara lisa y calzado sin ribete. Revisar el cambio de suela y la desaparición del cuello alto antes de activar el cambio dinámico.

También se registraron [reposo](idle.png), [perfil a 1,2 m/s](stride.png) y [remera a 1,65 m/s](fast.png). Video a 960 × 540, ángulo 1,19 rad, 156 muestras a 24 Hz. Las capturas son de 1280 × 720. La cámara sigue el avance en el visor.

## Contrato propuesto a GE y PE

En [pedestrians.js](../../../web/src/pedestrians.js) hay seis lotes instanciados, cadera a 0,92 m, pies nivelados y fase de 5,2 rad/m. [foot-avatar.mjs](../../../web/src/foot-avatar.mjs) documenta +X al frente, +Y arriba y +Z a la derecha. El visor usa esos ejes con escena diestra. El prototipo agrega un esqueleto independiente. Evitar aplicar dos veces el avance o la oscilación vertical al adaptarlo.

- Pivote de instancia en el piso entre los tobillos. Altura de pie en reposo ≈ 1,76 m con pelo. Cadera de enlace a 0,94 m, tobillos a 0,06 m y separación de 0,184 m. Muslo y pierna de 0,44 m.
- 13 huesos idénticos en los seis archivos. De hips salen chest y cada cadena thigh → shin → shoe. De chest salen head y cada cadena arm → forearm. L corresponde a −Z y R a +Z.
- Pesos normalizados con una o dos influencias. Mezcla lineal en cintura, rodillas y codos. Pie rígido, sin giro en el contacto. Cada GLB contiene una copia del rig y los clips para carga independiente.
- `idle` dura 4 s con respiración. `wait` dura 3 s con mirada a ambos lados del cordón. Ambos a 0 m/s. La salida parte de la pose neutra al cerrar la espera.
- `start` dura 0,5 s nominales. En fase normalizada u avanza 0,30 u² m con el izquierdo plantado. Empalma con `walk` en fase 0,5, al apoyar el derecho. El visor reinicia la prueba después de tres ciclos. No incluye frenado.
- `walk` recorre 1,20 m por ciclo de 1 s nominal. Apoyo izquierdo en la primera mitad, derecho en la segunda. La elevación máxima es de 78 mm. Para velocidad v multiplicar la reproducción de salida y marcha por v/1,20. El desplazamiento horizontal lo aporta la instancia.
- `check.py` lee canales y pesos de los seis binarios. Comprueba cierre, empalmes, orientación de suela y cinemática a 60 Hz con 1, 1,2, 1,4, 1,6 y 1,65 m/s sobre plano. Máximo recorrido horizontal en apoyo de 0,096 mm, separación vertical máxima de 0,101 mm y penetración observada de 0 mm. Se reservan 0,1 mm para la interpolación entre claves. Falta validar pendientes y desniveles en juego.

## Coste y procedencia

| GLB | LOD0 tris / bytes | LOD1 tris / bytes | LOD2 tris / bytes |
| --- | ---: | ---: | ---: |
| jacket | 5314 / 237040 | 2718 / 145964 | 680 / 74592 |
| tee | 5132 / 230512 | 2648 / 143464 | 720 / 76176 |

Total de distribución de 907748 bytes. Por persona se carga un GLB. Una primitiva, un material PBR mate (rugosidad 0,82, metalicidad 0), color lineal por vértice, cero texturas del personaje. La textura de piso y el mapa de sombras de 1024 son del visor.

Chromium 156.0.8078.79, Linux, Babylon 9.40.0, WebGL 2 SwiftShader. El contador de Babylon registró 3 llamadas con un peatón, 5 con dos y 17 con ocho, incluido el piso y una pasada de sombra. Sin sombras, 9 para ocho a 15 m. Una llamada base por persona. Sin agrupación de esqueletos. La cadencia del video es de exportación.

TA aceptó como objetivo inicial 12k/4k/1k triángulos y una llamada base (M-186). Queda medir skinning, sombras y tiempos físicos con PE en MacBook Air M2, WebGPU y respaldo WebGL 2. GE confirmó en M-184 altura, ejes y velocidades. Pendientes la validación de PE y DA y la comparación en Rivera junto a una puerta, con iluminación del juego y población real. No se evaluaron los 30 FPS ni se usaron fotos de calle.

Autoría P3D de Montevideo Drive, [licencia MIT del repositorio](../../../LICENSE). Geometría, colores y movimiento generados para este trabajo. Capturas del visor propio. Sin mallas, texturas ni captura de movimiento de terceros.
