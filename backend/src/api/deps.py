import uuid
from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.database import AsyncSessionLocal
from src.core.security import verify_token
from src.identidad import Identidad, obtener_identidad
from src.models.users import Profile, RolPerfil
from src.payments.contrato import PasarelaDePagos
from src.payments.fabrica import obtener_pasarela
from src.storage import Almacenamiento, obtener_almacenamiento

security = HTTPBearer()
# Sin token no falla: decide quien depende del payload
security_opcional = HTTPBearer(auto_error=False)

CredencialesOpcionales = Annotated[
    HTTPAuthorizationCredentials | None, Depends(security_opcional)
]


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Dependencia para inyectar la sesión asíncrona de base de datos."""
    async with AsyncSessionLocal() as session:
        yield session


Sesion = Annotated[AsyncSession, Depends(get_db)]


async def get_current_user_payload(credentials: CredencialesOpcionales) -> dict | None:
    """Extrae el JWT y devuelve el payload verificado sin consultar la DB.

    Sin token devuelve None; un token invalido o vencido da 401. Es la unica
    dependencia de token, la que sobrescriben las pruebas, para el usuario
    obligatorio y para el opcional.
    """
    if credentials is None:
        return None
    # verify_token puede ir a la red por el JWKS: no se bloquea el loop
    return await run_in_threadpool(verify_token, credentials.credentials)


PayloadToken = Annotated[dict | None, Depends(get_current_user_payload)]


def _id_del_payload(payload: dict) -> uuid.UUID:
    user_id_str = payload.get("sub")
    if not user_id_str:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token sin identificador (sub)",
        )
    try:
        return uuid.UUID(str(user_id_str))
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="ID de usuario malformado"
        ) from e


async def get_current_user_id(payload: PayloadToken) -> uuid.UUID:
    """El id del usuario segun el token. Sirve antes de que exista el perfil."""
    if payload is None:
        # La misma respuesta que daba HTTPBearer() sin token
        raise security.make_not_authenticated_error()
    return _id_del_payload(payload)


IdUsuario = Annotated[uuid.UUID, Depends(get_current_user_id)]


def _es_mi_perfil(request: Request) -> bool:
    """GET /perfiles/yo: la unica ruta que una cuenta suspendida si puede usar."""
    ruta = request.scope.get("route")
    # El path de la ruta no lleva el prefijo del router que la incluye
    return request.method == "GET" and getattr(ruta, "path", "").endswith(
        "/perfiles/yo"
    )


async def get_current_user(
    user_id: IdUsuario, session: Sesion, request: Request
) -> Profile:
    """Carga el perfil del usuario. El 404 le indica a la app que mande al registro.

    Una cuenta suspendida recibe 403, salvo en GET /perfiles/yo: la app lo usa
    para mostrarle el aviso. Una cuenta eliminada recibe 401 en cualquier ruta: su
    token puede seguir vigente hasta vencer, pero ya no sirve.
    """
    profile = await session.get(Profile, user_id)
    if not profile:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Perfil no registrado"
        )
    if profile.eliminado_en is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Cuenta eliminada"
        )
    if profile.suspendido_en is not None and not _es_mi_perfil(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Cuenta suspendida"
        )
    return profile


Usuario = Annotated[Profile, Depends(get_current_user)]


async def get_usuario_opcional(
    payload: PayloadToken, session: Sesion
) -> Profile | None:
    """Quien mira, si mando token. Sin token o sin perfil, None; token roto, 401.

    Una cuenta eliminada mira como una persona sin sesion."""
    if payload is None:
        return None
    profile = await session.get(Profile, _id_del_payload(payload))
    if profile is not None and profile.eliminado_en is not None:
        return None
    return profile


UsuarioOpcional = Annotated[Profile | None, Depends(get_usuario_opcional)]


async def get_current_artista(current_user: Usuario) -> Profile:
    """Dependencia para endpoints que requieren rol de artista."""
    if current_user.rol != RolPerfil.ARTISTA:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Solo para artistas"
        )
    return current_user


Artista = Annotated[Profile, Depends(get_current_artista)]


async def get_current_admin(current_user: Usuario) -> Profile:
    """Dependencia para endpoints que requieren rol de administrador."""
    if current_user.rol != RolPerfil.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Permisos insuficientes"
        )
    return current_user


Admin = Annotated[Profile, Depends(get_current_admin)]


def get_pasarela() -> PasarelaDePagos:
    """La pasarela del proceso. Las pruebas la sobrescriben con una falsa."""
    return obtener_pasarela()


Pasarela = Annotated[PasarelaDePagos, Depends(get_pasarela)]


def get_almacenamiento() -> Almacenamiento:
    """El almacenamiento del proceso. Las pruebas lo sobrescriben con uno falso."""
    return obtener_almacenamiento()


AlmacenamientoDeMedios = Annotated[Almacenamiento, Depends(get_almacenamiento)]


def get_identidad() -> Identidad:
    """La identidad del proceso. Las pruebas la sobrescriben con una falsa."""
    return obtener_identidad()


IdentidadDeUsuarios = Annotated[Identidad, Depends(get_identidad)]


def get_sesiones() -> async_sessionmaker[AsyncSession]:
    """La fabrica de sesiones, para lo que abre sus propias transacciones porque
    llama a un servicio externo entre una y otra. Las pruebas la sobrescriben."""
    return AsyncSessionLocal


FabricaDeSesiones = Annotated[async_sessionmaker[AsyncSession], Depends(get_sesiones)]
