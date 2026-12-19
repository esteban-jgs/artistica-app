# Cómo se trabaja en ArtísTica

## Áreas

| Carpeta | Responsable |
|---|---|
| `backend/` | Esteban |
| `mobile/` y `admin/` | Brian |

Quien trabaja en `backend/` no toca `mobile/` ni `admin/`, y al revés. La app y el panel consumen la API: nunca leen tablas de Supabase directamente.

## Ramas

Nadie hace commit directo en `main`. Cada cambio va en una rama `tipo/descripcion-corta` que sale de `main` y entra por pull request. Ejemplos: `feat/mobile-multipost`, `fix/worker-arranque`.

## Commits y pull requests

- Commits en formato convencional y en español: `tipo(alcance): descripcion`. Tipos: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `design`. Alcances: `backend`, `mobile`, `admin`, `docs`, `ci`.
- Los pull requests van con la plantilla y un título en el mismo formato.
- Se fusionan con merge commit, así que cada commit de la rama tiene que tener sentido por sí solo.
- La documentación que el cambio afecta se actualiza en el mismo pull request.

## Estilo

- Código e identificadores con los términos del dominio: encargo, consulta, pedido, cobro, obra. Comentarios en español.
- Sin guiones largos ni medios en comentarios, commits y documentación. La integración continua lo revisa.
