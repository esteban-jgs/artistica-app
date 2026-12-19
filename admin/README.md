# Panel de moderación

Cliente web para el rol de administración (Maestro §3, "Admin / Moderador"): reportes de personas y de la IA, disputas y pagos con error. Usa los endpoints `/api/v1/moderacion/*`, que solo responden a perfiles con rol `admin`. Vite + React + TypeScript, sin nada nativo.

Por ahora corre solo en local. No está publicado.

## Correr

```sh
cd admin
cp .env.example .env.local   # mismos valores publicos que mobile/.env
npm install
npm run dev                  # http://localhost:5174
```

Se ingresa con una cuenta de rol `admin` (la del equipo es `admin@artistica.test`; la contraseña no va en el repositorio). Una cuenta sin ese rol entra a Supabase pero el panel la saca con un aviso.

El navegador llama a `/api` del mismo origen y Vite lo reenvía a la API (`VITE_API_URL`). Por eso funciona en local aunque la API no tenga CORS. Para publicarlo hace falta CORS para el dominio del panel (P11) o servirlo desde el mismo dominio que la API.

```sh
npm run typecheck   # tipos
npm run build       # tipos y build en dist/, con la politica de contenido en el HTML
```

## Pantallas

| Pantalla | Estado |
|---|---|
| Ingresar | Lista. Solo cuentas `admin` |
| Inicio | Lista. Cuántos reportes, disputas y pagos con error hay; cada recuadro carga por su cuenta |
| Reportes | Lista: filtros por estado y origen, detalle, descartar o retirar con nota. Muestra la obra o la publicación reportada, y en una posible copia el original y la copia lado a lado. Comentarios, servicios, perfiles e imágenes sueltas dicen "Aún no disponible" hasta E11 |
| Disputas | Lista: pedido, cobros, entregas, chat completo y resolver (completado o cancelado, con devoluciones por cobro) |
| Pagos con error | Lista, solo lectura |
| Analítica | Lista: período (7, 30, 90 días, un año o a medida), indicadores, consultas, pedidos y cobrado por día, pedidos por estado y por tipo, consultas por provincia, día de la semana y hora, categorías y artistas destacados, y descarga del CSV de pedidos |
| Cuentas | Aún no disponible: falta buscar, suspender y reactivar cuentas en la API |

## Cómo está hecho

- **Fallas aisladas.** Cada sección tiene su propio límite de error y su propia consulta: si una falla, muestra el error con "Reintentar" y el resto de la pantalla sigue. Un error nunca se muestra como lista vacía.
- **Sesión.** Vive en `sessionStorage` (se borra al cerrar la pestaña), se cierra tras 30 minutos sin actividad y con un 401. Al salir se vacía todo lo cargado. `localStorage` solo guarda el tema.
- **Rutas.** Los ids que vienen de la URL se validan como UUID antes de llamar a la API, y ningún segmento variable puede cambiar a qué endpoint se llama. Después de ingresar solo se vuelve a rutas internas.
- **Contenido.** React escapa todo el texto de las personas; no hay HTML crudo. Las imágenes solo se muestran si son `https` de la propia Supabase. El build lleva una política de contenido (CSP) que solo permite scripts propios y conexiones a la API y a Supabase; el servidor local manda `X-Frame-Options`, `nosniff` y `no-referrer`.
- **Acciones.** Retirar y resolver piden confirmación en un diálogo nativo con el foco en Cancelar. Con algo escrito sin guardar, salir de la pantalla o elegir otro reporte avisa. Los botones se desactivan mientras la solicitud está en curso.
- **Formularios.** Validan al perder el foco y al enviar, el error se va al corregir, los montos solo aceptan dígitos y no pueden pasar de lo cobrado.
- **Accesibilidad.** Enlace para saltar al contenido, foco visible, etiquetas en todos los campos, estados por texto además de color, contraste WCAG AA en tema claro y oscuro (el peor caso es 4,78:1), tema claro, oscuro o el del sistema, y movimiento reducido.
