# Marcopolo Torino · 027

[Marcopolo Torino VW17-230](https://sketchfab.com/3d-models/marcopolo-torino-vw17-230-dbb5b344102a493185d748f1e9be9bf8) de [FrankFkN](https://sketchfab.com/frankfkn), distribuido bajo [Creative Commons Atribución 4.0](https://creativecommons.org/licenses/by/4.0/deed.es).

Montevideo Drive adaptó la malla y las texturas, ajustó los ejes, simplificó la geometría, cerró el acceso central, separó las cuatro hojas, los ejes y las luces y agregó la pintura blanca, roja y azul sin logotipo ni nombre de empresa y el cartel programable. La adaptación reemplaza los dos emblemas del volante en el atlas por un pulsador neutro y anima los dos accesos con giro y recogida interior. El lateral derecho incorpora cinco ventanillas de igual ancho entre las puertas, una franja continua y un cartel sobre el travesaño del vidrio delantero lateral. Se mantiene la base Volksbus 17-230 de la versión 2011 del Torino 2007. La unidad es una interpretación para el juego.

Conservá esta atribución y los enlaces al redistribuir el modelo. La licencia del código del repositorio no sustituye la licencia de la obra original. La adaptación no implica aval del autor ni de la empresa.

## Reproducir la conversión

Desde `web/`, con NumPy, SciPy, Pillow, DejaVu Sans Bold y Node instalados, usá una carpeta temporal para meshoptimizer. El archivo fuente es la descarga GLB de Sketchfab. El conversor verifica su SHA-256 antes de aplicar las coordenadas y los índices de material.

```bash
deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts meshoptimizer@0.24.0
NODE_PATH="$deps/node_modules" python3 tools/babylon/prepare_torino.py \
  /ruta/marcopolo_torino_vw17-230.glb public/models/buceo/torino.glb.gz
node --test tools/babylon/torino.test.mjs
```

El GLB contiene las piezas en su posición de reposo y una textura de 2048 × 2048. El juego configura la transparencia, el encendido de las ópticas, el giro de las ruedas, los pivotes de las puertas y la rotulación LED en `src/babylon/torino.js`.
