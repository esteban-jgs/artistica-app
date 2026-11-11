"""Reglas de las resenas. Sin base de datos ni HTTP.

Cada parte de un pedido terminado resena a la otra. Una resena nunca cambia el
estado del pedido.
"""

import uuid

from src.domain.enums import EstadoPedido

# El trabajo esta entregado y pagado. `saldo_pagado` vale porque la app pide la
# resena al aprobar, antes de que venza la ventana de disputa
ESTADOS_RESENABLES = (EstadoPedido.SALDO_PAGADO, EstadoPedido.COMPLETADO)


def destinatario(
    pedido_cliente_id: uuid.UUID, pedido_artista_id: uuid.UUID, autor_id: uuid.UUID
) -> uuid.UUID:
    """La otra parte del pedido. `ValueError` si el autor no participa."""
    if autor_id == pedido_cliente_id:
        return pedido_artista_id
    if autor_id == pedido_artista_id:
        return pedido_cliente_id
    raise ValueError("El autor no participa del pedido")
