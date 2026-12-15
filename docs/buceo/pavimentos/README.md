# Pavimentos y sombras de contacto

Capturas de Chromium con SwiftShader a 800 × 450, calidad Ultra, a las 14 h del simulador y sin tráfico ni peatones. Los autos estacionados permanecen. Las cuatro cámaras están en [visual.py](../../../web/tools/visual.py).

| Vista | Antes · `d6000df` | Después · `01d6bfb` |
|---|---|---|
| Solano hacia Rivera | ![Hormigón con patrón de baldosas](calzada-base.png) | ![Calzada de hormigón y demarcación](calzada-head.png) |
| Vereda comercial | ![Vereda frente a los comercios](baldosas-base.png) | ![Juntas, cordón y sombreado](baldosas-head.png) |
| Vehículo estacionado | ![Sombra original](autos-base.png) | ![Sombra debajo de los neumáticos](autos-head.png) |
| Rambla | ![Fisura repetida en el asfalto](rambla-base.png) | ![Asfalto con desgaste irregular](rambla-head.png) |

## Qué proviene del mapa

Se conservan los triángulos de asfalto y hormigón, el trazado de las marcas, las alturas del terreno y los cordones. El cambio del material de hormigón y la sombra de los neumáticos cercanos se aplican en todos los perfiles. La sombra sigue la distancia entre ejes y la posición transversal de cada rueda.

Ultra añade relieve y rugosidad a partir de las texturas y el desgaste, juntas de baldosas, suciedad en el pie del cordón y pintura erosionada. Se mantienen las bandas de la Rambla y las variaciones de tono relevadas en Solano. Las grietas, manchas, ranuras y pérdidas de pintura son aproximaciones visuales. Para regenerar la máscara de grietas se usa `python pipeline/pavement_wear.py` con Pillow. [Créditos de las texturas](../../../web/public/textures/CREDITS.md).

## Coste y validación

Ultra calcula al cargar una máscara de contacto para cordones, bases de paredes, contenedores, luminarias, bancos y papeleras. En esta exportación son 4096 × 3724 muestras de un byte, unos 14,55 MiB antes de los niveles de detalle de textura. La máscara aproxima la oclusión en planta y se comparte entre la calle y el terreno. El coste de memoria y de los shaders requiere medición en GPU física.

Desde `web`, `node tools/check-pavement.mjs` comprueba la topología de los cordones, la orientación y cobertura de la máscara y la separación de los programas de materiales. `node tools/check-vehicles.mjs` comprueba los puntos de apoyo y la separación entre el shader de sombra y el de reflejos del vidrio.

En las cuatro vistas coincidieron los contadores de llamadas de dibujo y triángulos entre ambas versiones. Esto no mide el tiempo de GPU. En la Rambla aún se ven puntos claros en el encuentro del cordón con la vereda.
