import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useAvisar } from '../components/avisos';
import { useGuardiaDeCambios } from '../components/cambios-sin-guardar';
import { Confirmar } from '../components/confirmar';
import { CargarMas, Cargando, ErrorEstado, Vacio } from '../components/estados';
import { LimiteError } from '../components/limite-error';
import { Encabezado, useOrden } from '../components/orden';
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
  urlSegura,
} from '../lib/formato';
import { descargaFinal, useMensajes, usePedido, useResolverDisputa } from '../lib/moderacion';
import type { Cobro, Pedido } from '../lib/tipos';

const RESOLUCION_MAXIMA = 2000;

const tonoCobro = (e: string): Tono =>
  e === 'capturado' ? 'ok' : e === 'autorizado' ? 'info' : e === 'reembolsado' ? 'aviso' : 'neutro';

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
  const { ordenados, orden, alternar } = useOrden(cobros, {
    cobro: (c) => tipoCobro(c.tipo),
    estado: (c) => estadoCobro(c.estado),
    monto: (c) => Number(c.monto),
    reembolsado: (c) => Number(c.monto_reembolsado),
  });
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
                <Encabezado columna="cobro" orden={orden} onAlternar={alternar}>
                  Cobro
                </Encabezado>
                <Encabezado columna="estado" orden={orden} onAlternar={alternar}>
                  Estado
                </Encabezado>
                <Encabezado columna="monto" orden={orden} onAlternar={alternar} num>
                  Monto
                </Encabezado>
                <Encabezado columna="reembolsado" orden={orden} onAlternar={alternar} num>
                  Reembolsado
                </Encabezado>
              </tr>
            </thead>
            <tbody>
              {ordenados.map((c) => (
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
        <div className="finales">
          <h3 className="subtitulo">Archivo final</h3>
          {pedido.finales.map((f, i) => (
            <DescargaFinal key={f.id} pedidoId={pedido.id} entregableId={f.id} nombre={pedido.finales.length > 1 ? `Archivo final ${i + 1}` : 'Archivo final'} creado={f.created_at} />
          ))}
        </div>
      )}
    </article>
  );
}

/**
 * El archivo final es privado: la API firma un enlace corto (E14). Se pide al
 * tocar y se muestra para abrirlo con un clic propio, que el navegador no bloquea.
 */
