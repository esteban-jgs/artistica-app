# Pruebas de punta a punta

Cada archivo `Fxx-*.yaml` recorre un flujo de `docs/flujos.md` con [Maestro](https://maestro.mobile.dev), sobre la app instalada en un emulador, y saca capturas en `e2e/capturas/` (ignoradas por git).

## Preparar una vez

1. Instalar Maestro (necesita Java 17) y sumar `~/.maestro/bin` al PATH.
2. Compilar e instalar el cliente de desarrollo: `npx expo run:android --no-bundler`. Hay que repetirlo cuando se agrega una dependencia nativa.

## Dónde correrlo

Emulador, compilación de Gradle y Metro juntos piden mucha memoria. De más liviano a más pesado:

1. **Teléfono Android por USB** con la depuración USB activada. No hay emulador, y Maestro lo maneja igual por adb.
2. **Emulador sin ventana y con menos memoria**:
   `emulator -avd Medium_Phone -no-window -no-audio -memory 2048 -gpu swiftshader_indirect`
   Las capturas de Maestro salen igual, porque no dependen de la ventana.
3. Emulador con ventana. Conviene compilar primero con el emulador apagado y encenderlo después.

La compilación del cliente de desarrollo es lo más pesado y se hace una sola vez. Después alcanza con Metro.

## Correr

```sh
# Emulador encendido, y en otra terminal Metro: npx expo start
adb reverse tcp:8081 tcp:8081
cd e2e
maestro test F01-ingresar-demo.yaml   # un flujo
maestro test .                        # todos
```

`subflujos/` tiene los pasos que comparten varios flujos, como abrir la app conectada a Metro o ingresar con la cuenta de la demo.

## Capturas del manual de usuario

`manual/` saca las capturas de `docs/ArtisTica_Manual_Usuario.md` con las cuentas reales de la demo (las de `api/semilla.json`). Solo miran: no pagan, no publican ni envían nada, así los encargos de la demo quedan intactos. El correo y la clave llegan por `-e`:

```sh
maestro test -e CORREO=... -e CLAVE=... manual/M1-cliente.yaml   # Andrea: bienvenida, inicio, comentarios, reporte, perfil y chat
maestro test -e CORREO=... -e CLAVE=... manual/M1b-cliente-encargo.yaml  # Andrea: encargo, pago y editar perfil
maestro test -e CORREO=... -e CLAVE=... manual/M2-artista.yaml   # Valeria: atajo, publicar, servicios, métricas y plan
maestro test -e CORREO=... -e CLAVE=... manual/M3-cotizar.yaml   # Diego: cotizar desde el chat
```

Las capturas quedan en la carpeta de resultados de Maestro (`~/.maestro/tests/<fecha>/<flujo>/takeScreenshot/`). En modo desarrollo la app a veces se cierra al arrancar: los flujos abren la app una sola vez y conviene reintentarlos si fallan en "Crear mi cuenta".

## Pruebas contra la API

`api/prueba_api.py` hace las mismas llamadas que la app contra la API de la demo, flujo por flujo, sin emulador. Crea dos cuentas de prueba ya confirmadas (`prueba.artista.*@artistica.test` y `prueba.cliente.*@artistica.test`) con la API de administración de Supabase, así que necesita la service key de `backend/.env.demo`. Nunca imprime llaves ni tokens.

```sh
python3 -I e2e/api/prueba_api.py .env ../backend/.env.demo          # todos los flujos
python3 -I e2e/api/prueba_api.py .env ../backend/.env.demo f03 f06  # algunos
```

Corre desde `mobile/`. Flujos: `f01` (cuenta y perfil), `f03` (subir imagen y publicar), `f04` (Explorar y búsqueda), `f05` (me gusta y seguir), `f06` (comentarios), `f08` (perfil de un artista, seguir y seguidores), `f09` (servicios del artista), `f10` (onboarding), `f11` (consulta y chat), `f12` (encargo completo con pagos), `f13` (evento con fecha, lugar, anticipo y saldo), `f14` (obra disponible: La quiero y despacho), `f15` (contraoferta, rechazo, cancelación, listas de pedidos y disputa), `metricas` (vistas y panel del artista), `similares` (obras con estilo parecido) y `reportes` (reportar contenido y miniaturas). Las cuentas y los ids quedan en `api/estado.json`, ignorado por git, y se reusan en la siguiente corrida.

## Datos para la demo

`api/semilla_demo.py` llena la base con lo que se muestra en la presentación, con las mismas llamadas que la app. Crea tres artistas (Valeria, ilustradora de anime en Estudio; Diego, fan art de League of Legends; Sofía, pintora de videojuegos) con servicios, obras y publicaciones, y una clienta (Andrea) que los sigue, comenta y deja tres conversaciones listas:

| Conversación | Cómo queda | Qué se muestra en vivo |
|---|---|---|
| Andrea y Valeria, dibujo de aniversario estilo Wuthering Waves | Encargo con anticipo pagado y vista previa entregada | Autorizar el saldo, aprobar y entregar el final |
| Andrea y Valeria, retratos anime en vivo | Evento del 12 de diciembre con la fecha reservada | Pagar el saldo antes del evento |
| Andrea y Diego, su gata como Yuumi | Chat sin cotizar | Cotizar desde el chat |

```sh
python3 -I e2e/api/semilla_demo.py .env ../backend/.env.demo                    # imagenes dibujadas por el script
python3 -I e2e/api/semilla_demo.py .env ../backend/.env.demo ~/fotos-de-prueba  # imagenes propias, en orden
```

Es reanudable: lo hecho y las cuentas (`demo.*@artistica.test`, con sus claves para ingresar) quedan en `api/semilla.json`, ignorado por git. Si se corta, volver a correrlo sigue donde quedó sin duplicar. Las imágenes pasan por Gemini (D37), así que solo imágenes de prueba; puede que algunas terminen marcadas en la cola de moderación.

Cada paso usa siempre la misma imagen de la carpeta, por su lugar en la lista (obras y publicaciones de cada artista, y al final la vista previa), así que retomar una corrida cortada no corre las imágenes. La corrida del 2026-11-11 sí quedó corrida, antes de este arreglo; `api/reparar_imagenes.py` la repara con la anon key y las cuentas de `semilla.json`:

```sh
python3 -I e2e/api/reparar_imagenes.py .env --simular   # muestra qué borra y con qué imagen lo rehace
python3 -I e2e/api/reparar_imagenes.py .env
```

## Casos para moderación

`api/casos_moderacion.py` deja casos reales para probar el panel de `admin/`, con las cuentas de la semilla (correrlo después de `semilla_demo.py`). Solo usa la anon key de `.env` y las cuentas de `api/semilla.json`, no la service key:

| Caso | Qué queda |
|---|---|
| Plagio | Sofía sube como suya una obra con la misma imagen que "Miku en otoño" de Valeria; el worker la marca como posible duplicado |
| Reportes de personas | Un comentario de Diego con acoso (reporta Sofía), otro con spam (reporta Valeria) y una publicación de Diego como posible IA (reporta Andrea) |
| Disputa | Andrea encarga un splash art a Diego, él pide un SINPE por fuera, entrega un boceto y ella abre la disputa con el anticipo cobrado y el saldo autorizado |

```sh
python3 -I e2e/api/casos_moderacion.py .env                  # usa ~/fotos-demo/01.jpg como original
python3 -I e2e/api/casos_moderacion.py .env otra/imagen.jpg
```

Es reanudable: lo hecho queda en `api/casos.json`, ignorado por git.

## Auditorías

Se corren desde `mobile/`, sin emulador, antes de cada entrega:

```sh
python3 e2e/auditoria/etiquetas.py src   # botones sin nombre o sin rol, y campos sin etiqueta
node e2e/auditoria/contraste.js          # contraste WCAG de los colores de texto
```

`etiquetas.py` es una revisión aproximada del JSX. Un `useRef<TextInput>` aparece como falso positivo.
