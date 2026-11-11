import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAvisar } from '../components/avisos';
import { useGuardiaDeCambios } from '../components/cambios-sin-guardar';
import { Confirmar } from '../components/confirmar';
import { CargarMas, Cargando, ErrorEstado, NoDisponible, Vacio } from '../components/estados';
import { LimiteError } from '../components/limite-error';
import { CopiarId, Dato, Insignia, Persona, TextoUsuario, type Tono } from '../components/piezas';
import { esUuid, mensajeDe } from '../lib/api';
import {
  dinero,
  estadoCobro,
  estadoDisputa,
  estadoPedido,
  fecha,
  reembolsable,
  tipoCobro,
  tipoPedido,
} from '../lib/formato';
import { useMensajes, usePedido, useResolverDisputa } from '../lib/moderacion';
import type { Cobro, Pedido } from '../lib/tipos';

const RESOLUCION_MAXIMA = 2000;

const tonoCobro = (e: string): Tono =>
  e === 'capturado' ? 'ok' : e === 'autorizado' ? 'info' : e === 'reembolsado' ? 'aviso' : 'neutro';

/** Solo una URL https de la propia Supabase se muestra como imagen. */
function urlSegura(url: string | null | undefined) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const supabase = new URL(import.meta.env.VITE_SUPABASE_URL as string);
    return u.protocol === 'https:' && u.host === supabase.host ? u.href : null;
  } catch {
    return null;
  }
}

export function DetalleDisputa() {
  const { id } = useParams();
  const pedido = usePedido(id);

  if (!esUuid(id)) {
    return (
      <section className="pantalla">
        <ErrorEstado error={new Error('El enlace no es válido.')} />
      </section>
    );
  }

  return (
    <section className="pantalla">
      <nav className="migas" aria-label="Ubicación">
        <Link to="/disputas" className="enlace">
          Disputas
        </Link>
        <span aria-hidden="true"> / </span>
        <span>Detalle</span>
      </nav>
      {pedido.isPending ? (
        <Cargando filas={6} />
      ) : pedido.error ? (
        <ErrorEstado error={pedido.error} onReintentar={() => pedido.refetch()} />
      ) : (
        <Contenido pedido={pedido.data} />
      )}
    </section>
  );
}

function Contenido({ pedido }: { pedido: Pedido }) {
  const abierta = pedido.disputa?.estado === 'abierta';
  return (
    <>
      <header className="pantalla-cabecera">
        <h1>
          {tipoPedido(pedido.tipo)} de {pedido.cliente.nombre} a {pedido.artista.nombre}
        </h1>
        <p className="pantalla-texto">
          <Insignia tono={pedido.estado === 'en_disputa' ? 'aviso' : 'neutro'}>{estadoPedido(pedido.estado)}</Insignia>{' '}
          {pedido.disputa && <Insignia tono={abierta ? 'peligro' : 'ok'}>Disputa {estadoDisputa(pedido.disputa.estado).toLowerCase()}</Insignia>}
        </p>
      </header>

      <div className="rejilla-detalle">
        <div className="columna">
          <LimiteError seccion="la disputa">
            <SeccionDisputa pedido={pedido} />
          </LimiteError>
          <LimiteError seccion="el pedido">
            <SeccionPedido pedido={pedido} />
          </LimiteError>
          <LimiteError seccion="los cobros">
            <SeccionCobros cobros={pedido.cobros} moneda={pedido.moneda} />
          </LimiteError>
          <LimiteError seccion="las entregas">
            <SeccionEntregas pedido={pedido} />
          </LimiteError>
        </div>
        <div className="columna">
          <LimiteError seccion="el chat">
            <SeccionChat pedidoId={pedido.id} />
          </LimiteError>
          {abierta && (
            <LimiteError seccion="el formulario para resolver">
              <FormularioResolucion key={pedido.id} pedido={pedido} />
            </LimiteError>
          )}
        </div>
      </div>
    </>
  );
}

