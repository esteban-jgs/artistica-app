import { useState } from 'react';
import { useAvisar } from '../components/avisos';
import { Cargando, ErrorEstado, Vacio } from '../components/estados';
import { Barras, Columnas, SerieTiempo, Tarjeta, VerTabla } from '../components/graficas';
import { LimiteError } from '../components/limite-error';
import { Encabezado, useOrden } from '../components/orden';
import { descargar, mensajeDe } from '../lib/api';
import { dineroEntero as dinero, estadoPedido, tipoPedido } from '../lib/formato';
import { rutaCsvPedidos, useAnalitica } from '../lib/moderacion';
import type { Analitica as Datos } from '../lib/tipos';

const DIAS_MAXIMOS = 366;
const PRESETS = [7, 30, 90, 365];
const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DIAS_SEMANA_LARGO = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

// Fechas locales en AAAA-MM-DD, sin pasar por UTC (en Costa Rica, UTC ya es mañana desde las 6 p. m.)
const aTexto = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const desdeTexto = (t: string) => {
  const [a, m, d] = t.split('-').map(Number);
  return new Date(a ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const restarDias = (t: string, dias: number) => {
  const d = desdeTexto(t);
  d.setDate(d.getDate() - dias);
  return aTexto(d);
};
const diasEntre = (a: string, b: string) => Math.round((desdeTexto(b).getTime() - desdeTexto(a).getTime()) / 86_400_000) + 1;

const corta = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short' });
const larga = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric', month: 'long' });
const entero = new Intl.NumberFormat('es-CR');
const porcentaje = (v: string | null) => (v === null ? 'sin datos' : `${Number(v).toLocaleString('es-CR', { maximumFractionDigits: 1 })} %`);
const calificacion = (v: string | null) => (v === null ? 'sin reseñas' : `${Number(v).toLocaleString('es-CR', { maximumFractionDigits: 1 })} de 5`);

export function Analitica() {
  const hoy = aTexto(new Date());
  const [rango, setRango] = useState({ desde: restarDias(hoy, 89), hasta: hoy });
  const [borrador, setBorrador] = useState(rango);
  const [errorRango, setErrorRango] = useState<string | null>(null);
  const [bajando, setBajando] = useState(false);
  const avisar = useAvisar();
  const consulta = useAnalitica(rango.desde, rango.hasta);
  const dias = diasEntre(rango.desde, rango.hasta);
  const preset = PRESETS.find((p) => rango.hasta === hoy && dias === p);

  const aplicar = (r: { desde: string; hasta: string }) => {
    if (!r.desde || !r.hasta) return setErrorRango('Elegí las dos fechas.');
    if (r.desde > r.hasta) return setErrorRango('La fecha inicial no puede ser posterior a la final.');
    if (r.hasta > hoy) return setErrorRango('La fecha final no puede ser futura.');
    if (diasEntre(r.desde, r.hasta) > DIAS_MAXIMOS) return setErrorRango(`El rango no puede pasar de ${DIAS_MAXIMOS} días.`);
    setErrorRango(null);
    setRango(r);
    setBorrador(r);
  };

  const bajarCsv = async () => {
    setBajando(true);
    try {
      const nombre = await descargar(rutaCsvPedidos(rango.desde, rango.hasta), `pedidos_${rango.desde}_${rango.hasta}.csv`);
      avisar(`Se descargó ${nombre}.`);
    } catch (e) {
      avisar(mensajeDe(e), 'error');
    } finally {
      setBajando(false);
    }
  };

  return (
    <section className="pantalla pantalla-ancha">
      <header className="pantalla-cabecera">
        <h1>Analítica</h1>
        <p className="pantalla-texto">
          Cómo responde la plataforma: consultas, conversión a pedidos y dinero cobrado. Las fechas y las horas son de Costa Rica. No
          se miden me gusta ni seguidores.
        </p>
      </header>

      <div className="filtros" role="group" aria-label="Período">
        <div className="segmentado">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={`segmento${preset === p ? ' activo' : ''}`}
              aria-pressed={preset === p}
              onClick={() => aplicar({ desde: restarDias(hoy, p - 1), hasta: hoy })}>
              {p === 365 ? '1 año' : `${p} días`}
            </button>
          ))}
        </div>
        <form
          className="rango"
          onSubmit={(e) => {
            e.preventDefault();
            aplicar(borrador);
          }}>
          <label className="campo-en-linea">
            <span>Desde</span>
            <input type="date" value={borrador.desde} max={hoy} onChange={(e) => setBorrador((b) => ({ ...b, desde: e.target.value }))} />
          </label>
          <label className="campo-en-linea">
            <span>Hasta</span>
            <input type="date" value={borrador.hasta} max={hoy} onChange={(e) => setBorrador((b) => ({ ...b, hasta: e.target.value }))} />
          </label>
          <button type="submit" className="boton boton-secundario">
            Aplicar
          </button>
        </form>
        <button type="button" className="boton boton-secundario" onClick={bajarCsv} disabled={bajando}>
          {bajando ? 'Descargando…' : 'Descargar pedidos (CSV)'}
        </button>
      </div>
      {errorRango && (
        <p className="texto-error" role="alert">
          {errorRango}
        </p>
      )}

      {consulta.isPending ? (
        <Cargando filas={6} etiqueta="Cargando la analítica" />
      ) : consulta.error && !consulta.data ? (
        <ErrorEstado error={consulta.error} onReintentar={() => consulta.refetch()} />
      ) : consulta.data ? (
        <div className={`analitica${consulta.isPlaceholderData ? ' recargando' : ''}`} aria-busy={consulta.isFetching}>
          {consulta.error && <ErrorEstado error={consulta.error} onReintentar={() => consulta.refetch()} />}
          <Contenido datos={consulta.data} />
        </div>
      ) : null}
    </section>
  );
}

