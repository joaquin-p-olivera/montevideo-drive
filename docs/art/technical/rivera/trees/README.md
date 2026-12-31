# Rivera y Donizetti · Arbolado de vereda

[F0-56 · #374](https://github.com/joaquin-p-olivera/montevideo-drive/issues/374) · [Criterio A03 de DA](../../../direction/rivera/audit/README.md) · [Generador y GLB](../../../../../art/technical/rivera/trees/) · [Mediciones](stats.json)

![Fresno 273 sobre una vereda de prueba, vista oblicua](273-0-15-35.jpg)

> Esta ficha conserva las capturas y costos originales de F0-56. Para los modelos revisados, la poda aplicada en Play y los costos actuales, ver [TA-2](../integration/trees/README.md).

## Qué se conserva

Cada árbol tiene una horqueta, dos brazos de distinto alcance, doce ramas principales y 96 extremos de ramillas. El generador usa el índice local como semilla. Mantiene los mismos extremos y los mismos 480 planos de follaje en las tres versiones. Al alejarse reduce los anillos de corteza, redondeos y codos de las ramas finas. Mantener la cobertura limita el ahorro de píxeles sombreados.

Las marcas H, 1 y 2 señalan la horqueta y dos espacios de cielo. Se repiten en las mismas coordenadas del recorte frontal a 15 m. La marca 2 del fresno 297 señala una abertura al borde superior. En la tipa una ramilla atraviesa la abertura izquierda.

| Referencia A · LOD0 | Simplificación B · LOD2 |
|---|---|
| ![Fresno 273 cercano](marks-273-0.jpg) | ![Fresno 273 lejano](marks-273-2.jpg) |
| ![Fresno 297 cercano](marks-297-0.jpg) | ![Fresno 297 lejano](marks-297-2.jpg) |
| ![Tipa 172 cercana](marks-172-0.jpg) | ![Tipa 172 lejana](marks-172-2.jpg) |

### Revisión en movimiento

| Índice local | Tronco a 3 m | Oblicua a 15 m | A a 40 m | B a 40 m | Ida y vuelta |
|---|---|---|---|---|---|
| Fresno 273 | [Base](273-0-3-10.jpg) | [Calle](273-0-15-35.jpg) | [LOD0](273-0-40-0.jpg) | [LOD2](273-2-40-0.jpg) | [MP4](walk-273.mp4) |
| Fresno 297 | [Base](297-0-3-10.jpg) | [Calle](297-0-15-35.jpg) | [LOD0](297-0-40-0.jpg) | [LOD2](297-2-40-0.jpg) | [MP4](walk-297.mp4) |
| Tipa 172 | [Base](172-0-3-10.jpg) | [Calle](172-0-15-35.jpg) | [LOD0](172-0-40-0.jpg) | [LOD2](172-2-40-0.jpg) | [MP4](walk-172.mp4) |

Los videos muestran una cámara a 1,60 m que gira hacia el árbol mientras se acerca de 40 a 15 m en planta. El regreso reproduce las imágenes en orden inverso para comparar exactamente las mismas poses. Los 12 cuadros por segundo corresponden a la reproducción del archivo. La numeración empieza en cero.

| Cuadros | Distancia | Inspección |
|---|---:|---|
| 0 | 40 m | Contorno contra el cielo y el remate |
| 9 y 10 | 31 m | Misma cámara, LOD2 y LOD1 |
| 20 y 21 | 21 m | Misma cámara, LOD1 y LOD0 |
| 27 | 15 m | Horqueta y separación entre copa y fachada |
| 33 y 34 | 21 m | LOD0 y LOD1 de regreso |
| 44 y 45 | 31 m | LOD1 y LOD2 de regreso |

En los tres recorridos se mantiene la horqueta entre las dos poses de cada cambio. En la tipa, el borde del edificio se descubre por tramos al costado de la copa al acercarse, sin quedar totalmente libre en el centro. Persisten láminas de follaje visibles de canto y pequeñas diferencias en ramillas finas. La sombra de prueba permite ubicar el contacto con el suelo, pero no alcanza para aprobar el aspecto de la sombra en la calle real.

Los umbrales sirven para la prueba. La calle y el remate son geometría auxiliar. Queda para PE verificar la transmisión de luz, el filtrado de sombras, los cambios de nivel con historial temporal y la oclusión del coronamiento real de Donizetti en el cliente. El ensayo no mueve árboles del mapa.

### Coincidencia de siluetas

El visor toma el lienzo sin compresión y sin calle. Para cada distancia calcula la intersección dividida por la unión de los píxeles distintos del cielo, siempre frente a LOD0 a igual cámara. La métrica incluye los huecos y el tronco. No mide diferencias de color ni sombras.

| Árbol | LOD1 a 15 m | LOD2 a 15 m | LOD1 a 40 m | LOD2 a 40 m |
|---|---:|---:|---:|---:|
| 273 | 99,30 % | 98,68 % | 98,90 % | 98,22 % |
| 297 | 99,27 % | 98,49 % | 99,08 % | 98,36 % |
| 172 | 99,09 % | 98,42 % | 98,69 % | 97,76 % |

## Escala y procedencia

Se leen las entradas de [props.trees](../../../../../web/public/assets/props.json) de la revisión 0487198. Las coordenadas se conservan como referencia para PE. El ensayo traslada el origen al pie de cada ejemplar, en metros, con +Y hacia arriba. Al integrar, usar la posición del inventario una sola vez. Los índices locales pueden cambiar si se regenera el mapa.

| Árbol | Coordenadas locales del inventario | Altura | Radio | Inicio del follaje generado |
|---|---|---:|---:|---:|
| Fresno americano 273 | −80,44 / 187,66 / 14,68 | 10,4 m | 5,5 m | 4,47 m |
| Fresno americano 297 | −84,17 / 192,70 / 14,53 | 10,1 m | 5,3 m | 3,54 m |
| Tipa 172 | −203,27 / 121,72 / 19,89 | 13,4 m | 6,5 m | 6,40 m |

Las cotas provienen del inventario procesado del proyecto, con datos abiertos de la Intendencia de Montevideo y LiDAR según las fichas de DE. La escala usa los extremos geométricos de los planos antes del corte por alfa. El porte, la inclinación, los huecos y la altura inferior del follaje son interpretaciones de arte. No se dispone del escaneo individual de las copas. Las mallas, texturas procedurales, visor y capturas son originales bajo la [licencia MIT del proyecto](../../../../../LICENSE). Sin fotografías de terceros.

## Costo de dibujo

![Once árboles en una cuadra de prueba](block.jpg)

La cuadra sintética contiene once instancias a 9 m entre ejes. Se alternan tres variantes con rotaciones estables. La cámara está a 55 m. Se fuerza un nivel por ensayo. Babylon.js 9.40.0, Chromium 156, WebGL 2 sobre ANGLE SwiftShader, Full HD interno.

| Nivel | Triángulos por árbol | Bytes por GLB | Triángulos en cuadra | Llamadas por árbol aislado | Llamadas en cuadra |
|---|---:|---:|---:|---:|---:|
| 0 | 4.246 | 230.356–230.360 | 46.706 | 2 | 6 |
| 1 | 2.340 | 165.144–165.152 | 25.740 | 2 | 6 |
| 2 | 1.932 | 147.856–147.860 | 21.252 | 2 | 6 |

Se mide el contador de llamadas del motor tras calentar la escena, con suelo, edificios y pase de sombra desactivados. Los triángulos surgen de los índices de cada malla multiplicados por las instancias. La cámara de calle activa una sombra auxiliar PCF de 1024². Mezclar niveles puede multiplicar los grupos. Quedan pendientes el costo del solapamiento de hojas, las sombras del juego y la prueba WebGPU en la M2.

Se comparten dos materiales PBR. Corteza opaca de 512² y follaje de doble cara con umbral alfa 0,36 en atlas de 1024², con dos dibujos de ramilla por especie. Mantener ambos PNG junto a los GLB. Son 315.705 bytes de texturas y 1.630.088 bytes de geometría y metadatos. Los nueve modelos con sus mapas suman 1.945.793 bytes. Reservar aproximadamente 6,67 MiB con dos cadenas RGBA8 de mipmaps compartidas.

## Regenerar y verificar

Desde la raíz del proyecto en Linux con Node 24, Python 3.12 en un entorno virtual, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
cd art/technical/rivera/trees
python trees.py
python capture.py
python capture.py --motion
```

El generador verifica los límites de altura y radio, la horqueta y la igualdad de los vértices del follaje entre niveles. El visor carga los modelos localmente y comprueba los conteos de llamadas. Los marcadores son anotaciones manuales específicas de esta semilla y cámara. Si se cambia el diseño o el encuadre, hay que cotejarlos de nuevo.
