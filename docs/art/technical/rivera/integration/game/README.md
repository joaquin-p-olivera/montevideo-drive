# Solano López · Frente 980 en Showcase

[F0-107 · #510](https://github.com/joaquin-p-olivera/montevideo-drive/issues/510) · [Piloto y evidencia del tramo](../README.md#piloto-de-solano-lópez) · [Generador](../../../../../../art/technical/rivera/apartments/returns.py)

El frente de revoque entre Verdi y Rivera recupera dos columnas de balcones, los cerramientos superior izquierdo y medio derecho vistos desde la calle y la celosía central. El diseño sigue las [referencias del proyecto](../../../../../buceo/balcones/README.md). Los tonos y los vidrios simulados en el atlas son aproximaciones.

| Cámara | Antes · 15e3189 | Después · variante B |
|---|---|---|
| Desde enfrente | ![Frente A](before/street.jpg) | ![Frente B](after/street.jpg) |
| Aproximación oblicua | ![Cuadra A](before/approach.jpg) | ![Cuadra B](after/approach.jpg) |

Capturas del juego en play.html con Rivera Showcase, bloque activo, GT, WebGPU, Ultra, cielo despejado, 16 h, exposición fija y resolución de 1600 × 900. Las cámaras son de inspección, con posiciones idénticas en ambas ejecuciones. La [tercera vista A](before/entry.jpg) y la [tercera vista B](after/entry.jpg) documentan la oclusión por el muro exterior. No permiten comprobar el umbral. La prueba usó SwiftShader sin medir el rendimiento de la M2.

## Alcance

Se reemplaza el contenido de los tres archivos apartments/front-plaster. Se conservan el nombre que usa la máscara de contacto, la transformación, el material Shell y las texturas compartidas con 856. El piloto verifica la geometría, los UV y el material de B contra la entrega, admitiendo únicamente el nombre de nodo distinto. Solo cambiaron esos tres GLB entre las dos compilaciones del juego. En esta comparación histórica Play usaba el frente procedural. [F0-108](../ktx2/README.md) activa el frente B también en Play.

| Nivel | Triángulos A → B | Bytes publicados A → B |
|---|---:|---:|
| 0 | 2220 → 1584 | 210.148 → 150.360 |
| 1 | 996 → 870 | 95.084 → 83.240 |
| 2 | 456 → 388 | 44.320 → 37.924 |

Los tres modelos juntos ahorran 78.028 bytes y 830 triángulos residentes. El contador de la cuadra registró 636 triángulos menos en cada toma. En la frontal pasó de 14.808 a 14.172 y se mantuvieron los 19 lotes de dibujo y 9 materiales. Comparar [métricas A](before/views.json) y [métricas B](after/views.json). El contador fitted mide la cuadra de TA y excluye el resto de la ciudad.

## Reproducción

Con las dependencias web y de TA, construir la base 15e3189 en otro checkout. Indicar su carpeta web en BASE_WEB. Desde la raíz de esta revisión, ejecutar en Bash con Chromium y Playwright disponibles.

```bash
export CHROMIUM=/usr/bin/chromium
python -m art.technical.rivera.apartments.returns
(cd web && npm run build)
python -m art.technical.rivera.integration.audit
out=$(mktemp -d)
python -m art.technical.rivera.integration.capture980 "$out/before" --web "$BASE_WEB"
python -m art.technical.rivera.integration.capture980 "$out/after"
python -m art.technical.rivera.integration.capture980 "$out" --compare
```

Para conducir en el build actualizado, abrir `play.html?rivera=showcase&block=1&quality=ultra&renderer=webgpu&vehicle=gt&weather=clear&hour=16&fps=30&temporal=1`. Revisar ambas direcciones de aproximación y el paso entre niveles en la M2 antes de ampliar el alcance.
