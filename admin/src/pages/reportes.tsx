import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAvisar } from '../components/avisos';
import { useGuardiaDeCambios } from '../components/cambios-sin-guardar';
import { Confirmar } from '../components/confirmar';
import { ContenidoReportado } from '../components/contenido';
import { AvisoOrdenParcial, Encabezado, useOrden } from '../components/orden';
import { CargarMas, Cargando, ErrorEstado, Vacio } from '../components/estados';
import { LimiteError } from '../components/limite-error';
import { CopiarId, Dato, Insignia, type Tono } from '../components/piezas';
import { esUuid, mensajeDe } from '../lib/api';
import { estadoReporte, fecha, hace, motivo, partesMotivo, tipoObjetivo } from '../lib/formato';
import { useReportes, useResolverReporte } from '../lib/moderacion';
import type { EstadoReporte, Reporte } from '../lib/tipos';

const ESTADOS: { valor: EstadoReporte; texto: string }[] = [
  { valor: 'pendiente', texto: 'Pendientes' },
  { valor: 'revisado', texto: 'Retirados' },
  { valor: 'descartado', texto: 'Descartados' },
];
const ORIGENES = [
  { valor: 'todos', texto: 'Todos' },
  { valor: 'ia', texto: 'Marcados por la IA' },
  { valor: 'usuario', texto: 'De personas' },
] as const;
type Origen = (typeof ORIGENES)[number]['valor'];

// Un perfil no se retira desde la cola en el MVP (backend/src/domain/moderacion.py)
const NO_RETIRABLES = new Set(['perfil']);
const NOTA_MAXIMA = 500;
const FEMENINOS = new Set(['publicacion', 'obra', 'medio', 'resena']);

// El motivo de la IA trae "codigo: detalle": el tono sale del codigo
const tonoMotivo = (m: string): Tono => {
  const { codigo } = partesMotivo(m);
  if (codigo === 'generado_por_ia' || codigo === 'ia_posible_generada') return 'ia';
  if (['acoso', 'contenido_sensible', 'ia_contenido_sensible', 'plagio', 'posible_duplicado'].includes(codigo)) return 'peligro';
  return 'neutro';
};
const tonoEstado = (e: string): Tono => (e === 'pendiente' ? 'aviso' : e === 'revisado' ? 'peligro' : 'neutro');

