# F0-70 · Alumbrado público de Rivera

[Generador y GLB](../../../../../art/technical/rivera/lamps/) · [Inventario](inventory.json) · [Mediciones](stats.json)

| Acero curvo y LED | Hormigón y óptica tradicional |
|---|---|
| ![Brazo curvo](arc-day.jpg) | ![Brazo con riostra](classic-day.jpg) |
| ![Matriz LED](arc-night.jpg) | ![Difusor](classic-night.jpg) |
| ![Brida y registro](arc-foot.jpg) | ![Caja y cable](classic-foot.jpg) |

La columna **arc** lleva un tubo curvado, brida con seis pernos, registro de servicio y cabezal de cuatro módulos con aletas de disipación. **classic** lleva fuste cónico, brazo recto con riostra, abrazaderas, caja exterior, cable y difusor oval. Los materiales, el símbolo eléctrico y la geometría se generan desde cero. Las marcas de óxido se concentran en pernos, tapas y bases.

## Lectura desde la calle

| Cámara | Día | Noche |
|---|---|---|
| Conducción, altura 1,30 m | ![Calle](driver-day.jpg) | ![Calle de noche](driver-night.jpg) |
| 10 m · LOD 0 | ![Cerca](day-10.jpg) | ![Cerca de noche](night-10.jpg) |
| 15 m · LOD 1 | ![Medio](day-15.jpg) | ![Medio de noche](night-15.jpg) |
| 40 m · LOD 2 | ![Lejos](day-40.jpg) | ![Lejos de noche](night-40.jpg) |

Son distancias horizontales de muestra hasta el centro del encuadre. Los primeros planos de arriba se tomaron a 3 m con cámara elevada. Comparar el mismo encuadre a 6 m con [LOD 0](compare-0.jpg), [LOD 1](compare-1.jpg) y [LOD 2](compare-2.jpg). El medio reduce segmentos, aletas y fijaciones. El lejano conserva la silueta, la riostra y la óptica, con una curva más facetada.

## Datos e interpretación

DE contrastó los 58 puntos locales de props.lamps con la capa municipal ssmm_v_utap_luminaria por WFS (mensaje M-412-DE). Informó 58 coincidencias XY únicas a menos de 7 mm. De las 54 LED hay 31 CREE x36, 15 x145 y ocho de 70,1 W. Las otras cuatro son tres de sodio de 250 W y una de mercurio de 125 W. El inventario reproduce el recorte de 300 × 300 m, conserva índices y registros originales y aplica la clasificación de DE por coordenadas. No vuelve a consultar WFS.

Los datos carecen de altura y brazo. La asociación de cada tecnología con un soporte es una propuesta visual. El rumbo se infiere del pavimento. El catálogo regional conserva 53 puntos, seis ajustados a vereda, con altura estimada de 7,50 m. Mantener los dos conjuntos separados. Falta cotejo fotográfico de cada tipología con la calle y revisión de DA. La escena es una muestra sintética con dos ejemplares de cada tipo para comparar a igual escala.

## Implantación para PE y GE

- Metros, origen al pie, Y vertical y brazo hacia +X. Conservar la rotación de [lampHeads](../../../../../web/src/prop-instances.js). El anclaje local en extras es (1,80, 8,38, 0), derivado del poste nominal de 8,50 m. Las coronas alcanzan 8,518 m y 8,565 m.
- Dos materiales opacos. Shell recibe oclusión de vértice. Optic arranca apagado y admite el mismo control de noche del juego, color #ffe0b8 linealizado por 3 × f. Conservar noLampLight en la óptica y el [mapa de iluminación](../../../../../web/src/lamplight.js). El visor usa dos focos de prueba bajo los cabezales centrales. Los GLB no incorporan luces. El color común permite comparar formas y no representa el espectro individual de sodio y mercurio.
- En la vereda de 3 m el eje está a 2,58 m de la fachada. El radio de apoyo máximo es 0,196 m. Aun incluyendo la caja exterior y el cable, el radio bajo 2,20 m es menor a 0,281 m. Quedan al menos 2,299 m hacia la fachada y 0,139 m hasta el inicio del cordón. GE pide 1,50 m libres desde el borde exterior. Revisar sendas, rebajes, puertas y accesos en cada punto antes de integrar.
- Ensayo sobre plano al 5 % con [brida](arc-grade.jpg) y [hormigón](classic-grade.jpg). El fuste queda vertical y el plano pasa 9,8 mm sobre el origen en el centro. La prueba numérica comprueba ambos sentidos de pendiente y un empotramiento máximo de 19,6 mm. En la calle verificar todo el perímetro con la superficie real antes de aplicar ese criterio.

## Costo

| Modelo | Triángulos 0 / 1 / 2 | Bytes GLB 0 / 1 / 2 |
|---|---|---|
| arc | 1378 / 556 / 158 | 130692 / 53976 / 16912 |
| classic | 974 / 546 / 150 | 92424 / 52760 / 15960 |

Los seis GLB suman 362 724 bytes. Conservar a su lado paint.png (127 980 bytes, sRGB) y surface.png (110 804 bytes, rugosidad G y metalicidad B lineales). Total de 601 508 bytes. Los dos atlas de 512² compartidos requieren aproximadamente 2,67 MiB en RGBA8 con mipmaps. Reutilizar ambos materiales entre instancias.

Cuatro columnas con thin instances suman 4704 / 2204 / 616 triángulos y cuatro llamadas por nivel, dos por modelo. El contador registra 15 llamadas al incluir los módulos de vereda, accesos, ventanas y garaje. Se mide antes de agregar sombras y focos, con asfalto y relleno de fachada ocultos. Mezclar niveles puede aumentar las llamadas. Capturas WebGL en Chromium con SwiftShader. Pendientes integración por PE y medición WebGPU en M2.

## Reproducción desde la raíz

Con dependencias de web instaladas, Python 3.12, NumPy 2.3.5, Pillow 13.0.0, Playwright 1.62.0 y Chromium en /usr/bin/chromium.

```sh
python -m art.technical.rivera.lamps.lamps
python -m art.technical.rivera.lamps.inventory
python -m unittest art.technical.rivera.lamps.test_lamps
python -m art.technical.rivera.lamps.capture
```
