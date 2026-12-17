# Sprint 17 · Estabilidad de Ultra entre sectores

[Corredor S17](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html) · [Referencia S16](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S16)

El corredor sigue separado del juego principal. Repite los mismos 2,15 km sobre los mismos 16 sectores del Sprint 16. Por defecto usa los efectos diurnos de Buceo con resolución dinámica, WebGL 2 y el tope de 30 FPS. El modo manual usa Rapier con respaldo JS. Para las mediciones repetibles, el SUV sigue una trayectoria programada.

## Comparación visual

Misma cámara a 1280 × 720 en Chromium con renderizado por software (SwiftShader). Los FPS de las capturas corresponden al arranque sin aceleración de hardware. La fluidez debe medirse en el equipo de destino.

| S16 | S17 |
| --- | --- |
| ![Vista inicial de la calle en S16](s16-inicio.jpg) | ![La misma calle con la iluminación y los materiales de S17](s17-inicio.jpg) |

## Prueba de escritorio en la Mac

1. Abrí S17 en Chrome y elegí **Recorrido guiado** para una pasada corta. Al llegar exportá el CSV. F3 o **Datos** muestra resolución, tiempos por efecto y cruces. El registro funciona también con el panel cerrado.
2. Elegí **15 min**. Al llegar al extremo, el SUV se detiene y se recoloca en el carril de regreso. La medición continúa, con las mismas capas en memoria. Dejá la pestaña visible. El contador se pausa en segundo plano y al finalizar se congelan los resultados. Exportá antes de repetir.
3. En una prueba larga, R vuelve a empezar la medición desde el primer tramo. Tomar el volante con G o las teclas de conducción sale del modo de 15 minutos. El CSV registra esos cambios. En la pasada corta, R permite reincorporarse y empieza una nueva medición.
4. Mirá si aparecen objetos de golpe o hay tirones al viajar y al invertir el sentido. Compará el inicio y el final a igual sector y dirección. Una media de 30 FPS puede ocultar caídas de resolución o pausas. El navegador no registra la temperatura del equipo.

### Comparación por etapas

Para aislar el costo de cada grupo, estos enlaces fijan la escala interna inicial. Mantené el tamaño de ventana y el zoom entre pasadas. No cambies de pestaña durante una medición. El CSV indica el tamaño real del búfer. Para evaluar el consumo sostenido usá el enlace principal con la resolución adaptable.

| Etapa | Cambio acumulado |
| --- | --- |
| [S16](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S16&fixed=1) | Carga y aspecto de referencia con telemetría nueva |
| [Carga](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S17-carga&fixed=1) | Preparación escalonada, decodificación del paquete conocido y precarga estabilizada |
| [Luz](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S17-luz&fixed=1) | Cielo del mediodía, iluminación de entorno, exposición, niebla y dos mapas de sombras |
| [Fachadas](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S17-fachadas&fixed=1) | Materiales, ventanas, persianas, interiores y comercios ilustrativos |
| [Calles](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S17-calles&fixed=1) | Calzada, cordones, árboles, palmeras, paradas y vehículos GLB del #207 |
| [Ultra](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S17&fixed=1) | GTAO, luz indirecta, reflejos, corrección de color y estabilización temporal |

El parámetro de diagnóstico `skip` acepta una lista separada por comas. `reflections` apaga la captura local y las reflexiones de pantalla, conservando el cielo. `light` apaga los rebotes y contactos. `ao` también desactiva los efectos que requieren su profundidad y normales, incluidos rebotes, reflexiones de pantalla y TAA. `aa` desactiva TAA, SMAA y nitidez. `detail` quita la nitidez y `grade` desactiva la corrección final. Estas comparaciones muestran dependencias entre efectos, no costos independientes que puedan sumarse.

### Interpretación del CSV

- El encabezado conserva las columnas S16. Tras R los contadores de capas se calculan desde el reinicio. Se registran los cambios de sector, resolución y tramo, los intervalos de 70 ms o más y los acumulados cada diez segundos. Se conservan los últimos 720 puntos y los totales de la sesión.
- CPU mide preparación y envío del cuadro. GPU usa consultas diferidas cuando el navegador las permite. Un campo vacío o «s/d» indica falta de medición. El tiempo de reflejos corresponde a la captura local. La reflexión de pantalla está dentro de la pasada de luz. Los valores acumulados de GPU no identifican por sí solos la causa de un tirón.
- Cada tirón tiene sector inicial y final, tiempo CPU anterior y la fase de carga más larga observada en ese intervalo si la hubo. Una descarga puede ocurrir en paralelo. El mismo intervalo puede contener trabajo de otras capas.
- El inventario de capas incluye geometrías y texturas compartidas una sola vez. No mide la memoria completa del equipo ni incluye los búferes de efectos, sombras o capturas de entorno.

### Límites de la comparación

Las mallas, alturas y posiciones salen del recorte regional. Los acabados y las marcas de referencia son ilustrativos. Faltan la personalización por padrón de Buceo, el clima variable, la costa, la simulación completa de tránsito, peatones, misiones y audio. El pasto usa una textura simplificada. La captura de reflejos locales incluye calles y edificios.

