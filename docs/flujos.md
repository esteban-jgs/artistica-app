# Flujos de ArtísTica

Cada flujo sigue un proceso completo de punta a punta, de lo que toca la persona en la app a lo que responde la API, para que no se escapen los detalles que aparecen solo al recorrerlo entero. Sirve para tres cosas: encontrar huecos antes de integrar, repartir el trabajo entre `mobile/` y `backend/`, y escribir la prueba de punta a punta de cada flujo con capturas.

## Cómo se lee un flujo

| Campo | Qué dice |
|---|---|
| Quién | Rol que lo hace: público, artista, cualquiera con sesión |
| Pasos | Lo que hace la persona y la llamada a la API que dispara |
| Reglas | Lo que el backend acepta o rechaza, con su código de respuesta |
| Casos borde | Lo que puede salir mal y cómo tiene que reaccionar la app |
| Estado | Backend, app y prueba de punta a punta, cada uno por separado. "API: sí" quiere decir que `mobile/e2e/api/prueba_api.py` lo recorre contra la API real; la prueba en la app con Maestro viene después |
| Huecos | Lo que falta, con quién lo resuelve |

## Índice

| # | Flujo | Backend | App | Prueba |
|---|---|---|---|---|
| F01 | Crear cuenta, ingresar y recuperar contraseña | Listo | Conectado | API: sí |
| F02 | Editar perfil y activar perfil de artista | Listo | Conectado | API: sí |
| F03 | Subir imagen y publicar | Listo | Conectado, sin probar | API: sí |
| F04 | Ver Seguidos y Explorar | Listo | Conectado, sin ver en la app | API: sí |
| F05 | Me gusta y guardados | Me gusta listo; guardados no existe | Local | API: sí |
| F06 | Comentar, responder y borrar comentarios | Listo | Conectado, sin ver en la app | API: sí |
| F07 | Seguir a un artista y ver seguidores | Listo | Conectado, sin ver en la app | API: sí |
| F08 | Ver el perfil de un artista: obras, servicios y publicaciones | Listo | Conectado, sin ver en la app | API: sí |
| F09 | El artista crea servicios y obras | Listo | Conectado, sin ver en la app | API: sí |
| F10 | Onboarding de cobro del artista | Listo; en la demo se completa con una página de la API (lote 12) | Conectado, sin ver en la app | API: sí |
| F11 | Consulta y chat | Listo | Conectado, sin ver en la app | API: sí |
| F12 | Encargo: cotizar, anticipo, vista previa, saldo, aprobar y entrega final | Listo y probado contra la API | Conectado, sin ver en la app | API: sí |
| F13 | Evento: reservar fecha, anticipo y saldo | Listo; los pagos fallan (E9) | Conectado, sin ver en la app | API: cotizar sí, pagos bloqueados por E9 |
| F14 | Obra disponible: "La quiero" y despacho | Listo; el 3DS falla (E9) | Conectado, sin ver en la app | API: sí, salvo el 3DS |
| F15 | Cancelar un pedido y abrir disputa | Listo | Conectado, sin ver en la app | API: sí |
| F16 | Reseña al terminar un pedido | Falta el endpoint | Datos de prueba | No |
| F17 | Reportar contenido | Listo | Conectado, sin ver en la app | API: sí |
| F18 | Cerrar sesión y borrar cuenta | Borrar cuenta no existe | Cerrar sesión conectado | No |

Detallados por ahora: F03, F06, F11 y F12. El resto se completa con el mismo formato.

## F03 Subir imagen y publicar

**Quién:** artista. El público no publica: `POST /publicaciones` responde 403.

**Pasos**

