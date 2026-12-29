# Gráficos 1 · flota de Buceo

![Antes y después del sedán, Torino y BYD en Play](graficos-1.jpg)

Las dos columnas usan la misma cámara en Play WebGL 2 a las 13 h, con tiempo despejado. La izquierda corresponde a `e92fa2d` y la derecha a esta rama. Las dos primeras filas muestran el sedán sin tránsito. Las dos últimas muestran el Torino y el BYD al inicio del servicio.

El sedán, el hatchback, el SUV y el furgón muestran la cara exterior de los vidrios. La luz reflejada cambia con el ángulo de la cámara y la iluminación del entorno. Los autos del tránsito y los estacionados comparten el acabado en los lotes cercanos. Se conserva el material sencillo en el nivel lejano.

En los ómnibus se ajustan los reflejos en los vidrios, la pintura del zócalo y la zona de los pasarruedas. El Torino suma sombra bajo las ventanas. Al entrar en la cabina, la baja opacidad del parabrisas desactiva la nueva contribución de reflejo. El efecto del horizonte es una aproximación y se combina con la iluminación del juego.

Para comprobarlo, abrí Play con `?vehicle=sedan&hour=13` y girá la cámara de frente a tres cuartos trasero. Repetí con `hatch`, `suv` o `van`. Desde `web`, las pruebas de los materiales se ejecutan con `node --test tools/babylon/fleet-surfaces.test.mjs`.
