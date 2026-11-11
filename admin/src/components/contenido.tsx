import { ApiError } from '../lib/api';
import { dinero, fecha, legible, obraOriginal, partesMotivo, urlSegura } from '../lib/formato';
import { useObra, usePublicacion } from '../lib/moderacion';
import type { ImagenPublica, ObraPublica, Reporte } from '../lib/tipos';
import { Cargando, ErrorEstado, NoDisponible } from './estados';
import { LimiteError } from './limite-error';
import { Insignia, TextoUsuario } from './piezas';

function Imagen({ imagen, alt }: { imagen: ImagenPublica | undefined; alt: string }) {
  const chica = urlSegura(imagen?.miniatura_url ?? imagen?.url);
  const grande = urlSegura(imagen?.url);
  if (!chica) return <span className="sin-imagen">Imagen no disponible</span>;
  return (
    <a href={grande ?? chica} target="_blank" rel="noopener noreferrer" className="contenido-imagen">
      <img src={chica} alt={alt} loading="lazy" referrerPolicy="no-referrer" />
      <span className="solo-lector"> (abre la imagen completa)</span>
    </a>
  );
}

/** Un 404 del contenido no es una falla: ya se retiro o el autor lo borro. */
function FallaContenido({ error, onReintentar }: { error: unknown; onReintentar: () => void }) {
  if (error instanceof ApiError && error.status === 404) {
    return <p className="nota">Este contenido ya no está: se retiró o su autor lo borró.</p>;
  }
  return <ErrorEstado error={error} onReintentar={onReintentar} />;
}

function FichaObra({ obra, etiqueta }: { obra: ObraPublica; etiqueta?: { texto: string; tono: 'ok' | 'peligro' } }) {
  return (
    <div className="ficha-contenido">
      {etiqueta && <Insignia tono={etiqueta.tono}>{etiqueta.texto}</Insignia>}
      <Imagen imagen={obra.medios[0]} alt={`Imagen de la obra ${obra.titulo}`} />
      <strong>{obra.titulo}</strong>
      <span className="ayuda">
        @{obra.artista_handle} · subida {fecha(obra.created_at)}
      </span>
      <span className="ayuda">
        {legible(obra.estado)}
        {obra.precio ? ` · ${dinero(obra.precio)}` : ''}
      </span>
    </div>
  );
}

function VistaObra({ id }: { id: string }) {
  const { data, isPending, error, refetch } = useObra(id);
  if (isPending) return <Cargando filas={2} etiqueta="Cargando la obra" />;
  if (error) return <FallaContenido error={error} onReintentar={() => refetch()} />;
  return (
    <>
      <FichaObra obra={data} />
      {data.descripcion && <TextoUsuario>{data.descripcion}</TextoUsuario>}
    </>
  );
}

function VistaPublicacion({ id }: { id: string }) {
  const { data, isPending, error, refetch } = usePublicacion(id);
  if (isPending) return <Cargando filas={2} etiqueta="Cargando la publicación" />;
  if (error) return <FallaContenido error={error} onReintentar={() => refetch()} />;
  return (
    <div className="ficha-contenido">
      {data.medios.length > 0 && <Imagen imagen={data.medios[0]} alt={`Imagen de la publicación de ${data.artista.nombre}`} />}
      <span className="ayuda">
        {data.artista.nombre} · @{data.artista.handle} · {fecha(data.created_at)}
      </span>
      <TextoUsuario>{data.texto}</TextoUsuario>
      {data.obra && <span className="ayuda">Muestra la obra «{data.obra.titulo}»</span>}
    </div>
  );
}

/** Original y posible copia lado a lado; la mas vieja se marca como original. */
function Comparacion({ copiaId, originalId }: { copiaId: string; originalId: string }) {
  const copia = useObra(copiaId);
  const original = useObra(originalId);
  if (copia.isPending || original.isPending) return <Cargando filas={3} etiqueta="Cargando las dos obras" />;
  if (copia.error) return <FallaContenido error={copia.error} onReintentar={() => copia.refetch()} />;
  if (original.error) return <FallaContenido error={original.error} onReintentar={() => original.refetch()} />;

  // El reporte cae sobre la obra subida despues, pero se ordena por fecha para no suponer
  const [primera, segunda] =
    new Date(original.data.created_at) <= new Date(copia.data.created_at) ? [original.data, copia.data] : [copia.data, original.data];
  const mismoArtista = primera.artista_id === segunda.artista_id;

  return (
    <div className="comparacion-bloque">
      <p className="ayuda">
        Las dos imágenes tienen la misma huella: son la misma imagen aunque se haya recomprimido. La que se subió primero se
        toma como original.
      </p>
      <div className="comparacion">
        <FichaObra obra={primera} etiqueta={{ texto: 'Original: se subió primero', tono: 'ok' }} />
        <FichaObra obra={segunda} etiqueta={{ texto: 'Copia: se subió después', tono: 'peligro' }} />
      </div>
      {mismoArtista && <p className="nota">Las dos son del mismo artista: probablemente la subió dos veces.</p>}
    </div>
  );
}

const SIN_VISTA: Record<string, string> = {
  comentario: 'el comentario',
  servicio: 'el servicio',
  perfil: 'el perfil',
  medio: 'la imagen',
};

/** Qué se reportó: el contenido real cuando la API lo deja ver, y la comparacion si es una posible copia. */
export function ContenidoReportado({ reporte }: { reporte: Reporte }) {
  const { codigo, detalle } = partesMotivo(reporte.motivo);
  const codigoPlagio = codigo === 'plagio';
  const original = obraOriginal(reporte.motivo);
  const tipo = reporte.objetivo_tipo;

  return (
    <section className="contenido-reportado" aria-label="Contenido reportado">
      <h3 className="subtitulo">{original ? 'Original y copia' : 'Lo que se reportó'}</h3>
      {codigoPlagio && reporte.origen === 'usuario' && (
        <p className="nota nota-aviso">
          Quien reportó no indicó cuál es el original: la API todavía no lo guarda (E15). Revisá la obra y el perfil del artista
          antes de decidir.
        </p>
      )}
      {reporte.origen === 'ia' && detalle && !original && (
        <p className="nota">
          <strong>La IA dice:</strong> {detalle}
        </p>
      )}
      <LimiteError seccion="el contenido reportado" clave={reporte.id}>
        {original && tipo === 'obra' ? (
          <Comparacion copiaId={reporte.objetivo_id} originalId={original} />
        ) : tipo === 'obra' ? (
          <VistaObra id={reporte.objetivo_id} />
        ) : tipo === 'publicacion' ? (
          <VistaPublicacion id={reporte.objetivo_id} />
        ) : (
          <NoDisponible titulo="Vista del contenido">
            La API todavía no deja ver {SIN_VISTA[tipo] ?? 'este contenido'} reportado ni el detalle de quien reporta. Está pedido
            al backend (E11).
          </NoDisponible>
        )}
      </LimiteError>
    </section>
  );
}
