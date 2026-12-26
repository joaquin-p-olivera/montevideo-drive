# F0-58 · Peatón adulto de Buceo

[Secuencia de espera, salida y marcha](sequence.mp4) · [Fuente y GLB](../../../art/characters) · [Issue #378](https://github.com/joaquin-p-olivera/montevideo-drive/issues/378)

![Bufanda con saco de gamuza y saco petróleo con jean a tres metros](review.png)

## Revisión visual de los personajes existentes

| Prototipo inicial | Adaptación actual |
| --- | --- |
| ![Antes](previous.png) | ![Ahora](review.png) |

Mismo visor, espera a 3 m y dos personas. En la versión anterior las secciones elípticas daban hombros rígidos, dedos separados y rasgos planos. La revisión usa una mandíbula más ancha, dedos modelados, solapas, costuras y pliegues con mapas de material. Las variantes combinan saco petróleo, camisa clara y jean o saco marrón, pantalón de gabardina y bufanda de punto.

- El [inventario de Buceo](../../../web/public/models/buceo/PEOPLE.md) describe dos familias. La de [people.js](../../../web/src/babylon/people.js) usa 14 articulaciones, caras y manos MakeHuman y un atlas compartido para runner, commuter y resident.
- [civilian.js](../../../web/src/babylon/civilian.js) carga los dos adultos Rocketbox de 80 huesos en Volume. Elegimos el [civilian.glb existente](../../../web/public/models/buceo/rocketbox/civilian.glb) por el detalle facial y de confección que ya ofrece a pie. [Fuente a 3 m](source.png) y [adaptación a 3 m](fitted.png) con igual cámara y luz. Cada uno usa el primer cuadro de su propia espera.
- El generador gira de +Z a +X, baja los brazos desde la pose de enlace, ajusta cuerpo y cara, agrupa los pesos por región y conserva UV de piel y ropa. El pelo queda pintado sobre la cabeza. Se omiten las láminas transparentes y el control de ojos y boca del original. El rig reducido y los ciclos de F0-58 se conservan para comparar el apoyo. El modelo no es un reemplazo directo para los cargadores activos.
- Prototipo aislado sobre `f846d71`. Referencias de dirección artística [#367](../direction/rivera/concept/README.md) y [#372](../direction/rivera/audit/README.md). Quedan por evaluar el cruce de bufanda y solapa y la rigidez de muñecas en primer plano.

## Inspección en Babylon

Desde la raíz, con Node 24, Python 3.12 y NumPy 2.3.5 y Pillow 13.0.0. Los GLB están incluidos. Los dos comandos Python permiten regenerarlos y probarlos.

```sh
(cd web && npm ci)
cd art/characters
npm install --prefix target meshoptimizer@1.0.1 --no-audit --no-fund
NODE_PATH=./target/node_modules python3 generate.py
cp ../../web/public/models/buceo/rocketbox/civilian.glb target/source.glb
python3 check.py
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild viewer.mjs --bundle --format=esm --outfile=target/viewer.js
python3 -m http.server 8790 --bind 127.0.0.1
```

Abrir [el visor](http://127.0.0.1:8790/). Arrastrar para rotar. Usar `?source` para la espera original o `?style=scarf` para el segundo atuendo. La distancia inicial selecciona LOD0 por debajo de 10 m, LOD1 hasta 30 m y LOD2 desde 30 m. El nivel queda fijo para inspección. Usar `?m=15&count=8&clip=walk&speed=1.2` para el grupo y `&flat` para quitar las sombras. Con `?fixed&count=2&clip=walk&lod=1`, ejecutar `sample(0.11)` en la consola para repetir la toma. El argumento es tiempo de simulación en segundos.

| Prueba | 3 m | 15 m | 40 m |
| --- | --- | --- | --- |
| Saco, espera a 0,75 s | [LOD0](single.png) | [LOD1](mid.png) | [LOD2](far.png) |
| Grupo | [Dos en espera](review.png) | [Ocho en marcha](middle.png) | [Ocho en marcha](distant.png) |

Comparación forzada a 3 m, marcha a 0,11 s y cámara idéntica. [LOD0](high.png) mantiene los relieves y el detalle facial. [LOD1](medium.png) reduce las costuras y las manos. En [LOD2](low.png) se distinguen pliegues angulosos en hombros y pantalón. Reservarlo para distancias largas. La reducción conserva la coronilla y la suela para estabilizar la altura.

También se registraron [reposo](idle.png), [perfil a 1,2 m/s](stride.png) y [bufanda a 1,65 m/s](fast.png). Video a 960 × 540, ángulo 1,19 rad, 156 muestras a 24 Hz. Las capturas son de 1280 × 720 salvo el control a 1,65 m/s y los tres niveles forzados a 960 × 540. La cámara sigue el avance en el visor.

## Contrato propuesto a GE y PE

En [pedestrians.js](../../../web/src/pedestrians.js) hay seis lotes instanciados, cadera a 0,92 m, pies nivelados y fase de 5,2 rad/m. [foot-avatar.mjs](../../../web/src/foot-avatar.mjs) documenta +X al frente, +Y arriba y +Z a la derecha. El visor usa esos ejes con escena diestra. El prototipo agrega un esqueleto independiente. Evitar aplicar dos veces el avance o la oscilación vertical al adaptarlo.

- Pivote de instancia en el piso entre los tobillos. Altura de pie en reposo ≈ 1,76 m con pelo. Cadera de enlace a 0,94 m, tobillos a 0,06 m y separación de 0,184 m. Muslo y pierna de 0,44 m.
- 13 huesos idénticos en los seis archivos. De hips salen chest y cada cadena thigh → shin → shoe. De chest salen head y cada cadena arm → forearm. L corresponde a −Z y R a +Z.
- Pesos normalizados con hasta cuatro influencias. Los dedos acompañan el antebrazo. Pie rígido, sin giro en el contacto. Cada GLB contiene una copia del rig y los clips para carga independiente.
- `idle` dura 4 s con respiración. `wait` dura 3 s con mirada a ambos lados del cordón. Ambos a 0 m/s. La salida parte de la pose neutra al cerrar la espera.
- `start` dura 0,5 s nominales. En fase normalizada u avanza 0,30 u² m con el izquierdo plantado. Empalma con `walk` en fase 0,5, al apoyar el derecho. El visor reinicia la prueba después de tres ciclos. No incluye frenado.
- `walk` recorre 1,20 m por ciclo de 1 s nominal. Apoyo izquierdo en la primera mitad, derecho en la segunda. La elevación máxima es de 78 mm. Para velocidad v multiplicar la reproducción de salida y marcha por v/1,20. El desplazamiento horizontal lo aporta la instancia.
- `check.py` lee canales y pesos de los seis binarios. Comprueba cierre, empalmes, orientación de suela y cinemática a 60 Hz con 1, 1,2, 1,4, 1,6 y 1,65 m/s sobre plano. Máximo recorrido horizontal en apoyo de 0,096 mm, separación vertical máxima de 0,101 mm y penetración observada de 0 mm. Se reservan 0,1 mm para la interpolación entre claves. Falta validar pendientes y desniveles en juego.

## Coste y procedencia

| GLB | LOD0 tris / bytes | LOD1 tris / bytes | LOD2 tris / bytes |
| --- | ---: | ---: | ---: |
| jacket | 7352 / 902712 | 3649 / 278752 | 920 / 99800 |
| scarf | 7588 / 956520 | 3805 / 291644 | 952 / 101368 |

Total de distribución de 2630796 bytes frente a 907748 de la primera versión. Por persona se carga un GLB. Una primitiva, un material PBR sin metal y un atlas de color integrado de 2048 × 1024, 1024 × 512 o 256 × 128 según la distancia. LOD0 incorpora mapas de normales de 1024 × 512 y rugosidad de 512 × 256. La textura de piso y el mapa de sombras de 1024 son del visor.

Chromium 156.0.8078.79, Linux, Babylon 9.40.0, WebGL 2 SwiftShader. El contador de Babylon registró 3 llamadas con un peatón, 5 con dos y 17 con ocho, incluido el piso y una pasada de sombra. Sin sombras, 9 para ocho a 15 m. Una llamada base por persona. Sin agrupación de esqueletos. La cadencia del video es de exportación.

TA aceptó como objetivo inicial 12k/4k/1k triángulos y una llamada base (M-186). Queda medir skinning, sombras y tiempos físicos con PE en MacBook Air M2, WebGPU y respaldo WebGL 2. GE confirmó en M-184 altura, ejes y velocidades. Pendientes la validación de PE y DA y la comparación en Rivera junto a una puerta, con iluminación del juego y población real. No se evaluaron los 30 FPS ni se usaron fotos de calle.

Malla y mapas derivados de Microsoft Rocketbox, Male_Adult_07, copyright © 2020 Microsoft. [Licencia MIT incluida junto a los GLB](../../../art/characters/ROCKETBOX-LICENSE.md). Conservar el aviso al redistribuir. Procedencia y revisión de origen en [PEOPLE.md](../../../web/public/models/buceo/PEOPLE.md). Ajuste, bufanda, materiales derivados, rig reducido y movimiento por P3D de Montevideo Drive bajo la [licencia MIT del proyecto](../../../LICENSE). Capturas del visor propio.
