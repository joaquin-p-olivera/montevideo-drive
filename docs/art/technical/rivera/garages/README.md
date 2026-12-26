# Rivera · Portones y garajes residenciales

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[F0-64 · #397](https://github.com/joaquin-p-olivera/montevideo-drive/issues/397) · [Generador, visor y GLB](../../../../../art/technical/rivera/garages/) · [Pasada lateral](pass.mp4) · [Costos](stats.json)

![Reja y retiro del portón](angle-3.jpg)

## Cuatro frentes intercambiables

| Chapa enrollable | Madera de dos hojas |
|---|---|
| ![Chapa](shutter.jpg) | ![Madera](wood.jpg) |
| [Perfil de lamas y tiradores](shutter-angle.jpg) | [Tablas, bisagras y cierre](wood-angle.jpg) |

| Reja de hierro | Garaje abierto |
|---|---|
| ![Reja](front-3.jpg) | ![Garaje](open.jpg) |
| [Canaleta y herrajes](drain.jpg) | [Guías y pilares](open-angle.jpg) |

Las variantes shutter y wood reservan 65 cm detrás de la fachada. La primera usa 24 lamas plegadas con tiradores embutidos. La segunda separa las hojas y lleva pernios con remaches. Gate y open incluyen piso con marcas de rodadura, paredes, pilares, topes, luminaria y puerta de servicio. La reja permite ver el fondo a través de los barrotes sin transparencias. Los cuatro modelos son estáticos. La baliza y el teclado son elementos visuales.

## Encuentro con la vereda

![Rebaje y umbral](sill.jpg)

El vano de obra de 2,70 × 2,30 m se centra en el [rebaje vehicular drive](../sidewalks/). El umbral queda en Y = 0. La canaleta ocupa el intervalo Z = −0,27 a −0,16 m dentro del predio. El visor aplica una pendiente uniforme del 2 % sobre el eje X a todos los módulos para comprobar la continuidad. La altura de 2,30 m sigue [houses.js](../../../../../web/src/houses.js). DE confirmó en M-206 que no hay ancho ni retiro certificado para un garaje concreto de Rivera. Se mantienen las cotas de ensayo.

[Vista interior](inside.jpg) · [Vista de conjunto](front-15.jpg)

### Paso recto de referencia

Vehículos 3D indicó 1,78 m con espejos y hasta 1,64 m de altura para cubrir el primer taxi en M-208. GE pidió una huella de 4,59 × 1,78 m en M-209, que cubre el largo de 4,45 m del [sedán](../../../../../web/src/carmodels.js). El ensayo comprueba el volumen de un vehículo centrado en el garaje abierto, con la punta a 5 m del muro de fachada y la cola a 41 cm hacia dentro.

| Sección | Ancho libre | Margen por lado |
|---|---:|---:|
| Rebaje central del cordón | 2,40 m | 31 cm |
| Vano entre jambas | 2,70 m | 46 cm |
| Entre guías | 2,59 m | 40,5 cm |
| Entre pilares interiores | 2,46 m | 34 cm |

El margen vertical nominal bajo el dintel es de 66 cm. El test lee los triángulos de open en los tres niveles y descarta interferencias mediante las cajas envolventes de cada triángulo a lo largo del paso centrado. Mide el ancho del rebaje en los GLB de drive. Se usan coordenadas locales antes de aplicar la pendiente del visor. El ensayo no cubre giro, suspensión, contacto inferior, apertura de puertas ni colisiones. Para GE se conserva la sección más restrictiva incluso si el nivel lejano omite pilares.

### Montaje para PE

- Metros, glTF diestro. Pivote en el centro del frente al nivel de vereda, +Y arriba y +Z hacia la calle. Frente de 3,60 × 3,60 m. Usar el mismo pivote que drive. Las guías empiezan a 46 cm del frente. Piso hasta Y = −0,035 y cornisa de hasta 13 cm de vuelo.
- Para gate y open reservar 5,85 m de profundidad total. La cara interior del muro trasero está a 5,80 m y los topes comienzan a 5,14 m en LOD0 y LOD1. Para los portones cerrados se conserva únicamente el tramo delantero.
- Verificar el ancho exportado y el hueco en el edificio antes de colocar. Evitar duplicar el panel de houses.js y respetar la prioridad de accesos de [accessMask](../../../../../web/src/babylon/access-details.js). PE conserva la integración. El visor no altera datos, motor, tráfico ni física.
- Mantener ambos PNG junto a los GLB. Compartir texturas por URL y material por familia. Las [entradas vecinas](../entrances/) y las veredas usan atlas propios con nombres coincidentes.

## Validación visual

| Cámara | LOD0 | LOD1 | LOD2 |
|---|---|---|---|
| Frontal | [3 m](front-3.jpg) | [15 m](front-15.jpg) | [40 m](front-40.jpg) |
| Oblicua de 36° | [3 m](angle-3.jpg) | [15 m](angle-15.jpg) | [40 m](angle-40.jpg) |
| Comparación fija a 9 m | [Cerca](comparison-0.jpg) | [Medio](comparison-1.jpg) | [Lejos](comparison-2.jpg) |

Tomas de 1920 × 1080 a 1,55 m sobre el nivel de referencia, campo vertical de 1,12 rad. Distancia horizontal al plano de fachada. El [video](pass.mp4) recorre 24 m en 61 cuadros a 1280 × 720 y 20 fps de reproducción, a 5,70 m del frente y con LOD0 fijo. Permite revisar paralaje, repetición y lectura del interior.

A 3 m se distinguen ranuras, teclado y juntas. A 15 m se simplifican los aros, desaparecen los remaches y se agrupa la rejilla del desagüe. A 40 m las tablas y las lamas pasan al atlas, se eliminan los aros y se conservan las líneas principales de la reja. Revisar el centelleo de barrotes y la transición de detalle con la cámara de juego.

## Presupuesto

| Variante | Triángulos LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|
| shutter | 706 | 448 | 190 |
| wood | 1.080 | 546 | 226 |
| gate | 1.634 | 1.018 | 378 |
| open | 734 | 524 | 306 |
| 8 garajes | 8.308 | 5.072 | 2.200 |
| Con 8 portales y 16 tramos de vereda | 33.828 | 14.816 | 5.656 |

Doce GLB de 748.996 bytes en total. Un material PBR opaco, color sRGB de 598.395 bytes y mapa lineal con rugosidad G y metalicidad B de 631.877 bytes. Total de 1.979.268 bytes. Dos atlas PNG indexados de 1024² con margen de 7 px, UV0 y oclusión aproximada en COLOR_0. Residencia estimada de los mapas compartidos en RGBA8 con mipmaps de 10,67 MiB.

Cada archivo aporta una primitiva. El visor agrupa dos instancias por variante con thin instances y fuerza un nivel por escena. Cuatro llamadas para los garajes y ocho con portales y vereda. El contador del motor excluye calzada, rellenos de muro y sombras. Las imágenes sí los incluyen. Mezclar niveles puede aumentar las llamadas. Medición WebGL en Chromium SwiftShader. Falta validar rendimiento en WebGPU en M2.

## Reproducción

Desde la raíz con Node 24, Python 3.12 en entorno virtual, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
python -m art.technical.rivera.garages.garages
python -m unittest art.technical.rivera.garages.test_garages
python art/technical/rivera/garages/capture.py
python art/technical/rivera/garages/capture.py --motion
```

Las pruebas verifican regeneración byte por byte, geometría, envolvente, reducción de triángulos y gálibo. Modelos, atlas y capturas originales bajo la [licencia MIT del proyecto](../../../../../LICENSE).
