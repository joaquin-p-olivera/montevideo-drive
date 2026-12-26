# Rivera · Ventanas y persianas residenciales

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[F0-53 · #368](https://github.com/joaquin-p-olivera/montevideo-drive/issues/368) · [Modelos y fuentes](../../../../../art/technical/rivera/windows/) · [Mediciones por toma](stats.json)

![Fachada de veinte aberturas](facade-1.jpg)

## Lectura desde la calle · A02

La misma fachada de aluminio de 12 × 12 m, con cuatro pisos de cinco ventanas, usa la semilla 53 en todas las tomas. La cámara está a 1,60 m, perpendicular al muro, con un campo vertical de 1 radián. Abrir cada imagen a 1920 × 1080 para juzgar la lectura real.

| 3 m · LOD0 | 15 m · LOD1 | 40 m · LOD2 |
|---|---|---|
| ![Jamba y alféizar](approach-3.jpg) | ![Caída por vivienda](approach-15.jpg) | ![Ritmo de fachada](approach-40.jpg) |

[Oblicua de conjunto a 40 m](street-2.jpg) · [Desplazamiento lateral de 2 m a 40 m](lateral.webp)

La secuencia WebP conserva los píxeles centrales del render en un recorte de 640 × 400. Son 25 posiciones espaciadas 8,3 cm, reproducidas en ida y vuelta a 50 ms por imagen. Se mantiene LOD2. Sirve para buscar destellos en perfiles finos. Falta evaluar los cambios de nivel, las sombras y el filtrado temporal del juego en movimiento.

El visor asigna un material de marco por edificio. Calcula el estado de cada unidad a partir del edificio, piso y columna antes de instanciar. Recorre la grilla desde abajo y de izquierda a derecha. Si el estado repetiría por tercera vez la combinación horizontal o vertical, avanza al siguiente disponible. Si se repite una columna completa, se intenta cambiar una sola caída desde el piso superior, descartando estados que creen ternas. El control se aplica dentro de cada edificio. En la muestra de 120 vanos cambió una sola persiana, arriba en la segunda columna de la primera fachada. Se conservan la semilla y las llamadas, con 54 triángulos adicionales en LOD0 y 18 en LOD1. El script verifica las seis grillas y compara los estados entre niveles y distancias.

## Detalle a 3 m

| Marco | Frente | 45° |
|---|---|---|
| Aluminio · dos hojas | ![Aluminio](aluminium-0.jpg) | ![Aluminio en ángulo](aluminium-45.jpg) |
| Madera · travesaño superior | ![Madera](wood-0.jpg) | ![Madera en ángulo](wood-45.jpg) |
| Hierro · paños pequeños | ![Hierro](iron-0.jpg) | ![Hierro en ángulo](iron-45.jpg) |

Estas seis tomas usan 0,68 radianes de campo vertical. La guía exterior, los burletes y el tirador se distinguen de la cortina plegada. El vidrio azulado tiene rugosidad baja y transparencia alfa de 0,32. La cámara puede desplazarse respecto al fondo. El visor carece de entorno de reflejos. La cara interior es un fondo cerrado.

### Contrato para PE · M-151

- En metros, glTF diestro, pivote inferior central del vano, +Y arriba, +Z hacia la vereda. Ancho 1,50 m y altura 1,40 m. El alféizar ocupa hasta ±0,786 m y baja 0,072 m. Reservar 0,50 m hacia adentro y 0,104 m hacia afuera. El vano requiere recorte en el muro.
- El vidrio está a −0,198 m, las cortinas a −0,33 ± 0,018 m y el fondo a −0,48 m. El antepecho de 0,90 m, el paso horizontal de 2,40 m y la altura entre pisos de 3 m son cotas de diseño para el ensayo, sin atribución a un inmueble relevado. La reserva del comercio 879 queda fuera del ensayo.
- Cada archivo sigue el patrón `familia-estado-lod.glb`. Las familias son `aluminium`, `wood` e `iron`. Los estados 0, 1 y 2 bajan 2, 11 y 23 tablillas de 56 mm y dejan claros de cortina de 46, 23 y 8 cm. Son poses fijas. Cargar los PNG junto a los GLB.
- El visor agrupa por familia, estado y LOD. Comparte dos materiales PBR entre los grupos y usa matrices de Babylon thin instances separadas para la parte opaca y el vidrio. Mantener el orden del vidrio bajo revisión en escenas con varios planos transparentes. Los grupos grandes reducen llamadas pero dificultan descartar ventanas individuales fuera de cámara.

## Comparación de geometría y costo

La galería mantiene la misma cámara a 11 m. De izquierda a derecha aparecen aluminio, madera y hierro. La persiana más baja está arriba.

| LOD0 | LOD1 | LOD2 |
|---|---|---|
| ![Pliegues y perfiles](gallery-0.jpg) | ![Tablillas planas](gallery-1.jpg) | ![Caída simplificada](gallery-2.jpg) |

El nivel próximo modela el perfil de cada tablilla y los pliegues. El intermedio conserva las divisiones y aplana las cortinas. El lejano reduce la persiana a un plano con remate y conserva el hueco, el alféizar y la retícula. Se pierde el relieve de las tablillas. Las distancias son muestras de revisión. PE conserva la decisión de transición en el juego.

| Nivel | Triángulos por vano | Bytes por GLB | 9 GLB en bytes | 20 vanos · triángulos | 120 vanos · triángulos |
|---|---:|---:|---:|---:|---:|
| 0 | 548–722 | 53.752–70.104 | 551.428 | 12.220 | 75.360 |
| 1 | 168–258 | 18.024–26.480 | 196.028 | 3.780 | 24.960 |
| 2 | 86–94 | 10.308–11.056 | 95.560 | 1.720 | 10.720 |

![Seis fachadas de 12 m, a 45 m](block-2.jpg)

En Babylon.js 9.40.0 con Chromium 156, WebGL 2 y ANGLE SwiftShader en Linux, el contador del motor registró **2 llamadas por modelo aislado, 6 por fachada y 18 por cuadra** en cada nivel. La cuadra sintética reúne seis edificios, 72 m de frente y nueve grupos. Se probó cada nivel por separado. Mezclarlos puede multiplicar grupos. El visor oculta el muro auxiliar al contar llamadas y lo reactiva para las capturas. Los triángulos son índices por tres vértices multiplicados por las instancias de cada grupo. No se incluyen sombras, otros objetos ni pases del juego. Falta medir en la M2 con WebGPU.

Los 27 GLB suman 843.016 bytes. Comparten dos atlas PNG indexados de 1024² con UV0 y 7 píxeles de margen por celda. El color sRGB pesa 522.839 bytes y el mapa lineal de rugosidad G y metalicidad B pesa 438.455 bytes. Estimación de residencia compartida con mipmaps RGBA8 de 10,67 MiB. La compresión PNG reduce transferencia. Comprobar sangrado de mipmaps y evaluar KTX2 con PE.

## Reproducción

Desde la raíz, con Node 24, Python 3.12 en un entorno virtual y Chromium en /usr/bin/chromium.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
python -m art.technical.rivera.windows.windows
python art/technical/rivera/windows/capture.py
```

El generador reutiliza la escritura GLB del kit comercial. El visor empaqueta Babylon en memoria y sirve las solicitudes desde archivos locales. La malla, las texturas, el revoque del visor y las capturas son originales bajo la [licencia MIT del proyecto](../../../../../LICENSE). Sin fotos ni recursos externos.