1. La persona elige una foto de la galería o la saca con la cámara.
2. La app la prepara: JPEG, lado mayor de 2048 px como máximo y menos de 5 MB.
3. `POST /medios` con `content_type` y `tamano_bytes`. Devuelve `medio_id`, `url_subida`, `token` y `expira_en`.
4. La app sube el archivo a `url_subida` con el token. Va directo a Supabase Storage, sin pasar por la API.
5. `POST /medios/{medio_id}/confirmar`. Recién ahí el medio existe (D12).
6. `POST /publicaciones` con `texto` y `medios: [medio_id]`, y opcionalmente `obra_id`.
7. La publicación aparece primera en el perfil propio y en Seguidos de quienes siguen al artista.

**Reglas**

| Regla | Respuesta |
|---|---|
| Solo JPEG, PNG o WebP | 422 |
| Hasta 5 MB por archivo (`MEDIO_TAMANO_MAXIMO_BYTES`) | 422 |
| Hasta 10 medios por publicación | 422 |
| Hasta 20 medios subidos sin usar por cuenta | 429 |
| Texto obligatorio, de 1 a 2000 caracteres | 422 |
| Solo artistas | 403 |

**Casos borde**

| Caso | Qué hace la app |
|---|---|
| La URL de subida venció antes de terminar | Pide otra con `POST /medios` y reintenta, sin que la persona elija la foto de nuevo |
| Se corta la conexión a mitad de la subida | Muestra reintentar; la foto elegida no se pierde |
| La persona cierra la pantalla después de subir y antes de publicar | El medio queda sin usar y cuenta para el límite de 20 |
| `miniatura_url` vuelve nula (hasta el lote 11) | Muestra `url` |
| Foto de la cámara de más de 5 MB | Se redimensiona en el paso 2, nunca se le muestra el error 422 a la persona |

**Huecos**

| Hueco | Quién |
|---|---|
| ~~La app ofrecía publicar a cualquiera~~. Ahora quien no es artista ve una invitación a activar su perfil | Hecho en la app, falta probar con la API |
| ~~La app dejaba publicar sin texto~~. Ahora lo pide antes de habilitar Publicar | Hecho en la app, falta probar con la API |
| El formulario tiene "categoría" y "abierto a comisiones", pero la publicación del backend no guarda ninguno de los dos. Hay que decidir: la categoría sale del perfil o de la obra, y "abierto a comisiones" sale de si el artista tiene servicios activos | Brian y Esteban |
| ~~La app no redimensionaba ni medía el archivo~~. Ahora lo pasa a JPEG de 2048 px como máximo y lo mide antes de pedir la URL; si la publicación falla después de subir, el reintento no vuelve a subir la foto | Hecho en la app, falta probar con la API |
| La subida a Supabase Storage nunca se probó de punta a punta (P1, DT20) | Esteban |

## F06 Comentar, responder y borrar comentarios

**Quién:** cualquiera con sesión comenta, responde y da me gusta. Los listados son públicos.

**Pasos**

1. Desde la tarjeta de una publicación, la persona abre los comentarios.
2. `GET /publicaciones/{id}/comentarios`, paginado por cursor. Cada comentario trae sus primeras respuestas y `respuestas_total`.
3. Para ver el resto de las respuestas: `GET /comentarios/{id}/respuestas`.
4. Comentar: `POST /publicaciones/{id}/comentarios` con `texto`. Responder: el mismo endpoint con `respuesta_a`.
5. Me gusta: `PUT` o `DELETE /comentarios/{id}/me-gusta`.
6. Borrar: `DELETE /comentarios/{id}`.

**Reglas**

| Regla | Respuesta |
|---|---|
| Texto de 1 a 1000 caracteres | 422 |
| Un teléfono o "WhatsApp" en el texto se rechaza, igual que en el perfil | 422 |
| Las respuestas tienen un solo nivel, como en Instagram: responder a una respuesta cuelga del comentario de primer nivel y etiqueta a quien se le responde | El nivel lo resuelve el backend; la etiqueta, ver huecos |
| Borra el autor del comentario o el artista dueño de la publicación (`puede_borrar`) | 403 para cualquier otra persona |
| Borrar un comentario borra también sus respuestas | Lo resuelve el backend |

