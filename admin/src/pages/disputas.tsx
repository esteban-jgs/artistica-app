import { Link } from 'react-router';
import { CargarMas, Cargando, ErrorEstado, Vacio } from '../components/estados';
import { Insignia, Persona } from '../components/piezas';
import { dinero, fecha, hace, tipoPedido } from '../lib/formato';
import { useDisputas } from '../lib/moderacion';

export function Disputas() {
  const { data, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useDisputas();
  const pedidos = data?.pages.flatMap((p) => p.items) ?? [];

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
                <th scope="col">Abierta</th>
                <th scope="col">Pedido</th>
                <th scope="col">Artista</th>
                <th scope="col">Cliente</th>
                <th scope="col" className="num">
                  Monto
                </th>
                <th scope="col">Motivo</th>
              </tr>
            </thead>
            <tbody>
              {pedidos.map((p) => (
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
      <CargarMas hayMas={Boolean(hasNextPage)} cargando={isFetchingNextPage} onCargar={() => fetchNextPage()} />
    </section>
  );
}
