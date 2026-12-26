# Rivera · Repetidor lateral del semáforo

[F0-59 · #381](https://github.com/joaquin-p-olivera/montevideo-drive/issues/381) · [Criterio A06](../../../direction/rivera/audit/README.md) · [Modelos, generador y visor](../../../../../art/technical/rivera/signals/) · [Mediciones](stats.json)

## Lectura desde el auto

![Rojo, amarillo y verde bajo sol y en sombra a 3, 15 y 40 metros](comparison.png)

La lámina toma recortes del lienzo de 1920 × 1080 antes de comprimir las capturas. Abrir a tamaño nativo para juzgar los 6 píxeles de diámetro de la óptica a 40 m. Cada columna corresponde a un estado del mismo modelo. Cámara a 1,55 m, campo vertical de 0,8 rad y distancia horizontal al plano de los discos. Los niveles y las distancias se emparejan en la serie frontal.

| Distancia | Sol | Sombra |
|---|---|---|
| 3 m | [Rojo](3-sun-red.jpg) · [Amarillo](3-sun-yellow.jpg) · [Verde](3-sun-green.jpg) | [Rojo](3-shade-red.jpg) · [Amarillo](3-shade-yellow.jpg) · [Verde](3-shade-green.jpg) |
| 15 m | [Rojo](15-sun-red.jpg) · [Amarillo](15-sun-yellow.jpg) · [Verde](15-sun-green.jpg) | [Rojo](15-shade-red.jpg) · [Amarillo](15-shade-yellow.jpg) · [Verde](15-shade-green.jpg) |
| 40 m | [Rojo](40-sun-red.jpg) · [Amarillo](40-sun-yellow.jpg) · [Verde](40-sun-green.jpg) | [Rojo](40-shade-red.jpg) · [Amarillo](40-shade-yellow.jpg) · [Verde](40-shade-green.jpg) |

El visor proyecta el centro de cada disco y promedia 3 × 3 píxeles RGB antes del JPEG. En las 18 vistas frontales la posición y el color detectados coinciden con la fase solicitada. A 40 m la óptica apagada da (16, 20, 19), la roja (202, 77, 64), la amarilla (201, 171, 52) y la verde (0, 202, 77) con ambas iluminaciones. Los umbrales de prueba están en `check_lenses`. Se comprueba la lectura central, no la visibilidad periférica ni el contraste de toda la escena.

La sombra se simula quitando la luz direccional y bajando la hemisférica de 1,06 a 0,52. Las ópticas usan KHR_materials_unlit y mantienen su color. PE debe repetir el ensayo con reflejos, exposición, sombra proyectada, circulación y filtrado temporal del cliente. No se evaluaron oclusiones por vehículos ni rendimiento en la M2.

## Desgaste y construcción

![Carcasa ocre con visera curva y borde de metal expuesto](finish-0-0.jpg)

[Patrón 0](finish-0-0.jpg) · [Patrón 1](finish-1-0.jpg) · [Patrón 2](finish-2-0.jpg)

Los tres patrones cambian la distribución del metal expuesto y del óxido en labios, fijaciones y extremos de la funda. El color, la rugosidad y la metalicidad cambian juntos. La cara lateral tiene su propia proyección para evitar que el desgaste del canto se estire sobre toda la carcasa. La visera tiene cara interior oscura, espesor y abertura inferior. La toma de detalle mantiene 3 m y gira 35° a la altura del cabezal con un campo vertical de 0,39 rad.

| Nivel | Triángulos | Bytes del GLB | Comparativa a cámara fija |
|---|---:|---:|---|
| 0 | 1.978 | 133.804 | [Tornillería, abrazaderas y junta](finish-0-0.jpg) |
| 1 | 1.130 | 77.892 | [Menos segmentos y fijaciones](finish-0-1.jpg) |
| 2 | 522 | 37.632 | [Contorno y ópticas](finish-0-2.jpg) |

### Encaje para PE

Cotas del [modelo vigente en traffic.js](../../../../../web/src/traffic.js), grupo 34, revisión 662a671. Son medidas del juego. El prototipo aislado incluye el poste y el repetidor lateral. El brazo y el cabezal superior quedan en el cliente. Evitar duplicar el poste al integrar.

- Metros, +Y arriba, +Z hacia el conductor, pivote al pie del poste. El cliente sigue resolviendo la posición respecto de la vereda y el rumbo. Se conserva la altura de 5,80 m del mástil con brazo y la funda verde hasta 2,45 m.
- Centro de la caja en (0, 3,05, 0,23), dimensiones 0,32 × 0,94 × 0,26 m. Radio exterior de visera de 0,129 m, con vuelo de 0,16 m. Centros de las ópticas a 3,35, 3,05 y 2,75 m. Radio 0,10 m en Z = 0,375 m.
- Archivos `signal-{patrón}-{nivel}.glb`. Usar un patrón estable por poste al cambiar de LOD. Los tres discos se entregan apagados. El visor conmuta los materiales Red, Yellow y Green usando los colores de referencia del juego. El cuerpo PBR usa Body. La lógica de fases y los tiempos siguen en el motor.

### Costo y reproducción

Las 27 pruebas del visor registran cuatro materiales y cuatro llamadas por conjunto aislado, sin pases de sombra. Se probaron los nueve GLB. Los dos atlas de 1024² se comparten por ruta. El color sRGB pesa 472.397 bytes y el mapa lineal de rugosidad G y metalicidad B pesa 9.357 bytes. Se estiman 10,67 MiB para dos cadenas de mipmaps RGBA8 si se cargan una vez. La biblioteca completa ocupa 1.229.738 bytes excluyendo fuentes y evidencias. Se midió en Babylon.js 9.40.0 con Chromium 156, WebGL 2 y ANGLE SwiftShader. Falta medir el agrupamiento real con PE.

Desde la raíz, con Node 24, Python 3.12 en un entorno virtual y Chromium en /usr/bin/chromium.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
cd art/technical/rivera/signals
python signals.py
python capture.py
```

Semilla 381. El visor empaqueta Babylon en memoria y atiende las solicitudes localmente. Mallas, texturas procedurales y capturas originales bajo la [licencia MIT del proyecto](../../../../../LICENSE). No se incluyen fotografías.