La ruta técnica conserva el trazado de S16. Los primeros 186 m de Vilardebó van contra el sentido indicado por los ejes im:106155737, im:106158473 e im:106155687 en [regional-street-plan](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711840260) y [city.json](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49705520913). El regreso también recorre vías en sentido experimental. No usar este trazado en el GPS sin verificar sentidos, giros y carriles. Datos de la IM y © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL vía [Geofabrik](https://download.geofabrik.de/south-america/uruguay.html).

### Pruebas automatizadas S17

Desde web/ después de compilar, con Playwright y Chromium, ejecutar

```sh
node --test tools/corridor-*.test.mjs
python3 tools/corridor-drive.py --stage S17 --width 480 --step 6 --render-every 180 --play
python3 tools/corridor-drive.py --stage S17 --width 480 --rehearse
```

El primer ensayo recorre 4,29 km por distancia, comprueba liberación y controles, y dibuja solo algunos cuadros en SwiftShader. El segundo acelera 900 segundos de simulación con las cargas reales, hasta 24 pasos por cuadro sin dibujar cada avance. Sirve para probar inversiones de sentido y el cierre. Los dos fuerzan la precarga a ritmos artificiales. La prueba de fluidez requiere el botón de 15 minutos en el dispositivo objetivo.

## Referencia histórica del Sprint 16

Abrí [el corredor de escritorio](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html?stage=S16) en Chrome. La página se publica desde main con GitHub Pages. Es una escena WebGL 2 independiente. Buceo sigue en la portada con su configuración y sus efectos Ultra.

## Prueba en la Mac

1. En una ventana nueva, elegí **Recorrido guiado**. Dejá que el SUV llegue al final de los 2,15 km. El límite es de 30 FPS. El modo guiado avanza por distancia sobre la vía, afloja en las curvas y respeta el suelo. Sirve para repetir la misma trayectoria.
2. Abrí **Datos** o pulsá F3. Al llegar, descargá el CSV antes de reiniciar. Repetí la prueba en la misma ventana con R para comparar el efecto de la caché. Guardá los dos archivos y anotá si hubo pausas, aparición tardía de objetos o calor perceptible. El navegador no mide la temperatura.
3. Para probar Rapier, elegí **Manejar** o tomá el control con WASD o las flechas. Espacio frena. G alterna entre control manual y guía, que recoloca el auto sobre la vía. R lo devuelve a la ruta y reinicia la medición. Si falla la carga del módulo WASM, el panel indica física JS. La flecha del minimapa sigue el rumbo del auto.
4. Los bordes del recorte y los sectores pendientes frenan el avance. Si aparece un error de red, usá **Reintentar**. Fuera de la ruta, R permite volver. El recorrido termina en el extremo oeste. El regreso automatizado solo está en la prueba de desarrollo.

## Cómo leer los datos

- Los intervalos corresponden a los cuadros del juego, excluyen la pestaña oculta y conservan los tirones. A 30 FPS un cuadro dura 33,3 ms. Mirar p95, máximos, intervalos de al menos 70 ms y pausas junto al promedio. El CSV guarda acumulados en los cambios de sector, cada 10 segundos y al exportar.
- Un cruce se cuenta cuando el auto entra en otro sector. **Conducción lista** exige terreno, calles, edificios y sus dependencias. **Cruces completos** exige además mobiliario. El auto puede esperar antes de entrar, así que hace falta mirar también los bloqueos. La trayectoria roza una celda por unos 60 cm. Según los cuadros y la posición lateral puede variar el número de cruces.
- Los bytes GLB cuentan los archivos recibidos tras la descompresión, incluso si venían de caché. El planificador limita a 32 MiB los GLB residentes y reservados, con hasta nueve sectores activos y dos solicitudes simultáneas. El pico de geometría y texturas de capas incluye copias agrupadas y mipmaps. Excluye el vehículo, las estructuras de colisión, los mapas del HUD, el resto del navegador y buffers del controlador. La memoria total puede ser mayor.
- El objetivo es evaluar carga, descarte, continuidad del suelo y manejo. La escena usa materiales ilustrativos, sombras locales, arbolado y fachadas genéricas. La flota ambiental sigue la ruta opuesta sin IA de cruces ni colisión con el jugador. La vía se ajustó sobre calzadas reales y no acredita sentidos legales. Esta prueba todavía no valida el costo de todos los efectos Ultra, misiones ni del mapa completo.

## Datos y reproducción

Recorte 8 × 2 del bloque 06 de [la ejecución regional](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711799667), revisión de origen adbebff2. Se conservan los hashes originales de las 64 capas. Coordenadas EPSG:5382, celdas de 256 m, alturas LiDAR municipales con datum vertical sin verificar. Los 2.174 identificadores de edificios pertenecen al recorte. 101 referencias faltantes quedan declaradas en el catálogo, incluidas las que dependen de sectores exteriores. La prueba no garantiza colisiones de esos edificios en los márgenes.

Datos abiertos © Intendencia de Montevideo, LiDAR 2024 y capas GIS. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. [Créditos de las texturas](../../web/public/textures/CREDITS.md).

Desde web/, con el entorno de compilación habitual del proyecto, Python y Playwright con Chromium instalado, se puede probar el paquete ya incluido.

```sh
npm ci
npm run build
node --test tools/corridor-*.test.mjs
python3 tools/corridor-drive.py --stage S16 --play --render-every 12 --width 960
python3 tools/corridor-drive.py --stage S16 --slow-network --step 36 --render-every 25
```

La herramienta usa localhost y SwiftShader. Recorre las dos direcciones en pasos de distancia e incluye una muestra dentro de cada sector. Espera si falta una capa necesaria. Comprueba los cruces, el CSV y la liberación de recursos. La opción de red limitada desactiva la caché y simula 4 MB/s con 100 ms de latencia. Estos tiempos incluyen la automatización y no predicen los FPS de una partida.

Para regenerar desde una copia de world.json y sus assets originales del bloque, usá un directorio de salida vacío. El ajuste de ruta requiere NumPy, SciPy y Pillow.

```sh
python3 tools/corridor-pack.py /ruta/al/mundo /tmp/corredor
python3 tools/corridor-route.py --world /tmp/corredor --output /tmp/corredor/route.json
python3 tools/corridor-route.py --check
```
