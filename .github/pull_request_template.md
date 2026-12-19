<!--
Titulo del PR: igual que un commit convencional. Se fusiona con merge commit,
asi que los commits de la rama tambien tienen que ser convencionales.
  tipo(alcance): descripcion en minusculas y sin punto final
  Ejemplo: feat(backend): maquina de estados de pedidos y cobros
Tipos: feat, fix, refactor, test, docs, chore, design
Alcances: backend, mobile, admin, docs, ci
-->

## Resumen

<!-- Que cambia y por que, en dos o tres lineas. El por que importa mas que el que. -->

## Area

- **Area:** <!-- backend / mobile / docs / infraestructura -->

## Cambios principales

<!-- Lista corta. Los cambios de puro formato no se listan. -->

-

## Decisiones tomadas

<!-- Lo que se decidio y no era obvio, con la razon. Si nada, borrar la seccion. -->

## Como se verifico

<!-- Salida literal de los comandos, no una afirmacion. Un criterio sin evidencia no esta cumplido. -->

```
```

## Lista de control

- [ ] El titulo sigue el formato de commit convencional.
- [ ] No toca el territorio de otra persona (`backend/` y `mobile/` no se cruzan).
- [ ] No sube secretos ni un `.env` real.
- [ ] El CI pasa.
- [ ] **Documentación** (`docs/`): actualizada, o no aplica porque <!-- razon en una linea -->.

**Si toca `backend/`:**

- [ ] `ruff check .`, `ruff format --check .` y `pytest` pasan.
- [ ] Ninguna columna de saldo, disponible, retenido o acumulado.
- [ ] El dinero es `Decimal` sobre `Numeric`, nunca `float`.
- [ ] Toda tabla nueva tiene RLS activo y sin politicas.
- [ ] Como maximo una migracion, y reversible.
- [ ] Si toca pagos: el estado del pedido y el del cobro cambian en la misma transaccion.

## Deuda y observaciones

<!-- Lo que queda pendiente. Si nada, escribir "ninguna". -->
