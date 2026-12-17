# Rivera y Solano López · Tres versiones de la misma esquina

[Babylon v3 · Conducir por Buceo y medir a 1080p](DRIVING.md)

El laboratorio permite comparar dos controles con una tercera versión que modifica materiales, geometría e iluminación. También permite aislar el aporte visual de los reflejos en espacio de pantalla (SSR). El [hilo de Babylon](https://forum.babylonjs.com/t/screen-space-reflection-ssr-overhaul/39089) es una referencia visual aportada por Joaquín. La escena, el sedán y los valores de los materiales proceden de esta prueba. Los parámetros de la demostración del foro no se verificaron.

## Reproducción

Desde `web/`, con Node 22 y Python disponibles, ejecutar en orden

```sh
npm ci
npm run build:babylon
npm run serve
```

- [Babylon v2 · WebGPU](http://localhost:8765/babylon.html?renderer=v2) abre la escena mejorada. Se puede volver al control con **Ver Babylon original**.
- [Babylon.js 9.40 con WebGPU](http://localhost:8765/babylon.html) requiere un navegador compatible en localhost o HTTPS. Si falla, la página lo indica y ofrece el enlace al control WebGL.
- [Three.js r187 con WebGL 2](http://localhost:8765/babylon.html?renderer=three) carga las mismas mallas que Babylon original. El enlace de cambio de motor conserva el punto de vista, el piso y los reflejos.
- Seleccionar Rivera, Sedán, Comercios o Vereda. Pausar el recorrido antes de comparar. Arrastrar gira y la rueda acerca. H oculta los controles.
- `?i=2&ssr=0` muestra comercios sin la contribución de SSR. `?wet=0` cambia el pavimento a seco. El HDR sigue iluminando la escena en ambos casos.

La entrada normal del simulador no importa Babylon. La compilación completa incluye un paquete separado para esta página. Los dos renderizadores comparten un adaptador que usa Three.js en CPU para leer el GLB, las mallas urbanas y los atlas. Solo uno dibuja la escena en cada carga.

## Babylon v2

| Vista | Control Babylon | Babylon v2 |
|---|---|---|
| Rivera | ![Rivera original](babylon-0-on.jpg) | ![Rivera v2](v2-0-on.jpg) |
| Sedán | ![Frente original](babylon-1-on.jpg) | ![Frente v2](v2-1-on.jpg) |
| Comercios | ![Tiendas originales](babylon-2-on.jpg) | ![Tiendas v2](v2-2-on.jpg) |

![Desde la vereda de TaTa](v2-3-on.jpg)

La vista Vereda sigue la posición horizontal y el rumbo de [Mapillary · 21 de marzo de 2026](https://www.mapillary.com/app/?pKey=1632134304603562). Altura y campo de visión aproximados. La foto se usó para contrastar la escena y queda fuera del paquete.

- La luz difusa del cielo se combina con oclusión de contacto SSAO2 y una sombra de 2048 px concentrada en 36 m. El mapa de sombras se reutiliza porque el sol y los objetos están fijos.
- Una máscara determinista controla la rugosidad y reflectancia de los charcos. Un plano de 640 × 360 ajustado a la pendiente junto al vehículo complementa SSR. Puede desalinearse en desniveles y duplica parte del trabajo de dibujo. Con piso seco se desactiva. Usar `?renderer=v2&plane=0` para comparar con SSR solo.
- El sedán conserva la silueta del GLB del jugador. Se añadieron juntas, interior visible, ruedas y pintura azul acero en el laboratorio. TaTa y Grido ganan marcos, capas separadas de vidrio y exhibición y el letrero circular de Grido. El entorno recupera elementos del juego y bandas aproximadas en las torres.
- El botón **Color** alterna las curvas, la exposición y el contraste sobre ACES. Usar `?renderer=v2&grade=0` para iniciar sin ese tratamiento.
- V2 usa 199.021 triángulos de entrada en el recorte, frente a 169.189 en cada control. La comparación con los controles incluye cambios de contenido. Para medir un efecto, alternarlo dentro de v2.

### Medición en el equipo del jugador

Usar **Medir 8 s** con la pestaña visible. Se calienta la escena durante un segundo y se ejecuta el mismo recorrido de 2,4 m de ida y vuelta desde Rivera, independientemente de la cámara elegida. Repetir tres veces por versión a igual tamaño de ventana, clima y configuración. Comparar la mediana de las corridas y el P95 de los intervalos, además de los FPS. La frecuencia de pantalla y la carga del navegador afectan estos resultados. Las llamadas de dibujo se cuentan según cada motor.

Se muestran las seis últimas corridas. **Descargar JSON** incluye hasta doce, con intervalos individuales y agente de usuario del navegador. Los resultados quedan en el dispositivo. Cambiar de tamaño u ocultar la pestaña interrumpe la corrida.

## Controles originales del PR 220

- Se comparten coordenadas locales en metros, alturas reparadas, instancias convertidas a triángulos, normales, UV, atlas, perspectiva, posición del sol, sonda HDR y parámetros base PBR. La sonda es una aproximación de iluminación y el cielo visible se genera aparte.
- Babylon usa SSRRenderingPipeline con Fresnel, umbral de reflectividad, suavizado y dispersión. Three usa SSRPass con selección de superficies y desenfoque. El alcance configurado es de 65 m. Cada motor tiene su propia interpretación de la iluminación, el filtrado y ACES. El resultado combina motor, API gráfica, materiales y posprocesamiento.
- La prueba controlada consiste en alternar SSR sin cambiar de motor. El control lleva a cero la intensidad o la opacidad y conserva las otras pasadas. Medir FPS con este interruptor no determina el coste de quitar la pasada.
- Las superficies fuera de pantalla y los objetos tapados pueden perder su reflejo. Las medianeras, fondos y vidrieras del recorte son más simples que en el simulador. No hay streaming, tránsito, física ni actualización de sombras por vehículos en movimiento. Esta escena por sí sola no permite estimar el coste de Montevideo completo.

## Verificación automática

Con Pillow, Playwright y Chromium instalados, desde `web/` ejecutar

```sh
python tools/babylon/review.py ../comparison
```

El flujo de GitHub Actions genera `rivera-ssr-720p` con 29 PNG y un JSON. Se comprueban el backend, la resolución, los errores de carga y render, el total de triángulos y la diferencia absoluta media de RGB en el tercio inferior de la imagen. Esa diferencia detecta un control sin efecto y no puntúa realismo. Se puede agregar `--steps 18` para capturar un desplazamiento de 2,4 m con las mismas posiciones en las tres versiones. Se puede ejecutar una sola con `--backend v2`, `--backend three` o `--backend babylon`. SwiftShader sirve para reproducibilidad visual. El rendimiento requiere una GPU física.

## Controles del PR 220 a 1280 × 720

Chromium y SwiftShader, con 169.189 triángulos de entrada por motor. Los JPEG se obtienen de los PNG del revisor sin retocar la imagen. Para aislar SSR, comparar primero las dos primeras filas de una misma columna. Hay diferencias de luminosidad y de sombreado entre columnas incluso sin SSR.

| Toma | Three.js · WebGL 2 | Babylon.js · WebGPU |
|---|---|---|
| Rivera sin SSR | ![Control Three](three-0-off.jpg) | ![Control Babylon](babylon-0-off.jpg) |
| Rivera con SSR | ![Rivera Three](three-0-on.jpg) | ![Rivera Babylon](babylon-0-on.jpg) |
| Sedán con SSR | ![Frente Three](three-1-on.jpg) | ![Frente Babylon](babylon-1-on.jpg) |
| Comercios con SSR | ![Comercios Three](three-2-on.jpg) | ![Comercios Babylon](babylon-2-on.jpg) |

En la toma de Rivera, el cambio medio absoluto de RGB en el tercio inferior al activar SSR fue de 22,26 sobre 255 para Three y 5,20 para Babylon. Con estos ajustes, Three devuelve una imagen más especular y Babylon conserva más grano del suelo. La diferencia mide cuánto varía la imagen y depende de la ganancia, el filtrado y las superficies seleccionadas. No se puede atribuir al uso de WebGPU ni traducir en una ventaja de rendimiento.

Datos abiertos © Intendencia de Montevideo. Vías © [OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright), ODbL. [Créditos de texturas](../../../web/public/textures/CREDITS.md).

[Prueba integral de Buceo, cinco perfiles y comparaciones](INTEGRAL.md)
