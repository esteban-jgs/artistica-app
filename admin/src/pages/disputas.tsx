import { Link } from 'react-router';
import { CargarMas, Cargando, ErrorEstado, Vacio } from '../components/estados';
import { AvisoOrdenParcial, Encabezado, useOrden } from '../components/orden';
import { Insignia, Persona } from '../components/piezas';
import { dinero, fecha, hace, tipoPedido } from '../lib/formato';
import { useDisputas } from '../lib/moderacion';

export function Disputas() {
  const { data, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useDisputas();
  const pedidos = data?.pages.flatMap((p) => p.items) ?? [];
  const { ordenados, orden, alternar } = useOrden(pedidos, {
    abierta: (p) => new Date(p.disputa?.created_at ?? p.updated_at).getTime(),
    pedido: (p) => tipoPedido(p.tipo),
    artista: (p) => p.artista.nombre,
    cliente: (p) => p.cliente.nombre,
    monto: (p) => Number(p.monto_total),
  });

  return (
    <section className="pantalla">
      <header className="pantalla-cabecera">
        <h1>Disputas</h1>
        <p className="pantalla-texto">
          Pedidos con una disputa abierta, de la más vieja a la más nueva. El dinero queda retenido hasta que alguien de
          moderación la resuelve.
        </p>
      </header>
      {isPending ? (
        <Cargando />
      ) : error ? (
        <ErrorEstado error={error} onReintentar={() => refetch()} />
      ) : pedidos.length === 0 ? (
        <Vacio titulo="No hay disputas abiertas" />
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <Encabezado columna="abierta" orden={orden} onAlternar={alternar}>
                  Abierta
                </Encabezado>
                <Encabezado columna="pedido" orden={orden} onAlternar={alternar}>
                  Pedido
                </Encabezado>
                <Encabezado columna="artista" orden={orden} onAlternar={alternar}>
                  Artista
                </Encabezado>
                <Encabezado columna="cliente" orden={orden} onAlternar={alternar}>
                  Cliente
                </Encabezado>
                <Encabezado columna="monto" orden={orden} onAlternar={alternar} num>
                  Monto
                </Encabezado>
                <th scope="col">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {ordenados.map((p) => (
                <tr key={p.id}>
                  <td title={fecha(p.disputa?.created_at)}>
                    <Link to={`/disputas/${p.id}`} className="enlace">
                      {hace(p.disputa?.created_at ?? p.updated_at)}
                      <span className="solo-lector">: abrir la disputa</span>
                    </Link>
                  </td>
                  <td>
                    <Insignia>{tipoPedido(p.tipo)}</Insignia>
                  </td>
                  <td>
                    <Persona perfil={p.artista} />
                  </td>
                  <td>
                    <Persona perfil={p.cliente} />
                  </td>
                  <td className="num">{dinero(p.monto_total, p.moneda)}</td>
                  <td className="celda-texto">
                    {p.disputa ? (
                      <>
                        <span className="recorte">{p.disputa.motivo}</span>
                        <span className="ayuda">Abrió: {p.disputa.abierta_por.nombre}</span>
                      </>
                    ) : (
                      'Sin detalle'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AvisoOrdenParcial ordenando={orden !== null} hayMas={Boolean(hasNextPage)} />
      <CargarMas hayMas={Boolean(hasNextPage)} cargando={isFetchingNextPage} onCargar={() => fetchNextPage()} />
    </section>
  );
}