function Contenido({ datos }: { datos: Datos }) {
  const r = datos.resumen;
  const sinActividad = r.consultas === 0 && r.pedidos === 0 && r.vistas === 0;
  return (
    <>
      <LimiteError seccion="el resumen">
        <div className="indicadores">
          <Indicador etiqueta="Consultas" valor={entero.format(r.consultas)} detalle={`${entero.format(r.consultas_convertidas)} terminaron en pedido`} />
          <Indicador etiqueta="Conversión" valor={porcentaje(r.conversion)} detalle="de consulta a pedido" />
          <Indicador etiqueta="Pedidos" valor={entero.format(r.pedidos)} detalle={`${entero.format(r.pedidos_completados)} completados`} />
          <Indicador etiqueta="Cobrado" valor={dinero(r.monto_cobrado)} detalle={`${dinero(r.monto_reembolsado)} reembolsados`} />
          <Indicador etiqueta="Tarifa de servicio" valor={dinero(r.tarifa_servicio)} detalle="lo que gana ArtísTica" />
          <Indicador etiqueta="Ticket promedio" valor={r.ticket_promedio === null ? 'sin datos' : dinero(r.ticket_promedio)} detalle="por pedido cobrado" />
          <Indicador etiqueta="Calificación" valor={calificacion(r.calificacion_promedio)} detalle="promedio de las reseñas" />
          <Indicador etiqueta="Nuevos" valor={entero.format(r.perfiles_nuevos)} detalle={`perfiles, ${entero.format(r.artistas_nuevos)} artistas · ${entero.format(r.vistas)} vistas`} />
        </div>
      </LimiteError>

      {sinActividad && <Vacio titulo="Sin actividad en este período">Probá con un rango más largo.</Vacio>}

      <div className="graficas">
        <LimiteError seccion="las consultas por día">
          <SeriePorDia datos={datos} campo="consultas" titulo="Consultas por día" formato={(n) => entero.format(n)} />
        </LimiteError>
        <LimiteError seccion="los pedidos por día">
          <SeriePorDia datos={datos} campo="pedidos" titulo="Pedidos por día" formato={(n) => entero.format(n)} />
        </LimiteError>
        <LimiteError seccion="lo cobrado por día">
          <SeriePorDia datos={datos} campo="monto_cobrado" titulo="Cobrado por día" formato={(n) => dinero(n)} />
        </LimiteError>

        <LimiteError seccion="el embudo">
          <Tarjeta titulo="Pedidos por estado" subtitulo="Dónde está cada pedido creado en el período">
            <Barras
              filas={datos.embudo.map((e) => ({ etiqueta: estadoPedido(e.estado), valor: e.pedidos, texto: entero.format(e.pedidos) }))}
            />
            <VerTabla columnas={['Estado', 'Pedidos']} filas={datos.embudo.map((e) => [estadoPedido(e.estado), entero.format(e.pedidos)])} />
          </Tarjeta>
        </LimiteError>

        <LimiteError seccion="los pedidos por tipo">
          <Tarjeta titulo="Pedidos por tipo" subtitulo="Cantidad, y lo cobrado al lado">
            <Barras
              filas={datos.por_tipo.map((t) => ({
                etiqueta: tipoPedido(t.tipo),
                valor: t.pedidos,
                texto: `${entero.format(t.pedidos)} · ${dinero(t.monto_cobrado)}`,
              }))}
            />
            <VerTabla
              columnas={['Tipo', 'Pedidos', 'Cobrado']}
              filas={datos.por_tipo.map((t) => [tipoPedido(t.tipo), entero.format(t.pedidos), dinero(t.monto_cobrado)])}
            />
          </Tarjeta>
        </LimiteError>

        <LimiteError seccion="las consultas por provincia">
          <Tarjeta titulo="Consultas por provincia" subtitulo="De dónde escriben los clientes">
            {datos.por_provincia.length === 0 ? (
              <p className="ayuda">Sin consultas en el período.</p>
            ) : (
              <Barras
                filas={[...datos.por_provincia]
                  .sort((a, b) => b.consultas - a.consultas)
                  .map((p) => ({ etiqueta: p.provincia ?? 'Sin provincia', valor: p.consultas, texto: entero.format(p.consultas) }))}
              />
            )}
            <VerTabla
              columnas={['Provincia', 'Consultas', 'Pedidos']}
              filas={datos.por_provincia.map((p) => [p.provincia ?? 'Sin provincia', entero.format(p.consultas), entero.format(p.pedidos)])}
            />
          </Tarjeta>
        </LimiteError>

        <LimiteError seccion="las consultas por día de la semana">
          <Tarjeta titulo="Consultas por día de la semana" subtitulo="Cuándo escriben más">
            <Columnas
              nombre="Consultas por día de la semana"
              puntos={datos.consultas_por_dia_semana.map((v, i) => ({ etiqueta: DIAS_SEMANA[i] ?? '', etiquetaLarga: DIAS_SEMANA_LARGO[i], valor: v }))}
            />
            <VerTabla columnas={['Día', 'Consultas']} filas={datos.consultas_por_dia_semana.map((v, i) => [DIAS_SEMANA_LARGO[i] ?? '', entero.format(v)])} />
          </Tarjeta>
        </LimiteError>

        <LimiteError seccion="las consultas por hora">
          <Tarjeta titulo="Consultas por hora" subtitulo="Hora de Costa Rica">
            <Columnas
              nombre="Consultas por hora"
              cadaEtiqueta={3}
              puntos={datos.consultas_por_hora.map((v, h) => ({ etiqueta: `${h}`, etiquetaLarga: `De ${h}:00 a ${h}:59`, valor: v }))}
            />
            <VerTabla columnas={['Hora', 'Consultas']} filas={datos.consultas_por_hora.map((v, h) => [`${h}:00`, entero.format(v)])} />
          </Tarjeta>
        </LimiteError>
      </div>

      <LimiteError seccion="las categorías">
        <TablaCategorias filas={datos.por_categoria} />
      </LimiteError>
      <LimiteError seccion="los artistas destacados">
        <TablaArtistas filas={datos.artistas_destacados} />
      </LimiteError>
    </>
  );
}