**Casos borde**

| Caso | Qué hace la app |
|---|---|
| Borrar un comentario que tiene respuestas | La confirmación avisa que también se borran las N respuestas |
| El texto tiene un teléfono | Muestra el motivo del 422 debajo del campo, sin perder lo escrito |
| El comentario ya fue borrado por otra persona | El 404 lo quita de la lista sin mostrar error |
| Comentar sin sesión | Lleva a ingresar |

**Huecos**

| Hueco | Quién |
|---|---|
| Etiqueta al responder. El backend guarda a quién se respondía (el autor del comentario respondido, que ya tiene cargado al validar `respuesta_a`) en una columna anulable, y la respuesta suma `respondiendo_a: { handle, nombre }`. Así la etiqueta sobrevive a un cambio de handle y sirve para notificar más adelante. Mientras tanto, la app escribe `@handle` al principio del texto | Esteban; la app, Brian |
| ~~Un handle podía contener un teléfono~~. Resuelto en el lote 12: `normalizar_handle` lo rechaza | Hecho |
| La respuesta no dice si quien mira puede borrar cada comentario. La app lo puede deducir comparando su `handle` con el del autor y con el del artista de la publicación, pero un campo `puedo_borrar` evita duplicar la regla | Esteban, opcional |
| ~~La pantalla mostraba los mismos comentarios en todas las publicaciones~~. Ahora recibe el id | Hecho en la app |
| ~~La app no permitía borrar, dar me gusta, ver más respuestas ni cargar más comentarios~~. Ahora sí; borrar aparece para el autor y para el artista de la publicación, y avisa cuántas respuestas se van con el comentario | Hecho en la app |
| ~~El contador de la tarjeta no se actualizaba~~. Ahora suma y resta en los feeds cargados | Hecho en la app |
| Moderación no puede borrar comentarios hasta el lote 11 | Esteban |
| No hay edición de comentarios. Propuesta: fuera del MVP | Decidir |

## F11 Consulta y chat

**Quién:** cualquiera con sesión abre una consulta con un artista. Después conversan los dos.

**Pasos**

1. Desde una publicación, una obra, un servicio o el perfil del artista, la persona toca "Solicitar comisión" y describe su idea. Puede sumar un presupuesto y una fecha deseada.
2. `POST /consultas` con `artista_id`, `texto` y, como mucho, una referencia: `servicio_id` u `obra_id`. Devuelve la consulta con su primer mensaje.
3. La bandeja: `GET /consultas`, paginada y ordenada por el último mensaje, con el último mensaje de cada una.
4. El indicador de no leídos de la pestaña Mensajes: `GET /consultas/no-leidos`, que devuelve cuántas consultas y cuántos mensajes hay sin leer.
5. Al abrir el chat: `GET /consultas/{id}/mensajes` para el historial y `PUT /consultas/{id}/leido`.
6. Con el chat abierto, la app pide cada pocos segundos `GET /consultas/{id}/mensajes/nuevos?cursor=` con el cursor de su último mensaje (D21; no hay tiempo real).
7. Enviar: `POST /consultas/{id}/mensajes`.
8. Si no hay acuerdo antes de cotizar, cualquiera de los dos la descarta: `POST /consultas/{id}/descartar`.
9. El artista cotiza desde el chat y empieza F12.

**Reglas**

| Regla | Respuesta |
|---|---|
| El destino tiene que ser artista, y no se puede consultar a uno mismo | 404 o 409 |
| Referencia a un servicio o a una obra, nunca a los dos | 422 |
| El servicio tiene que estar activo y la obra sin vender | 409 |
| Texto de 1 a 2000 caracteres, en la consulta y en cada mensaje | 422 |
| Una cuenta de menos de 7 días abre hasta 5 consultas cada 24 horas | 429 |
| Repetir una consulta en curso con el mismo artista y la misma referencia no crea otra: agrega el mensaje a la que ya existe | 201 con la consulta existente |
| Un teléfono, "WhatsApp" o "SINPE" en el chat no se bloquea: el mensaje lleva `aviso_contacto` y un `aviso` que ven los dos | 201 |
| Solo se descarta una consulta abierta; una cotizada se cierra rechazando la cotización (F12) | 409 |
| No hay adjuntos en el chat ni mensajes libres entre artistas en el MVP (D21) | No aplica |

