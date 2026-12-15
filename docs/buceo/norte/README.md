# Solano López al norte de Rivera

Capturas del simulador en Chromium 156, calidad media, a las 14 h y sin tráfico dinámico. Las dos columnas usan la misma posición y orientación. Las fotos de calle se consultaron como referencia visual y se enlazan al pie.

| Vista anterior | Vista actual |
|---|---|
| ![Cruce de Asamblea antes](cruce-base.jpg) | ![Esquinas de Asamblea y Solano](cruce.jpg) |
| ![Frente de la panadería antes](este-base.jpg) | ![Ochava y vidrieras de Carlotta](este.jpg) |
| ![Esquina opuesta antes](oeste-base.jpg) | ![Persianas sobre Asamblea y frente fucsia de Solano](oeste.jpg) |
| ![Basamento lateral de Diamantis antes](acceso-base.jpg) | ![Marquesina y escalinata de Diamantis](acceso.jpg) |

## Qué se pudo comprobar

* En la malla 460, la ochava de Carlotta une dos vidrieras. La banda azul, los motivos del pretil y el toldo sobre Solano se ven en la foto de abril de 2025. La rotulación es una aproximación dibujada. Se omitieron los textos pequeños que no se distinguen.
* En las mallas 565 y 566 se ven el zócalo oscuro, las aberturas cerradas y el local fucsia contiguo. Las marcas de los comercios de esta vereda quedan pendientes de confirmar. En los tramos irregulares se tomó la envolvente exterior de los muros. La reconstrucción cubre las caras visibles desde el cruce, sin certificar el resto de la manzana.
* En Diamantis, el frente de la malla 725 continúa desde Rivera por Solano. La foto de abril de 2026 confirma la cubierta. Las tomas laterales de 2016 muestran la escalera, la baranda central y los montantes. Las dimensiones de esos detalles y las subdivisiones de los paños son estimaciones visuales. Se respetaron el arbolado municipal y las cotas de 24 aristas de vereda.
* El mapa de cobertura cuenta edificios con alguna intervención. El total pasó de 36 a 39 sobre 1363 mallas. La ampliación de Diamantis sigue contando una sola vez para la malla 725.

## Control del acceso

![Escalera desde la vereda opuesta](escalera.jpg)

La primera prueba mostró un muro generado delante de los escalones. El nuevo pavimento comparte índices con la vereda municipal y su borde interior termina bajo la construcción. La prueba de geometría vuelve a generar los muros de contención y comprueba que el acceso quede libre.

Después de compilar en `web`, ejecutar `node tools/check-solano.mjs`. La comparación de capturas en Actions incluye las cámaras `asamblea` y `galeria`.

## Referencias

Fotografías de colaboradores de Mapillary bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Cada enlace abre la toma con su autoría.

* Asamblea y Solano — [cruce en abril de 2025](https://www.mapillary.com/app/?pKey=1663279434355985), [continuación en mayo de 2025](https://www.mapillary.com/app/?pKey=1366193961385254) y [ochava en noviembre de 2016](https://www.mapillary.com/app/?pKey=221426782727557).
* Diamantis — [abril de 2026](https://www.mapillary.com/app/?pKey=884338018000165) y vistas laterales de noviembre de 2016 del [vidrio](https://www.mapillary.com/app/?pKey=805168466797526), la [cubierta](https://www.mapillary.com/app/?pKey=1120008325167908) y los [escalones](https://www.mapillary.com/app/?pKey=854912965423351).
