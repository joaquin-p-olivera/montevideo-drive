# Montevideo Drive — hoja de ruta

Este documento es la referencia común para Joaco y para cualquier agente (Claude, GPT u otro) que trabaje en el
repo. Dice **hacia dónde vamos, en qué orden y cómo se trabaja**. El detalle de cada tarea vive en los
[issues de GitHub](https://github.com/joaquin-p-olivera/montevideo-drive/issues), organizados con:

- **Milestones** = fases (F1, F2, …). Cada issue pertenece a una fase.
- **Labels `area:*`** = de qué parte se trata (mapa, gráficos, tránsito, jugabilidad, …).
- **Label `epic`** = issue grande que agrupa tareas; las tareas concretas se abren como issues propios y se
  enlazan desde el épico con una lista de tareas (`- [ ] #123`).

Cuando un agente termina algo, actualiza el issue (comentario con lo hecho y el PR) y, si cambia el plan, este
archivo.

---

## Dónde estamos (diciembre 2026)

- **Área modelada:** 1,1 × 1,0 km de Buceo (≈ 1,1 km²), generada desde LiDAR 2024 y capas GIS de la Intendencia.
- **Montevideo urbano:** ≈ 212 km² de área urbanizada. Lo hecho es **≈ 0,5 %** del total (no el 5 %): el
  desafío principal no es pulir más esta zona sino **escalar el pipeline y el visor a toda la ciudad**.
- **Lo que ya está y escala solo:** terreno, edificios LoD 2.2 (Roofer), calles y veredas con su firme real,
  marcas viales vistas en la ortofoto, árboles, faroles, paradas por tipo de refugio, colores de fachada medidos
  en fotos de Mapillary, semáforos donde OSM/Mapillary los muestran, tránsito y peatones básicos, día/noche,
  hora local de Montevideo, controles táctiles.
- **Lo que hoy no escala:** todo el contenido viaja en un solo paquete (~19 MB para 1,1 km²; la ciudad entera
  serían ~3–4 GB), el pipeline procesa un área fija, y hay ajustes hechos a mano para Solano López y la Rambla.

## Principios

1. **Datos primero, a mano lo mínimo.** Todo lo que se pueda sacar de datos abiertos (IM, OSM, Mapillary) se
   genera; a mano solo los lugares emblemáticos y las correcciones que los datos no pueden dar.
2. **Validar contra la realidad.** Cada cambio visual se compara con fotos (Mapillary) desde la misma pose de
   cámara, y si se puede se mide (colores, posiciones). Las fotos son referencia: nunca se commitean.
3. **Escala antes que detalle.** Un sistema que funciona en toda la ciudad vale más que un rincón perfecto.
4. **Celular primero.** Tiene que correr en un iPhone/Android de gama media en el navegador (objetivo ≥ 30 fps).
5. **PRs chicos y frecuentes.** Una rama y un PR por tema; commit por cada cambio (por si el agente se corta).

## Fases

Las estimaciones son en **tiempo calendario al ritmo actual** (sesiones de agentes + revisión y merge de Joaco,
unas horas por semana). Son rangos honestos, no promesas: la parte baja si todo sale bien, la alta si aparecen
problemas típicos (datos faltantes, rendimiento en celular, límites de hosting).

| Fase | Qué | Estimación |
|---|---|---|
| **F1 · Escala** ([#16](https://github.com/joaquin-p-olivera/montevideo-drive/issues/16)) | Mapa en teselas (tiles de ~500 m) que se cargan por cercanía, niveles de detalle (LOD) para lo lejano, pipeline que procesa por tesela (local o en GitHub Actions), hosting para varios GB | 4–8 semanas |
| **F2 · Costa** ([#22](https://github.com/joaquin-p-olivera/montevideo-drive/issues/22)) | Extender a Pocitos, Punta Carretas, Malvín y el Centro hacia el puerto (~15–25 km²) con calidad automática, corrigiendo lo que falle por tipo de barrio | 1–2 meses |
| **F3 · Ciudad entera** ([#23](https://github.com/joaquin-p-olivera/montevideo-drive/issues/23)) | Toda el área urbana (~212 km², ~280 hojas LiDAR, ~15 GB de LAZ): Ciudad Vieja, Cerro, zonas industriales, parques, asentamientos | 2–4 meses |
| **F4 · Tránsito real** ([#24](https://github.com/joaquin-p-olivera/montevideo-drive/issues/24)) | Calles flechadas y doble vía (inventario vial de la IM), semáforos con ciclos y fases, señales (PARE, ceda, velocidad), ómnibus con recorridos y paradas reales (STM), peatones que cruzan en sendas, IA de autos que respeta todo eso | 2–4 meses (en paralelo con F2–F3) |
| **F5 · Jugabilidad** ([#25](https://github.com/joaquin-p-olivera/montevideo-drive/issues/25)) | Física de manejo mejorada, varios vehículos (auto, moto, ómnibus, bici), bajar del auto y caminar (3.ª persona), GPS y navegación, actividades (taxi, delivery, carreras, exploración), guardado | 3–6 meses |
| **F6 · Lugares emblemáticos** ([#26](https://github.com/joaquin-p-olivera/montevideo-drive/issues/26)) | Modelado a mano de ~20–40 hitos (Palacio Salvo, Legislativo, Estadio Centenario, Torre Antel, Teatro Solís, Mercado del Puerto, Tres Cruces, shoppings, Rambla y playas) | 1–2 semanas por hito; 6–12 meses en total, intercalado |
| **F7 · Interiores** ([#27](https://github.com/joaquin-p-olivera/montevideo-drive/issues/27)) | Interiores accesibles en lugares puntuales (p. ej. un shopping, el Mercado del Puerto, un edificio de apartamentos, el Estadio) | 2–4 semanas por lugar |
| **F8 · Multijugador** ([#28](https://github.com/joaquin-p-olivera/montevideo-drive/issues/28)) | Otros jugadores en el mismo mapa: servidor en tiempo real, sincronización de autos y jugadores, salas | 2–3 meses (requiere servidor con costo mensual) |
| **Continuo · Gráficos y rendimiento** (#29–#32) | Oclusión ambiental precalculada, sombras, clima y lluvia, estaciones (árboles sin hojas en invierno), medición de fps en celular, presupuesto de triángulos por tesela | todo el proyecto |

### En resumen

- **Montevideo entero navegable**, con calidad automática y tránsito básico: **≈ 6–9 meses**.
- **Montevideo "bastante completo"**, jugable y con buenos gráficos (hitos, algunos interiores, actividades,
  tránsito con reglas): **≈ 12–24 meses**.
- Referencia honesta: un GTA lo hacen cientos de personas durante años. Este proyecto llega lejos porque
  genera la ciudad desde datos, pero el techo gráfico es el de un juego web que corre en celular, no el de una
  consola.

### Riesgos principales

- **Peso y hosting:** GitHub Pages admite ~1 GB por sitio; la ciudad entera necesita otro hosting para las teselas
  (p. ej. Cloudflare R2/Pages u otro almacenamiento barato con CDN). Se decide en F1.
- **Procesamiento:** ~280 hojas LiDAR × (Roofer + pipeline) = horas de cómputo; se reparte por tesela (Actions
  con matriz, o la PC de Joaco).
- **Cobertura de fotos:** Mapillary cubre bien las avenidas y poco las calles chicas; ahí se usan valores por
  tipo de barrio.
- **Rendimiento en celular:** cada fase suma geometría; se mide fps en un recorrido fijo antes de cada merge grande.
- **Licencias:** atribuir IM, OpenStreetMap (ODbL) y Mapillary (CC BY-SA) en el juego (issue #13).

## Próximos pasos sugeridos

1. #29 Oclusión ambiental precalculada (mejora visible ya, y sirve igual con teselas).
2. #17 → #18 → #19 → #20: escalar el mapa (lo que más acerca el objetivo).
3. #30 medir fps en celular antes de sumar más contenido.

## Cómo trabajar (para agentes)

- **Antes de empezar:** leer este archivo, el `README.md` y el issue que se va a atacar. Si no hay issue, abrirlo.
- **Ramas y PRs:** una rama por tema desde `main` (`feature/…`, `fix/…`, `docs/…`), PR contra `main`, un commit
  por cambio con mensaje que explique el *por qué* (y la medición si la hay). No mergear: lo hace Joaco.
- **Código:** identificadores, comentarios, nombres de archivo y logs en inglés. Python con funciones auxiliares
  antes de `main()` y logging. Descargas de muchos archivos, en paralelo.
- **Chequeos antes de pushear** (en `web/`): `npm run build`, `node tools/check-solano.mjs`,
  `node tools/check-exteriors.mjs`, `node tools/check-signals.mjs`. Si un cambio altera a propósito un número de
  un test, actualizar el test y decirlo en el commit.
- **Validación visual:** comparar con fotos de Mapillary desde la misma pose (workflow `Mapillary block photos`
  en la rama `data/photos` las baja como artifact; el token está en el secret `MAPILLARY_ACCESS_TOKEN`). Las fotos
  nunca se commitean ni se publican.
- **Pipeline:** `pipeline/run_all.py`; pasos sueltos con `--only`. Los datos crudos van en `data/` (ignorado).
  Lo que se deriva de fuentes externas y conviene versionar va en `pipeline/reference/` con su procedencia.
- **Al terminar:** comentar en el issue qué se hizo, qué se midió y qué falta.