**Casos borde**

| Caso | Qué hace la app |
|---|---|
| Llega al límite de 5 consultas | Muestra el motivo del 429 y cuándo puede volver a intentar |
| Ya tenía una consulta en curso con ese artista | Abre esa conversación, no una nueva |
| La consulta fue descartada por el otro lado | El chat queda de solo lectura con el motivo |
| Se pierde la conexión con el chat abierto | La consulta periódica sigue desde el último cursor, sin duplicar ni perder mensajes |
| La app vuelve de segundo plano | Pide los nuevos y actualiza el conteo de no leídos |

**Huecos**

| Hueco | Quién |
|---|---|
| ~~`POST /consultas` pide `artista_id` y ninguna respuesta lo exponía~~. Resuelto en el lote 12: perfiles, publicaciones, obras y servicios devuelven el id del artista | Hecho |
| La app adjunta la imagen de la publicación como referencia, pero una consulta no puede referenciar una publicación, solo un servicio o una obra, y no hay adjuntos. Opciones: que la publicación lleve su `obra_id` cuando muestra una obra, o sumar `publicacion_id` a la consulta | Brian y Esteban |
| ~~El chat mostraba imágenes~~. El chat real no las muestra; la demo las conserva | Hecho en la app |
| Cualquiera puede consultar a cualquier artista, aunque tenga la "ficha de comisión" cerrada en la app: el backend no conoce ese estado. Se resuelve junto con lo de la ficha en F03 | Brian y Esteban |
| La app no pide presupuesto a propósito, para no anclar el precio a la baja; la fecha deseada tampoco se pide por ahora | Decidido |
| ~~La app no permitía descartar, ni tenía la consulta periódica, ni marcaba como leído~~. Ahora sí | Hecho en la app |
| ~~El aviso de contacto lo calculaba solo la app~~. El chat real muestra el `aviso` del servidor en cada mensaje; la copia local queda solo como aviso mientras se escribe | Hecho en la app |

## F12 Encargo completo

**Quién:** un cliente (cualquiera con sesión) y un artista con el onboarding de cobro completo (F10).

**Pasos**

| # | Quién | Acción | Llamada | Estado del pedido |
|---|---|---|---|---|
| 1 | Cliente | Abre una consulta sobre un servicio, una obra o en general (F11) | `POST /consultas` | Todavía no hay pedido |
| 2 | Artista | Cotiza: descripción, monto total, porcentaje de anticipo y fecha estimada | `POST /consultas/{id}/cotizacion` con `tipo: encargo` | `cotizado` |
| 3 | Cliente | Acepta y paga el anticipo con su tarjeta (D23) | `POST /pedidos/{id}/anticipo` con `metodo_pago_id` | `anticipo_pagado` |
| 3b | Cliente | Si el banco pide 3DS: la app abre `url_autenticacion` y al volver verifica | `POST /cobros/{id}/verificar` | Igual que el paso 3 |
| 4 | Artista | Empieza a trabajar | `POST /pedidos/{id}/iniciar` | `en_proceso` |
| 5 | Artista | Sube la vista previa ya con marca de agua (F03, pasos 2 a 5) | `POST /pedidos/{id}/vistas-previas` con `medio_id` | Sigue `en_proceso` |
| 6 | Cliente | Ve la vista previa y autoriza el saldo | `POST /pedidos/{id}/saldo` | `vista_previa_entregada` |
| 7 | Cliente | Aprueba: se captura el saldo | `POST /pedidos/{id}/aprobar` | `saldo_pagado` |
| 8 | Artista | Sube el archivo final, al bucket privado: pide la URL, lo sube a Storage, lo confirma y lo registra. El registro devuelve el pedido con el archivo en `finales` | `POST /pedidos/{id}/entregables/subida`, `PUT` a Storage, `POST /medios/{id}/confirmar` y `POST /pedidos/{id}/entregables/final` | Igual |
| 9 | Cliente | Descarga el final con un enlace firmado de 10 minutos | `GET /pedidos/{id}/entregables/{id}/descarga` | Igual |
| 10 | Sistema | Si nadie abre disputa en 7 días, el pedido se completa solo | Barrido periódico | `completado` |

