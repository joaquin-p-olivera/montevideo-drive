# Fase 2: Buceo v2 (guía de la sesión)

Duración estimada: 1 hora de máquina, contando la descarga de assets de Fab si decidís agregarlos.

## Qué trae la v2

- La ortofoto real en el terreno y los techos, y el terreno hundido bajo calles y veredas (sin manchas).
- **Nanite** en edificios y terreno.
- Árboles con copa irregular y colores apagados por especie, **o árboles reales de Fab** si los agregás (opcional).
- **Autos estacionados** junto al cordón, en ~330 de los 903 lugares calculados. Son autos simples de cajas, o **autos de Fab** si los agregás (opcional).
- **Luminarias con luz real** (apagadas de día) y un script para pasar de **día a noche**.
- Objetos agrupados en pocas mallas, para que vaya más fluido, y exposición y niebla ajustadas.

## 1. Poner los archivos nuevos en la PC remota

1. Bajá **Buceo_update_v2.zip** desde claude.ai a la carpeta Descargas de la PC remota.
2. En `cmd`:
   ```
   powershell -command "Expand-Archive -Force '%USERPROFILE%\Downloads\Buceo_update_v2.zip' '%USERPROFILE%\Downloads\Buceo_Demo_Unreal\Buceo_Demo_Unreal'"
   ```

## 2. (Opcional) Agregar árboles y autos de Fab

Podés saltear este paso la primera vez: el script usa los objetos simples.

1. Abrí la demo (ver el paso 4) y en Unreal abrí **Fab**: menú **Window → Fab**, o el botón **Fab** del Content Drawer.
2. Filtrá por **Free** y buscá:
   - **Árboles:** "tree" o "Megascans tree". Elegí 2 a 4 árboles de hoja ancha (arce, fresno, plátano, tilo) y tocá **Add to Project** en cada uno.
   - **Autos:** "car" o "vehicle". Elegí 2 a 4 autos de pasajeros y tocá **Add to Project**.
3. Esperá a que terminen de descargarse y cerrá Unreal.

El script encuentra solo cualquier malla cuyo nombre contenga *tree, maple, ash, oak…* o *car, vehicle, sedan…*. Si después ves que eligió una pieza rara (por ejemplo, una rama suelta), avisame y lo ajusto.

## 3. Correr la v2 (Unreal abre, construye y se cierra solo)

```
for /f "delims=" %f in ('where /r "%USERPROFILE%" BuceoDemo.uproject') do start "" "%USERPROFILE%\Epic Games\UE_5.8\Engine\Binaries\Win64\UnrealEditor.exe" "%f" -ExecutePythonScript="%USERPROFILE%\Downloads\Buceo_Demo_Unreal\Buceo_Demo_Unreal\setup_v2.py"
```

Cuando se cierre, revisá el log:
```
type "%USERPROFILE%\Downloads\Buceo_Demo_Unreal\Buceo_Demo_Unreal\setup_v2_log.txt"
```

Cada parte figura como `STEP OK` o `STEP FAIL`. Si hay algún FAIL, pegame el log completo: las demás partes igual quedaron hechas.

## 4. Abrir la demo

```
for /f "delims=" %f in ('where /r "%USERPROFILE%" BuceoDemo.uproject') do start "" "%USERPROFILE%\Epic Games\UE_5.8\Engine\Binaries\Win64\UnrealEditor.exe" "%f" /Game/Buceo/Maps/Buceo_Demo
```

La primera vez compila shaders y Nanite: dale unos minutos.

## 5. Pasar de día a noche

Con la demo abierta: **Tools → Execute Python Script…** → elegí `toggle_night.py` en la carpeta del paquete. Correrlo de nuevo vuelve al día.

## 6. Qué mandarme

- Capturas: vista aérea, calle con autos, rambla, y una de noche.
- El FPS: escribí `stat fps` en la consola de abajo.
- El log si hubo algún `STEP FAIL`.

Al terminar, apagá la máquina en app.airgpu.com.
