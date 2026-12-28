# Rivera y Solano López · Comparación en escritorio

Este ensayo usa el mapa, el vehículo, la física y la simulación de Play. Se activa únicamente en modo de prueba con WebGPU. Mantiene las partidas y preferencias fuera de la prueba. Tiene iluminación fija de mediodía y cielo despejado. Los resultados de esta esquina no prueban el rendimiento de una ciudad entera.

## Cómo medir

En una compilación de esta rama, abrir `play.html?test=1&route=rivera&pair=solano`. Pulsar **Comparar las dos versiones** y mantener la pestaña visible sin redimensionarla. El navegador carga una escena por vez para no mantener ambas en memoria. Al final muestra dos resúmenes y permite guardar el JSON. Repetir con `&solano=1` para invertir el orden y distinguir el costo de una caché fría.

Las dos pasadas usan 1920 × 1080 internos, 100 autos, 200 peatones y un límite de 30 FPS. Se reproducen 520 pasos de física a 60 Hz y se miden 260 intervalos entre cuadros con el reloj del navegador. Cada pasada dura al menos 8,67 segundos. Si el equipo pierde cuadros, el ensayo tarda más y conserva el recorrido. El informe identifica Play como `baseline` y Solano como `studio`, independientemente del orden.

Como primer filtro, buscar al menos 29,5 FPS, un p95 de hasta 35 ms y cero intervalos superiores a 50 ms en ambas órdenes. Revisar también los cuadros más lentos, las llamadas de dibujo y el tiempo de GPU cuando esté disponible. El resultado breve necesita una prueba sostenida en el equipo de destino para evaluar temperatura y pausas de carga.

Para conducir libremente, abrir `play.html?test=1&solano=1&manual=1`. La resolución respeta el tamaño de ventana con tope de 1080p. Usar W, A, S y D. El menú de Esc permite medir diez segundos. El ensayo desactiva los controles que dependen de los efectos de cámara y de la hora.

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
