# F0-86 · Conversaciones y ronda de mate

[**Ver la escena grupal de 30 s**](group.mp4) · [Conversación de 10 s](talk.mp4) · [Ronda de mate de 14 s](mate.mp4)

![Una peatona toma mate y su compañero sostiene el termo](mate.jpg)

## Qué mirar

- **Conversación.** Los dos peatones se detienen, giran uno hacia el otro y alternan los gestos de quien habla y quien escucha. La respuesta comienza alrededor del segundo 4. Al terminar, los dos recuperan el sentido de la marcha.
- **Mate.** El primer peatón inclina el termo sobre el mate. Ambos sostienen el recipiente al pasar de mano alrededor de 4,5 s. La segunda persona toma mate entre 7,2 y 8,3 s y lo devuelve cerca de 10,6 s.
- **Grupo.** La cámara sigue dos encuentros en la misma cuadra. En la primera parte una pareja conversa. Pasada la parada de ómnibus, otra pareja comparte un mate. En esta toma ceba la mujer. Hay cuatro peatones de paso además de las dos parejas.

Los videos son silenciosos y se grabaron en un escenario controlado de Babylon, con la simulación a 60 Hz y captura H.264 de 800 × 450 a 20 fps. Para encuadrar ambos encuentros, el [visor](../../../../art/characters/social/viewer.mjs) fija las distancias al próximo descanso y usa un par de rigs por pareja. Los cuatro transeúntes adicionales siguen trayectos de muestra. La [prueba de Buceo](../../../../web/tools/babylon/social-buceo.test.mjs) usa por separado la población y las veredas del juego sin cambiar recorridos ni pausas.

## Integración en el juego

[sidewalk-behavior.mjs](../../../../web/src/sidewalk-behavior.mjs) alterna descansos de 10 y 14 s para parejas completas en vereda. Las dos personas comparten el tiempo restante, conservan el sentido y la distancia recorrida y se miran desde su posición. No cambia el permiso de cruce. La evasión de #447 cancela la interacción para ambas y les permite apartarse enseguida. El giro hacia la marcha se suaviza durante la salida. El próximo encuentro se programa por distancia.

[nearWalkers](../../../../web/src/babylon/people.js) mantiene el límite de dos rigs cercanos. Solo muestra el intercambio completo cuando los dos están asignados a la misma pareja y admiten los canales necesarios. En la representación simplificada se conserva el giro y la espera. El cronómetro de la simulación sigue avanzando fuera de cámara. Al cambiar los actores, los accesorios se ocultan o se reasignan.

[La capa de gestos](../../../../web/src/babylon/social.js) mezcla los movimientos de conversación y resuelve codos y muñecas en el espacio de la escena. Durante el pase las dos manos apuntan al mismo mate. En el sorbo, la bombilla se orienta al punto medio de los labios. Las [pruebas de interacción](../../../../web/tools/babylon/social.test.mjs) comprueban ambos sentidos de marcha y ambos roles, la posición de los dedos respecto al recipiente, el contacto de la punta a menos de 1 mm de ese punto en el cuadro de prueba, la repetición a tiempo fijo y la salida de cámara.

## Costos y límites

- Un único conjunto reutilizable de tres mallas con colores por vértice y un material para mate, bombilla y termo. Se crea al comenzar la primera ronda visible. Sin GLB adicionales.
- El informe local del paquete de juego arroja 2.162.856 bytes gzip frente a 2.154.257 en la base 90aeebe, un aumento de 8.599 bytes. Es una medición del paquete en esta máquina. Queda pendiente medir GPU y tiempos de cuadro en M2 y WebGPU.
- La ronda es de dos personas. El cebado se representa con el gesto y la inclinación del termo. No se simulan líquidos, dedos con colisión física, voces ni sincronización fonética. Los accesorios aparecen y se retiran durante el encuentro.
- La prueba adicional de compatibilidad se hizo en una copia de #410 en 27e1d74 con el cargador de models=people, sin incorporar esa rama al PR.

## Fuentes y reproducción

Los gestos derivan de Microsoft Rocketbox, [licencia MIT](../../../../art/characters/life/ROCKETBOX-LICENSE.md). [pack.py](../../../../art/characters/social/pack.py) extrae dos tramos de conversación y la postura de agarre del [archivo de Vida urbana](../../../../art/characters/life/upper.json.gz). [mate.js](../../../../web/src/babylon/mate.js) genera los accesorios en metros.

Desde la raíz, con las dependencias de web instaladas

```sh
python art/characters/social/pack.py
cd web
npm run lint
npm run build:babylon
node --test tools/babylon.test.mjs tools/babylon/*.test.mjs tools/pedestrian*.test.mjs tools/s20-*.test.mjs
cd ../art/characters
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild social/viewer.mjs --bundle --format=esm --outfile=target/social.js
python evasion/serve.py
```

Desde otra terminal, con Chromium, Playwright para Python, FFmpeg y ffprobe

```sh
python art/characters/social/capture.py
python art/characters/social/check.py
```
