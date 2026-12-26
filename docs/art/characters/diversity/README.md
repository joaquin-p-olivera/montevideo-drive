# F0-88 · Diversidad humana en Montevideo

[Antes y después](cambios.jpg) · [Captura dentro del juego](vereda.jpg) · [Descanso sobre el colchón · 6 s](descanso.mp4) · [Vereda de Rivera · 30 s](rivera.mp4) · [Comparación simultánea · 7,5 s](comparativa.mp4) · [Catálogo](../../../../art/characters/diversity/cast.json)

Cuatro planos de 7,5 segundos siguen a ocho peatones por vez. La comparativa sincroniza los cuatro planos. Arriba a la izquierda están los ocho modelos anteriores con el vestuario de esta entrega. Los otros tres cuadrantes muestran los 24 incorporados. Los locales son la librería y el café de [Rivera](../../../../art/technical/rivera). Es una escena controlada de Babylon con trayectorias de prueba. El juego mantiene dos personajes cercanos animados a la vez.

## Galería

| Inicio | Grupo | Parejas para probar |
| --- | --- | --- |
| 0 s | [Ocho originales](grupo-1.jpg) | 0 Flor y Martín · 1 Elena y Diego · 2 Lucía y Raúl · 3 Inés y Andrés |
| 7,5 s | [Trabajo y vida cotidiana](grupo-2.jpg) | 4 Laura y Bruno · 5 Camila y Nico · 6 Valeria y Pablo · 7 Agus y Facu |
| 15 s | [Generaciones](grupo-3.jpg) | 8 Ana y Leo · 9 Marta y Héctor · 10 Jose y Santi · 11 Julia y Gonzalo |
| 22,5 s | [Perfiles de Montevideo](grupo-4.jpg) | 12 Victoria y Federico · 13 Kevin y Ricardo · 14 Daniel y Damián · 15 Malena y Sol |

![Perfiles de Montevideo](grupo-4.jpg)

- **Oficina.** Victoria y Federico llevan camisa y traje. Laura y Pablo usan identificación.
- **Estética plancha.** Andrés y Kevin llevan equipos deportivos, visera y bolso cruzado.
- **Situación de calle.** Ricardo usa gorro de lana, chaleco con remiendos y pantalón gastado. Lleva sus pertenencias en una mochila con una manta enrollada. En la variante de descanso deja la mochila junto al colchón y apoya la cabeza en una almohada.
- **Cuidacoches.** Daniel lleva gorra y chaleco naranja con bandas claras de alta visibilidad. Las bandas no simulan retrorreflexión óptica.
- **Activismo feminista.** Malena y Sol llevan el pañuelo verde por el derecho al aborto legal. Malena lleva un collar de cuentas. Sol lleva campera deportiva fucsia, pantalón con franjas laterales, championes blancos, gorra, aros dorados y bandolera. El pañuelo queda por encima de la correa.

Son biografías ficticias. La ropa, la vivienda y las convicciones no intervienen en la IA ni en el tránsito. Las edades son de reparto, con adultos jóvenes, adultos y cuatro mayores interpretados mediante modelos adultos existentes. No hay envejecimiento facial procedimental.

## Prueba en el juego

Ejecutar `npm run build:babylon` en `web` y servir `web/public` desde localhost. Abrir `play.html?rivera=volume&reparto=15` y cambiar el último número según la tabla. También funciona con `rivera=showcase`. Sin selección válida se mantiene el reparto anterior. El parámetro selecciona los dos modelos cercanos de la sesión. GE sigue asignando recorridos y encuentros. La marcha se ajusta a la distancia recorrida y la altura. Las velocidades del catálogo se usan sólo en la captura.

Para revisar el descanso, abrir `play.html?rivera=volume&reparto=descanso`. Ricardo ocupa uno de los dos puestos de detalle y queda fijo en la vereda de Rivera hacia Espinosa, a unos 37 m de la esquina de TaTa. El otro puesto sigue animando a los caminantes. Se muestra con detalle activo a menos de 40 m. La respiración usa el reloj de simulación. No hay transición automática entre caminar y acostarse. El video usa la misma pose en el estudio de la librería.

Los 32 modelos conservan 80 huesos y las pistas de espera, marcha y giros. El selector utiliza los clips de cada esqueleto para el diálogo aunque los dos personajes usen la misma familia de animación. La prueba recorre las 16 parejas y comprueba el contacto de la bombilla con los labios durante la ronda.

## Coste

Un atlas por ocho identidades con color, normales, rugosidad y pelo con recorte alfa. La pareja elegida necesita entre 2,65 y 3,15 MB de archivos de modelos y texturas, sin contar el manifiesto ni caché HTTP. La compilación publica las cuatro páginas. Los modelos comparten dos materiales PBR por página y los accesorios comparten un material con color por vértice en la escena. El nivel de detalle cambia los índices sobre la misma piel animada, con histéresis en torno a 9 y 24 m. Los accesorios se agrupan por hueso y se ocultan en el nivel lejano.

Medición en Chromium y SwiftShader con la cámara fija de estudio, suelo y ocho cuerpos visibles. Cada celda de llamadas muestra sin sombras / con sombras direccionales. Se fuerza cada nivel manteniendo el encuadre a 896 × 504. Los triángulos de cuerpo incluyen pelo. El coste de los accesorios se suma sólo a los niveles 0 y 1.

| Grupo | Triángulos de cuerpo 0 / 1 / 2 | Accesorios | Llamadas 0 y 1 | Llamadas 2 |
| --- | --- | --- | --- | --- |
| Originales | 66 582 / 27 779 / 7 733 | 2 312 | 20 / 39 | 14 / 27 |
| Trabajo | 62 918 / 26 183 / 7 301 | 2 404 | 22 / 43 | 15 / 29 |
| Generaciones | 62 902 / 26 206 / 7 313 | 1 588 | 19 / 37 | 15 / 29 |
| Montevideo | 63 015 / 26 355 / 7 461 | 9 246 | 27 / 53 | 15 / 29 |

Los 20 cuadros por segundo del MP4 son la frecuencia de muestreo. El rendimiento en hardware físico queda por medir. Las prendas añadidas siguen cabeza o torso de forma rígida y pueden cruzarse con los brazos en gestos amplios.

## Reproducción

Desde la raíz, con las dependencias de web instaladas, Chromium, Playwright Python, Pillow, DejaVu Sans y FFmpeg con drawtext.

```sh
(cd web && npm run build:babylon && node --test tools/babylon/diversity.test.mjs)
python art/characters/diversity/capture.py
```

La captura crea un servidor local temporal, imprime las métricas y reemplaza las cuatro láminas y los tres videos. El juego usa archivos ya empaquetados.

Para regenerar modelos, usar [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9) bajo [licencia MIT](../../../../art/characters/diversity/ROCKETBOX-LICENSE.md). Reunir en una carpeta plana los FBX y TGA de [sources.json](../../../../art/characters/diversity/sources.json) y los ocho clips de [rocketbox.py](../../../../web/tools/babylon/rocketbox.py) para ambos rigs. El conversor comprueba los identificadores de cada archivo. Los originales de la primera página se reutilizan desde crowd. Con Blender, ImageMagick, NumPy, Pillow y meshoptimizer 1.0.1 en NODE_PATH, ejecutar en art/characters con ROCKETBOX apuntando a esa carpeta.

```sh
blender -b -t 2 --python-exit-code 1 -P population/convert.py -- "$ROCKETBOX" "$PWD/diversity/sources.json" "$PWD/target/diversity"
python -m diversity.build
```
