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

## Pruebas contra la API

`api/prueba_api.py` hace las mismas llamadas que la app contra la API de la demo, flujo por flujo, sin emulador. Crea dos cuentas de prueba ya confirmadas (`prueba.artista.*@artistica.test` y `prueba.cliente.*@artistica.test`) con la API de administración de Supabase, así que necesita la service key de `backend/.env`. Nunca imprime llaves ni tokens.

```sh
python3 -I e2e/api/prueba_api.py .env ../backend/.env          # todos los flujos
python3 -I e2e/api/prueba_api.py .env ../backend/.env f03 f06  # algunos
```

Corre desde `mobile/`. Flujos: `f01` (cuenta y perfil), `f03` (subir imagen y publicar), `f04` (Explorar y búsqueda), `f05` (me gusta y seguir), `f06` (comentarios), `f08` (perfil de un artista, seguir y seguidores), `f09` (servicios del artista), `f10` (onboarding), `f11` (consulta y chat), `f12` (encargo completo con pagos), `f13` (evento con fecha, lugar, anticipo y saldo), `f14` (obra disponible: La quiero y despacho), `f15` (contraoferta, rechazo, cancelación, listas de pedidos y disputa), `metricas` (vistas y panel del artista), `similares` (obras con estilo parecido) y `reportes` (reportar contenido y miniaturas). Las cuentas y los ids quedan en `api/estado.json`, ignorado por git, y se reusan en la siguiente corrida.

## Auditorías

Se corren desde `mobile/`, sin emulador, antes de cada entrega:

```sh
python3 e2e/auditoria/etiquetas.py src   # botones sin nombre o sin rol, y campos sin etiqueta
node e2e/auditoria/contraste.js          # contraste WCAG de los colores de texto
```

`etiquetas.py` es una revisión aproximada del JSX. Un `useRef<TextInput>` aparece como falso positivo.
