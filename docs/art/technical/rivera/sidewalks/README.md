# Rivera · Veredas, cordones y rebajes

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[F0-63 · #392](https://github.com/joaquin-p-olivera/montevideo-drive/issues/392) · [Criterio A04](../../../direction/rivera/audit/README.md) · [Modelos y fuentes](../../../../../art/technical/rivera/sidewalks/) · [Giro en video](turn.mp4) · [Mediciones](stats.json)

![Encuentro con el poste](post-3.jpg)

## Qué mirar

| Apoyo del poste | Umbral comercial | Curva de 90° |
|---|---|---|
| ![Mortero](contact.jpg) | ![Acceso](sill.jpg) | ![Esquina](curve.jpg) |
| [Fisuras y parche](repair.jpg) | [Rebaje peatonal](ramp.jpg) | [Entrada de garaje](drive.jpg) |

La pieza de mortero sustituye cuatro baldosas. Ninguna junta pasa por el centro del [poste existente](../signals/). La funda de radio 98 mm entra 3 mm en el apoyo para que no aparezca luz bajo el borde. El halo oscuro simula desgaste en el mortero. Se omiten bulones hasta confirmar la fijación real.

El [comercio](../README.md) y el [portal](../entrances/) comparten el plano de apoyo de la vereda. En la vista del umbral se puede seguir la junta hasta el zócalo. El corte, el ancho y la pendiente pertenecen al visor de prueba. Para cerrar A04 falta comprobar el contacto en ambos extremos del umbral del edificio 879 sobre la malla del juego.

| Nivel | Poste desde la vereda o calle | Lectura rasante | Misma cámara a 7 m |
|---|---|---|---|
| LOD0 | [3 m](post-3.jpg) | [3 m](street-3.jpg) | [Detalle](comparison-0.jpg) |
| LOD1 | [15 m](post-15.jpg) | [15 m](street-15.jpg) | [Medio](comparison-1.jpg) |
| LOD2 | [40 m](post-40.jpg) | [40 m](street-40.jpg) | [Lejano](comparison-2.jpg) |

Capturas a 1920 × 1080 con campo vertical de 0,94 rad. Distancias horizontales desde el objetivo. Altura de cámara de 1,60 m en la serie del poste y 1,35 m en la rasante respecto del plano superior de referencia. La toma de contacto baja a 52 cm. El [giro](turn.mp4) sigue una trayectoria de radio 6 m y dos tangentes, mirando hacia el canto. Son 61 fotogramas en LOD0 a 1280 × 720 reproducidos a 20 fps. La velocidad del video es de reproducción. El giro revisa el encaje entre tramos y curva con un nivel fijo.

## Montaje y límites

- Sistema glTF diestro en metros. Pivote en el centro del borde de fachada, +X paralelo al frente, +Y arriba, +Z hacia la calzada. Tramos de 3,60 m con diez filas de baldosas de 30 cm más 15 cm de ancho de cordón. Calzada en Y = −0,15. La altura de 15 cm sigue [solano.js](../../../../../web/src/solano.js). El resto de las cotas son hipótesis de diseño, sin certificación topográfica ni normativa.
- Para el giro, colocar turn en el vértice de fachada. El tramo anterior se centra en X = −1,80 y Z = 0. El siguiente en X = 0 y Z = −1,80 con giro Y de +90°. El radio exterior es 3,15 m. Dieciséis segmentos conservan el canto en los tres niveles.
- El visor aplica la misma pendiente del 2 % en X a todas las instancias y a la calzada. Es una transformación de prueba. PE deberá adaptar las cotas al terreno, mantener el perfil del cordón y evitar solapar la malla municipal o el relleno de Rivera. No se añade una segunda superficie en el cliente. El poste se importa para validar el encaje y queda fuera del kit.
- En post centrar el apoyo en X = 0, Z = 2,40. Reservar 60 × 60 cm. En patch las reparaciones sustituyen baldosas y las roturas se representan en textura. Las juntas del cordón se distribuyen en tres bloques por tramo recto.
- ramp baja 14 cm en los últimos 1,80 m de vereda, con 1,20 m centrales y dos alas laterales. drive baja 14 cm en 1,20 m, con 2,40 m centrales. Ambos dejan 1 cm hasta la calzada antes del bisel. El área de advertencia amarilla es una referencia gráfica plana. Revisar la ubicación y el tratamiento táctil con DE y DA antes de asignarla a un cruce real.
- LOD0 incluye biseles de baldosa y desniveles de 2 a 5 mm. LOD1 conserva una cara por baldosa. LOD2 agrupa cuatro celdas en las rectas salvo junto al apoyo. La curva mantiene la geometría de LOD1 para evitar cambios de silueta. Las juntas finas pierden contraste a distancia. Las distancias de prueba no fijan la política del motor.

## Costos

| Pieza | LOD0 tris | LOD1 tris | LOD2 tris |
|---|---:|---:|---:|
| plain · vereda | 1.272 | 312 | 132 |
| patch · reparación | 1.196 | 300 | 132 |
| post · apoyo | 1.234 | 306 | 150 |
| ramp · peatonal | 1.272 | 312 | 132 |
| drive · vehicular | 888 | 312 | 132 |
| turn · esquina | 1.552 | 400 | 400 |
| 17 módulos del visor | 20.756 | 5.332 | 2.548 |
| Con poste, dos comercios y portal | 29.310 | 8.720 | 4.030 |

Los 18 GLB suman 1.005.700 bytes. Comparten un material PBR opaco y dos atlas PNG indexados de 1024² con margen de 7 px. Color sRGB de 797.238 bytes y mapa lineal de rugosidad G y metalicidad B de 769.651 bytes. Total de 2.572.589 bytes. La residencia estimada de los dos mapas en RGBA8 con mipmaps es 10,67 MiB si se comparten. Oclusión aproximada por vértice. Mantener los PNG junto a los GLB.

Babylon.js agrupa las instancias por modelo. Con un nivel por escena hay seis llamadas del kit, una por tipo. El contador del motor registra 16 con las referencias, sin calzada ni sombras. Las capturas incluyen una calzada de prueba y sombras PCF. Mezclar niveles puede aumentar las llamadas. Chromium SwiftShader en WebGL no permite validar el objetivo de 30 FPS en WebGPU en M2.

## Reproducción

Desde la raíz con Node 24, Python 3.12 en entorno virtual, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
python -m art.technical.rivera.sidewalks.sidewalks
python -m unittest art.technical.rivera.sidewalks.test_sidewalks
python art/technical/rivera/sidewalks/capture.py
python art/technical/rivera/sidewalks/capture.py --motion
```

Las pruebas regeneran los archivos en una carpeta temporal y verifican igualdad binaria, orientación, área proyectada, perfiles de borde, apoyo y desnivel central. Fuentes, mallas y mapas originales bajo la [licencia MIT del proyecto](../../../../../LICENSE). Para las rotulaciones visibles consultar los [créditos del comercio](../README.md).
