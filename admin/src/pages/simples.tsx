import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { CargarMas, Cargando, ErrorEstado, NoDisponible, Vacio } from '../components/estados';
import { AvisoOrdenParcial, Encabezado, useOrden } from '../components/orden';
import { CopiarId, Insignia } from '../components/piezas';
import { fecha, hace, legible } from '../lib/formato';
import { usePagosConError } from '../lib/moderacion';

export function Pagos() {
  const { data, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = usePagosConError();
  const eventos = data?.pages.flatMap((p) => p.items) ?? [];
  const { ordenados, orden, alternar } = useOrden(eventos, {
    recibido: (e) => new Date(e.created_at).getTime(),
    tipo: (e) => legible(e.tipo),
    proveedor: (e) => e.proveedor,
    intentos: (e) => e.intentos,
  });

  return (
    <section className="pantalla">
      <header className="pantalla-cabecera">
        <h1>Pagos con error</h1>
        <p className="pantalla-texto">
          Avisos de la pasarela que no cuadraron o no se pudieron procesar, del más nuevo al más viejo. Es solo lectura: se
          corrigen del lado del servidor.
        </p>
      </header>
      {isPending ? (
        <Cargando />
      ) : error ? (
        <ErrorEstado error={error} onReintentar={() => refetch()} />
      ) : eventos.length === 0 ? (
        <Vacio titulo="No hay pagos con error">Todo lo que avisó la pasarela se procesó bien.</Vacio>
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <Encabezado columna="recibido" orden={orden} onAlternar={alternar}>
                  Recibido
                </Encabezado>
                <Encabezado columna="tipo" orden={orden} onAlternar={alternar}>
                  Tipo
                </Encabezado>
                <Encabezado columna="proveedor" orden={orden} onAlternar={alternar}>
                  Proveedor
                </Encabezado>
                <Encabezado columna="intentos" orden={orden} onAlternar={alternar} num>
                  Intentos
                </Encabezado>
                <th scope="col">Error</th>
                <th scope="col">Id</th>
              </tr>
            </thead>
            <tbody>
              {ordenados.map((e) => (
                <tr key={e.id}>
                  <td title={fecha(e.created_at)}>{hace(e.created_at)}</td>
                  <td>{legible(e.tipo)}</td>
                  <td>{e.proveedor}</td>
                  <td className="num">{e.intentos}</td>
                  <td>{e.error ? <span className="texto-error">{e.error}</span> : <Insignia>Sin detalle</Insignia>}</td>
                  <td>
                    <CopiarId id={e.id} />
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

export function Cuentas() {
  return (
    <section className="pantalla">
      <header className="pantalla-cabecera">
        <h1>Cuentas</h1>
        <p className="pantalla-texto">Buscar personas, ver su historial y suspender o reactivar una cuenta.</p>
      </header>
      <NoDisponible titulo="Falta la parte del servidor">
        La API todavía no tiene cómo buscar cuentas ni suspenderlas. Está pedido al backend (cuentas, suspensión y registro de
        acciones). Mientras tanto, un perfil reportado se resuelve por fuera de la cola.
      </NoDisponible>
    </section>
  );
}

export function NoEncontrada() {
  return (
    <section className="pantalla">
      <Vacio titulo="Esta pantalla no existe">
        Revisá el enlace o volvé al <Link to="/">inicio</Link>.
      </Vacio>
    </section>
  );
}

/** Si algo falla fuera de los limites de cada seccion, al menos se ve esto y no una pagina en blanco. */
export function ErrorDeRuta() {
  const error = useRouteError();
  const texto = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : 'Algo salió mal al abrir el panel.';
  return (
    <main className="ingreso">
      <div className="ingreso-tarjeta" role="alert">
        <h1 className="ingreso-titulo">No pudimos abrir el panel</h1>
        <p className="ingreso-texto">{texto}</p>
        <a className="boton boton-primario" href="/">
          Volver a empezar
        </a>
      </div>
    </main>
  );
}
