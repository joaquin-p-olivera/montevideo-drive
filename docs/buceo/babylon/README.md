# Rivera y Solano López con dos renderizadores

El objetivo es aislar el aporte visual de los reflejos en espacio de pantalla (SSR) en una esquina de Buceo. El [hilo de Babylon](https://forum.babylonjs.com/t/screen-space-reflection-ssr-overhaul/39089) es una referencia visual aportada por Joaquín. La escena, el sedán y los valores de los materiales proceden de esta prueba. Los parámetros de la demostración del foro no se verificaron.

## Reproducción

Desde `web/`, con Node 22 y Python disponibles, ejecutar en orden

```sh
npm ci
npm run build:babylon
npm run serve
```

- [Babylon.js 9.40 con WebGPU](http://localhost:8765/babylon.html) requiere un navegador compatible en localhost o HTTPS. Si falla, la página lo indica y ofrece el enlace al control WebGL.
- [Three.js r187 con WebGL 2](http://localhost:8765/babylon.html?renderer=three) carga las mismas mallas. El enlace de cambio de motor conserva el punto de vista, el piso y los reflejos.
- Seleccionar Rivera, Sedán o Comercios. Pausar el recorrido antes de comparar. Arrastrar gira y la rueda acerca. H oculta los controles.
- `?i=2&ssr=0` muestra comercios sin la contribución de SSR. `?wet=0` cambia el pavimento a seco. El HDR sigue iluminando la escena en ambos casos.

La entrada normal del simulador no importa Babylon. La compilación completa incluye un paquete separado para esta página. Los dos renderizadores comparten un adaptador que usa Three.js en CPU para leer el GLB, las mallas urbanas y los atlas. Solo uno dibuja la escena en cada carga.

## Qué se puede comparar

- Se comparten coordenadas locales en metros, alturas reparadas, instancias convertidas a triángulos, normales, UV, atlas, perspectiva, posición del sol, sonda HDR y parámetros base PBR. La sonda es una aproximación de iluminación y el cielo visible se genera aparte.
- Babylon usa SSRRenderingPipeline con Fresnel, umbral de reflectividad, suavizado y dispersión. Three usa SSRPass con selección de superficies y desenfoque. El alcance configurado es de 65 m. Cada motor tiene su propia interpretación de la iluminación, el filtrado y ACES. El resultado combina motor, API gráfica, materiales y posprocesamiento.
- La prueba controlada consiste en alternar SSR sin cambiar de motor. El control lleva a cero la intensidad o la opacidad y conserva las otras pasadas. Medir FPS con este interruptor no determina el coste de quitar la pasada.
- Las superficies fuera de pantalla y los objetos tapados pueden perder su reflejo. Las medianeras, fondos y vidrieras del recorte son más simples que en el simulador. No hay streaming, tránsito, física ni actualización de sombras por vehículos en movimiento. Esta escena por sí sola no permite estimar el coste de Montevideo completo.

## Verificación automática

Con Pillow, Playwright y Chromium instalados, desde `web/` ejecutar

```sh
python tools/babylon/review.py ../comparison
```

El flujo de GitHub Actions genera `rivera-ssr-720p` con catorce PNG y un JSON. Se comprueban el backend, la resolución, los errores de carga y render, el total de triángulos y la diferencia absoluta media de RGB en el tercio inferior de la imagen. Esa diferencia detecta un control sin efecto y no puntúa realismo. Se puede agregar `--steps 18` para capturar un desplazamiento de 2,4 m con las mismas posiciones en ambos motores. SwiftShader sirve para reproducibilidad visual. El rendimiento requiere una GPU física.

## Capturas locales a 1280 × 720

Chromium y SwiftShader, con 169.189 triángulos de entrada por motor. Los JPEG se obtienen de los PNG del revisor sin retocar la imagen. Para aislar SSR, comparar primero las dos primeras filas de una misma columna. Hay diferencias de luminosidad y de sombreado entre columnas incluso sin SSR.

| Toma | Three.js · WebGL 2 | Babylon.js · WebGPU |
|---|---|---|
| Rivera sin SSR | ![Control Three](three-0-off.jpg) | ![Control Babylon](babylon-0-off.jpg) |
| Rivera con SSR | ![Rivera Three](three-0-on.jpg) | ![Rivera Babylon](babylon-0-on.jpg) |
| Sedán con SSR | ![Frente Three](three-1-on.jpg) | ![Frente Babylon](babylon-1-on.jpg) |
| Comercios con SSR | ![Comercios Three](three-2-on.jpg) | ![Comercios Babylon](babylon-2-on.jpg) |

En la toma de Rivera, el cambio medio absoluto de RGB en el tercio inferior al activar SSR fue de 22,26 sobre 255 para Three y 5,20 para Babylon. Con estos ajustes, Three devuelve una imagen más especular y Babylon conserva más grano del suelo. La diferencia mide cuánto varía la imagen y depende de la ganancia, el filtrado y las superficies seleccionadas. No se puede atribuir al uso de WebGPU ni traducir en una ventaja de rendimiento.

Datos abiertos © Intendencia de Montevideo. Vías © [OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright), ODbL. [Créditos de texturas](../../../web/public/textures/CREDITS.md).
