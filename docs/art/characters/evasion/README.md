# F0-84 · Comportamiento peatonal v1

[**Ver el cruce grupal de 30 s**](group.mp4) · [Retroceso y frenada](back.mp4) · [Carrera](run.mp4) · [Bocina](horn.mp4)

![Tres peatones deciden cómo despejar el carril](group.jpg)

## Qué mirar

En la toma grupal hay ocho peatones y tres pasadas del sedán. Cerca del segundo 2, una peatona retrocede y dos personas aceleran hacia la vereda opuesta. Cerca del segundo 12 se apartan otras dos y en el segundo 22 corre la última. Dos transeúntes de la vereda de enfrente mantienen su marcha. Son ocho instancias de los dos modelos de juego.

| Toma individual | Señal y respuesta | Distancia mínima al sedán |
| --- | --- | ---: |
| [Frenada](back.mp4) | La aproximación activa el retroceso antes de que el auto frene a los 2,2 s. La peatona espera y vuelve a avanzar. | 0,56 m |
| [Carrera](run.mp4) | El hombre ya pasó el eje del carril. Corre hacia adelante, se detiene y recupera su paso. | 0,86 m |
| [Bocina](horn.mp4) | El conductor toca bocina a 1 s mientras está detenido. La peatona se aparta y el vehículo arranca. | 0,55 m |

Los MP4 son silenciosos. Se capturaron en un escenario controlado de Babylon con las clases de peatones, reacciones, huellas y rigs del juego. El visor establece los recorridos y la velocidad del sedán. La simulación decide las maniobras en cada paso. La integración en Rivera se comprueba por separado en [actors.test.mjs](../../../../web/tools/babylon/actors.test.mjs), con los datos de Buceo y un vehículo dirigido hacia el recorrido de un peatón.

[El verificador](../../../../art/characters/evasion/check.mjs) decodifica y cuenta los cuadros y reproduce la simulación a 60 Hz con muestras a 20 Hz. En el grupo, la distancia mínima del centro de un peatón al rectángulo orientado del auto es de 0,50 m y la separación mínima entre centros de personas es de 0,88 m. Estas medidas no incluyen el volumen de las extremidades. La captura por software en Chromium a 800 × 450 no mide el rendimiento de WebGPU en una Mac M2.

## Integración

- Si se puede esperar, sigue vigente el control de paso de GE. Si un auto se dirige hacia la posición actual, se proyecta su huella hasta 1,5 s con velocidad firmada. Una bocina solo activa el desplazamiento a baja velocidad dentro del corredor y a menos de un metro del paragolpes. Fuera de ese caso se mantiene la mirada de #439.
- La salida sigue el tramo recto actual. Se descartan giros, extremos, límites del cruce, falta de tiempo y destinos ocupados. En cada paso se revisan vehículos, acompañante y vecinos de la misma ruta. El desplazamiento modifica la posición simulada incluso fuera de cámara. Se conservan el sentido de la ruta y la distancia total. La fase de los pasos se invierte al retroceder.
- Velocidades de referencia en m/s: 1,70 hacia atrás, 1,85 para apartarse hacia adelante a baja velocidad y 3,25 en carrera. Los dos rigs cercanos mezclan la carrera de Microsoft Rocketbox con la marcha. Los niveles simplificados usan su ciclo de pasos existente. [pack.py](../../../../art/characters/evasion/pack.py) selecciona canales de [la carrera de #431](../../../../art/characters/reactions/run.json.gz) con [licencia MIT](../../../../web/public/models/buceo/rocketbox/LICENSE.md).
- La decisión supone velocidad constante durante la proyección. No se busca una ruta lateral nueva ante impactos frontales, situaciones sin espacio o maniobras demasiado tardías. No se simulan impactos corporales ni se resuelven colisiones generales entre personas de rutas distintas.

## Reproducción

Con las dependencias de web instaladas, desde la raíz del repositorio

```sh
cd web
npm run lint
npm run build:babylon
node --test tools/pedestrian-*.test.mjs tools/s20-*.test.mjs tools/babylon/{actors,civilian,district-cast,pedestrian-reactions}.test.mjs
cd ../art/characters
python evasion/pack.py
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild evasion/viewer.mjs --bundle --format=esm --outfile=target/evasion.js
python evasion/serve.py
```

En otra terminal, con Chromium, Playwright para Python, FFmpeg y ffprobe disponibles

```sh
python art/characters/evasion/capture.py
node art/characters/evasion/check.mjs
```