**Reglas**

| Regla | Respuesta |
|---|---|
| El anticipo va de 30 a 50 % (`ANTICIPO_PORCENTAJE_MINIMO` y `_MAXIMO`), y el pedido mínimo es de ₡2 500 | 422 |
| El artista tiene que poder cobrar antes del primer cobro | 409, `CobroNoHabilitado` |
| Cada paso solo lo hace su rol: el cliente paga y aprueba, el artista cotiza, inicia y entrega | 403 |
| Un paso fuera de orden | 409, `InvalidStateTransition` |
| La autorización del saldo vence a los 5 días si ONVO no informa otra cosa (D9). El cliente puede reautorizar durante 7 días más con el mismo endpoint; si no, el pedido se cancela y el anticipo queda para el artista (D27) | Lo resuelve el barrido |
| El cliente puede contraofertar antes de pagar | `PUT /pedidos/{id}/cotizacion` |

**Casos borde**

| Caso | Qué hace la app |
|---|---|
| Tarjeta rechazada (`resultado: rechazado`) | Muestra `mensaje` y deja probar otra tarjeta |
| El cliente abandona el 3DS a mitad | Al volver a la pantalla, verifica el cobro antes de ofrecer pagar de nuevo |
| La autorización del saldo venció | El pedido muestra "Volvé a autorizar el saldo" con el plazo que queda |
| El cliente no está conforme con la vista previa | Puede abrir disputa en `vista_previa_entregada` (F15) |
| La app se cierra después de pagar y antes de ver la respuesta | Al abrir el pedido, `GET /pedidos/{id}` trae el estado real del cobro |

**Huecos**

| Hueco | Quién |
|---|---|
| ~~Con la pasarela simulada ningún artista completaba el onboarding~~. Resuelto en el lote 12: `url_onboarding` y `url_autenticacion` abren páginas de demo de la propia API, y tras un reinicio la pasarela simulada recupera las cuentas | Hecho |
| ~~La consulta del paso 1 pedía un `artista_id` que nadie exponía~~. Resuelto en el lote 12 | Hecho |
| La cotización de la app tiene "revisiones incluidas", que el backend no guarda. Decidir si se agrega o se quita de la app | Brian y Esteban |
| La app junta estados que el backend separa: `anticipo_pagado` con `en_proceso`, y `vista_previa_entregada` con `saldo_pagado`. Al conectar hay que mapear los nueve estados, incluidos `rechazado`, `cancelado` y `en_disputa` | Brian |
| La app no tiene el paso "Empezar a trabajar" (4), ni la contraoferta, ni la subida y descarga del archivo final (8 y 9) | Brian |
| La reseña al final no tiene endpoint, aunque existe la tabla `resenas` (F16) | Esteban |
| El formulario de tarjeta no existe: hay que tokenizar contra ONVO, o en la demo mandar `medio_falso_3ds` y `medio_falso_rechazado` de la pasarela simulada | Brian |

## Pruebas de punta a punta

Cada flujo tiene una prueba en `mobile/e2e/` escrita con Maestro, que maneja la app instalada en el emulador como lo haría una persona y saca capturas en cada paso. Mientras no haya backend desplegado, las pruebas recorren la app con la cuenta de la demo; cuando esté, se suman las variantes conectadas.
