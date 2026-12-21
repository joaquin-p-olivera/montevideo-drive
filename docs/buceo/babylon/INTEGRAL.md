# Buceo · Prueba integral de Babylon WebGPU

Abrir [la prueba en Pages](https://joaquin-p-olivera.github.io/montevideo-drive/babylon.html?renderer=integral) tras el despliegue o servir `web/public` después del build. Usar Chrome de escritorio con WebGPU. El botón **Comparar con v3** recupera el punto de vista elegido. La [referencia anterior](DRIVING.md) mantiene su radio y su escena.

## Conducir e inspeccionar

WASD o flechas para moverse, Espacio para frenar, P para pausar, R para volver a Rivera, H para ocultar los controles, N para alternar día y noche. **Conducción y gráficos** permite variar la carga, oclusión, rebote, bloom, suavizado, sombras, reflejos, color y clima. La lluvia activa el suelo mojado. Al detenerla, la calle permanece húmeda hasta desactivar **Tras la lluvia**.

| Acción | Control |
|---|---|
| Bajar del auto detenido o volver a subir junto a él | F |
| Caminar o volar, girar la vista | WASD y arrastre del mouse |
| Entrar o salir del dron, cambiar altura | C, Q y E |
| Abrir el mapa, elegir destino y volver | M, clic y Escape |
| Pedir un viaje de taxi o cancelarlo | T y K |
| Cambiar hora o vehículo | Conducción y gráficos |

Desde la salida en Rivera avanzá hasta Solano López para probar el taxi. El GPS de GE sólo planifica sobre vías con sentido confirmado y puede rechazar el origen de la prueba. Durante el viaje, C y F quedan bloqueadas. El taxi y el destino usan un espacio de almacenamiento distinto del juego estable. La selección de vehículo reinicia la escena. Se puede abrir con `&vehicle=gt`, `sedan`, `suv`, `hatch` o `van`. El GT comparte huella con el sedán.

Babylon WebGPU presenta los cuadros. Los adaptadores siguen usando Three.js en CPU para leer GLB, geometrías, personajes y transformaciones de GE. La [portada](https://joaquin-p-olivera.github.io/montevideo-drive/) mantiene el juego WebGL para equipos sin WebGPU. Faltan la paridad completa de la presentación y validar los viajes y la persistencia en partidas largas.

## Carga geográfica

La geometría se obtiene de la exportación municipal de Buceo. Abarca el recorte actual con un margen de 16 m en los límites, más la huella del vehículo. La conducción usa los controles y la cámara de GE, con carga de mallas por cercanía y contactos con tráfico, vehículos estacionados y elementos costeros. Las mallas estáticas se agrupan por material y celda de 84 m. Los límites reales del conjunto determinan la visibilidad. Una banda de 22 m adelanta la subida de buffers, con liberación a 48 m más allá del radio activo. En la versión integral, el build genera además un índice de sectores de 128 m y archivos comprimidos con nombre derivado del contenido. Los techos y las demarcaciones viajan por HTTP según la posición del auto, caminante o dron. Se preservan los triángulos que cruzan límites y se calculan las normales antes de dividirlos. El acceso de More conserva el recorte local. La descarga se anticipa 36 m y el cliente libera los sectores al alejarse más de 65 m del radio. El estado `network` registra cargas, liberaciones, pendientes y errores. Sin DecompressionStream se usa la exportación completa.

La base común conserva el terreno, colisiones, vías, paredes y demás capas necesarias para los sistemas de GE, además de los recursos de fachadas y tráfico. Sigue pendiente dividir esas capas, cruzar entre barrios y medir a escala urbana. La cobertura de los 79 paneles relevados se refiere al catálogo actual, una fracción de los edificios de Buceo.

## Medir y descargar

- **Medir 8 s** ejecuta un recorrido con la resolución actual y la carga seleccionada.
- **Prueba completa** ejecuta tres pasadas de ocho segundos por perfil. Son dos minutos de muestreo más preparación. La trayectoria gira desde Rivera hacia Solano López y avanza hacia Verdi. Se reinicia en cada vuelta. Mantener la pestaña visible y el tamaño constante. Escape cancela.
- Descargar el JSON cuando aparezca la tabla. Se guardan hasta doce resultados locales, independientes de v3. Para evaluar la tanda, tomar los últimos cinco resultados consecutivos con `fixed=true`, niveles de 0 a 4 y los mismos efectos. Si se interrumpe, pueden quedar filas parciales. Una medición de ocho segundos no da tres vueltas y queda fuera de este criterio.

| Perfil | Resolución interna | Autos simulados | Peatones | Radio estático |
|---|---:|---:|---:|---:|
| Normal | 1920 × 1080 | 30 | 50 | 105 m |
| Alta | 1920 × 1080 | 60 | 100 | 157 m |
| Ultra | 1920 × 1080 | 100 | 200 | 218 m |
| Extrema | 2560 × 1440 | 150 | 300 | 260 m |
| 4K | 3840 × 2160 | 60 | 100 | 157 m |

Alta y 4K comparten población y distancias para comparar coste por píxel. La población se reparte entre calles del sector. `endState.moving` cuenta autos que superan 1 m/s en la última muestra. Los estacionados se cuentan aparte. Las pruebas densas pueden acumular colas en semáforos. Los sentidos de vías sin confirmación usan la interpretación del simulador de GE.

### Interpretación

1. Verificar resolución, población y `completed`. Cada una de las tres vueltas debe superar 100 m. Los intervalos del navegador incluyen esperas y sincronización. El objetivo orientativo a 1080p es 60 FPS y P95 de hasta 25 ms. Revisar también P99, máximo y cuadros por encima de 25 y 50 ms.
2. CPU mide tiempo transcurrido en el hilo principal entre simulación y envío. GPU requiere `timestamp-query` en el adaptador. Un valor nulo indica ausencia de muestras. Los tiempos pueden solaparse. `loadMs` incluye preparación inicial hasta presentar la escena y `prepareMs` el cambio de perfil y sus primeras presentaciones.
3. `heapStart` y `heapEnd` son estimaciones opcionales en bytes del heap de JavaScript. `residentBytes` cuenta atributos e índices de mallas estáticas residentes. Excluye texturas, postprocesamiento, copias internas y objetos dinámicos. No representa la VRAM total. `triangles` describe el conjunto base, antes del reemplazo del sedán y de instanciar copias. Ver también `heroTriangles`, `residentTriangles` y los recuentos de buffers cargados y liberados.
4. SwiftShader permite verificar recursos, shaders, interfaces y exportación. Las conclusiones de rendimiento requieren GPU física y un control en el mismo equipo. V3 y la prueba integral difieren en materiales, población y extensión, así que la comparación no aísla la API de gráficos.

## Procedencia y límites visuales

La reconstrucción comercial sigue los vanos ya relevados. Usar la cámara Vereda para comparar con [Mapillary, marzo de 2026](https://www.mapillary.com/app/?pKey=1632134304603562). El contenido de las vidrieras y los vanos fuera del catálogo son estimaciones. No se incorporan fotos de la calle al paquete. Los materiales usan [escaneos con licencia CC0](../../../web/public/textures/CREDITS.md), con un mosaico de hormigón compuesto a 4096 px a partir de escaneos de 1K. El sedán GT es un GLB original regenerable desde `web` mediante `node tools/babylon/hero.mjs`.

El rebote difuso proyecta el color de los frentes y el soleamiento calculado con el ráster de alturas sobre las superficies de calle. De noche se proyectan las huellas de luminarias municipales. El HDR ilumina los materiales y el cielo visible es procedural. La reflexión planar sigue una pendiente local. Puede haber discontinuidades en pendientes, bordes de pantalla y cambios de nivel de detalle. No hay trazado de caminos ni iluminación global de múltiples rebotes.

## Reproducir

Desde `web` con Node, Playwright, Chromium, Pillow, FFmpeg y DejaVu Sans.

```sh
npm run build:babylon
node --test tools/babylon.test.mjs tools/babylon/*.test.mjs
python tools/babylon/integral.py ../control
python tools/babylon/integral_films.py ../comparaciones
```

El primer script valida el flujo de estrés y descarga. El segundo produce imágenes de 1920 × 1080 y dos MP4 a 1280 × 720. Se verifican las 37 posiciones del recorrido con la misma cámara y dirección. Las secuencias por pasos tienen tiempos de presentación independientes de los FPS medidos. La toma nocturna adicional se entrega fuera de la comparación diurna.

### Comparación con el juego estable

Con el juego WebGL ya compilado y los mismos assets locales, ejecutar desde `web` en un entorno con WebGPU. Para usar un Chromium instalado se puede definir `CHROMIUM`. Cada directorio de salida debe corresponder a un solo build de cada motor.

```sh
npm run build:babylon
python tools/babylon/migration.py ../tomas three
python tools/babylon/migration.py ../tomas babylon
python tools/babylon/migration.py ../tomas three --motion
python tools/babylon/migration.py ../tomas babylon --motion
python tools/babylon/migration_films.py ../tomas ../entrega
```

El ZIP contiene 12 capturas originales a 1080p, sus estados JSON y un comparador local. Descomprimir y abrir `index.html`. Los dos videos usan barridos sobre estas vistas y recorridos de cámara por pasos a 720p. El generador coteja posición, objetivo y resolución interna en cada muestra. Las escenas muestran las diferencias entre Three.js Ultra con suelo mojado y Babylon integral con reflejo planar sin SSR. Los actores, los materiales y la simulación de cada versión difieren. Los tiempos de reproducción son editoriales.

Datos abiertos © Intendencia de Montevideo. Vías © [OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright), ODbL.
