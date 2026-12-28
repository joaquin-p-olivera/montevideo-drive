# Rivera y Solano López · Comparación en escritorio

Este ensayo usa el mapa, el vehículo, la física y la simulación de Play. Se activa únicamente en modo de prueba con WebGPU. Mantiene las partidas y preferencias fuera de la prueba. Tiene iluminación fija de mediodía y cielo despejado. Los resultados de esta esquina no prueban el rendimiento de una ciudad entera.

## Cómo medir

En una compilación de esta rama, abrir `play.html?test=1&route=rivera&pair=solano`. Pulsar **Comparar las dos versiones** y mantener la pestaña visible sin redimensionarla. El navegador carga una escena por vez para no mantener ambas en memoria. Al final muestra dos resúmenes y permite guardar el JSON. Repetir con `&solano=1` para invertir el orden y distinguir el costo de una caché fría.

Las dos pasadas usan 1920 × 1080 internos, 100 autos, 200 peatones y un límite de 30 FPS. Se reproducen 520 pasos de física a 60 Hz y se miden 260 intervalos entre cuadros con el reloj del navegador. Cada pasada dura al menos 8,67 segundos. Si el equipo pierde cuadros, el ensayo tarda más y conserva el recorrido. El informe identifica Play como `baseline` y Solano como `studio`, independientemente del orden.

Como primer filtro, buscar al menos 29,5 FPS, un p95 de hasta 35 ms y cero intervalos superiores a 50 ms en ambas órdenes. Revisar también los cuadros más lentos, las llamadas de dibujo y el tiempo de GPU cuando esté disponible. El resultado breve necesita una prueba sostenida en el equipo de destino para evaluar temperatura y pausas de carga.

Para conducir libremente, abrir `play.html?test=1&solano=1&manual=1`. La resolución respeta el tamaño de ventana con tope de 1080p. Usar W, A, S y D. El menú de Esc permite medir diez segundos. El ensayo desactiva los controles que dependen de los efectos de cámara y de la hora.

## Pausas al arrancar

Ambos perfiles preparan los materiales costeros, el personaje, el pasto, las luces y el reflejo de las vidrieras durante la carga. El reflejo usa un plano de recorte y otra superficie de dibujo, así que requiere configuraciones de WebGPU propias. La preparación elige muestras por material y disposición de vértices. Al jugar se vuelve a usar la lista completa de mallas y el recorte normal de la vidriera. La primera vista usa la misma transformación de textura que el cielo en movimiento. La prueba mantiene la cámara en el punto de salida y la simulación detenida. Para desactivar la preparación en ambas pasadas, agregar `&warm=0`. Al comparar, anotar el orden de las pruebas y si se reinició el navegador. Una recarga puede reutilizar la caché del controlador gráfico.

El JSON separa la preparación de la primera vista (`initial.preparation.firstViewMs`) y el reinicio del recorrido (`setupMs`) de los 260 intervalos. `pipelines.created` cuenta configuraciones de dibujo creadas durante el recorrido. `pipelines.frames` registra las primeras 32 apariciones, con índice de cuadro desde cero. Cada entrada de `slowFrames` describe el cuadro enviado antes de la demora. Estos contadores permiten detectar coincidencias, pero no miden tiempo de compilación en la GPU.

Para repetir la llegada a la vidriera, abrir `play.html?test=1&solano=1&manual=1&spot=actitud`. Pulsar **Jugar**, caminar con **W** hacia ACTITUD y girar la cámara hacia los locales arrastrando el mouse. El acceso comienza a pie y no guarda la partida. Revisar si el giro produce una pausa, si la vidriera sigue reflejando la calle y si el movimiento continúa al alejarse.

En modo libre, **Esc → Descargar diagnóstico libre** genera `solano-libre.json` sin tener que iniciar una medición. Incluye los FPS durante el tiempo activo, cuántos intervalos superaron 50 y 100 ms, el peor intervalo aunque dure menos de 100 ms, los doce peores por encima de 100 ms y el último cuadro. El registro excluye las pausas de menú y de pestaña oculta. Cada pausa registrada incluye el cuadro previo y el siguiente (`next`), con cargas y desalojos desde la muestra anterior. `callbackDelayMs` mide la diferencia entre la marca de tiempo de animación y el inicio de la función. `pipelines` cuenta las creaciones de toda la prueba y conserva hasta doce ejemplos. Si falla el bucle se incluye la etapa y el mensaje. Las posiciones son coordenadas del juego en metros. El registro se mantiene en memoria hasta recargar. Si la pestaña entera se bloquea, puede que el navegador no permita guardar el archivo.

## Cambios de zona

En el ensayo con preparación activa, Babylon conserva los efectos compilados durante la vida del motor. Así los puede volver a usar aunque ya se haya descargado la última malla que los usaba. La caché ocupa memoria adicional según las variantes usadas. Se siguen liberando mallas y búferes de las zonas lejanas. Se preparan también las rejas y las versiones cercanas y lejanas de los ómnibus, incluidos sus reflejos. El renderizado habitual vuelve a seleccionar los detalles en función de la distancia.

