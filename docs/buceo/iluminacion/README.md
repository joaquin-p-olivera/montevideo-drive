# Luz de calle en Buceo

Las comparaciones se hicieron con el simulador en Chromium 156 y SwiftShader, en Ultra, a 800 × 450 y con semilla 42. Se desactivaron peatones y tránsito en movimiento. La referencia es `75f32d5`, con el PR 61 integrado.

| Vista | Antes | Ahora |
|---|---|---|
| Solano López, bajo las copas | ![Antes](antes-ramas.jpg) | ![Base de los árboles y cordón](ramas.jpg) |
| Rivera y Solano López, 13 h | ![Antes](antes-solano.jpg) | ![Iluminación de mediodía](solano.jpg) |
| Misma cámara, 17 h | ![Antes](antes-tarde.jpg) | ![Sombra de los edificios](tarde.jpg) |
| Verdi y Arrascaeta | ![Antes](antes-verdi.jpg) | ![Vereda y basamento](verdi.jpg) |
| Vidrieras de Solano López, 21 h | ![Antes](antes-noche.jpg) | ![Luz cálida en la vereda](noche.jpg) |
| Farmashop, 21 h | ![Antes](antes-farmacia.jpg) | ![Luz fría](farmacia.jpg) |
| Locales con lluvia, 21 h | ![Antes](antes-lluvia.jpg) | ![Pavimento mojado](lluvia.jpg) |

## Cómo se calcula

- Las sombras de contacto aprovechan la textura del pavimento existente. Se usan las posiciones finales de los troncos y postes después de la poda y de las correcciones de los semáforos. Los apoyos de las paradas siguen el ángulo del refugio. Los frentes se comparan con la cota local para evitar marcas debajo de los balcones.
- En Ultra, el campo de iluminación sigue la grilla municipal de 550 × 500 celdas de dos metros. Un barrido desde el sol estima la sombra de los edificios. Desde cada celda se busca la primera pared en cuatro direcciones hasta 10 m. Su altura, orientación aproximada y color de la exportación modulan el rebote. El cuarto canal mide la cobertura de las copas presentes en el juego.
- La textura adicional RGBA8 ocupa 1.100.000 bytes sin mipmaps. También hay tablas auxiliares en CPU. Se actualiza con la hora o el clima. Al mover la cámara se conserva el mismo campo. La geometría y la superficie transitable no cambian.
- La luz que atraviesa las hojas utiliza las sombras direccionales existentes. El peso del rebote solar baja con la nubosidad y se anula de noche.
- En Ultra, 25 paños iluminados proyectan luz desde su plano hacia la calle. La orientación, el ancho y el tono provienen de las vidrieras del modelo. Dos canales del mapa de alumbrado guardan la contribución cálida y fría. La intensidad es una aproximación visual. El alcance se limita a 5,6 m y a la planta baja.

## Controles de la comparación

Medí el brillo medio en los PNG originales antes de comprimirlos a JPEG. Se puede repetir con `ImageStat.Stat(Image.open(path).convert("L").crop(box)).mean[0]` de Pillow. Los rectángulos se expresan en píxeles desde la esquina superior izquierda. La escala de 0 a 255 describe la imagen en pantalla y depende de la exposición.

| Vista y zona | Rectángulo | Antes | Ahora |
|---|---|---:|---:|
| Solano a las 13 h, bajo la copa | (663, 378, 777, 417) | 47,0 | 26,8 |
| Solano a las 13 h, centro de la calzada | (291, 350, 426, 405) | 113,9 | 110,2 |
| Troncos, base del árbol cercano | (416, 364, 526, 420) | 55,9 | 35,6 |
| Vereda frente a Las Brisas, 21 h | (56, 332, 159, 363) | 91,0 | 104,7 |
| Vereda frente a Carnicería Huracán, 21 h | (290, 334, 424, 369) | 150,9 | 168,1 |

En las siete vistas de la tabla, y también en la Rambla y en TaTa, coincidieron los contadores de llamadas de dibujo y de triángulos de `app.info()` antes y después. Por ejemplo, a las 13 h en el cruce hubo 688 llamadas y 7.571.916 triángulos en ambas versiones. Con lluvia hubo 864 llamadas y 8.138.971 triángulos.

El cálculo adicional tiene coste en CPU y en los shaders. En una ejecución local aislada de `check-irradiance.mjs` la preparación del campo tomó 51 ms y la mediana de nueve cambios de sol fue 13 ms. Este ensayo usa el terreno y los edificios del mapa, sin las copas ni el coste de subir los datos a la GPU.

## Límites y reproducción

La estimación de un rebote no resuelve reflejos múltiples ni oclusiones finas entre cada objeto y la vidriera. Los fotogramas permiten evaluar color, continuidad y sombras. Para medir FPS y coste de GPU hace falta probar en hardware físico.

Las cámaras están en [visual.py](../../../web/tools/visual.py). Para las vistas de día se usaron `troncos`, `arboles` y `esquina_verdi`. De noche se usaron `locales` y `more`. Para reproducir las comparaciones, abrir `?test=1&quality=ultra&hour=13&traffic=0&people=0` con la semilla y el tamaño de ventana que usa `capture`. Aplicar `app.eye(...eye)` con las coordenadas de cada cámara. Para la tarde y la noche usar `app.hour(17)` y `app.hour(21)` respectivamente. Para la última toma usar `app.weather('wet',21)` en la vista de locales.

El flujo de GitHub Actions conserva sus resoluciones y horas habituales. Desde `web/`, con Chromium de Playwright disponible, la validación específica se ejecuta así.

```sh
npm ci
npm run build
node tools/check-pavement.mjs
node tools/check-irradiance.mjs
node tools/check-light.mjs
node tools/check-shop-spill.mjs
python tools/visual.py /tmp/buceo-ultra --public public --quality ultra
```
