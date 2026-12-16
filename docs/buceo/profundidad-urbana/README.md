# Luz, materiales y visibilidad en Buceo

Comparación de la base del PR `8e6d4f3` y el renderizador de `107da67`. Para ver cada captura a su resolución original, abrí la imagen. El [registro por cámara](mediciones.json) incluye las posiciones, las llamadas de dibujo y los triángulos de cada vista.

## Qué cambia al recorrer el barrio

- **Luz de cielo.** En ambos niveles de detalle se conserva la sombra indirecta al pie de los edificios y entre casas, aunque el objeto que tapa el cielo quede detrás de la cámara. Las losas repetidas de balcones tienen un gradiente de oclusión hacia la pared. Las losas curvas de More ya tenían su propio sombreado.
- **Ultra.** En las fachadas, la luz del suelo incorpora zonas contiguas de la calle y la exposición considera tres rayos al cruzar el límite de una sombra. La bruma entra gradualmente en los primeros 142 m. Las vidrieras compiten por un único reflejo plano según su superficie proyectada. Vidrios y pintura de vehículos usan distintos niveles de filtrado del reflejo local.
- **Árboles y palmeras.** Los grupos de hojas siguen la bifurcación de las ramas en la imagen y en el mapa de sombras. Hay 19 perfiles de proporción y color. Donde solo hay LiDAR se mantiene el perfil neutro. Las hojas en abanico tienen pecíolo continuo y puntas separadas. Forma y tono son aproximaciones visuales.
- **Humedad.** El ladrillo, el revoque y el hormigón de los frentes responden al mismo estado de lluvia que el pavimento de Ultra. La absorción depende de la altura y de la posición en el mundo. Las manchas son una simulación de material.

## Mediciones

| Recorrido | Métrica | Antes | Con el PR | Variación |
|---|---|---:|---:|---:|
| Ultra · 21 vistas | Llamadas de dibujo | 14.449 | 14.449 | +0,00 % |
| Ultra · 21 vistas | Triángulos | 151.513.260 | 111.608.889 | -26,34 % |
| Alta · 9 vistas | Llamadas de dibujo | 5.122 | 5.122 | +0,00 % |
| Alta · 9 vistas | Triángulos | 55.234.246 | 38.864.099 | -29,64 % |

Suma de un cuadro de prueba por vista, con todas las pasadas contabilizadas por el simulador. Se repitieron el orden de cámaras, semilla 42, 48 peatones, tránsito dinámico desactivado y vehículo tipo furgón. En Ultra, tras la lluvia a las 19, se midió la noche húmeda y luego la noche despejada. Equipo de prueba Linux con CPU AMD EPYC 9V74, cuota de 2 CPU y 8 GiB, Chromium 156.0.8078.79 con SwiftShader, 864 × 422. La reducción se refiere a geometría enviada al renderizador. Falta medir tiempo de cuadro, consumo de GPU y fluidez en una Mac física.

**Control del recorte.** Para separar un posible objeto perdido de los cambios de luz, se compararon las primeras ocho vistas de Ultra en la base y en `6373135` con `bakedAO=0`. Sobre 2.916.864 píxeles, 28 superaron 10 niveles de diferencia de luminancia de 8 bits. Se usaron los PNG originales, diferencia absoluta por canal y conversión a gris con Pillow. Este control aísla el recorte de superficies de esa revisión. El recorte de las seis caras del reflejo se añadió después y tiene una prueba geométrica separada.

## Alta

| Antes | Con el PR |
|---|---|
| ![Solano bajo las copas antes](antesH-solano.jpg) | ![Solano bajo las copas con el PR](ahoraH-solano.jpg) |
| ![Viviendas antes](antesH-183.jpg) | ![Viviendas con el PR](ahoraH-183.jpg) |
| ![Dron a 48 metros antes](antesH-altura.jpg) | ![Dron a 48 metros con el PR](ahoraH-altura.jpg) |

## Ultra

| Antes | Con el PR |
|---|---|
| ![Ramas y silueta antes](antes-arbol.jpg) | ![Ramas y silueta con el PR](ahora-arbol.jpg) |
| ![Galería de Diamantis antes](antes-galeria.jpg) | ![Galería de Diamantis con el PR](ahora-galeria.jpg) |
| ![Vidrieras sobre Rivera antes](antes-locales.jpg) | ![Vidrieras sobre Rivera con el PR](ahora-locales.jpg) |
| ![Carrocería y reflejos antes](antes-vehiculo.jpg) | ![Carrocería y reflejos con el PR](ahora-vehiculo.jpg) |
| ![More Buceo antes](antes-more.jpg) | ![More Buceo con el PR](ahora-more.jpg) |
| ![Rambla desde el auto antes](antes-auto.jpg) | ![Rambla desde el auto con el PR](ahora-auto.jpg) |
| ![Después de la lluvia a las 19 antes](antes-lluvia.jpg) | ![Después de la lluvia a las 19 con el PR](ahora-lluvia.jpg) |
| ![Diamantis a las 23.45 antes](antes-noche_seca.jpg) | ![Diamantis a las 23.45 con el PR](ahora-noche_seca.jpg) |

