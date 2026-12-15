# Comparación visual de Buceo

La acción **Buceo visual** compara el commit base con la integración provisional del PR. En ejecución manual toma main como referencia. Para inspeccionar las cuatro vistas, descargá `buceo-comparison`, descomprimilo y abrí `index.html`. Los archivos de texto identifican ambos commits. Cada carpeta contiene las capturas y `metrics.json` con tiempo hasta appReady, llamadas y triángulos del último render de cada cámara.

Las cámaras usan 800 × 450, calidad media, hora 14, semilla fija y tráfico y peatones desactivados. Se conserva el estacionamiento. El informe cuenta píxeles que difieren en más de 12 niveles en al menos un canal RGB y calcula el error absoluto medio en escala de 0 a 255. Las diferencias requieren inspección visual. La prueba falla por errores de consola, excepciones, recursos fallidos o capturas prácticamente uniformes.

## Locales de Solano

Capturas del simulador desde las mismas cámaras en main d178e8a y con los cambios de este PR. [Detalle y fuentes de las observaciones](../../../pipeline/solano.md).

| Antes | Después |
|---|---|
| ![Huracán y Actitud antes](base-locales.png) | ![Huracán y Actitud después](head-locales.png) |
| ![San Pedro antes](base-optica.png) | ![San Pedro después](head-optica.png) |

## Laboratorio

El artefacto independiente `buceo-webgpu` usa calles, veredas, paredes y techos de la ciudad, con una cámara fija y tres texturas. Compara las imágenes sin modificar, luego aplica un tinte de diagnóstico a las texturas mediante `onBeforeCompile` en ambos motores y finalmente reproduce el tinte con TSL en WebGPU. Los JSON registran el backend efectivo y las invocaciones del hook. La prueba exige que TSL reduzca el error respecto del intento de reutilizar GLSL. Un cambio futuro del soporte del hook puede requerir revisar este criterio.

La lectura se hace desde un destino de render fuera de pantalla de 640 × 360. El ensayo no incluye los shaders de fachada completos ni postprocesamiento. SwiftShader no permite inferir el rendimiento en una GPU física ni la compatibilidad con Safari. El juego sigue usando WebGL.

## Reproducción local

Desde la carpeta web, con otra compilación de public en /tmp/base-public y una carpeta de resultados nueva.

```sh
npm ci
npm run build
python -m pip install pillow playwright==1.66.0
python -m playwright install chromium
python tools/visual.py /tmp/review/base --public /tmp/base-public
python tools/visual.py /tmp/review/head --public public
python tools/visual.py /tmp/review
python tools/lab.py /tmp/lab
```

La variable CHROMIUM permite indicar la ruta a otro ejecutable.
