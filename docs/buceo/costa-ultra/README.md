# De Playa Buceo a Rivera en Ultra

F0-06 · Comparación en Chromium con WebGL por software. A la izquierda, `main` en `67b0a88`. A la derecha, la revisión gráfica `2f109e4`. Las fuentes y los recursos en `web/src` y `web/public` de la base seguían idénticos en `f2eaad5` al integrar #73. Las imágenes son capturas del juego, con la misma secuencia de cámaras y parámetros en ambas versiones.

| Antes | Ahora |
|---|---|
| ![Orilla desde la arena](antes-orilla.jpg) | ![Espuma y arena húmeda](ahora-orilla.jpg) |
| ![Agua desde la bajada](antes-mar.jpg) | ![Oleaje y horizonte](ahora-mar.jpg) |
| ![Playa vista desde arriba](antes-bahia.jpg) | ![Transición del terreno desde arriba](ahora-bahia.jpg) |
| ![Palmeras sobre la Rambla](antes-palmas.jpg) | ![Hojas y copas](ahora-palmas.jpg) |
| ![Balcones y lateral](antes-chile.jpg) | ![Canales, jambas y coronamiento](ahora-chile.jpg) |
| ![Frente al talud de Solano López](antes-rumbo.jpg) | ![Vereda y cordón en Solano](ahora-rumbo.jpg) |
| ![Viviendas de Solano sur](antes-solano_sur.jpg) | ![Aberturas, umbral y alféizares](ahora-solano_sur.jpg) |
| ![Acceso a Rivera](antes-dia.jpg) | ![Luz bajo las copas](ahora-dia.jpg) |
| ![Vehículo cercano](antes-vehiculo.jpg) | ![Ópticas y parabrisas](ahora-vehiculo.jpg) |
| ![Peatón junto al banco](antes-gente.jpg) | ![Brazos articulados y calzado](ahora-gente.jpg) |
| ![Solano después de la lluvia](antes-w.jpg) | ![Vereda mojada a las 19 h](ahora-w.jpg) |
| ![Rambla de noche](antes-n.jpg) | ![Rambla a las 23.45 h](ahora-n.jpg) |

## Detalles de la cuadra

| Talud hacia la Rambla | Tapa circular |
|---|---|
| ![Vereda hacia el sur](ahora-talud.jpg) | ![Tapa circular](ahora-tapa.jpg) |
| **Boca de tormenta y seto** | **Tapa rectangular y cordón** |
| ![Desagüe a nivel de calle](ahora-rejilla.jpg) | ![Tapa y cordón](ahora-caja.jpg) |

* **Costa.** La distancia a la tierra se estima con el modelo de terreno municipal. La malla del agua concentra los vértices cerca de la playa. El relieve, la transparencia, la espuma y el color del Río de la Plata son aproximaciones visuales. No hay batimetría ni simulación de mareas. El suavizado de la orilla conserva las alturas originales de colisión.
* **Luz y materiales.** El contacto cercano y el rebote difuso comparten las doce muestras de la pasada de iluminación. La bruma varía con la hora y el clima. Se ajustaron la rugosidad de las cubiertas, el acabado del revoque, los marcos detrás de las barandas de vidrio y la profundidad de vanos concretos. Los cambios de geometría se acotan a [frentes relevados de Rambla y Solano](../costa/). El recuento de edificios personalizados permanece en 160 de 1.363.
* **Vegetación.** Las palmas usan hojas escalonadas y viento con la base fija. El desplazamiento coincide en las pasadas de color y profundidad. Las ramas cercanas cambian de dirección en las horquillas. Los setos siguen sus extremos y la pendiente del predio, con pequeñas variaciones de altura y relieve.
* **Calle.** Se completan unos 92 m de vereda oeste junto al talud. Se respeta el borde medido de calzada y se estima un ancho de 2,45 m. La extensión visual se omite si el exportador incorpora la vereda. No se modifican el grafo, los recorridos de los peatones ni los datos físicos. Las reparaciones alteran los brillos y la distribución de grietas sobre la calzada y la pintura. Las tapas y la boca de tormenta son detalles de material con ubicaciones aproximadas.
* **Vehículos y peatones.** Las ópticas prescinden de caras ocultas. El parabrisas cercano se curva entre los pilares y los zócalos llevan dos acabados. Los brazos se flexionan desde el codo y las piernas siguen el apoyo de los pies sobre el plano local. Las ocho mallas instanciadas comparten los lados izquierdo y derecho. La simulación de GE mantiene el orden y el avance de todas las personas.

## Coste por vista