## Ultra al mediodía con dos climas

Cada par usa la misma pose y hora. El cambio de clima también modifica nubosidad, luz solar, reflejos y pavimento. Estas imágenes muestran el efecto conjunto.

| Despejado | Tras la lluvia |
|---|---|
| ![ladrillo seco](ahora-ladrillo.jpg) | ![ladrillo tras la lluvia](ahora-ladrillo_wet.jpg) |
| ![986 seco](ahora-986.jpg) | ![986 tras la lluvia](ahora-986_wet.jpg) |
| ![tata seco](ahora-tata.jpg) | ![tata tras la lluvia](ahora-tata_wet.jpg) |
| ![galeria seco](ahora-galeria.jpg) | ![galeria tras la lluvia](ahora-galeria_wet.jpg) |

## Contraste con la calle

Se compararon las fotos originales fuera del repositorio. Se conservaron las coordenadas y la orientación aproximada de tres tomas. La altura, el encuadre y el clima difieren. En la primera se reconoce la alineación de palmeras y edificios costeros, aunque la densidad y la forma de las copas difieren. En la segunda, la cámara simulada cae sobre el talud junto a la calzada. En la tercera hay un desplazamiento respecto del cruce y cambia la cobertura del arbolado. Queda pendiente afinar estas poses para medir distancias sobre la imagen. Esta tanda mantiene la geometría vial y el recuento de frentes personalizados.

| Referencia | Cámara aproximada del simulador |
|---|---|
| [Mapillary 1660948282149690](https://www.mapillary.com/app/?pKey=1660948282149690) | ![Vista del simulador](ahora-1660948282149690.jpg) |
| [Mapillary 1576331924183466](https://www.mapillary.com/app/?pKey=1576331924183466) | ![Vista del simulador](ahora-1576331924183466.jpg) |
| [Mapillary 1101765722652883](https://www.mapillary.com/app/?pKey=1101765722652883) | ![Vista del simulador](ahora-1101765722652883.jpg) |

Datos de la Intendencia de Montevideo. Referencias de [Mapillary y sus colaboradores](https://www.mapillary.com/) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Cartografía de [© colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright). Se conservan los materiales y créditos del visor.

## Regeneración y límites

Desde `web/`, después de exportar techos, alturas o arbolado, ejecutar `node tools/bake-sky.mjs` y versionar `public/assets/sky-access.bin` junto con los datos. Se rasterizan los triángulos de techo a 1 m, con 224.485 celdas cubiertas sobre 1.100.000. Se estima obstrucción en 16 direcciones hasta 34 m, a 0, 8 y 24 m sobre el terreno. Un cuarto canal contiene copas para los niveles que carecen de la iluminación dinámica de Ultra.

La descarga añade 586.985 bytes comprimidos. El campo decodificado ocupa 4,4 MB y cada variante de textura RGBA8 ocupa otros 4,4 MB antes de la copia a GPU. Se verifica la firma de techos y alturas al cargar. Ante ausencia o incompatibilidad se conserva la iluminación anterior. El control de inventario de árboles se hace en CI. El cálculo no resuelve cada cornisa ni objetos más pequeños que la celda. Los vehículos y peatones conservan sus sombras dinámicas.

Las superficies estáticas se dividen en celdas de 48 m con límites que incluyen triángulos completos. Cada cámara, sombra y cara del reflejo selecciona su propia región. Esto requiere memoria para índices y trabajo de CPU para actualizar los rangos. Para diagnóstico se puede desactivar la oclusión con `?bakedAO=0` o el recorte de las superficies principales con `?surfaceCull=0`.

## Repetir la prueba

Usar el mismo script de la rama en ambos casos y apuntar `--public` a los archivos compilados que se quieren medir. Sustituir la ruta del ejecutable de Chromium si es necesario.

```bash
cd web
npm ci
npm run build
node tools/check-sky.mjs
node tools/check-surface-cull.mjs
export CHROMIUM=/usr/bin/chromium
PE_QUALITY=ultra PE_VIEWS='solano tata more galeria dobles arbol vehiculo locales ladrillo 183 986 chile rambla auto altura 1660948282149690 1576331924183466 1101765722652883 lluvia noche noche_seca' python tools/coast.py /tmp/ultra --district --public public
PE_QUALITY=high PE_VIEWS='solano more galeria arbol vehiculo locales 183 altura noche_seca' python tools/coast.py /tmp/alta --district --public public
PE_QUALITY=ultra PE_VIEWS='palmas ladrillo_wet galeria_wet tata_wet 986_wet' python tools/coast.py /tmp/humedad --district --public public
```
