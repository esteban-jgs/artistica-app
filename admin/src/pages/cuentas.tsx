import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAvisar } from '../components/avisos';
import { useGuardiaDeCambios } from '../components/cambios-sin-guardar';
import { Confirmar } from '../components/confirmar';
import { CargarMas, Cargando, ErrorEstado, Vacio } from '../components/estados';
import { LimiteError } from '../components/limite-error';
import { AvisoOrdenParcial, Encabezado, useOrden } from '../components/orden';
import { CopiarId, Dato, Insignia } from '../components/piezas';
import { esUuid, mensajeDe } from '../lib/api';
import { estadoPedido, fecha, legible } from '../lib/formato';
import { useCuenta, useCuentas, useSuspension } from '../lib/moderacion';
import type { CuentaDetalle, PerfilCuenta } from '../lib/tipos';

const MOTIVO_MINIMO = 3;
const MOTIVO_MAXIMO = 500;

const rol = (c: PerfilCuenta) =>
  c.rol === 'admin' ? 'Moderación' : c.rol === 'artista' ? `Artista ${c.plan === 'estudio' ? 'Estudio' : 'Taller'}` : 'Cliente';

const ACCIONES: Record<string, string> = { suspender: 'Suspendida', reactivar: 'Reactivada' };

export function Cuentas() {
  const [parametros, setParametros] = useSearchParams();
  const q = parametros.get('q') ?? '';
  const [texto, setTexto] = useState(q);
  const elegidaId = parametros.get('cuenta');

  // La busqueda espera a que se deje de escribir, y queda en la URL
  useEffect(() => {
    const t = window.setTimeout(() => {
      const limpio = texto.trim();
      if (limpio === q) return;
      setParametros(
        (p) => {
          const n = new URLSearchParams(p);
          if (limpio) n.set('q', limpio);
          else n.delete('q');
          n.delete('cuenta');
          return n;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(t);
  }, [texto, q, setParametros]);

  const consulta = useCuentas(q);
  const cuentas = consulta.data?.pages.flatMap((p) => p.items) ?? [];
  const { ordenados, orden, alternar } = useOrden(cuentas, {
    cuenta: (c) => c.nombre,
    rol: (c) => rol(c),
    alta: (c) => new Date(c.created_at).getTime(),
    estado: (c) => (c.suspendido_en ? 1 : 0),
  });
  const elegir = (id: string | null) =>
    setParametros((p) => {
      const n = new URLSearchParams(p);
      if (id) n.set('cuenta', id);
      else n.delete('cuenta');
      return n;
    });

  return (
    <section className="pantalla">
      <header className="pantalla-cabecera">
        <h1>Cuentas</h1>
        <p className="pantalla-texto">
          Buscar personas por usuario o nombre, ver su historial y suspender o reactivar la cuenta. Suspender oculta su contenido
          y le impide actuar, pero no borra nada. Por correo no se puede buscar: vive en el sistema de acceso.
        </p>
      </header>

      <div className="filtros">
        <label className="campo-en-linea">
          <span>Buscar</span>
          <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="@usuario o nombre" autoComplete="off" />
        </label>
      </div>

      <div className={`dividido${esUuid(elegidaId) ? ' con-panel' : ''}`}>
        <div className="dividido-lista">
          {q.length < 2 ? (
            <Vacio titulo="Escribí al menos dos letras">Por ejemplo, el usuario de quien aparece en un reporte.</Vacio>
          ) : consulta.isPending ? (
            <Cargando />
          ) : consulta.error ? (
            <ErrorEstado error={consulta.error} onReintentar={() => consulta.refetch()} />
          ) : cuentas.length === 0 ? (
            <Vacio titulo="Ninguna cuenta coincide" />
          ) : (
            <div className="tabla-contenedor">
              <table className="tabla tabla-seleccionable">
                <thead>
                  <tr>
                    <Encabezado columna="cuenta" orden={orden} onAlternar={alternar}>
                      Cuenta
                    </Encabezado>
                    <Encabezado columna="rol" orden={orden} onAlternar={alternar}>
                      Rol
                    </Encabezado>
                    <Encabezado columna="alta" orden={orden} onAlternar={alternar}>
                      Alta
                    </Encabezado>
                    <Encabezado columna="estado" orden={orden} onAlternar={alternar}>
                      Estado
                    </Encabezado>
                  </tr>
                </thead>
                <tbody>
                  {ordenados.map((c) => (
                    <tr key={c.id} aria-selected={c.id === elegidaId} className={c.id === elegidaId ? 'elegida' : ''}>
                      <td>
                        {/* Nombre y usuario en dos lineas, como en el resto del panel */}
                        <div className="persona">
                          <button type="button" className="fila-boton" onClick={() => elegir(c.id)}>
                            {c.nombre}
                            <span className="solo-lector">: ver la cuenta</span>
                          </button>
                          <span className="persona-handle">@{c.handle}</span>
                        </div>
                      </td>
                      <td>{rol(c)}</td>
                      <td>{fecha(c.created_at)}</td>
                      <td>{c.suspendido_en ? <Insignia tono="peligro">Suspendida</Insignia> : <Insignia tono="ok">Activa</Insignia>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <AvisoOrdenParcial ordenando={orden !== null} hayMas={Boolean(consulta.hasNextPage)} />
          <CargarMas hayMas={Boolean(consulta.hasNextPage)} cargando={consulta.isFetchingNextPage} onCargar={() => consulta.fetchNextPage()} />
        </div>

        {esUuid(elegidaId) && (
          <LimiteError seccion="el detalle de la cuenta" clave={elegidaId}>
            <DetalleCuenta key={elegidaId} id={elegidaId} onCerrar={() => elegir(null)} />
          </LimiteError>
        )}
      </div>
    </section>
  );
}

function Conteos({ titulo, datos, etiqueta }: { titulo: string; datos: Record<string, number>; etiqueta: (k: string) => string }) {
  const filas = Object.entries(datos).filter(([, n]) => n > 0);
  return (
    <div className="conteos">
      <h3 className="subtitulo">{titulo}</h3>
      {filas.length === 0 ? (
        <p className="ayuda">Ninguno.</p>
      ) : (
        <ul>
          {filas.map(([k, n]) => (
            <li key={k}>
              <span>{etiqueta(k)}</span>
              <strong className="num">{n}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DetalleCuenta({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const consulta = useCuenta(id);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);

  return (
    <aside className="panel" aria-labelledby="titulo-cuenta">
      <div className="panel-cabecera">
        <h2 id="titulo-cuenta" ref={titulo} tabIndex={-1}>
          {consulta.data?.perfil.nombre ?? 'Cuenta'}
        </h2>
        <button type="button" className="boton-icono" aria-label="Cerrar el detalle" onClick={onCerrar}>
          ×
        </button>
      </div>
      {consulta.isPending ? (
        <Cargando filas={4} etiqueta="Cargando la cuenta" />
      ) : consulta.error ? (
        <ErrorEstado error={consulta.error} onReintentar={() => consulta.refetch()} />
      ) : (
        <Contenido detalle={consulta.data} />
      )}
    </aside>
  );
}

function Contenido({ detalle }: { detalle: CuentaDetalle }) {
  const p = detalle.perfil;
  const avisar = useAvisar();
  const suspension = useSuspension(p.id);
  const [motivo, setMotivo] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspendida = p.suspendido_en !== null;
  const sucio = motivo.trim().length > 0 && !suspension.isSuccess;
  const guardia = useGuardiaDeCambios(sucio, { tambienBusqueda: true });

  const revisar = () => {
    if (!suspendida && motivo.trim().length < MOTIVO_MINIMO) {
      setError('Escribí por qué se suspende: queda en el historial.');
      return;
    }
    setError(null);
    setConfirmar(true);
  };

  const ejecutar = async () => {
    try {
      await suspension.mutateAsync({ suspender: !suspendida, motivo: motivo.trim() || undefined });
      guardia.permitirSalida();
      setMotivo('');
      setConfirmar(false);
      avisar(suspendida ? 'Cuenta reactivada.' : 'Cuenta suspendida.');
    } catch (e) {
      setConfirmar(false);
      avisar(mensajeDe(e), 'error');
    }
  };

  return (
    <>
      {guardia.dialogo}
      <dl className="datos">
        <Dato etiqueta="Usuario">@{p.handle}</Dato>
        <Dato etiqueta="Rol">{rol(p)}</Dato>
        <Dato etiqueta="Alta">{fecha(p.created_at)}</Dato>
        <Dato etiqueta="Estado">
          {suspendida ? <Insignia tono="peligro">Suspendida desde {fecha(p.suspendido_en)}</Insignia> : <Insignia tono="ok">Activa</Insignia>}
        </Dato>
        <Dato etiqueta="Id">
          <CopiarId id={p.id} />
        </Dato>
      </dl>

      <Conteos titulo="Reportes recibidos" datos={detalle.reportes_recibidos} etiqueta={(k) => ({ pendiente: 'Pendientes', revisado: 'Retirados', descartado: 'Descartados' })[k] ?? legible(k)} />
      <Conteos titulo="Pedidos como cliente" datos={detalle.pedidos.como_cliente} etiqueta={estadoPedido} />
      {p.rol === 'artista' && <Conteos titulo="Pedidos como artista" datos={detalle.pedidos.como_artista} etiqueta={estadoPedido} />}

      <div className="conteos">
        <h3 className="subtitulo">Historial de moderación</h3>
        {detalle.acciones.length === 0 ? (
          <p className="ayuda">Sin acciones.</p>
        ) : (
          <ol className="historial">
            {detalle.acciones.map((a) => (
              <li key={a.id}>
                <strong>{ACCIONES[a.accion] ?? legible(a.accion)}</strong> <span className="ayuda">{fecha(a.created_at)}</span>
                {a.nota && <span className="texto-usuario">{a.nota}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>

      {p.rol === 'admin' ? (
        <p className="nota">Una cuenta de moderación no se suspende desde el panel.</p>
      ) : (
        <div className="panel-acciones">
          <div className="campo">
            <label htmlFor="motivo-cuenta">{suspendida ? 'Motivo de la reactivación (opcional)' : 'Motivo de la suspensión'}</label>
            <textarea
              id="motivo-cuenta"
              rows={3}
              maxLength={MOTIVO_MAXIMO}
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value);
                setError(null);
              }}
              aria-invalid={Boolean(error)}
              aria-describedby="motivo-cuenta-ayuda"
            />
            <span id="motivo-cuenta-ayuda" className={error ? 'texto-error' : 'ayuda'}>
              {error ?? `Queda en el historial de la cuenta. ${motivo.length}/${MOTIVO_MAXIMO}`}
            </span>
          </div>
          <button type="button" className={`boton ${suspendida ? 'boton-primario' : 'boton-peligro'}`} onClick={revisar} disabled={suspension.isPending}>
            {suspendida ? 'Reactivar cuenta' : 'Suspender cuenta'}
          </button>
        </div>
      )}

      <Confirmar
        abierto={confirmar}
        titulo={suspendida ? '¿Reactivar la cuenta?' : '¿Suspender la cuenta?'}
        textoConfirmar={suspendida ? 'Reactivar' : 'Suspender'}
        peligro={!suspendida}
        pendiente={suspension.isPending}
        onConfirmar={ejecutar}
        onCancelar={() => setConfirmar(false)}>
        {suspendida ? (
          <p>@{p.handle} vuelve a poder usar la app y su contenido se muestra de nuevo.</p>
        ) : (
          <>
            <p>
              @{p.handle} no va a poder publicar, comentar, conversar ni contratar, y su contenido deja de verse. Al entrar, la app le
              muestra un aviso.
            </p>
            <p>No se borra nada y se puede reactivar desde acá.</p>
          </>
        )}
      </Confirmar>
    </>
  );
}
