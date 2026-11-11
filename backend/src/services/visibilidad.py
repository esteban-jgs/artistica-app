"""Lo que se ve de una cuenta suspendida: nada.

Moderacion suspende una cuenta fijando `profiles.suspendido_en`. Su contenido no
se borra ni se modifica: se oculta con este predicado y vuelve al reactivarla.
"""

import uuid

from sqlalchemy import ColumnElement, exists
from sqlalchemy.orm import QueryableAttribute, aliased

from src.models import Profile


def perfil_activo(
    columna_perfil_id: QueryableAttribute[uuid.UUID] | ColumnElement[uuid.UUID],
) -> ColumnElement[bool]:
    """Verdadera si el perfil de esa columna no esta suspendido.

    Usa un alias del perfil: asi no se confunde con el `Profile` que la consulta
    ya tenga en el FROM, y el planificador la resuelve con un anti-join.
    """
    suspendido = aliased(Profile)
    return ~exists().where(
        suspendido.id == columna_perfil_id, suspendido.suspendido_en.is_not(None)
    )
