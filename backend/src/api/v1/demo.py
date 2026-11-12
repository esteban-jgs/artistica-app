"""Paginas de la demo para completar lo que la pasarela falsa no puede hacer sola.

Las abre el navegador del telefono (`expo-web-browser`), asi que no llevan
autenticacion. Solo existen con la pasarela falsa fuera de produccion: ver
`demo_habilitada`. No registran nada en la base: el pago lo sigue registrando
`POST /cobros/{id}/verificar` y el onboarding `GET /perfiles/yo/onboarding`.
"""

from html import escape
from urllib.parse import parse_qs

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import select

from src.api.deps import Pasarela, Sesion
from src.core.config import ENTORNOS_PRODUCCION, Settings, settings
from src.models.users import Profile
from src.payments.contrato import EstadoOperacion, PasarelaDePagos
from src.payments.errores import SolicitudInvalida
from src.payments.falsa import PasarelaFalsa

router = APIRouter(prefix="/demo/pasarela", tags=["demo"], include_in_schema=False)


def demo_habilitada(config: Settings) -> bool:
    """Solo con la pasarela falsa y fuera de produccion."""
    return (
        config.PASARELA.strip().lower() == "falsa"
        and config.ENVIRONMENT.strip().lower() not in ENTORNOS_PRODUCCION
    )


def _falsa(pasarela: PasarelaDePagos) -> PasarelaFalsa:
    if not isinstance(pasarela, PasarelaFalsa):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No encontrado")
    return pasarela


def _pagina(titulo: str, cuerpo: str) -> HTMLResponse:
    return HTMLResponse(
        "<!doctype html><html lang='es'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'>"
        f"<title>{escape(titulo)}</title>"
        "<style>body{font-family:sans-serif;margin:2rem;text-align:center}"
        "button{font-size:1.1rem;padding:.8rem 1.6rem;margin:.5rem}</style>"
        f"</head><body><h1>{escape(titulo)}</h1>{cuerpo}</body></html>"
    )


@router.get("/onboarding/{cuenta_id}", response_class=HTMLResponse)
async def completar_onboarding(
    cuenta_id: str, pasarela: Pasarela, session: Sesion
) -> HTMLResponse:
    falsa = _falsa(pasarela)
    # Con `recuperar_cuentas` la falsa recrea cualquier id: solo valen los que
    # algun perfil tiene como cuenta de cobro
    existe = await session.scalar(
        select(Profile.id).where(Profile.pasarela_cuenta_id == cuenta_id).limit(1)
    )
    if existe is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cuenta desconocida")
    try:
        falsa.completar_onboarding(cuenta_id)
    except SolicitudInvalida:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cuenta desconocida") from None
    return _pagina(
        "Cuenta habilitada",
        "<p>Tu cuenta de cobro quedo habilitada. Ya podes volver a la app.</p>",
    )


def _exigir_cobro(falsa: PasarelaFalsa, referencia: str) -> None:
    """404 si la referencia no existe o no espera el 3DS."""
    try:
        estado = falsa.inspeccionar_cobro(referencia).estado
    except SolicitudInvalida:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "Referencia desconocida"
        ) from None
    if estado is not EstadoOperacion.REQUIERE_ACCION:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "El cobro no espera el 3DS")


@router.get("/3ds/{referencia}", response_class=HTMLResponse)
async def pagina_3ds(
    referencia: str, request: Request, pasarela: Pasarela
) -> HTMLResponse:
    _exigir_cobro(_falsa(pasarela), referencia)
    return _pagina(
        "Autenticacion del banco",
        f"<form method='post' action='{escape(request.url.path, quote=True)}'>"
        "<button type='submit' name='decision' value='aprobar'>Aprobar</button>"
        "<button type='submit' name='decision' value='rechazar'>Rechazar</button>"
        "</form>",
    )


@router.post("/3ds/{referencia}")
async def resolver_3ds(
    referencia: str, request: Request, pasarela: Pasarela
) -> RedirectResponse:
    falsa = _falsa(pasarela)
    # Sin python-multipart: el formulario llega como application/x-www-form-urlencoded
    campos = parse_qs((await request.body()).decode("utf-8", errors="replace"))
    decision = (campos.get("decision") or [""])[0]
    if decision not in ("aprobar", "rechazar"):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "decision tiene que ser aprobar o rechazar",
        )
    _exigir_cobro(falsa, referencia)
    falsa.completar_autenticacion(referencia, aprobada=decision == "aprobar")
    return RedirectResponse(
        settings.URL_RETORNO_PAGO, status_code=status.HTTP_303_SEE_OTHER
    )
