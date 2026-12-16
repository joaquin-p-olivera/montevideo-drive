# Frentes de Buceo y diagnóstico para PC

En **Alta y Ultra**, 32 edificios ganan profundidad en un frente. Una vez publicado el PR, en el [mapa de cobertura](https://joaquin-p-olivera.github.io/montevideo-drive/cobertura/) aparecerán en violeta. Hay 160 mallas con intervención específica y 1.171 sin intervención registrada, sobre 1.363 en esta exportación. Son categorías excluyentes. El recuento mide trabajo parcial sobre mallas, no cuadras completas ni fidelidad certificada.

## Comparación

Las cámaras son las mismas en las dos versiones. Las tres primeras cámaras (26, 569 y 612) se repitieron en `da0a52c` para verificar la pintura de las puertas vecinas. La base es `0e9f9e6` y la revisión es `3249e0d`, que también incorpora los cambios de simulación hasta #95. Son capturas de Chromium 156 en Linux con SwiftShader, 864 × 422, Ultra a las 13 h, semilla 42, 48 peatones y tráfico desactivado. Los números identifican las mallas de esta exportación.

| Antes | Con la revisión |
|---|---|
| ![1320, fachada lisa](antes-1320.jpg) | ![1320, rejas y balcón de hierro](ahora-1320.jpg) |
| ![612, planta baja](antes-612.jpg) | ![612, acceso municipal y balcones](ahora-612.jpg) |
| ![986, frente entre dos alas](antes-986.jpg) | ![986, vanos retranqueados y parapetos](ahora-986.jpg) |
| ![1017, garaje](antes-1017.jpg) | ![1017, reja y balcón sobre el garaje](ahora-1017.jpg) |
| ![181, ladrillo](antes-181.jpg) | ![181, lateral y balcones](ahora-181.jpg) |
| ![947, edificio de apartamentos](antes-947.jpg) | ![947, balcones y sombras en profundidad](ahora-947.jpg) |

Los frentes 26 y 569 sirven como controles. La primera selección sustituyó una planta baja con toldo y una vidriera. El filtro final excluye las marquesinas desplazadas hasta 85 cm de la pared y conserva la regla de locales en avenidas. También se excluyeron 88 y 1316. Las cuatro mallas mantienen el tratamiento anterior de aberturas. En la cámara 569, el color medio de la puerta de la derecha pasó de RGB (51, 37, 28) a (16, 23, 29) por un cambio en el orden de las puertas. Tras conservar el índice de pintura volvió a (51, 37, 28), medido entre (650, 258) y (673, 304) en las capturas PNG antes de comprimir.

| Antes | Con la revisión |
|---|---|
| ![26, toldo](antes-26.jpg) | ![26, se conserva el toldo](ahora-26.jpg) |
| ![569, comercio](antes-569.jpg) | ![569, se conserva la vidriera](ahora-569.jpg) |

![Mapa de cobertura con las intervenciones y frentes inferidos](mapa.jpg)

### El frente 986 con distintas condiciones de luz

| Alta a las 23 h | Ultra a las 23 h | Ultra tras la lluvia a las 18 h |
|---|---|---|
| ![Alta](noche84-high.jpg) | ![Ultra](noche84-ultra.jpg) | ![Frente tras la lluvia](lluvia84-ultra.jpg) |

En Alta usé `app.hour(23)` a 1000 × 710 y en Ultra `app.weather` a 1080 × 640. Las vistas ilustran condiciones de luz. Las resoluciones y los encuadres difieren.

## Qué está medido

El adaptador de [Buceo](../../../web/tools/bake-panels.py) usa los planos verticales y las cotas del modelo LiDAR municipal. Cruza el punto de cada muestra que pasa el filtro de [colores](../../../pipeline/reference/facade_colors.json) con la proyección de los techos. Solo admite correspondencias únicas. El color y el material de partida son los del edificio exportado. La muestra no identifica una ventana ni confirma qué pared se fotografió.

- Se conservan los techos, las mallas de colisión y los frentes manuales. Se recortan 67 triángulos y se reconstruye el remate si el techo tiene pendiente. Se conservan diez accesos publicados en la capa de detalles. El mayor desvío respecto a esa posición exportada es de 4,95 cm.
- La distribución de las ventanas, las 89 rejas, los 75 balcones y las 15 persianas provienen del [generador regional](../../../pipeline/regional_pbr.py). **Son hipótesis visuales.** En esta tanda no se confirmó cada abertura con fotos. No se colocaron puertas a partir de una suposición.
- La revisión de corredores dejó fuera seis asociaciones ambiguas. Las imágenes candidatas de Mapillary son [131](https://www.mapillary.com/app/?pKey=1590404258787836), [462](https://www.mapillary.com/app/?pKey=547774888366695), [469](https://www.mapillary.com/app/?pKey=2205996350217873), [791](https://www.mapillary.com/app/?pKey=1501799793668940), [1210](https://www.mapillary.com/app/?pKey=800939320846217) y [1235](https://www.mapillary.com/app/?pKey=1526137086017847). Estos enlaces identifican tomas para revisar, no una atribución confirmada a cada malla.
- Los materiales comparten seis juegos de texturas generadas. Se precalcula el acceso a la luz ambiental en ocho direcciones sobre la profundidad del frente. La aproximación cubre los relieves locales. En Ultra, el sombreado de la manzana y los reflejos del entorno se calculan por separado.
- El ajuste de copas usa diez perfiles de especie sobre el inventario municipal. Los ejemplares provenientes solo del LiDAR mantienen el perfil neutro. Los ajustes de luz indirecta, rugosidad y reflejos también se aplican fuera de los 32 frentes según la calidad seleccionada.

## Coste gráfico y uso

El paquete ocupa 1.528.638 bytes comprimido y 5.210.072 bytes al descomprimirse. Contiene 33.446 triángulos cercanos y 1.432 lejanos. Cada frente usa un nivel a la vez. El cambio al acercarse se produce a 84 m en Ultra y 56 m en Alta. Al alejarse se mantienen 14 m extra para evitar alternancias. El desplazamiento máximo de las 211 aberturas entre versiones fue de 0,042 mm en el plano del frente, dentro de la precisión de la exportación. El reflejo local usa el nivel lejano con un material común.

**F3**, un clic en el contador de FPS o `?quality=ultra&stats=1` abre el diagnóstico. Para probar el mismo recorrido sin los nuevos frentes se puede agregar `&panels=0`. Los ajustes globales de iluminación y vegetación se mantienen. Si el paquete falla o los anclajes han cambiado, el juego conserva las paredes originales. Media y Baja omiten la descarga.

- El gráfico muestra los últimos 90 intervalos de cuadro. El p95 señala el tiempo por debajo del cual quedó el 95 % de los intervalos de la última ventana de actualización. Se omite con el reloj simulado de prueba.
- Los tiempos de CPU incluyen esperas durante el envío de comandos. Los de GPU son muestras asíncronas cada cuatro cuadros y dependen de la extensión WebGL2. Un guion indica una muestra pendiente. Las consultas se descartan cuando el reloj de GPU pierde continuidad.
- La fila de reflejos incluye la calzada mojada, la captura local y las vidrieras. El agua se procesa dentro de la escena. La memoria corresponde al heap de JavaScript si el navegador lo informa. Las geometrías y texturas son cantidades de recursos. El panel no mide VRAM.

![Diagnóstico abierto en Chromium sin la extensión de temporización](realhud84.jpg)

Prueba del panel con los temporizadores de GPU deshabilitados. El tiempo de CPU de esta captura incluye el renderizado por software con dos núcleos virtuales AMD EPYC 9V74. No permite predecir el rendimiento en una Mac.

### Trabajo enviado al renderizador

Las doce cámaras fijas incluyen actualizaciones de sombras y reflejos tras cambiar de posición. Las sumas miden geometría y comandos, no tiempo por cuadro en circulación. La corrección del color de las puertas conservó los recuentos en las tres vistas repetidas.

| Suma de 12 muestras | Base | Revisión | Cambio |
|---|---:|---:|---:|
| Llamadas de dibujo | 6.929 | 7.379 | +6,49 % |
| Triángulos | 73.437.754 | 73.654.874 | +0,30 % |

## Reproducción

Con Node y las dependencias del pipeline instaladas, desde `web/` se puede reconstruir el paquete. El build normal usa el archivo versionado.

```sh
npm ci
PYTHONPATH=../pipeline python tools/bake-panels.py
python tools/verify_panels.py
npm run build
node tools/check-panels.mjs
node tools/check-diagnostics.mjs
python tools/check-coverage.py
python tools/coast.py /tmp/frentes --fronts
python tools/coast.py /tmp/base --fronts --public /ruta/a/la/base/web/public
python tools/coast.py /tmp/costa
python tools/steady.py /tmp/dron
```

Las pruebas de navegador usan Playwright con Chromium y Pillow. La comparación se hace con el mismo script sobre ambos builds. Se incluyen las coordenadas y contadores por vista en [mediciones](mediciones.json).

Geometría, alturas, accesos y arbolado de la Intendencia de Montevideo. Referencias fotográficas de colaboradores de [Mapillary](https://www.mapillary.com/) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Los enlaces permiten consultar las tomas y sus créditos. El paquete no incorpora fotografías. Red vial con datos de [© OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright).
