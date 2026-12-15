# Solano López y Rivera a nivel de calle

## Del terreno al frente de More Buceo

| Cámara | Antes | Después |
| --- | --- | --- |
| Frente de Devoto Express | ![Malla baja con ortofoto](antes-playa.jpg) | ![Vidriera y rampa](playa.jpg) |
| Solano desde el norte | ![Vista anterior desde el norte](antes-norte.jpg) | ![Devoto junto a Farmashop](norte.jpg) |
| Vehículo estacionado | ![Camioneta anterior](antes-vehiculo.jpg) | ![Puertas, ruedas y parabrisas](vehiculo.jpg) |
| Aproximación a Rivera | ![Árboles y cielo anteriores](antes-dia.jpg) | ![Copas y cielo revisados](dia.jpg) |

![Prolongación de los balcones hacia el ala baja](retorno_more.jpg)

Las cámaras anteriores se ejecutaron a las 13 h en Ultra, con cielo despejado y sin tráfico ni peatones. Se usaron Chromium, SwiftShader, una vista de 864 × 422 y la misma semilla. La referencia fue el código web de `fdb8d68`, idéntico al de `5e221d9`. Las fotos de terceros se usaron como referencias visuales. Todas las imágenes de esta página son capturas del simulador.

### Solano a las 23:45

| Antes | Después |
| --- | --- |
| ![Vista anterior de la galería](antes-noche.jpg) | ![Galería y vidrieras de noche](noche.jpg) |

Con la misma cámara y semilla, después de pasar de pavimento mojado a las 19 h a cielo despejado a las 23:45, la luminancia media en la galería de Diamantis pasó de 10,4 a 15,8 sobre 255. El recorte de la prueba del dron abarca desde (185, 172) hasta (390, 235). La medida describe el brillo de las capturas.

Durante la revisión, unas caras de área nula en la losa extendida producían valores de color inválidos y una imagen negra al aplicar el resplandor. Los tramos rectos ahora se subdividen solo para las barandas. Se verifican las normales de los tres componentes del balcón y se excluyen del resplandor las muestras no finitas.

### Accesos fuera del cruce

Vistas en calidad Alta a las 13 h. La cámara de Verdi está dentro de la reja para ver el umbral, el tirador y las guías de la cortina de cerca.

| Verdi | Av. Rivera |
| --- | --- |
| ![Entrada y metal plegado en Verdi](verdi.jpg) | ![Cortina y zócalo en Rivera](rivera.jpg) |

### Observaciones y límites

- **More Buceo, malla 864.** El volumen bajo que aparecía sobre la vereda estaba compuesto por 31 triángulos de cubierta y 58 de pared. El renderizador los excluye dentro de un volumen acotado y solo al reconocer la torre, la pieza baja y el borde municipal. La extensión de pavimento comparte los 17 vértices de ese borde. Se conservan las posiciones de los cordones, el archivo de la ciudad y la grilla de colisiones. La rampa es visual.
- **Devoto Express.** La [vista de abril de 2026](https://www.mapillary.com/app/?pKey=1303859088353561) muestra los vidrios y la rampa junto a Farmashop. Las fotos de [abril de 2025](https://www.mapillary.com/app/?pKey=1174700467364616) y [desde el sur](https://www.mapillary.com/app/?pKey=1722182624999780) permiten distinguir la marca y la continuidad de los balcones. El [retorno norte](https://www.mapillary.com/app/?pKey=4048384878738089) muestra el retranqueo oscuro y la jardinera. El diseño de las letras, el despiece de los vidrios, la pendiente y las alturas de las barandas son aproximaciones. Los balcones prolongan los 24 niveles ya modelados en la esquina.
- **Diamantis.** La cubierta y la escalera se ven en [2025](https://www.mapillary.com/app/?pKey=1174700467364616). La [vista frontal de 2016](https://www.mapillary.com/app/?pKey=805168466797526) permite distinguir los paños de vidrio y el zócalo. La intensidad de luz tras los vidrios es una decisión visual. No se asignó un comercio sin confirmar.
- **Otros frentes.** Se mantienen las ubicaciones y las aberturas del [inventario de manzanas](../manzanas/). Se detallaron los marcos de entrada, los tiradores y las guías de garaje, y se revisaron los materiales compartidos de cortinas y revoques. La suciedad, el desgaste y el color del follaje son estimaciones. El total de mallas con tratamiento específico sigue en 160 de 1363.

### Recursos y pruebas

- Las copas comparten la deformación entre el pase de luz y el de sombras. Las hojas cambian según la especie y la apertura de la copa. En Ultra, el entorno reflejado y el cielo visible comparten la función de densidad de nubes.
- Los seis modelos cercanos pasan de 9600–10 072 a 9384–9852 triángulos. Se conservan los modelos distantes. El radio de cada rueda se comprueba en la geometría que usa la animación.
- Para reproducir las comparaciones automáticas, ejecutar el workflow **Buceo visual**. El artefacto `buceo-comparison` contiene las dos revisiones desde las mismas cámaras, incluidas `devoto`, `rampa_more`, `retorno_more`, `porton_verdi` y `porton_rivera`. Los artefactos `buceo-ultra` y `buceo-drone` incluyen las vistas con cambios de clima y las pruebas de estabilidad.

Referencias fotográficas enlazadas de [Mapillary](https://www.mapillary.com/) y sus colaboradores, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Datos geográficos de la Intendencia de Montevideo y [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
