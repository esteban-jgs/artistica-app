"""Lo que se ve de una cuenta suspendida o eliminada: nada.

Moderacion suspende una cuenta fijando `profiles.suspendido_en`. Su contenido no
se borra ni se modifica: se oculta con este predicado y vuelve al reactivarla.

Una cuenta eliminada (`profiles.eliminado_en`) no vuelve. Su contenido ya recibio
`deleted_at`; el predicado es la segunda barrera, por si algo quedara sin marcar.
"""

import uuid

from sqlalchemy import ColumnElement, exists, or_
from sqlalchemy.orm import QueryableAttribute, aliased

from src.models import Profile


def perfil_activo(
    columna_perfil_id: QueryableAttribute[uuid.UUID] | ColumnElement[uuid.UUID],
) -> ColumnElement[bool]:
    """Verdadera si el perfil de esa columna no esta suspendido ni eliminado.

    Usa un alias del perfil: asi no se confunde con el `Profile` que la consulta
    ya tenga en el FROM, y el planificador la resuelve con un anti-join.
    """
    inactivo = aliased(Profile)
    return ~exists().where(
        inactivo.id == columna_perfil_id,
        or_(inactivo.suspendido_en.is_not(None), inactivo.eliminado_en.is_not(None)),
    )
