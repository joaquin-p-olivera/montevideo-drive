# Buceo en movimiento

La comparación usa Ultra de escritorio sin parámetros de laboratorio. La referencia es `beb1b17`. La cámara de calle sigue al mismo modelo de SUV. Las otras dos cámaras recorren la costa desde el aire y la vereda a la altura de los ojos. Los cinco planos tienen cortes entre sí.

| Inicio del video | Tramo | Hora y clima | Qué mirar |
|---|---|---|---|
| 0,0 s | Playa Buceo y Rambla hacia Solano López | 12:00 despejado | Horizonte y profundidad de la costa |
| 3,2 s | Solano López desde Verdi hacia Rivera | 12:00 despejado | Copas cercanas, techo y luneta de la SUV |
| 6,4 s | Rivera hacia TaTa y Grido | 18:45 despejado | Luz rasante y contraste entre sol y sombra |
| 9,6 s | Vereda de Rivera frente a More Buceo | 12:00 despejado | Vidrieras, marcos y reflejo del entorno |
| 12,8 s | More Buceo hacia Verdi | 16:00 tras la lluvia | Continuidad de reflejos y cambios de detalle |

## Qué entra en Ultra

Usá `?quality=ultra` en PC. Para aislar el aporte de un efecto podés excluirlo, por ejemplo con `&visualOff=fleet,trees`. Con `&visualOff=all` se desactivan las siete intervenciones. Para comparar revisiones completas hay que compilar ambas.

| Exclusión | Intervención |
|---|---|
| sun | Ajuste diurno de exposición, luz hemisférica, bruma y color según altura solar y clima. Se desvanece al anochecer. |
| trees | Ramillas, grupos secundarios de hojas, tono y transición de detalle según distancia. |
| shops | Terminaciones físicas y fondo de exhibición generado para seis paños relevados de TaTa. Depende de que se reconozcan las seis aberturas. |
| fleet | Lunetas, techos, luces y terminaciones de los seis tipos existentes. Conserva ruedas, ejes y lotes de materiales. |
| mirrors | Autos, árboles y contenedores cercanos en el espejo activo. Si la cámara está quieta y pasa tránsito cerca, baja de 500 a 80 ms el intervalo de refresco. |
| probe | Transición de 180 ms entre dos mapas cúbicos terminados para pintura y vidrios. Los saltos de cámara y cambios de cielo descartan la transición. |
| lod | Margen de un metro en el punto que decide el detalle de pares de instancias. El recorte de cámara sigue su posición real. |

La reflexión plana reutiliza los objetos disponibles tras el recorte de la escena. Un objeto fuera del conjunto visible y su margen puede faltar en el vidrio. No hay trazado de rayos ni una cámara por vidriera. El laboratorio explícito `riveraLab` conserva sus propios controles de exhibición y follaje. La iluminación indirecta y los reflejos experimentales en espacio de pantalla siguen siendo opcionales.

## Reproducir los videos

Se necesitan Node 22, Python 3.12, Pillow, Playwright con Chromium, FFmpeg con libx264 y la fuente DejaVu Sans Bold. En una copia limpia de esta revisión, ejecutar desde la raíz del repositorio con el historial de la referencia disponible.

```bash
set -eu
root="$PWD"
tmp="$(mktemp -d)"
git worktree add --detach "$tmp/base" beb1b17
python -m pip install pillow playwright==1.66.0
python -m playwright install chromium
for side in before after; do
  source="$root"
  if [ "$side" = before ]; then source="$tmp/base"; fi
  (
    cd "$source/web"
    npm ci
    npm run build
    cp -a public "$tmp/web-$side"
    python "$root/web/tools/motion-replay.py" "$tmp/web-$side" "$tmp/$side" --bundle --shots coast
    python "$root/web/tools/motion-replay.py" "$tmp/web-$side" "$tmp/$side" --shots north rivera more verdi
  )
done
python web/tools/motion-compare.py "$tmp/before" "$tmp/after" "$tmp/video"
echo "$tmp/video"
```

El modo de captura sólo instrumenta una copia de la aplicación. Usa una semilla fija y un paso de 100 ms. La SUV se coloca en sucesivos puntos de una trayectoria, sin conducir mediante controles. Los peatones y el tránsito aleatorio están desactivados para aislar el render. Sigue habiendo vehículos estacionados. No es una prueba de manejo ni de velocidad de ejecución.

Por defecto hay 32 cuadros reales de 640 × 360 por plano. El comparador exige que la trayectoria, posición y rotación de cámara, resolución, hora, clima, cantidad de cuadros y cadencia coincidan exactamente. Escribe `horizontal.mp4`, `vertical.mp4`, `antes.mp4`, `despues.mp4` y `comparison.json`. La diferencia absoluta media RGB mide cambio de imagen, sin juzgar su calidad. Los 10 cuadros/s son la cadencia del archivo. Para otra cadencia ajustar juntos `--fps` y `--frames` en ambas capturas.

## Medir el costo

Con la compilación lista, desde `web` se puede medir el mismo recorrido con 12 vehículos de tránsito. Cada exclusión arranca en una página nueva. El control completo se llama `full`. Los otros directorios llevan el nombre del efecto **desactivado**.

```bash
tmp="$(mktemp -d)"
cp -a public "$tmp/replay"
python tools/motion-replay.py "$tmp/replay" "$tmp/medicion" --bundle --profile --shots more north --frames 32
```

`profile.json` compara las medianas de llamadas, triángulos y tiempo de envío de JavaScript, excluyendo el primer cuadro de cada plano. El tiempo incluye esperas del controlador y puede incluir compilación tardía. Las llamadas y triángulos incluyen pasadas auxiliares. Un cambio de shader puede variar el tiempo sin modificar esos contadores. Los costos de efectos que interactúan no se suman.

GitHub Actions corre una prueba corta de cuatro cuadros de la vereda con SwiftShader y guarda las imágenes y mediciones en `buceo-motion-profile`. Su video aísla sólo `shops`. Para medir en PC usá `--hardware` y comprobá qué backend seleccionó Chromium. Verificá tiempos de GPU con el panel de diagnóstico en el equipo objetivo. Ni el runner ni la captura cuadro a cuadro miden los FPS reales de juego.

## Selección de vehículos

La SUV de Kenney que ya trae el proyecto tiene 2.328 triángulos y siete materiales. [Car Concept de Khronos](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) suma 213.347 triángulos y 29 materiales contando las primitivas de la escena. Se evaluó la estructura del glTF. No se importaron mallas, marcas ni texturas externas. Se mantuvo la flota propia con un máximo de 10.500 triángulos por carrocería cercana y 1.000 por variante lejana, contando las geometrías devueltas por el constructor, sin multiplicarlas por las instancias de la ciudad.