export function Reportes() {
  const [parametros, setParametros] = useSearchParams();
  const estado = (ESTADOS.find((e) => e.valor === parametros.get('estado'))?.valor ?? 'pendiente') as EstadoReporte;
  const origen = (ORIGENES.find((o) => o.valor === parametros.get('origen'))?.valor ?? 'todos') as Origen;
  const elegidoId = parametros.get('reporte');

  const consulta = useReportes(estado);
  const todos = consulta.data?.pages.flatMap((p) => p.items) ?? [];
  const visibles = origen === 'todos' ? todos : todos.filter((r) => r.origen === origen);
  const elegido = esUuid(elegidoId) ? todos.find((r) => r.id === elegidoId) : undefined;
  const { ordenados, orden, alternar } = useOrden(visibles, {
    recibido: (r) => new Date(r.created_at).getTime(),
    que: (r) => tipoObjetivo(r.objetivo_tipo),
    motivo: (r) => motivo(r.motivo),
    origen: (r) => r.origen,
    estado: (r) => estadoReporte(r.estado),
  });

  const cambiar = (clave: string, valor: string | null) =>
    setParametros(
      (p) => {
        const n = new URLSearchParams(p);
        if (valor) n.set(clave, valor);
        else n.delete(clave);
        if (clave !== 'reporte') n.delete('reporte');
        return n;
      },
      { replace: clave !== 'reporte' },
    );

  return (
    <section className="pantalla">
      <header className="pantalla-cabecera">
        <h1>Reportes</h1>
        <p className="pantalla-texto">
          Lo que reportaron las personas y lo que la IA marcó como dudoso, del más viejo al más nuevo. Retirar oculta el
          contenido; descartar lo deja como está.
        </p>
      </header>

      <div className="filtros">
        <fieldset className="segmentado">
          <legend className="solo-lector">Estado</legend>
          {ESTADOS.map((e) => (
            <label key={e.valor} className={estado === e.valor ? 'activo' : ''}>
              <input type="radio" name="estado" value={e.valor} checked={estado === e.valor} onChange={() => cambiar('estado', e.valor)} />
              {e.texto}
            </label>
          ))}
        </fieldset>
        <label className="campo-en-linea">
          <span>Origen</span>
          <select value={origen} onChange={(e) => cambiar('origen', e.target.value === 'todos' ? null : e.target.value)}>
            {ORIGENES.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.texto}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className={`dividido${elegido ? ' con-panel' : ''}`}>
        <div className="dividido-lista">
          {consulta.isPending ? (
            <Cargando />
          ) : consulta.error ? (
            <ErrorEstado error={consulta.error} onReintentar={() => consulta.refetch()} />
          ) : visibles.length === 0 ? (
            <Vacio titulo={estado === 'pendiente' ? 'No hay reportes pendientes' : 'No hay reportes en esta lista'}>
              {origen !== 'todos' && todos.length > 0 ? 'Probá con otro origen: el filtro aplica sobre lo ya cargado.' : null}
            </Vacio>
          ) : (
            <div className="tabla-contenedor">
              <table className="tabla tabla-seleccionable">
                <thead>
                  <tr>
                    <Encabezado columna="recibido" orden={orden} onAlternar={alternar}>
                      Recibido
                    </Encabezado>
                    <Encabezado columna="que" orden={orden} onAlternar={alternar}>
                      Qué
                    </Encabezado>
                    <Encabezado columna="motivo" orden={orden} onAlternar={alternar}>
                      Motivo
                    </Encabezado>
                    <Encabezado columna="origen" orden={orden} onAlternar={alternar}>
                      Origen
                    </Encabezado>
                    <Encabezado columna="estado" orden={orden} onAlternar={alternar}>
                      Estado
                    </Encabezado>
                  </tr>
                </thead>
                <tbody>
                  {ordenados.map((r) => (
                    <tr key={r.id} aria-selected={r.id === elegido?.id} className={r.id === elegido?.id ? 'elegida' : ''}>
                      <td title={fecha(r.created_at)}>
                        <button type="button" className="fila-boton" onClick={() => cambiar('reporte', r.id)}>
                          {hace(r.created_at)}
                          <span className="solo-lector">: abrir el reporte de {tipoObjetivo(r.objetivo_tipo)}</span>
                        </button>
                      </td>
                      <td>{tipoObjetivo(r.objetivo_tipo)}</td>
                      <td>
                        <Insignia tono={tonoMotivo(r.motivo)}>{motivo(r.motivo)}</Insignia>
                      </td>
                      <td>{r.origen === 'ia' ? <Insignia tono="ia">IA</Insignia> : <Insignia>Persona</Insignia>}</td>
                      <td>
                        <Insignia tono={tonoEstado(r.estado)}>{estadoReporte(r.estado)}</Insignia>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <AvisoOrdenParcial ordenando={orden !== null} hayMas={Boolean(consulta.hasNextPage)} />
          <CargarMas
            hayMas={Boolean(consulta.hasNextPage)}
            cargando={consulta.isFetchingNextPage}
            onCargar={() => consulta.fetchNextPage()}
          />
        </div>

        {elegido && (
          <LimiteError seccion="el detalle del reporte" clave={elegido.id}>
            {/* key: al cambiar de reporte no queda la nota del anterior */}
            <DetalleReporte key={elegido.id} reporte={elegido} onCerrar={() => cambiar('reporte', null)} />
          </LimiteError>
        )}
      </div>
    </section>
  );
}

function DetalleReporte({ reporte, onCerrar }: { reporte: Reporte; onCerrar: () => void }) {
  const avisar = useAvisar();
  const resolver = useResolverReporte();
  const [nota, setNota] = useState('');
  const [confirmar, setConfirmar] = useState<'retirar' | 'descartar' | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const pendiente = reporte.estado === 'pendiente';
  const retirable = !NO_RETIRABLES.has(reporte.objetivo_tipo);
  const sucio = nota.trim().length > 0 && !resolver.isSuccess;
  const guardia = useGuardiaDeCambios(sucio, { tambienBusqueda: true });

  useEffect(() => titulo.current?.focus(), []);

  const decidir = async (decision: 'retirar' | 'descartar') => {
    try {
      await resolver.mutateAsync({ id: reporte.id, datos: { decision, nota: nota.trim() || undefined } });
      setConfirmar(null);
      avisar(decision === 'retirar' ? 'Contenido retirado.' : 'Reporte descartado.');
      guardia.permitirSalida();
      onCerrar();
    } catch (e) {
      setConfirmar(null);
      avisar(mensajeDe(e), 'error');
    }
  };

  return (
    <aside className="panel" aria-labelledby="titulo-reporte">
      {guardia.dialogo}
      <div className="panel-cabecera">
        <h2 id="titulo-reporte" ref={titulo} tabIndex={-1}>
          {tipoObjetivo(reporte.objetivo_tipo)} {FEMENINOS.has(reporte.objetivo_tipo) ? 'reportada' : 'reportado'}
        </h2>
        <button
          type="button"
          className="boton-icono"
          aria-label="Cerrar el detalle"
          onClick={onCerrar}>
          ×
        </button>
      </div>

      <dl className="datos">
        <Dato etiqueta="Motivo">
          <Insignia tono={tonoMotivo(reporte.motivo)}>{motivo(reporte.motivo)}</Insignia>
        </Dato>
        <Dato etiqueta="Origen">
          {reporte.origen === 'ia'
            ? 'Marcado por la IA (es una sospecha, no una certeza)'
            : reporte.reportante
              ? `Lo reportó ${reporte.reportante.nombre} (@${reporte.reportante.handle})`
              : 'Lo reportó una persona'}
        </Dato>
        {reporte.detalle && (
          <Dato etiqueta="Qué contó">
            <span className="texto-usuario">{reporte.detalle}</span>
          </Dato>
        )}
        <Dato etiqueta="Recibido">{fecha(reporte.created_at)}</Dato>
        <Dato etiqueta="Estado">
          <Insignia tono={tonoEstado(reporte.estado)}>{estadoReporte(reporte.estado)}</Insignia>
        </Dato>
        <Dato etiqueta="Id del contenido">
          <CopiarId id={reporte.objetivo_id} />
        </Dato>
      </dl>

      <ContenidoReportado reporte={reporte} />

      {pendiente ? (
        <div className="panel-acciones">
          <div className="campo">
            <label htmlFor="nota-reporte">Nota interna (opcional)</label>
            <textarea
              id="nota-reporte"
              rows={3}
              maxLength={NOTA_MAXIMA}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              aria-describedby="nota-ayuda"
            />
            <span id="nota-ayuda" className="ayuda">
              Por qué se decide así. {nota.length}/{NOTA_MAXIMA}
            </span>
          </div>
          <div className="fila-botones">
            <button type="button" className="boton boton-secundario" disabled={resolver.isPending} onClick={() => setConfirmar('descartar')}>
              Descartar reporte
            </button>
            <button
              type="button"
              className="boton boton-peligro"
              disabled={resolver.isPending || !retirable}
              onClick={() => setConfirmar('retirar')}>
              Retirar contenido
            </button>
          </div>
          {!retirable && (
            <p className="ayuda">
              Un perfil no se retira desde acá: si hace falta, se suspende la cuenta.{' '}
              {reporte.contenido?.autor && (
                <Link to={`/cuentas?q=${encodeURIComponent(reporte.contenido.autor.handle)}`} className="enlace">
                  Abrir en Cuentas
                </Link>
              )}
            </p>
          )}
        </div>
      ) : (
        <p className="nota">Este reporte ya se resolvió.</p>
      )}

      <Confirmar
        abierto={confirmar === 'retirar'}
        titulo="¿Retirar este contenido?"
        textoConfirmar="Retirar"
        peligro
        pendiente={resolver.isPending}
        onConfirmar={() => decidir('retirar')}
        onCancelar={() => setConfirmar(null)}>
        <p>
          El {tipoObjetivo(reporte.objetivo_tipo).toLowerCase()} deja de verse en la app para todo el mundo. Desde el panel no
          se puede deshacer.
        </p>
      </Confirmar>
      <Confirmar
        abierto={confirmar === 'descartar'}
        titulo="¿Descartar el reporte?"
        textoConfirmar="Descartar"
        pendiente={resolver.isPending}
        onConfirmar={() => decidir('descartar')}
        onCancelar={() => setConfirmar(null)}>
        <p>El contenido queda como está y el reporte sale de la cola.</p>
      </Confirmar>
    </aside>
  );
}
