# Rivera y Solano López en Ultra

Los dos lados de cada comparación salen del simulador. A la izquierda se ve Ultra sin parámetros experimentales. A la derecha se activa `?quality=ultra&riveraLab=all`. La galería pública usa un diseño propio para los estantes y el atlas de árboles del proyecto. Las fotos de Mapillary se usaron en pruebas locales, sin distribuir esos píxeles.

| Vista | Antes | Después |
|---|---|---|
| Vidrieras de TaTa | ![Antes](base-display.jpg) | ![Después](all-display.jpg) |
| Rivera, desde la posición de la foto | ![Antes](base-rivera.jpg) | ![Después](all-rivera.jpg) |
| Frente y retorno por Solano | ![Antes](base-corner.jpg) | ![Después](all-corner.jpg) |
| Copas junto a More Buceo | ![Antes](base-canopy.jpg) | ![Después](all-canopy.jpg) |
| Luz sobre Rivera | ![Antes](base-avenue.jpg) | ![Después](all-avenue.jpg) |
| Esquina tras la lluvia | ![Antes](base-wet.jpg) | ![Después](all-wet.jpg) |
| Iluminación a las 22 h | ![Antes](base-night.jpg) | ![Después](all-night.jpg) |

## Qué aporta cada prueba

Se pueden separar los controles por comas, por ejemplo `?quality=ultra&riveraLab=glass,pbr`. La fotogrametría se evalúa fuera del render. Los otros cinco controles permiten aislar el efecto en pantalla.

| Prueba | Base → efecto aislado | Alcance |
|---|---|---|
| Vidriera rectificada, `glass` | [Base](base-display.jpg) → [Estantes](glass-display.jpg) | Seis paños de TaTa. Estantes detrás del reflejo con desplazamiento según el punto de vista. Se conservan la puerta y el vidrio del cartel 24 h. La distribución de productos es ilustrativa. |
| Fotogrametría | [Dos pares y tres focales](stereo.json) · [Nube en coordenadas de cámara](tower.csv) | Se conserva el volumen LiDAR. La nube es un diagnóstico de correspondencias. |
| Materiales, `pbr` | [Base](base-display.jpg) → [Detalles](pbr-display.jpg) | Revoque y hormigón con mapas de color, normal y rugosidad. Geometría de marcos, zócalos, goterón y juntas agrupada por material en los dos frentes. |
| Vegetación, `trees` | [Base](base-canopy.jpg) → [Copas](trees-canopy.jpg) | Se añaden 40 ramificaciones a la copa cercana conservando el anclaje del viento. Se ajusta el recorte de hojas y sombras. En este modo se prueban los árboles del mapa que comparten el material. |
| Rebote e iluminación indirecta, `gi` | [Base](base-avenue.jpg) → [SSGI y transferencia](gi-avenue.jpg) | Seis direcciones y cuatro radios en pantalla. Se precalcula al iniciar una cuadrícula de 128 × 128 m con las alturas de los techos, visibilidad del cielo y proximidad de paredes. Es una aproximación local sin trazado completo de luz. |
| Reflejos, `ssr` | [Base](base-wet.jpg) → [SSR](ssr-wet.jpg) · [Noche](base-night.jpg) → [SSR nocturno](ssr-night.jpg) | Cruces de profundidad sobre superficies mojadas cerca del suelo. Hasta 26 pasos y cinco refinamientos, con transición al reflejo anterior cerca del borde o si falta la superficie. Pueden reflejarse también baldosas mojadas. |

Los dos experimentos de luz comparten una pasada HDR. Respetan `ssr=0` y `ssgi=0` respectivamente. Con `direct` se omite la etapa de iluminación. Ni la ocultación de objetos fuera de pantalla ni la estabilidad de los reflejos en movimiento se pueden evaluar con estas vistas fijas.

## Contraste con las referencias

