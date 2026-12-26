# Rivera · Edificios de apartamentos

[F0-87](https://github.com/joaquin-p-olivera/montevideo-drive/issues/450) · [Generador y GLB](../../../../../art/technical/rivera/apartments/) · [Aproximación en video](approach.mp4) · [Mediciones](stats.json)

[Ensayo de detalle del edificio de ladrillo · seis comparativas](../brick/README.md)

[Revoque y torre con retiros · doce comparativas](../residential/README.md)

## Revisión de materiales

| Vista | Primera entrega c4e37d4 | Revisión |
|---|---|---|
| Desde el auto a 14 m | ![Conducción inicial](before-drive.jpg) | ![Conducción actual](drive.jpg) |
| Portal a 5 m | ![Acceso inicial](before-brick.jpg) | ![Acceso actual](brick-entry.jpg) |

Misma geometría, cámaras, luz y exposición. Comparar las juntas entre ladrillos en el dintel y los pilares, el borde inferior de los balcones y el contraste de la planta baja. Las dos imágenes iniciales se conservan fijas para comparar con las 16 capturas regenerables.

El archivo materials.py genera el color a 2048² y dos mapas a 1024² para normales y metal/rugosidad. El relieve surge de las juntas, el agregado, los listones, las cortinas de enrollar y el deterioro superficial. Los paños de mampostería usan una densidad constante entre 11 cm y 3,1 m por eje. En piezas mayores se adapta el patrón a la cara completa. Los planos horizontales toman una zona distinta del atlas para evitar que las marcas de lluvia corran por debajo de las losas. El color de vértice refuerza la oclusión en los accesos y bajo los balcones.

El paquete aumenta 2,69 MB frente a la primera entrega y mantiene los mismos conteos de triángulos y llamadas. La memoria de texturas estimada sube de 10,67 a 32 MiB sin compresión de GPU. Medir el costo de muestrear las normales y evaluar KTX2 con PE antes de integrar.

![Tres perfiles desde la avenida](avenue.jpg)

El ensayo reúne tres edificios originales en una calle sintética. Al acercarse, la reja angosta del primero, los antepechos blancos sobre ladrillo del segundo y el pórtico de la torre sirven para distinguir los accesos. Al alejarse quedan las siluetas escalonadas. La planta baja cuenta como una planta.

| Perfil | Plantas | Cuerpo en planta | Altura de losa / máxima con tanque | Acceso a 5 m |
|---|---:|---:|---:|---|
| [Revoque y hierro](plaster.jpg) | 4 | 8,8 × 12,8 m | 12,16 / 16,19 m | [Umbral y reja](plaster-entry.jpg) |
| [Ladrillo y losas](brick.jpg) | 8 | 10,1 × 22,4 m | 23,84 / 27,87 m | [Portal de ladrillo](brick-entry.jpg) |
| [Torre con dos retiros](terrace.jpg) | 12 | 21,4 × 29,1 m | 35,52 / 39,55 m | [Columnas y alero](terrace-entry.jpg) |

[Conducción a 14 m](drive.jpg) · [Contrafrentes](rear.jpg) · [Cubiertas](roof.jpg)

![Lectura del primer alero desde el auto](drive.jpg)

## De dónde salen las proporciones

En main 90aeebe, survey.py lee los GLB comprimidos de pipeline/reference/rivera y selecciona mallas cuyo centro de caja cae en el recorte de 300 × 300 m. Usa el origen de cada sector y los ejes este, arriba y sur. Busca el rectángulo de menor área en planta a pasos de un grado y calcula la extensión vertical. Se eligieron tres ejemplos por escala.

| Malla regional | Lados aproximados | Extensión vertical |
|---|---:|---:|
| mvd-204effff3e78a56545f0caed | 8,79 × 12,83 m | 14,58 m |
| mvd-7fadb17e164bbcf0d07e4366 | 10,11 × 22,44 m | 24,91 m |
| mvd-94c08c1c9bec45066ce56ed6 | 21,36 × 29,14 m | 36,27 m |

La asignación del lado corto como frente, la altura entre pisos de 2,92 m, el uso residencial, los materiales y los remates son decisiones de diseño. Las cajas pueden abarcar anexos. Los ejemplos orientan la escala y no identifican padrones aptos ni demuestran una correspondencia fotográfica. El tanque y la caseta exceden las alturas de referencia. Falta contrastar con DE y una toma Mapillary desde la misma pose antes de ubicar un modelo. Se siguió la [prioridad de DA](../../../direction/rivera/README.md) de conservar el canto de losa y hacer legible la planta baja.

## Costo de los modelos

| Perfil | Triángulos LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|
| Revoque | 3.828 | 1.404 | 560 |
| Ladrillo | 5.694 | 2.898 | 1.214 |
| Torre | 15.678 | 8.250 | 3.210 |
| **Total** | **25.200** | **12.552** | **4.984** |
| Bytes de GLB por nivel | 2.373.196 | 1.184.272 | 472.864 |
| Toma desde calle | [32 m](street-32.jpg) | [62 m](street-62.jpg) | [105 m](street-105.jpg) |
| Misma cámara a 52 m | [Cerca](compare-0.jpg) | [Medio](compare-1.jpg) | [Lejos](compare-2.jpg) |

Los nueve GLB y tres PNG suman 7.353.762 bytes. Los mapas compartidos suman 3.323.430 bytes, unos 32 MiB juntos en RGBA8 con mipmaps. Conservar los tres PNG junto a los GLB. Las persianas y cortinas están dibujadas en el atlas. Ventanas y barandas azuladas usan superficies opacas. El nivel medio simplifica jambas y el lejano fusiona elementos del balcón y sustituye los tanques. Los paños laterales pierden profundidad al fondo.

Babylon registró tres llamadas de edificios por nivel uniforme, una por modelo, con un material PBR unificado en el visor. La vereda añade una llamada. El contador excluye la calle de prueba y las sombras. Agrupar repeticiones de cada perfil y nivel con thin instances. Cada perfil tiene una sola malla. Medir el costo de sombras y distintos niveles simultáneos en la escena real antes de definir umbrales.

Capturas WebGL en Chromium 156 con SwiftShader, 1920 × 1080. Video de 45 cuadros a 20 Hz y 1280 × 720, cámara a 1,30 m con desplazamiento de 0,78 m por cuadro (56,2 km/h). Los cambios de nivel se fuerzan para inspección. La cadencia del video es de exportación. Quedan pendientes la prueba en WebGPU sobre M2 y el objetivo de 30 FPS.

## Uso y regeneración

Desde la raíz, con las dependencias de web instaladas, Python con NumPy 2.3.5, Pillow 13.0.0 y Playwright 1.62.0, Chromium en /usr/bin/chromium y FFmpeg para el video.

```sh
python -m art.technical.rivera.apartments.survey
python -m art.technical.rivera.apartments.apartments
python -m unittest art.technical.rivera.apartments.test_apartments art.technical.rivera.balconies.test_balconies art.technical.rivera.roofs.test_roofs
python -m art.technical.rivera.apartments.capture
python -m art.technical.rivera.apartments.capture --motion
```

Editar PROFILES para variar ancho (8–24 m), profundidad (12–35 m) y plantas (4–12). La calle de ensayo tiene posiciones fijas ajustadas a los tres originales. Al cambiar el ancho, ajustar también las posiciones en viewer.js y capture.py. El generador reutiliza Kit, la baranda maciza de balcones y los depósitos de azoteas. Los vanos y portones están simplificados para exportar un edificio en una primitiva.

Origen en el centro del plano de fachada a nivel de vereda, +Y arriba y +Z hacia la calle. Reservar hasta 1,44 m al frente, 0,24 m detrás y 1,24 m a ambos lados de la torre. Las medianeras de los dos modelos bajos tienen nervios de 4,5 cm en LOD0. Comprobar estos márgenes, retiros y la altura total antes de sustituir una malla regional. Mantener los tres modelos fuera del mapa hasta coordinar la sustitución con PE. Son exteriores sin interiores transitables ni colisiones.