function Indicador({ etiqueta, valor, detalle }: { etiqueta: string; valor: string; detalle: string }) {
  return (
    <div className="indicador">
      <span className="indicador-etiqueta">{etiqueta}</span>
      <strong className="indicador-valor">{valor}</strong>
      <span className="ayuda">{detalle}</span>
    </div>
  );
}

function SeriePorDia({
  datos,
  campo,
  titulo,
  formato,
}: {
  datos: Datos;
  campo: 'consultas' | 'pedidos' | 'monto_cobrado';
  titulo: string;
  formato: (n: number) => string;
}) {
  const puntos = datos.por_dia.map((d) => ({
    etiqueta: corta.format(desdeTexto(d.dia)),
    etiquetaLarga: larga.format(desdeTexto(d.dia)),
    valor: Number(d[campo]),
  }));
  const total = puntos.reduce((s, p) => s + p.valor, 0);
  return (
    <Tarjeta titulo={titulo} subtitulo={`En total: ${formato(total)}`}>
      <SerieTiempo puntos={puntos} formato={formato} nombre={titulo} />
      <VerTabla columnas={['Día', titulo]} filas={puntos.map((p) => [p.etiquetaLarga, formato(p.valor)])} />
    </Tarjeta>
  );
}

function TablaCategorias({ filas }: { filas: Datos['por_categoria'] }) {
  const { ordenados, orden, alternar } = useOrden(filas, {
    categoria: (c) => c.categoria,
    consultas: (c) => c.consultas,
    pedidos: (c) => c.pedidos,
    conversion: (c) => (c.conversion === null ? null : Number(c.conversion)),
  });
  return (
    <Tarjeta titulo="Por categoría" subtitulo="Qué tipo de arte se consulta y cuánto termina en pedido">
      {filas.length === 0 ? (
        <p className="ayuda">Sin consultas en el período.</p>
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <Encabezado columna="categoria" orden={orden} onAlternar={alternar}>
                  Categoría
                </Encabezado>
                <Encabezado columna="consultas" orden={orden} onAlternar={alternar} num>
                  Consultas
                </Encabezado>
                <Encabezado columna="pedidos" orden={orden} onAlternar={alternar} num>
                  Pedidos
                </Encabezado>
                <Encabezado columna="conversion" orden={orden} onAlternar={alternar} num>
                  Conversión
                </Encabezado>
              </tr>
            </thead>
            <tbody>
              {ordenados.map((c) => (
                <tr key={c.categoria}>
                  <td>{c.categoria}</td>
                  <td className="num">{entero.format(c.consultas)}</td>
                  <td className="num">{entero.format(c.pedidos)}</td>
                  <td className="num">{porcentaje(c.conversion)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}

function TablaArtistas({ filas }: { filas: Datos['artistas_destacados'] }) {
  const { ordenados, orden, alternar } = useOrden(filas, {
    artista: (a) => a.nombre,
    consultas: (a) => a.consultas,
    pedidos: (a) => a.pedidos,
    conversion: (a) => (a.conversion === null ? null : Number(a.conversion)),
    cobrado: (a) => Number(a.monto_cobrado),
    calificacion: (a) => (a.calificacion_promedio === null ? null : Number(a.calificacion_promedio)),
  });
  return (
    <Tarjeta titulo="Artistas destacados" subtitulo="Por respuesta real: consultas, pedidos y dinero, no por seguidores">
      {filas.length === 0 ? (
        <p className="ayuda">Sin artistas con actividad en el período.</p>
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla">
            <thead>
              <tr>
                <Encabezado columna="artista" orden={orden} onAlternar={alternar}>
                  Artista
                </Encabezado>
                <Encabezado columna="consultas" orden={orden} onAlternar={alternar} num>
                  Consultas
                </Encabezado>
                <Encabezado columna="pedidos" orden={orden} onAlternar={alternar} num>
                  Pedidos
                </Encabezado>
                <Encabezado columna="conversion" orden={orden} onAlternar={alternar} num>
                  Conversión
                </Encabezado>
                <Encabezado columna="cobrado" orden={orden} onAlternar={alternar} num>
                  Cobrado
                </Encabezado>
                <Encabezado columna="calificacion" orden={orden} onAlternar={alternar} num>
                  Calificación
                </Encabezado>
              </tr>
            </thead>
            <tbody>
              {ordenados.map((a) => (
                <tr key={a.handle}>
                  <td>
                    <span className="persona">
                      <span className="persona-nombre">{a.nombre}</span>
                      <span className="persona-handle">@{a.handle}</span>
                    </span>
                  </td>
                  <td className="num">{entero.format(a.consultas)}</td>
                  <td className="num">{entero.format(a.pedidos)}</td>
                  <td className="num">{porcentaje(a.conversion)}</td>
                  <td className="num">{dinero(a.monto_cobrado)}</td>
                  <td className="num">{calificacion(a.calificacion_promedio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}
