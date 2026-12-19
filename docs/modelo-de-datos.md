# Modelo de datos

## Criterios generales

Los datos viven en PostgreSQL 15, administrado por Supabase, en 22 tablas. Todas tienen activa la seguridad a nivel de filas y ninguna tiene políticas que permitan el acceso, de modo que ni la aplicación ni el panel de moderación pueden leer la base directamente: toda operación pasa por la API, que es la única que entra con una credencial de servicio y donde vive toda la autorización.

Cada fila se identifica con un UUID, y todas las tablas registran su fecha de creación y de última modificación. Las fechas se guardan en tiempo universal y se convierten a la hora de Costa Rica solo al consultarlas. Los montos se guardan como decimales exactos en colones, nunca como números de punto flotante. El contenido que una persona publica no se borra físicamente: se marca con una fecha de borrado, para conservar la trazabilidad de una disputa o de una decisión de moderación.

La base no guarda ningún saldo. ArtísTica no custodia dinero, así que lo cobrado, lo devuelto y la tarifa de servicio se calculan a partir de un registro contable que solo admite filas nuevas y nunca se modifica.

## Tablas por área

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| Perfiles | Cada persona registrada, sea cliente, artista o moderador | Nombre de usuario único, nombre, biografía, provincia, categorías, rol, plan, verificación, estado del registro en la pasarela, foto, suspensión y fecha de borrado de la cuenta |
| Seguimientos | Quién sigue a quién | Seguidor y seguido |
| Obras | Las piezas de la galería de un artista, en exhibición o disponibles para comprar | Título, descripción, estado, precio opcional, categorías, vector de estilo y huella de la imagen |
| Servicios | Los paquetes con precio que ofrece un artista | Título, descripción, precio base, tipo (encargo o evento) y si está activo |
| Publicaciones | Lo que aparece en los feeds | Texto, obra opcional e índice de búsqueda en español |
| Medios | Cada imagen subida al almacenamiento | Propietario, obra o publicación a la que pertenece, ruta, miniatura, depósito público o privado, tamaño y estado del procesamiento |
| Comentarios | Comentarios en publicaciones, con un nivel de respuestas | Autor, texto, comentario del que cuelga y persona a la que se responde |
| Reacciones y me gusta en comentarios | Los me gusta | Persona y publicación o comentario |
| Vistas | Una vista por persona, publicación y día | Persona, publicación y día |

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| Consultas | La conversación que abre un cliente con un artista, sobre un servicio, una obra o en general | Cliente, artista, referencia, estado, presupuesto y fecha deseada, y marcas de lectura de cada lado |
| Mensajes | Cada mensaje del chat de una consulta | Remitente, texto y aviso de contacto fuera de la plataforma |
| Pedidos | La transacción, de tipo encargo, evento u obra disponible | Consulta de origen, cliente, artista, tipo, estado, monto total, tarifa congelada, porcentaje de anticipo, fecha y lugar del evento, guía de envío y fin del plazo de disputa |
| Cobros | Cada hito de pago de un pedido | Tipo (anticipo, saldo o total), estado, monto, monto devuelto, referencia en la pasarela, vencimiento de la autorización e intentos |
| Entregables | Vistas previas y archivo final de un encargo | Pedido, medio y tipo |
| Disputas | Los desacuerdos sobre un pedido | Quién la abrió, motivo, estado, resolución y quién la resolvió |
| Reseñas | La calificación que se dan las partes al terminar un pedido | Pedido, autor, destinatario, calificación de 1 a 5 y texto |

| Tabla | Qué guarda | Datos principales |
|---|---|---|
| Registro contable | Una fila por cada captura y cada devolución confirmada por la pasarela | Pedido, cobro, artista, tipo de movimiento, monto bruto, tarifa de servicio y fecha en que ocurrió |
| Eventos de la pasarela | Los avisos que envía la pasarela, guardados una sola vez | Proveedor, identificador externo, tipo, contenido, fecha de proceso, error e intentos |
| Reportes | Lo que una persona o la IA marcó para revisión | Quién reportó (vacío si fue la IA), tipo y elemento reportado, motivo y estado |
| Acciones de moderación | Cada decisión de moderación | Moderador, elemento, acción y nota |
| Trabajos | La cola de procesos en segundo plano: miniaturas y análisis con IA | Tipo, datos, estado, intentos y momento en que puede volver a intentarse |

## Relaciones principales

El perfil es el centro del modelo: de él cuelgan las obras, los servicios, las publicaciones, los medios, los comentarios, los seguimientos y las dos puntas de cada consulta y cada pedido. Una publicación puede mostrar una obra, y tanto las obras como las publicaciones reúnen sus imágenes en la tabla de medios.

![Figura 1: Personas y contenido](imagenes/modelo_personas.png)

![Figura 2: Contratación](imagenes/modelo_contratacion.png)

![Figura 3: Dinero, moderación y operación](imagenes/modelo_operacion.png)

La contratación sigue siempre el mismo camino. Una consulta reúne a un cliente y a un artista, y todos sus mensajes cuelgan de ella. Un pedido nace siempre de una consulta y se divide en cobros: un anticipo y un saldo en encargos y eventos, o un cobro total en una obra disponible. Cada captura y cada devolución confirmadas generan una fila en el registro contable. Las vistas previas, el archivo final, las disputas y las reseñas cuelgan del pedido.

Los reportes y las acciones de moderación apuntan a un elemento de cualquier tipo mediante su tipo y su identificador, lo que permite reportar con una sola tabla una publicación, un comentario, una obra, un servicio, un perfil o una imagen.

## Decisiones de modelado

La consulta es una tabla aparte y no el primer estado del pedido. Así, las conversaciones que nunca terminan en un pedido se pueden contar, que es lo que permite medir la conversión de consulta a encargo, y la compra directa de una obra disponible, que no tiene negociación previa, usa el mismo motor de pedidos sin saltarse estados.

Los tres tipos de pedido comparten una sola tabla y una sola máquina de estados; lo que cambia entre ellos son los cobros que generan. La tarifa de servicio se congela en el pedido al crearlo, de modo que un cambio de plan del artista no altera lo que ya se acordó.

Borrar una cuenta no elimina la fila del perfil. Se vacían sus datos personales, se le asigna un nombre de usuario anónimo y se guarda la fecha del borrado, mientras que los pedidos, los cobros y el registro contable que la referencian quedan intactos. Así la contabilidad sigue cuadrando y las reseñas que la otra parte recibió no desaparecen, sin que quede ningún dato que identifique a la persona.

Para la IA, cada obra guarda un vector de 1536 dimensiones que representa su estilo, con un índice que permite buscar obras parecidas de forma eficiente, y una huella perceptual de su imagen que permite detectar la misma imagen subida por cuentas distintas. Las publicaciones guardan un índice de texto en español para la búsqueda.

Los diagramas se generan desde los modelos con `docs/herramientas/diagrama_modelo.py`.
