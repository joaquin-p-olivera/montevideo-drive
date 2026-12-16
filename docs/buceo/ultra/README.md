# Ultra en PC

En PC el juego arranca en **Ultra** con un máximo de **30 FPS**. El límite y la calidad son fijos incluso al continuar una partida antigua. Usá F3 para ver el rendimiento. Los otros perfiles de escritorio siguen disponibles para las [pruebas internas](../../../web/BENCHMARK-SOLANO.md).

## Capturas

Mismas cámaras de Buceo, hora local 14, 800 × 450, semilla fija, sin tráfico ni peatones. La columna Alta corresponde a main a9d5a48. Hacé clic en cada captura para verla a tamaño completo.

| Alta | Ultra |
|---|---|
| ![Locales en Alta](alta-locales.png) | ![Locales en Ultra](ultra-locales.png) |
| ![Rivera en Alta](alta-rivera.png) | ![Rivera en Ultra](ultra-rivera.png) |

### Solano a las 21 en Ultra

![Iluminación nocturna](ultra-noche.png)

## Qué evaluar al conducir

- **Sombras.** El mapa de sombras usa hasta 4096 × 4096. La proyección avanza en pasos de un texel en el plano de la luz para reducir el parpadeo. GTAO usa 32 muestras y un radio menor para concentrar el oscurecimiento en los contactos.
- **Iluminación.** La luz hemisférica aproxima un rebote cálido del suelo. La exposición responde a la altura del sol. Se redujeron el viñeteado y el tinte diurno. El rebote es una aproximación ambiental sin trazado de rayos.
- **Pavimento.** La variación en relieve, rugosidad y color sigue coordenadas del mapa. Es desgaste visual genérico. No identifica daños reales ni modifica la geometría o la conducción.
- **Vidrieras.** Se comparte una textura de 512 × 320 entre paños cercanos al plano seleccionado. El efecto se desvanece entre 20 y 36 metros. Se reflejan calle, cielo, edificios y detalles estáticos de Solano. Se excluyen árboles, peatones y vehículos. Al cambiar el frente más cercano puede cambiar el plano activo.

## Control de regresiones

Desde web, después de compilar y con las dependencias de [las pruebas visuales](../../solano/lab/) instaladas, ejecutá `python tools/visual.py /tmp/ultra --public public --quality ultra`. El mismo control corre en Actions y genera el artefacto `buceo-ultra`.

Los contadores en modo de prueba con posprocesamiento acumulan las pasadas del cuadro. En las dos vistas diurnas locales, activar los reflejos sobre Ultra sumó 14 llamadas de dibujo y 365.456 triángulos por cuadro. Son envíos al renderizador, incluidos los objetos dibujados más de una vez. Falta medir tiempos y memoria a 1080p y 1440p en GPU física antes de decidir si conviene activar Ultra por defecto.