function SeccionDisputa({ pedido }: { pedido: Pedido }) {
  const d = pedido.disputa;
  return (
    <article className="tarjeta">
      <h2>Disputa</h2>
      {!d ? (
        <Vacio titulo="Este pedido no tiene disputa" />
      ) : (
        <>
          <dl className="datos">
            <Dato etiqueta="Abrió">
              <Persona perfil={d.abierta_por} />
            </Dato>
            <Dato etiqueta="Cuándo">{fecha(d.created_at)}</Dato>
          </dl>
          <h3 className="subtitulo">Motivo</h3>
          <TextoUsuario>{d.motivo}</TextoUsuario>
          {d.resolucion && (
            <>
              <h3 className="subtitulo">Resolución ({fecha(d.resuelta_en)})</h3>
              <TextoUsuario>{d.resolucion}</TextoUsuario>
            </>
          )}
        </>
      )}
    </article>
  );
}

function SeccionPedido({ pedido }: { pedido: Pedido }) {
  return (
    <article className="tarjeta">
      <h2>Pedido</h2>
      <dl className="datos">
        <Dato etiqueta="Artista">
          <Persona perfil={pedido.artista} />
        </Dato>
        <Dato etiqueta="Cliente">
          <Persona perfil={pedido.cliente} />
        </Dato>
        <Dato etiqueta="Total">
          <span className="num">{dinero(pedido.monto_total, pedido.moneda)}</span>
        </Dato>
        {pedido.anticipo_porcentaje && <Dato etiqueta="Anticipo">{Number(pedido.anticipo_porcentaje)} %</Dato>}
        <Dato etiqueta="Tarifa">{Number(pedido.tarifa_porcentaje)} %</Dato>
        {pedido.fecha_evento && <Dato etiqueta="Fecha del evento">{fecha(pedido.fecha_evento)}</Dato>}
        {pedido.lugar_evento && <Dato etiqueta="Lugar">{pedido.lugar_evento}</Dato>}
        {pedido.fecha_entrega_estimada && <Dato etiqueta="Entrega estimada">{fecha(pedido.fecha_entrega_estimada)}</Dato>}
        {pedido.guia_envio && <Dato etiqueta="Guía de envío">{pedido.guia_envio}</Dato>}
        <Dato etiqueta="Creado">{fecha(pedido.created_at)}</Dato>
        <Dato etiqueta="Id">
          <CopiarId id={pedido.id} />
        </Dato>
      </dl>
      <h3 className="subtitulo">Descripción</h3>
      <TextoUsuario>{pedido.descripcion}</TextoUsuario>
    </article>
  );
}

