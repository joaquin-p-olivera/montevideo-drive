# Fase 1: probar la demo de Buceo en Unreal (guía paso a paso)

Objetivo: ver la demo funcionando en Unreal Engine 5.8 y recorrerla volando, sin tocar Unreal más allá de unos clics.
Tiempo total estimado: 3 a 5 horas, la mayor parte esperando descargas.
Costo estimado: entre USD 15 y 25.

---

## 0. Antes de empezar

- Cuenta de Epic Games (la misma de Fortnite o Epic Store), con email y contraseña a mano.
- Unos USD 20 de crédito para AirGPU (es prepago).
- Este archivo `Buceo_Demo_Unreal.zip`. Lo vas a descargar desde la PC en la nube (paso 5).

## 1. Alquilar la PC en AirGPU

1. Entrá a airgpu.com, creá una cuenta y cargá crédito (USD 20 alcanzan).
2. Creá la Cloud PC con:
   - **GPU:** Nvidia **A10G** (≈ RTX 3080, 32 GB de RAM, ~USD 1,05/h). Alternativa más barata: **L4** (~USD 0,90/h). **No elijas T4** (16 GB de RAM, se queda corta).
   - **Región:** la más cercana disponible en EE. UU. (N. Virginia o New York).
   - **Almacenamiento persistente:** **150 GB** (USD 3,50 por mes cada 50 GB, o sea unos USD 10,50 por mes). Sin esto, Unreal se borra al apagar.
3. El primer arranque tarda unos minutos.

## 2. Conectarte desde tu notebook (Linux Mint)

AirGPU usa **Moonlight** o **Parsec**. Seguí las instrucciones de conexión que te muestra AirGPU para el cliente que elijas.

- **Moonlight** (recomendado, gratis). En una terminal:
  `flatpak install flathub com.moonlight_stream.Moonlight`
- **Parsec:** tiene app para Ubuntu y Mint (paquete `.deb` en parsec.app).

**Importante para la HP Stream:** configurá el cliente en **1280×720 y 30 FPS**. A más resolución, tu notebook probablemente no llegue a decodificar el video y se va a trabar.

## 3. Instalar Unreal Engine 5.8 (una sola vez)

En la PC en la nube:

1. Abrí el navegador, entrá a epicgames.com, descargá el **Epic Games Launcher** e instalalo.
2. Iniciá sesión con tu cuenta de Epic.
3. Andá a **Unreal Engine → Biblioteca → "+"** (Engine Versions), elegí **5.8.x** y tocá **Instalar**.
   - En **Opciones**, desmarcá las plataformas de destino que no uses (Android, iOS, Linux) para ahorrar espacio.
   - La descarga lleva entre 30 minutos y 2 horas. Mientras tanto podés dejarla sola, pero la máquina se cobra igual.

## 4. Crear el proyecto vacío (una sola vez)

1. En el launcher, tocá **Iniciar** sobre Unreal Engine 5.8.
2. Elegí **Games → Blank** y dejá los ajustes así:
   - **Blueprint** (no C++).
   - **Contenido de inicio (Starter Content):** desactivado.
   - **Ubicación:** `C:\Unreal`
   - **Nombre:** `BuceoDemo`
3. Tocá **Crear**. La primera apertura compila shaders y tarda varios minutos.
4. Activá Python: menú **Edit → Plugins**, buscá **"Python Editor Script Plugin"**, marcalo si no está marcado y tocá **Restart Now**.
5. Cerrá Unreal.

## 5. Bajar la demo y ejecutar el script

1. En la PC en la nube, abrí claude.ai en el navegador, entrá a esta conversación y descargá **Buceo_Demo_Unreal.zip**.
2. Descomprimilo en `C:\` (queda `C:\Buceo_Demo_Unreal\...`).
3. Hacé doble clic en **`run_setup.bat`**.
   - Unreal se abre solo y arma todo: importa los edificios, crea los materiales, pone árboles, luminarias, sol y cielo, y guarda el nivel.
   - Van a aparecer barras de progreso. Tarda entre 10 y 30 minutos.
4. Cuando termina, el archivo `C:\Buceo_Demo_Unreal\setup_log.txt` termina con la palabra **DONE**.

## 6. Recorrer la demo

El nivel `Buceo_Demo` queda abierto y la cámara apunta a More Buceo.

- **Volar en el editor:** mantené apretado el **clic derecho** y mové con **W A S D**; **E** sube y **Q** baja. La **rueda del mouse**, con el clic derecho apretado, cambia la velocidad.
- **Modo juego:** apretá **Alt+P** o el botón verde ▶ Play. Te movés con **W A S D** y el mouse; **E** o **Espacio** para subir, **Q** o **C** para bajar. **Esc** para salir.

**Qué mirar y mandarme** (capturas de pantalla):
1. Una vista aérea general con las torres, la rambla y la playa.
2. Una vista a nivel de calle en Rivera.
3. La rambla.
4. Si se mueve fluido o con tirones. En el editor, el FPS se activa con el menú de la ventana ☰ → Show FPS.

## 7. Al terminar: apagar la máquina

En el panel de AirGPU, **detené (Stop) la Cloud PC**. Mientras está prendida, se cobra por hora.
El almacenamiento persistente se sigue cobrando por mes. Si ya no vas a seguir, borralo desde el panel.

---

## Si algo falla

- **Si el script falla:** mandame el contenido de `C:\Buceo_Demo_Unreal\setup_log.txt` (y una captura si hay un mensaje en pantalla). Lo corrijo, te paso un `setup_buceo.py` nuevo y volvés a hacer doble clic en `run_setup.bat`. El script se puede correr varias veces: rehace el nivel.
- **"Unreal Engine 5.8 not found":** instalaste en otra carpeta. Abrí `run_setup.bat` con el Bloc de notas y ajustá la ruta.
- **No pasa nada al abrir:** revisá que el plugin de Python esté activado (paso 4.4).
- **Plan B:** si el script se traba, instalamos Claude Code en la PC en la nube y lo conectamos al servidor MCP de Unreal, para que el agente haga la importación y corrija los errores solo.

## Costos de referencia (AirGPU)

| Concepto | Precio | Uso estimado | Subtotal |
|---|---|---|---|
| A10G | ~USD 1,05/h | 5–8 h (instalación + prueba) | USD 5–9 |
| Almacenamiento 150 GB | USD 10,50/mes | 1 mes | USD 10,50 |
| **Total** | | | **≈ USD 16–20** |

Los precios no incluyen impuestos. Verificalos en airgpu.com antes de pagar.