Desde `web`, con la rama compilada y las dependencias de captura instaladas, ejecutar `python3 tools/babylon/solano_zones.py /tmp/zonas.json --encode-only`. El proceso abre una página aislada por perfil y cuenta las llamadas de creación de pipelines después de la primera vista. Repite dos veces una serie de 86 vistas (nueve frente a comercios, 25 puntos en tres direcciones, ómnibus y conducción) y después revisa 18 puntos de referencia. Los saltos de cámara fuerzan recambios de sectores. Comparar la suma de `created` por pasada, los índices activos y las cargas y desalojos acumulados.

Con `--encode-only` el navegador arma los comandos y omite su envío a la GPU y la comprobación del lienzo. Quitar esa opción para dibujar las vistas. Ambas modalidades usan cámaras por pasos y sirven para buscar trabajo repetido. Medir FPS y pausas con la comparación automática y el diagnóstico libre en el equipo de destino.

## Memoria en recorridos largos

Cuando una malla se descarga y se vuelve a crear, sus búferes tienen identificadores nuevos. La tabla de grupos de recursos de Babylon puede seguir apuntando a identificadores viejos. En las pruebas con preparación activa, al terminar un cuadro con 8.192 creaciones acumuladas o más se reinicia esa tabla. El umbral cuenta creaciones y permite el exceso de un cuadro. Los efectos y pipelines compilados se conservan. Es un ajuste para las páginas de ensayo de un solo motor, porque la tabla es compartida. Al actualizar Babylon, revisar la API interna de WebGPU y repetir las pruebas.

Para una prueba de escritorio, recorrer varias veces las mismas zonas y descargar el diagnóstico libre desde el menú. El campo `memory` guarda la primera muestra y las últimas 180, separadas por al menos diez segundos activos. Interpretar los datos de la siguiente forma.

- `jsHeapBytes` aproxima el uso de memoria JavaScript cuando el navegador lo expone. Puede ser nulo o estar redondeado.
- `sourceGeometryBytes` suma los atributos e índices iniciales de la geometría que se puede volver a montar. Excluye los sectores que llegan por red. `residentSectorBytes` corresponde a la geometría montada, incluida la que llega de la red. Hay solapamiento entre ambas medidas. Ninguna representa la memoria total de la GPU.
- `bindGroupResets` cuenta los reinicios de la tabla. `bindGroupCreationsSinceReset` cuenta las nuevas creaciones desde el último. Si hay un tirón, comparar los reinicios del cuadro más lento y el siguiente. Comparar también los mínimos de memoria después de volver al mismo lugar, con la misma hora y clima.

Para automatizar el recorrido desde `web`, usar `python3 tools/babylon/solano_zones.py /tmp/memoria.json --memory-laps 12 --encode-only`. Cada vuelta pasa por 13 vistas y termina frente a la misma vidriera. El controlador de Chromium pide una recolección de basura al terminar cada vuelta y guarda `heapBytes` y `backingBytes` por separado. Esta prueba fuerza cambios de sector. El juego normal mantiene la política de recolección del navegador. Para comprobar el dibujo en software se puede quitar `--encode-only`.

## Qué comparar

- Chapa del Ta-Ta y columnas de la vidriera al salir. El pliegue conserva relieve y comparte vértices. Los mapas de color, normales, rugosidad y oclusión cubren ocho períodos de la misma chapa.
- Vidrieras, estanterías y cartelería en ambas caras, locales del cruce y balcones durante el giro. Se reutilizan piezas existentes de los estudios de Buceo.
- Sombras en veredas, pintura vial y siluetas del auto, árboles y cables en movimiento. La alternativa usa iluminación directa, cielo, rebote y sombra de contacto precalculada en los vértices de vereda y cordón. La cámara dibuja sobre la superficie WebGPU con MSAA 4× sin historial, SSAO, bloom ni filtros de pantalla. El muestreo múltiple puede costar más ancho de banda y no resuelve por sí solo el parpadeo de texturas o transparencias.

## Capturas sincronizadas

Desde `web`, después de `npm ci` y `npm run build:babylon`, con Chromium, Pillow y Playwright disponibles:

```sh
python3 tools/babylon/solano_drive.py /tmp/rivera
```

Genera dos series de PNG y estados en JSON. El valor predeterminado toma 63 muestras a 1280 × 720, una cada cuatro pasos de física. Para evaluar el historial con la cadencia nominal usar `--step 2 --width 1920 --ticks 520`. El script compara pose, estado del auto y geometría del protagonista. El renderizado por software sirve para inspeccionar fotogramas. La tasa de reproducción de estos videos es independiente del rendimiento real.