function SeccionCobros({ cobros, moneda }: { cobros: Cobro[]; moneda: string }) {
  return (
    <article className="tarjeta">
      <h2>Cobros</h2>
      {cobros.length === 0 ? (
        <Vacio titulo="Sin cobros todavía" />
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <th scope="col">Cobro</th>
                <th scope="col">Estado</th>
                <th scope="col" className="num">
                  Monto
                </th>
                <th scope="col" className="num">
                  Reembolsado
                </th>
              </tr>
            </thead>
            <tbody>
              {cobros.map((c) => (
                <tr key={c.id}>
                  <td>
                    {tipoCobro(c.tipo)}
                    {c.capturado_en && <span className="ayuda">Cobrado {fecha(c.capturado_en)}</span>}
                  </td>
                  <td>
                    <Insignia tono={tonoCobro(c.estado)}>{estadoCobro(c.estado)}</Insignia>
                  </td>
                  <td className="num">{dinero(c.monto, moneda)}</td>
                  <td className="num">{Number(c.monto_reembolsado) > 0 ? dinero(c.monto_reembolsado, moneda) : 'Nada'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}

function SeccionEntregas({ pedido }: { pedido: Pedido }) {
  return (
    <article className="tarjeta">
      <h2>Entregas</h2>
      {pedido.vistas_previas.length === 0 ? (
        <Vacio titulo="Sin vistas previas" />
      ) : (
        <ul className="galeria">
          {pedido.vistas_previas.map((v) => {
            const url = urlSegura(v.imagen.miniatura_url ?? v.imagen.url);
            const grande = urlSegura(v.imagen.url);
            return (
              <li key={v.id}>
                {url ? (
                  <a href={grande ?? url} target="_blank" rel="noopener noreferrer">
                    <img src={url} alt={`Vista previa del ${fecha(v.created_at)}`} loading="lazy" referrerPolicy="no-referrer" />
                  </a>
                ) : (
                  <span className="sin-imagen">Imagen no disponible</span>
                )}
                <span className="ayuda">{fecha(v.created_at)}</span>
                {v.nota && <span className="ayuda">{v.nota}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {pedido.finales.length > 0 && (
        <NoDisponible titulo={`Archivo final (${pedido.finales.length})`}>
          El archivo final es privado y la API todavía no tiene una descarga para moderación.
        </NoDisponible>
      )}
    </article>
  );
}

function SeccionChat({ pedidoId }: { pedidoId: string }) {
  const { data, isPending, error, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useMensajes(pedidoId);
  const mensajes = data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <article className="tarjeta">
      <h2>Chat de la consulta</h2>
      <p className="ayuda">Del más viejo al más nuevo. Las partes no se enteran de que moderación lo lee.</p>
      {isPending ? (
        <Cargando filas={5} etiqueta="Cargando el chat" />
      ) : error ? (
        <ErrorEstado error={error} onReintentar={() => refetch()} />
      ) : mensajes.length === 0 ? (
        <Vacio titulo="El chat está vacío" />
      ) : (
        <ol className="chat">
          {mensajes.map((m, i) => (
            <li key={`${m.created_at}-${i}`} className={`mensaje${m.remitente.es_artista ? ' mensaje-artista' : ''}`}>
              <span className="mensaje-quien">
                {m.remitente.nombre} <span className="ayuda">· {fecha(m.created_at)}</span>
              </span>
              <TextoUsuario>{m.texto}</TextoUsuario>
              {m.aviso_contacto && <Insignia tono="aviso">Intentó pasar un contacto</Insignia>}
            </li>
          ))}
        </ol>
      )}
      <CargarMas hayMas={Boolean(hasNextPage)} cargando={isFetchingNextPage} onCargar={() => fetchNextPage()} />
    </article>
  );
}

type Destino = 'completado' | 'cancelado';

function FormularioResolucion({ pedido }: { pedido: Pedido }) {
  const avisar = useAvisar();
  const resolver = useResolverDisputa(pedido.id);
  const [destino, setDestino] = useState<Destino | null>(null);
  const [texto, setTexto] = useState('');
  // Monto a devolver por cobro, como lo escribe la persona
  const [montos, setMontos] = useState<Record<string, string>>({});
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [confirmar, setConfirmar] = useState(false);

  const devolvibles = useMemo(
    () => pedido.cobros.filter((c) => c.estado === 'capturado' && reembolsable(c.monto, c.monto_reembolsado) > 0),
    [pedido.cobros],
  );
  const reembolsos = Object.entries(montos)
    .filter(([, v]) => v.trim() !== '' && Number(v) > 0)
    .map(([cobro_id, v]) => ({ cobro_id, monto: String(Number(v)) }));
  const totalDevuelto = reembolsos.reduce((s, r) => s + Number(r.monto), 0);
  const sucio = (destino !== null || texto.trim() !== '' || reembolsos.length > 0) && !resolver.isSuccess;
  const guardia = useGuardiaDeCambios(sucio);

  const validar = () => {
    const e: Record<string, string> = {};
    if (!destino) e.destino = 'Elegí cómo se cierra el pedido.';
    if (!texto.trim()) e.texto = 'Escribí la resolución: la ven las dos partes.';
    for (const c of devolvibles) {
      const v = montos[c.id]?.trim();
      if (!v) continue;
      const n = Number(v);
      const max = reembolsable(c.monto, c.monto_reembolsado);
      if (Number.isNaN(n) || n <= 0) e[c.id] = 'Escribí un monto mayor que cero o dejalo vacío.';
      else if (n > max) e[c.id] = `No puede pasar de ${dinero(max, pedido.moneda)}.`;
      else if (Math.round(n * 100) !== n * 100) e[c.id] = 'Hasta dos decimales.';
    }
    setErrores(e);
    return Object.keys(e).length === 0;
  };

  // Al corregir un campo, su error se va: no queda un aviso viejo a la vista
  const limpiarError = (campo: string) =>
    setErrores(({ [campo]: _, ...resto }) => resto);

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (validar()) setConfirmar(true);
  };

  // mutateAsync y no mutate: al resolverse, la disputa deja de estar abierta y
  // este formulario se desmonta; los callbacks de mutate ya no correrian
  const ejecutar = async () => {
    if (!destino) return;
    try {
      await resolver.mutateAsync({ destino, resolucion: texto.trim(), reembolsos });
      avisar('Disputa resuelta.');
    } catch (err) {
      setConfirmar(false);
      avisar(mensajeDe(err), 'error');
    }
  };

  return (
    <form className="tarjeta tarjeta-accion" onSubmit={enviar} noValidate>
      {guardia.dialogo}
      <h2>Resolver la disputa</h2>

      <fieldset className="opciones" aria-describedby={errores.destino ? 'error-destino' : undefined}>
        <legend>Cómo se cierra el pedido</legend>
        <label className={`opcion${destino === 'completado' ? ' activo' : ''}`}>
          <input type="radio" name="destino" checked={destino === 'completado'} onChange={() => { setDestino('completado'); limpiarError('destino'); }} />
          <span>
            <strong>Completado</strong>
            <span className="ayuda">Se da por entregado: se cobra lo que estaba autorizado y el artista recibe su pago.</span>
          </span>
        </label>
        <label className={`opcion${destino === 'cancelado' ? ' activo' : ''}`}>
          <input type="radio" name="destino" checked={destino === 'cancelado'} onChange={() => { setDestino('cancelado'); limpiarError('destino'); }} />
          <span>
            <strong>Cancelado</strong>
            <span className="ayuda">Se cancela: lo autorizado se libera. Lo ya cobrado solo vuelve si lo devolvés abajo.</span>
          </span>
        </label>
        {errores.destino && (
          <span id="error-destino" className="texto-error">
            {errores.destino}
          </span>
        )}
      </fieldset>

      <div className="campo">
        <label htmlFor="resolucion">Resolución</label>
        <textarea
          id="resolucion"
          rows={4}
          maxLength={RESOLUCION_MAXIMA}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={() =>
            setErrores(({ texto: _, ...resto }) => (texto.trim() ? resto : { ...resto, texto: 'Escribí la resolución: la ven las dos partes.' }))
          }
          aria-invalid={Boolean(errores.texto)}
          aria-describedby="resolucion-ayuda"
        />
        <span id="resolucion-ayuda" className={errores.texto ? 'texto-error' : 'ayuda'}>
          {errores.texto ?? `La ven las dos partes. ${texto.length}/${RESOLUCION_MAXIMA}`}
        </span>
      </div>

      <fieldset className="opciones">
        <legend>Devoluciones (opcional)</legend>
        {devolvibles.length === 0 ? (
          <p className="ayuda">No hay cobros ya cobrados para devolver.</p>
        ) : (
          devolvibles.map((c) => {
            const max = reembolsable(c.monto, c.monto_reembolsado);
            return (
              <div className="campo" key={c.id}>
                <label htmlFor={`devolver-${c.id}`}>
                  {tipoCobro(c.tipo)}: devolver hasta {dinero(max, pedido.moneda)}
                </label>
                <div className="fila-botones">
                  <input
                    id={`devolver-${c.id}`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    value={montos[c.id] ?? ''}
                    // Solo digitos y un punto decimal: nada de letras ni signos
                    onChange={(e) => {
                      limpiarError(c.id);
                      setMontos((m) => ({ ...m, [c.id]: e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') }));
                    }}
                    aria-invalid={Boolean(errores[c.id])}
                    aria-describedby={errores[c.id] ? `error-${c.id}` : undefined}
                  />
                  <button type="button" className="boton boton-secundario" onClick={() => {
                      limpiarError(c.id);
                      setMontos((m) => ({ ...m, [c.id]: String(max) }));
                    }}>
                    Todo
                  </button>
                </div>
                {errores[c.id] && (
                  <span id={`error-${c.id}`} className="texto-error">
                    {errores[c.id]}
                  </span>
                )}
              </div>
            );
          })
        )}
      </fieldset>

      <button type="submit" className="boton boton-primario" disabled={resolver.isPending}>
        Revisar y resolver
      </button>

      <Confirmar
        abierto={confirmar}
        titulo="¿Resolver la disputa?"
        textoConfirmar="Resolver"
        peligro
        pendiente={resolver.isPending}
        onConfirmar={ejecutar}
        onCancelar={() => setConfirmar(false)}>
        <p>
          El pedido se cierra como <strong>{destino === 'completado' ? 'completado' : 'cancelado'}</strong>
          {reembolsos.length > 0 ? (
            <>
              {' '}
              y se devuelven <strong>{dinero(totalDevuelto, pedido.moneda)}</strong> al cliente
            </>
          ) : (
            ' sin devoluciones'
          )}
          . Se ejecuta en la pasarela y no se puede deshacer.
        </p>
      </Confirmar>
    </form>
  );
}
