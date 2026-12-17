# Tres carrocerías para Buceo

Comparación en Solano López a las 14:00, calidad Ultra, mismo emplazamiento y cámara. A la izquierda está la revisión `d7271a5`. A la derecha está el SUV nuevo. Son modelos originales con las dimensiones de la simulación.

![SUV en la calle, antes y después](solano.jpg)

## Cómo probar

En PC, elegir Alta o Ultra, seleccionar el vehículo y entrar al auto con C. También se puede abrir el juego con `?quality=ultra&vehicle=suv`, `?quality=ultra&vehicle=sedan` o `?quality=high&vehicle=hatch`. Agregar `&coachwork=0` para comparar solo el cambio de geometría. La opción `kenney` conserva su propio recorrido de carga.

La vista mate del SUV permite examinar el arco del techo, la inclinación de los pilares y la forma del capó. Las vistas de estudio aplican la misma iluminación y los mismos acabados a las dos generaciones.

![Perfil mate del SUV](suv-clay-90.jpg)
![Sedán con baúl, vista trasera](sedan-paint-145.jpg)
![Compacto, vista delantera](hatch-paint-35.jpg)

## Coste y límites

| Modelo | Jugador, triángulos | Calle, triángulos | GLB jugador, bytes | GLB calle, bytes |
|---|---:|---:|---:|---:|
| SUV | 63 632 | 8 312 | 1 578 960 | 259 164 |
| Sedán | 62 680 | 8 196 | 1 561 916 | 255 332 |
| Compacto | 63 608 | 8 416 | 1 581 008 | 262 988 |

Se cuentan las cuatro ruedas, sin la sombra de contacto de dos triángulos. Los GLB de calle comparten geometría entre instancias. Los tres se cargan junto al archivo detallado del modelo elegido, como máximo 2,36 MB sin comprimir. El taxi reutiliza el compacto. El cambio a distancia conserva la flota antigua simplificada, a 48 m para estacionados y con histéresis de 48 a 55 m para tránsito. La camioneta, el utilitario, el familiar y el ómnibus conservan sus modelos anteriores. Las calidades inferiores y los dispositivos móviles mantienen el recorrido anterior.

Si falta el archivo del jugador se intenta la versión de calle. Si falla una carrocería de calle, se genera ese modelo con el sistema anterior. Se mantienen las coordenadas de ejes, radios y puntos de contacto. Los discos giran con la rueda. Los vidrios son oscuros y no hay interior modelado. Las siluetas son diseños propios sin correspondencia con un fabricante concreto. Las referencias de [Solano López](https://www.mapillary.com/app/?pKey=1861327531098149) son de contexto urbano.

## Reproducir

Desde `web`, con Node 22 o compatible y las dependencias de `npm ci`. Las herramientas de estudio requieren Python 3.11+, Pillow, Playwright con Chromium, DejaVu Sans Bold y FFmpeg con libx264.

```bash
node tools/coachwork/build.mjs
node --test tools/coachwork.test.mjs
node tools/check-vehicles.mjs
node tools/check-wheel-contact.mjs
python tools/coachwork/review.py /tmp/buceo-cars --video
```

El estudio exporta tres videos H.264 con 108 cuadros cada uno, 12 cuadros/s. Cada vista individual tiene 1280 × 720 píxeles. La cámara recorre un arco frente al auto, pasa por su costado y llega a la parte trasera. Para una comprobación rápida sin video, omitir `--video`. La velocidad de reproducción se elige en la exportación y no representa el rendimiento del juego.
