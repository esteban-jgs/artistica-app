"""Esquemas de las cuentas para moderacion."""

import uuid
from datetime import datetime
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, StringConstraints

from src.domain.enums import PlanArtista, RolPerfil
from src.models import AccionModeracion, Profile
from src.schemas.social import PerfilResumido
from src.services.cuentas import DetalleDeCuenta

Motivo = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)
]


# Entrada


class SuspensionCuenta(BaseModel):
    model_config = ConfigDict(extra="forbid")

    motivo: Motivo


class ReactivacionCuenta(BaseModel):
    model_config = ConfigDict(extra="forbid")

    motivo: Motivo | None = None


# Salida


class PerfilCuenta(PerfilResumido):
    id: uuid.UUID
    rol: RolPerfil
    # Solo un artista tiene plan
    plan: PlanArtista | None
    created_at: datetime
    # Nulo si la cuenta esta activa
    suspendido_en: datetime | None

    @classmethod
    def desde(cls, perfil: Profile) -> Self:
        return cls(
            **PerfilResumido.desde(perfil).model_dump(),
            id=perfil.id,
            rol=perfil.rol,
            plan=perfil.plan if perfil.rol == RolPerfil.ARTISTA else None,
            created_at=perfil.created_at,
            suspendido_en=perfil.suspendido_en,
        )


class AccionDeCuenta(BaseModel):
    id: uuid.UUID
    # Nulo si la cuenta del moderador ya no existe
    moderador_id: uuid.UUID | None
    accion: str
    nota: str | None
    created_at: datetime

    @classmethod
    def desde(cls, accion: AccionModeracion) -> Self:
        return cls(
            id=accion.id,
            moderador_id=accion.moderador_id,
            accion=accion.accion,
            nota=accion.nota,
            created_at=accion.created_at,
        )


class PedidosDeCuenta(BaseModel):
    """Cantidad de pedidos por estado. Un estado sin pedidos no aparece."""

    como_cliente: dict[str, int]
    como_artista: dict[str, int]


class CuentaDetalle(BaseModel):
    perfil: PerfilCuenta
    # Por estado del reporte: pendiente, revisado y descartado, con ceros
    reportes_recibidos: dict[str, int]
    pedidos: PedidosDeCuenta
    # Las ultimas 20, de la mas nueva a la mas vieja
    acciones: list[AccionDeCuenta]

    @classmethod
    def desde(cls, detalle: DetalleDeCuenta) -> Self:
        return cls(
            perfil=PerfilCuenta.desde(detalle.perfil),
            reportes_recibidos=detalle.reportes_recibidos,
            pedidos=PedidosDeCuenta(
                como_cliente=detalle.pedidos_como_cliente,
                como_artista=detalle.pedidos_como_artista,
            ),
            acciones=[AccionDeCuenta.desde(a) for a in detalle.acciones],
        )
