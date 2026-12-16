# La calle y la costa de Buceo en Ultra

En PC, abrir con `?quality=ultra`. Las dos imágenes son el tercer cuadro del primer recorrido. El pavimento permite comparar el desgaste y la respuesta al sol. En el lado izquierdo se ven los cambios del follaje sobre la vereda.

**Antes · 15ad41f**

![Solano López desde Verdi antes del cambio](before.jpg)

**Después · 28a67a6**

![El mismo cuadro con los materiales de calle](after.jpg)

## Qué se puede aislar

Cada control excluye un componente de Ultra, por ejemplo `?quality=ultra&visualOff=wear,water`. Para volver al estado de referencia completo hay que compilar la otra revisión. Los controles de árboles y flota también excluyen los ajustes de [Buceo en movimiento](../movimiento/).

| Control | Qué mirar | Alcance |
|---|---|---|
| `mineral` | Grano de revoques y hormigón | Reutiliza la fotografía de material [Gravel Concrete de Poly Haven](../../../web/public/textures/CREDITS.md), CC0, de Dario Barresi y Charlotte Baglioni. Se normaliza con la luminancia lineal media 0,24550 y se aplica a escala métrica conservando el color del relevamiento. |
| `radiance` | Sombras bajo salientes, profundidad y contraste a pleno sol | Estima el rebote del suelo visible con las mismas doce muestras de profundidad. Los objetos fuera de cuadro no aportan a esta estimación. El ajuste solar se desvanece de noche. |
| `trees` | Volumen en las puntas, sombra de la copa y luz entre grupos de hojas | Las ramas inferiores caen y las superiores se abren. Se conserva la ubicación municipal. No se identifica la especie de cada árbol. |
| `fleet` | Pasarruedas, ventanillas, pilares y paragolpes | Se detallan las seis familias propias de cerca. Se mantienen ejes, ruedas y lotes de materiales. El límite de la prueba por modelo cercano es de 10 500 triángulos de carrocería. |
| `wear` | Huellas de rodadura, oxidación, juntas y demarcaciones | Usa las máscaras de calzada y las coordenadas del suelo. El desgaste es sintético, sin inventario individual de reparaciones. |
| `water` | Reflejo del cielo después de la lluvia y espuma en la orilla | Se distingue la película de agua de las acumulaciones. El color del estuario y la espuma son aproximaciones visuales. |

Las referencias de [Solano López en 2026](https://www.mapillary.com/app/?pKey=1861327531098149), [el frente en 2016](https://www.mapillary.com/app/?pKey=220541769510163), [Rivera en 2025](https://www.mapillary.com/app/?pKey=1722182624999780) y [la Rambla en 2026](https://www.mapillary.com/app/?pKey=1126113203735453) son consultas de contexto en Mapillary. Tienen otras fechas, alturas y ángulos. Los archivos de calle no se distribuyen ni se proyectan sobre los modelos. Esta intervención mantiene la cartografía y las atribuciones existentes.

## Comparación de video

| Inicio | Toma | Condición |
|---|---|---|
| 0 s | Solano López hacia Rivera en SUV | 13:00 despejado |
| 1,75 s | Fachadas y autos estacionados a altura peatonal | 14:00 despejado |
| 3,50 s | Cruce de Av. Rivera y Solano López | 18:15 despejado |
| 5,25 s | Desde More Buceo hacia Verdi en SUV | 16:00 tras la lluvia |
| 7 s | Playa Buceo a baja altura | 16:00 despejado |

Cada versión tiene 70 cuadros nativos de 1280 × 720, 14 por toma, con cortes. La cámara está programada y se desactivan el tránsito y los peatones aleatorios para comparar la imagen. La cadencia de 8 cuadros/s es la de la exportación. Para medir fluidez en hardware real se necesita una sesión interactiva.

### Reproducir

Desde la raíz de esta revisión con el historial de Git disponible, Node 22 o compatible, Python 3.12 con Pillow y Playwright, Chromium de Playwright, FFmpeg con libx264 y DejaVu Sans Bold. El mismo script instrumenta dos copias aisladas del sitio. Mantener ambas versiones con sus propios recursos.

```bash
set -eu
root="$PWD"
tmp="$(mktemp -d)"
git worktree add --detach "$tmp/base" 15ad41f
for side in before after; do
  source="$root"
  if [ "$side" = before ]; then source="$tmp/base"; fi
  (
    cd "$source/web"
    npm ci
    npm run build
    cp -a public "$tmp/web-$side"
    python "$root/web/tools/motion-replay.py" "$tmp/web-$side" "$tmp/$side" --bundle --surface
  )
done
python web/tools/motion-compare.py "$tmp/before" "$tmp/after" "$tmp/videos" --surface
echo "$tmp/videos"
```

El comparador rechaza divergencias de posición, orientación, clima, hora, resolución y cadencia. Genera videos individuales, una cortina móvil, paneles horizontales y verticales sin reducir los originales, y `comparison.json` con las medianas de llamadas y triángulos por toma. La diferencia RGB mide cuánto cambió la imagen. Para decidir si mejoró hay que verla.