function DescargaFinal({ pedidoId, entregableId, nombre, creado }: { pedidoId: string; entregableId: string; nombre: string; creado: string }) {
  const [enlace, setEnlace] = useState<{ url: string; expira_en: string } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = urlSegura(enlace?.url);

  const pedir = async () => {
    setCargando(true);
    setError(null);
    try {
      setEnlace(await descargaFinal(pedidoId, entregableId));
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="fila-botones">
      <span>
        {nombre} <span className="ayuda">Subido {fecha(creado)}</span>
      </span>
      {url ? (
        <a className="boton boton-primario" href={url} target="_blank" rel="noopener noreferrer">
          Abrir ({`vence ${new Date(enlace?.expira_en ?? '').toLocaleTimeString('es-CR', { hour: 'numeric', minute: '2-digit' })}`})
        </a>
      ) : (
        <button type="button" className="boton boton-secundario" onClick={pedir} disabled={cargando}>
          {cargando ? 'Pidiendo enlace…' : 'Pedir enlace de descarga'}
        </button>
      )}
      {error && <span className="texto-error">{error}</span>}
    </div>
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
type Devolucion = 'nada' | 'todo' | 'monto';

const redondear = (n: number) => Math.round(n * 100) / 100;

/** Lo que cambia de manos segun como se cierra y cuanto se devuelve. */
function calcularPlata(pedido: Pedido, destino: Destino | null, devuelto: number) {
  const cobrado = pedido.cobros
    .filter((c) => c.estado === 'capturado')
    .reduce((s, c) => s + reembolsable(c.monto, c.monto_reembolsado), 0);
  const autorizado = pedido.cobros.filter((c) => c.estado === 'autorizado').reduce((s, c) => s + Number(c.monto), 0);
  // Completar cobra lo autorizado; cancelar lo libera
  const alArtista = redondear((destino === 'completado' ? cobrado + autorizado : cobrado) - devuelto);
  const pagaCliente = redondear((destino === 'completado' ? cobrado + autorizado : cobrado) - devuelto);
  return { cobrado: redondear(cobrado), autorizado: redondear(autorizado), alArtista, pagaCliente };
}

/** La API pide la devolucion por cobro: se reparte entre los cobros ya cobrados, en orden. */
function repartir(cobros: Cobro[], total: number) {
  let resta = redondear(total);
  const reembolsos: { cobro_id: string; monto: string }[] = [];
  for (const c of cobros) {
    if (resta <= 0) break;
    if (c.estado !== 'capturado') continue;
    const parte = Math.min(resta, reembolsable(c.monto, c.monto_reembolsado));
    if (parte > 0) {
      reembolsos.push({ cobro_id: c.id, monto: String(redondear(parte)) });
      resta = redondear(resta - parte);
    }
  }
  return reembolsos;
}

const FRASES = {
  artista: 'Revisamos el chat, las entregas y los pagos. El trabajo se entregó según lo acordado, así que el pedido se completa y el artista recibe su pago.',
  cliente: 'Revisamos el chat, las entregas y los pagos. No se entregó lo acordado, así que el pedido se cancela y se le devuelve al cliente lo que pagó.',
  parcial: 'Revisamos el chat, las entregas y los pagos. Se entregó una parte de lo acordado, así que el pago se reparte entre las dos partes.',
  contacto: 'Recordatorio: pedir pagos o datos de contacto fuera de ArtísTica no está permitido. Si se repite, la cuenta puede suspenderse.',
};

function FormularioResolucion({ pedido }: { pedido: Pedido }) {
  const avisar = useAvisar();
  const resolver = useResolverDisputa(pedido.id);
  const chat = useMensajes(pedido.id);
  const huboContacto = chat.data?.pages.some((p) => p.items.some((m) => m.aviso_contacto)) ?? false;

  const [destino, setDestino] = useState<Destino | null>(null);
  const [devolucion, setDevolucion] = useState<Devolucion>('nada');
  const [monto, setMonto] = useState('');
  const [texto, setTexto] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [confirmar, setConfirmar] = useState(false);

  const base = calcularPlata(pedido, destino, 0);
  const maximo = base.cobrado;
  const devuelto = devolucion === 'todo' ? maximo : devolucion === 'monto' ? Math.min(Number(monto) || 0, maximo) : 0;
  const plata = calcularPlata(pedido, destino, devuelto);
  const reembolsos = useMemo(() => repartir(pedido.cobros, devuelto), [pedido.cobros, devuelto]);
  const sucio = (destino !== null || texto.trim() !== '' || devolucion !== 'nada') && !resolver.isSuccess;
  const guardia = useGuardiaDeCambios(sucio);
  const nombreArtista = pedido.artista.nombre.split(' ')[0] || 'El artista';
  const nombreCliente = pedido.cliente.nombre.split(' ')[0] || 'el cliente';

  const limpiarError = (campo: string) => setErrores(({ [campo]: _, ...resto }) => resto);

  const sumarFrase = (frase: string) => {
    setTexto((t) => (t.includes(frase) ? t : t.trim() ? `${t.trim()}\n\n${frase}` : frase));
    limpiarError('texto');
  };

  const atajo = (tipo: 'artista' | 'cliente' | 'mitad') => {
    setErrores({});
    if (tipo === 'artista') {
      setDestino('completado');
      setDevolucion('nada');
      setMonto('');
    } else if (tipo === 'cliente') {
      setDestino('cancelado');
      setDevolucion(maximo > 0 ? 'todo' : 'nada');
      setMonto('');
    } else {
      // La mitad del total, hasta donde alcance lo ya cobrado
      const total = calcularPlata(pedido, 'completado', 0).pagaCliente;
      setDestino('completado');
      setDevolucion('monto');
      setMonto(String(redondear(Math.min(total / 2, maximo))));
    }
    // La frase de la decision anterior se cambia por la nueva; lo escrito a mano queda
    const nueva = FRASES[tipo === 'mitad' ? 'parcial' : tipo];
    setTexto((t) => {
      const anterior = [FRASES.artista, FRASES.cliente, FRASES.parcial].find((f) => t.includes(f));
      if (anterior) return t.replace(anterior, nueva);
      return t.trim() ? `${nueva}\n\n${t.trim()}` : nueva;
    });
  };

  // Combinaciones validas pero que casi siempre son un descuido
  const avisos: string[] = [];
  if (destino === 'cancelado' && devuelto === 0 && plata.cobrado > 0)
    avisos.push(`Se cancela, pero ${nombreArtista} se queda con ${dinero(plata.cobrado, pedido.moneda)} ya cobrados. Si no entregó nada, lo normal es devolverlo.`);
  if (destino === 'completado' && devuelto > 0 && plata.alArtista <= 0)
    avisos.push('Se completa pero se devuelve todo: el artista no recibe nada. ¿No es una cancelación?');
  if (huboContacto && !texto.includes(FRASES.contacto))
    avisos.push('En el chat hubo un intento de pasar un contacto o un pago por fuera. Conviene sumar el recordatorio a la resolución.');

  const validar = () => {
    const e: Record<string, string> = {};
    if (!destino) e.destino = 'Elegí cómo se cierra el pedido.';
    if (!texto.trim()) e.texto = 'Escribí la resolución: la ven las dos partes.';
    if (devolucion === 'monto') {
      const n = Number(monto);
      if (!monto.trim() || Number.isNaN(n) || n <= 0) e.monto = 'Escribí cuánto se devuelve, o elegí "Nada".';
      else if (n > maximo) e.monto = `No puede pasar de lo cobrado: ${dinero(maximo, pedido.moneda)}.`;
      else if (Math.round(n * 100) !== n * 100) e.monto = 'Hasta dos decimales.';
    }
    setErrores(e);
    return Object.keys(e).length === 0;
  };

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

  const tarifa = Number(pedido.tarifa_porcentaje);

  return (
    <form className="tarjeta tarjeta-accion" onSubmit={enviar} noValidate>
      {guardia.dialogo}
      <h2>Resolver la disputa</h2>

      <div className="atajos" role="group" aria-label="Decisiones rápidas">
        <button type="button" className="boton boton-secundario" onClick={() => atajo('artista')}>
          A favor del artista
        </button>
        <button type="button" className="boton boton-secundario" onClick={() => atajo('cliente')}>
          A favor del cliente
        </button>
        <button type="button" className="boton boton-secundario" onClick={() => atajo('mitad')} disabled={maximo <= 0}>
          Mitad y mitad
        </button>
      </div>
      {maximo <= 0 && <p className="ayuda">Todavía no hay nada cobrado: no se puede devolver, solo completar o cancelar.</p>}

      <fieldset className="opciones" aria-describedby={errores.destino ? 'error-destino' : undefined}>
        <legend>1. ¿Cómo se cierra el pedido?</legend>
        <label className={`opcion${destino === 'completado' ? ' activo' : ''}`}>
          <input type="radio" name="destino" checked={destino === 'completado'} onChange={() => { setDestino('completado'); limpiarError('destino'); }} />
          <span>
            <strong>Se da por entregado</strong>
            <span className="ayuda">El pedido se completa. Lo que estaba autorizado se cobra y el artista recibe su pago.</span>
          </span>
        </label>
        <label className={`opcion${destino === 'cancelado' ? ' activo' : ''}`}>
          <input type="radio" name="destino" checked={destino === 'cancelado'} onChange={() => { setDestino('cancelado'); limpiarError('destino'); }} />
          <span>
            <strong>No se entregó</strong>
            <span className="ayuda">El pedido se cancela. Lo autorizado se libera; lo ya cobrado solo vuelve si lo devolvés abajo.</span>
          </span>
        </label>
        {errores.destino && (
          <span id="error-destino" className="texto-error">
            {errores.destino}
          </span>
        )}
      </fieldset>

      <fieldset className="opciones" disabled={maximo <= 0}>
        <legend>2. ¿Cuánto se le devuelve a {nombreCliente}?</legend>
        <div className="segmentado">
          {(
            [
              ['nada', 'Nada'],
              ['todo', `Todo (${dinero(maximo, pedido.moneda)})`],
              ['monto', 'Otro monto'],
            ] as const
          ).map(([valor, etiqueta]) => (
            <label key={valor} className={devolucion === valor ? 'activo' : ''}>
              <input type="radio" name="devolucion" checked={devolucion === valor} onChange={() => { setDevolucion(valor); limpiarError('monto'); }} />
              {etiqueta}
            </label>
          ))}
        </div>
        {devolucion === 'monto' && (
          <div className="campo">
            <label htmlFor="monto-devolver">Monto a devolver (de {dinero(maximo, pedido.moneda)} cobrados)</label>
            <div className="fila-botones">
              <input
                id="monto-devolver"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={monto}
                // Solo digitos y un punto decimal: nada de letras ni signos
                onChange={(e) => {
                  limpiarError('monto');
                  setMonto(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'));
                }}
                aria-invalid={Boolean(errores.monto)}
                aria-describedby={errores.monto ? 'error-monto' : undefined}
              />
              {[25, 50, 75].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className="boton boton-secundario"
                  onClick={() => {
                    limpiarError('monto');
                    setMonto(String(redondear((maximo * pct) / 100)));
                  }}>
                  {pct} %
                </button>
              ))}
            </div>
            {errores.monto && (
              <span id="error-monto" className="texto-error">
                {errores.monto}
              </span>
            )}
          </div>
        )}
      </fieldset>

      {destino && (
        <div className="resumen-plata" aria-live="polite">
          <h3 className="subtitulo">Así queda la plata</h3>
          <dl className="datos">
            <Dato etiqueta={nombreArtista}>
              <strong className="num">{dinero(Math.max(plata.alArtista, 0), pedido.moneda)}</strong>
              <span className="ayuda">antes de la tarifa de ArtísTica ({tarifa} %)</span>
            </Dato>
            <Dato etiqueta={nombreCliente}>
              {devuelto > 0 ? (
                <>
                  <strong className="num">recupera {dinero(devuelto, pedido.moneda)}</strong>
                  <span className="ayuda">en total paga {dinero(Math.max(plata.pagaCliente, 0), pedido.moneda)}</span>
                </>
              ) : (
                <strong className="num">paga {dinero(Math.max(plata.pagaCliente, 0), pedido.moneda)}</strong>
              )}
            </Dato>
            {destino === 'cancelado' && plata.autorizado > 0 && (
              <Dato etiqueta="Se libera">
                <span className="num">{dinero(plata.autorizado, pedido.moneda)}</span>
                <span className="ayuda">autorizado y sin cobrar: no se le cobra a nadie</span>
              </Dato>
            )}
          </dl>
        </div>
      )}

      {avisos.map((a) => (
        <p key={a} className="nota nota-aviso" role="status">
          {a}
        </p>
      ))}

      <div className="campo">
        <label htmlFor="resolucion">3. Resolución</label>
        <div className="frases" role="group" aria-label="Frases para sumar">
          <button type="button" className="frase" onClick={() => sumarFrase(FRASES.artista)}>
            + Entregado
          </button>
          <button type="button" className="frase" onClick={() => sumarFrase(FRASES.cliente)}>
            + No entregado
          </button>
          <button type="button" className="frase" onClick={() => sumarFrase(FRASES.parcial)}>
            + Entrega parcial
          </button>
          <button type="button" className={`frase${huboContacto ? ' frase-destacada' : ''}`} onClick={() => sumarFrase(FRASES.contacto)}>
            + Recordatorio de pagos por fuera
          </button>
        </div>
        <textarea
          id="resolucion"
          rows={5}
          maxLength={RESOLUCION_MAXIMA}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            if (e.target.value.trim()) limpiarError('texto');
          }}
          onBlur={() => !texto.trim() && setErrores((x) => ({ ...x, texto: 'Escribí la resolución: la ven las dos partes.' }))}
          aria-invalid={Boolean(errores.texto)}
          aria-describedby="resolucion-ayuda"
        />
        <span id="resolucion-ayuda" className={errores.texto ? 'texto-error' : 'ayuda'}>
          {errores.texto ?? `La ven las dos partes. ${texto.length}/${RESOLUCION_MAXIMA}`}
        </span>
      </div>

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
          El pedido se cierra como <strong>{destino === 'completado' ? 'entregado' : 'no entregado'}</strong>.{' '}
          {nombreArtista} recibe <strong>{dinero(Math.max(plata.alArtista, 0), pedido.moneda)}</strong>
          {devuelto > 0 ? (
            <>
              {' '}
              y a {nombreCliente} se le devuelven <strong>{dinero(devuelto, pedido.moneda)}</strong>
            </>
          ) : null}
          .
        </p>
        <p>Se ejecuta en la pasarela y no se puede deshacer.</p>
      </Confirmar>
    </form>
  );
}