- El 21 de marzo de 2026, [primera foto de Rivera](https://www.mapillary.com/app/?pKey=1250491820011044) y [segunda foto](https://www.mapillary.com/app/?pKey=1632134304603562). La cámara `rivera` usa la segunda posición y rumbo de 72,29°. La óptica, la altura exacta y la exposición de la foto se desconocen. Se rectificó el paño derecho a 384 × 320 px y se excluyó el paño con una persona. Con focal de 1350 px se retuvieron 45 de 192 correspondencias y ninguna en la zona del local. Se descarta inferir profundidad para esa vidriera.
- El 20 de octubre de 2026, [primera vista de la torre](https://www.mapillary.com/app/?pKey=1098874186300356) y [segunda vista](https://www.mapillary.com/app/?pKey=1413783827577848). De 412 correspondencias se retuvieron 288 con focal de 1350 px. El error mediano de reproyección del conjunto fue de 0,201 px. Hay 159 puntos en la región de interés. Al ensayar focales de 1100 a 1600 px la mediana de profundidad de esa región varió entre 76,46 y 77,56 m. La escala usa separación GPS. Los puntos pueden incluir varios planos y la precisión métrica no está verificada.
- El 26 de abril de 2025, [referencia de copa](https://www.mapillary.com/app/?pKey=1404437884077637). Se aisló una silueta sobre el cielo y se probó localmente como textura de color y profundidad. El color otoñal teñía de amarillo la copa de verano. Se corrigió el tinte en la prueba local.

Referencias de Mapillary y sus colaboradores bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Los enlaces identifican las capturas originales. Los metadatos descargados no incluyen nombres de autor. Geometría basada en datos abiertos de la Intendencia de Montevideo y [© colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright). [Créditos y licencias de las texturas de Poly Haven y ez-tree](../../../web/public/textures/CREDITS.md).

## Repetir las comparaciones

En `web`, con Node 22, Python, Pillow y Playwright para Chromium. Para elegir otro binario de Chromium se puede definir `CHROMIUM`. El workflow **Rivera Ultra A/B** prueba las cámaras de vidriera y lluvia y adjunta ambos pares sin acceso a fotos ni secretos. Para generar el comparador completo en una carpeta de trabajo vacía fuera del repositorio, ejecutar lo siguiente.

```bash
npm ci
npm run build
node --test tools/rivera-lab.test.mjs
python -m playwright install chromium
out=$(mktemp -d)
cp ../docs/buceo/laboratorio-rivera/{tower.csv,stereo.json} "$out"
python tools/rivera-lab/capture.py "$out/base"
python tools/rivera-lab/capture.py "$out/all" --lab all
python tools/rivera-lab/capture.py "$out/trees" --lab trees --poses canopy
python tools/rivera-lab/capture.py "$out/glass" --lab glass --poses display
python tools/rivera-lab/capture.py "$out/pbr" --lab pbr --poses display
python tools/rivera-lab/capture.py "$out/gi" --lab gi --poses avenue display
python tools/rivera-lab/capture.py "$out/ssr" --lab ssr --poses wet night
python tools/rivera-lab/report.py "$out" "$out/galeria" "$out/Rivera.html"
echo "$out/Rivera.html"
```

Para repetir el estudio privado se necesitan OpenCV, NumPy y los cuatro JPG autorizados de Rivera a 2048 × 1542 y el de vegetación a 2047 × 1532, con su ID de Mapillary como nombre de archivo. Usar una carpeta local fuera del proyecto, con `GALLERY` apuntando a los originales. El navegador recibe ambas texturas mediante interceptación local de Playwright. Las capturas privadas llevan un marcador que bloquea su uso en la galería.

```bash
study=$(mktemp -d)
python tools/rivera-lab/survey.py "$GALLERY" "$study"
python tools/rivera-lab/foliage.py "$GALLERY" "$study"
python tools/rivera-lab/capture.py "$study/local" --lab glass,trees --private "$study" --poses display canopy rivera
```

## Medición y límites

Las imágenes se tomaron con el mismo encuadre en Chromium 156, SwiftShader, escala de prueba fija, verano, 960 × 500, sin tránsito ni peatones activos. La comparación se hizo en la rama sobre #163 antes de sincronizar el Sprint 11. Los controles individuales se inician por separado y pueden mostrar pequeñas diferencias de estado del entorno. La hora y el clima coinciden para cada par. El [registro de capturas](metrics.json) incluye las poses, los contadores del cuadro y la diferencia absoluta media RGB calculada antes de la compresión JPEG. Una diferencia mayor indica cambio, sin indicar preferencia visual.

En la vista de Rivera se midió el rectángulo de píxeles (696, 214) a (776, 286), extremo superior exclusivo, dentro de la vidriera derecha. La media RGB del paño de referencia rectificado dio (55,8 · 59,9 · 58,5). El primer ensayo combinado dio (75,8 · 78,6 · 74,2). Tras separar la emisión de día y noche dio (54,3 · 62,2 · 63,6). Se usa como guía de exposición, ya que las cámaras tienen ópticas distintas. Todavía faltan referencias para modelar los objetos individuales.

En las siete vistas combinadas se añaden de 1 a 13 llamadas de dibujo y menos del 0,5 % de triángulos respecto al Ultra de referencia. Los dos efectos en pantalla pueden tener un coste alto por píxel aun con pocas llamadas. Sigue pendiente medir tiempo de GPU a resolución de juego, con cámara en movimiento y límite de FPS desactivado, antes de considerar la activación por defecto.
