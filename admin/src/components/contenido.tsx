import { fecha, partesMotivo, urlSegura } from '../lib/formato';
import type { ContenidoReportado as Contenido, ObraOriginal, PerfilResumido, Reporte } from '../lib/tipos';
import { NoDisponible } from './estados';
import { LimiteError } from './limite-error';
import { Insignia, TextoUsuario } from './piezas';

function Imagen({ url, alt }: { url: string | null | undefined; alt: string }) {
  const segura = urlSegura(url);
  if (!segura) return null;
  return (
    <a href={segura} target="_blank" rel="noopener noreferrer" className="contenido-imagen">
      <img src={segura} alt={alt} loading="lazy" referrerPolicy="no-referrer" />
      <span className="solo-lector"> (abre la imagen completa)</span>
    </a>
  );
}

const quien = (p: PerfilResumido | null | undefined) => (p ? `${p.nombre} · @${p.handle}` : 'Autor desconocido');

/** Lo reportado, tal como lo manda la API (lote 17): sirve para cualquier tipo. */
function FichaContenido({ c, etiqueta }: { c: Contenido; etiqueta?: { texto: string; tono: 'ok' | 'peligro' } }) {
  return (
    <div className="ficha-contenido">
      {etiqueta && <Insignia tono={etiqueta.tono}>{etiqueta.texto}</Insignia>}
      {c.retirado && <Insignia tono="aviso">Ya retirado</Insignia>}
      <Imagen url={c.imagen_url} alt={c.titulo ? `Imagen de ${c.titulo}` : 'Imagen reportada'} />
      {c.titulo && <strong>{c.titulo}</strong>}
      {c.calificacion !== null && (
        <span aria-label={`${c.calificacion} estrellas de 5`}>
          {'★'.repeat(c.calificacion)}
          {'☆'.repeat(Math.max(0, 5 - c.calificacion))}
        </span>
      )}
      {c.texto && <TextoUsuario>{c.texto}</TextoUsuario>}
      <span className="ayuda">
        {quien(c.autor)} · {fecha(c.creado_en)}
      </span>
    </div>
  );
}

function FichaOriginal({ o, etiqueta }: { o: ObraOriginal; etiqueta: { texto: string; tono: 'ok' | 'peligro' } }) {
  return (
    <div className="ficha-contenido">
      <Insignia tono={etiqueta.tono}>{etiqueta.texto}</Insignia>
      <Imagen url={o.imagen_url} alt={`Imagen de la obra ${o.titulo}`} />
      <strong>{o.titulo}</strong>
      <span className="ayuda">
        {quien(o.autor)} · subida {fecha(o.creado_en)}
      </span>
    </div>
  );
}

/** Original y reportado lado a lado; el que se subió primero se toma como original. */
function Comparacion({ c, o }: { c: Contenido; o: ObraOriginal }) {
  const originalPrimero = new Date(o.creado_en) <= new Date(c.creado_en);
  const original = { texto: 'Original: se subió primero', tono: 'ok' as const };
  const copia = { texto: 'Copia: se subió después', tono: 'peligro' as const };
  return (
    <div className="comparacion-bloque">
      <div className="comparacion">
        {originalPrimero ? (
          <>
            <FichaOriginal o={o} etiqueta={original} />
            <FichaContenido c={c} etiqueta={copia} />
          </>
        ) : (
          <>
            <FichaContenido c={c} etiqueta={original} />
            <FichaOriginal o={o} etiqueta={copia} />
          </>
        )}
      </div>
      {!originalPrimero && (
        <p className="nota nota-aviso">Lo reportado se subió antes que el supuesto original: revisá con cuidado antes de retirar.</p>
      )}
    </div>
  );
}

export function ContenidoReportado({ reporte }: { reporte: Reporte }) {
  const { codigo, detalle } = partesMotivo(reporte.motivo);
  const c = reporte.contenido;
  const o = reporte.original;
  const esCopia = codigo === 'plagio' || codigo === 'posible_duplicado';

  return (
    <section className="contenido-reportado" aria-label="Contenido reportado">
      <h3 className="subtitulo">{o?.obra ? 'Original y reportado' : 'Lo que se reportó'}</h3>
      {reporte.origen === 'ia' && detalle && codigo !== 'posible_duplicado' && (
        <p className="nota">
          <strong>La IA dice:</strong> {detalle}
        </p>
      )}
      <LimiteError seccion="el contenido reportado" clave={reporte.id}>
        {!c ? (
          <NoDisponible titulo="Vista del contenido">La API no mandó el contenido de este reporte.</NoDisponible>
        ) : o?.obra ? (
          <Comparacion c={c} o={o.obra} />
        ) : (
          <FichaContenido c={c} />
        )}
      </LimiteError>
      {esCopia && o?.perfil && !o.obra && (
        <p className="nota">
          Quien reportó indicó como original a <strong>{o.perfil.nombre}</strong> (@{o.perfil.handle}). Revisá su perfil para
          comparar.
        </p>
      )}
      {esCopia && !o?.perfil && !o?.obra && (
        <p className="nota nota-aviso">No se indicó cuál es el original. Revisá la obra y el perfil del artista antes de decidir.</p>
      )}
    </section>
  );
}