Los contadores incluyen los pases de renderizado del cuadro capturado. Se descartan poses de peatones fuera de cámara con 48 m de margen para sombras y reflejos. El agua deja de reflejar la ciudad cuando el volumen del mar queda fuera de vista. Con cámara y entorno estables se reutiliza el reflejo durante un máximo aproximado de un sexto de segundo y el oleaje se sigue animando. En vistas aéreas amplias puede aumentar el número de triángulos por el detalle de la costa y los setos. Estas cifras no predicen FPS ni latencia en hardware real.

Al sumar una captura por cada una de las 15 vistas comunes, las llamadas de dibujo pasan de 9.252 a 8.946 (−3,3 %) y los triángulos de 109.007.541 a 107.579.970 (−1,3 %). Cada vista pesa lo mismo en esta suma. El coste real durante una partida depende del tiempo que se pase en cada zona.

| Vista | Llamadas de dibujo antes | Llamadas de dibujo ahora | Triángulos antes | Triángulos ahora | Diferencia en triángulos |
|---|---:|---:|---:|---:|---:|
| `orilla` | 421 | 416 | 4.576.105 | 4.437.351 | -3.03 % |
| `mar` | 263 | 218 | 4.470.937 | 4.252.313 | -4.89 % |
| `bahia` | 632 | 627 | 7.830.103 | 8.083.849 | +3.24 % |
| `bajada` | 298 | 253 | 4.504.697 | 4.286.073 | -4.85 % |
| `palmas` | 594 | 589 | 7.202.051 | 7.225.497 | +0.33 % |
| `cordon` | 692 | 687 | 6.376.307 | 6.421.233 | +0.70 % |
| `chile` | 627 | 622 | 6.852.525 | 6.866.661 | +0.21 % |
| `rumbo` | 716 | 711 | 8.763.037 | 8.903.033 | +1.60 % |
| `solano_sur` | 683 | 678 | 7.863.317 | 7.865.413 | +0.03 % |
| `verdi2` | 759 | 754 | 8.705.885 | 8.729.051 | +0.27 % |
| `dia` | 733 | 578 | 8.252.604 | 6.513.095 | -21.08 % |
| `vehiculo` | 724 | 719 | 8.465.880 | 8.447.988 | -0.21 % |
| `gente` | 644 | 639 | 7.918.093 | 8.148.759 | +2.91 % |
| `w` | 863 | 857 | 10.022.356 | 10.172.564 | +1.50 % |
| `n` | 603 | 598 | 7.203.644 | 7.227.090 | +0.33 % |

## Repetición

Desde `web`, con Chromium de Playwright instalado o la variable `CHROMIUM` apuntando a un ejecutable local, ejecutar los siguientes comandos. Para comparar otra revisión, compilarla por separado y pasar su carpeta `web/public` al mismo script con `--public`.

```sh
npm ci
npm run build
python tools/coast.py /tmp/costa
python tools/steady.py /tmp/estabilidad
node tools/check-shore.mjs
node tools/check-people.mjs
node tools/check-pavement.mjs
node tools/check-exteriors.mjs
```

El recorrido usa 19 posiciones y condiciones discretas, con 15 vistas comunes de referencia. Semilla 42, 864 × 422, 48 personas, tráfico dinámico desactivado y Ultra sin TAA para las vistas fijas. La prueba de estabilidad usa TAA y verifica por separado cambios en reposo, reflejos en barandas y luz de noche. Las imágenes del recorrido se guardan en PNG junto con los contadores en JSON. Esta página usa copias JPEG.

## Referencias

Geometría y terreno de la Intendencia de Montevideo. Referencias fotográficas de colaboradores de [Mapillary](https://www.mapillary.com/) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Las tomas originales y sus créditos se consultan en los enlaces. Los recursos del juego se modelaron sin incrustar las fotografías.

* [Vereda en abril de 2026](https://www.mapillary.com/app/?pKey=1317688096962145), [talud](https://www.mapillary.com/app/?pKey=820028938915701) y [pintura del cordón](https://www.mapillary.com/app/?pKey=296985135317778).
* [Tapa circular](https://www.mapillary.com/app/?pKey=511825273583147), [tapa rectangular](https://www.mapillary.com/app/?pKey=465880997825777) y [desagüe](https://www.mapillary.com/app/?pKey=463971901379886). Las tomas de 2016 complementan la cobertura más reciente. No confirman el estado actual de cada pieza.
* [Balcones](https://www.mapillary.com/app/?pKey=1473017900636799), [Rambla](https://www.mapillary.com/app/?pKey=1691680989272659), [logias](https://www.mapillary.com/app/?pKey=773686743516258) y [frentes de Solano](https://www.mapillary.com/app/?pKey=152436433518996).
