import { Link } from 'react-router';
import { ErrorEstado } from '../components/estados';
import { LimiteError } from '../components/limite-error';
import { useConteo } from '../lib/moderacion';
import { useSesion } from '../lib/sesion';

function Contador({ titulo, ruta, extra, a, texto }: { titulo: string; ruta: string; extra?: Record<string, string>; a: string; texto: string }) {
  const { data, isPending, error, refetch } = useConteo(ruta, extra);
  return (
    <article className="contador">
      <h2 className="contador-titulo">{titulo}</h2>
      {isPending ? (
        <p className="contador-numero contador-cargando" aria-label="Cargando">
          …
        </p>
      ) : error ? (
        <ErrorEstado error={error} onReintentar={() => refetch()} />
      ) : (
        <p className="contador-numero">
          {data.cantidad}
          {data.hayMas ? '+' : ''}
        </p>
      )}
      <p className="contador-texto">{texto}</p>
      <Link to={a} className="enlace">
        Ver {titulo.toLowerCase()}
      </Link>
    </article>
  );
}

export function Inicio() {
  const { estado } = useSesion();
  const nombre = estado.tipo === 'dentro' ? estado.perfil.nombre.split(' ')[0] : '';
  return (
    <section className="pantalla">
      <header className="pantalla-cabecera">
        <h1>Hola{nombre ? `, ${nombre}` : ''}</h1>
        <p className="pantalla-texto">Lo que espera una decisión. Cada recuadro carga por su cuenta: si uno falla, los demás siguen.</p>
      </header>
      <div className="contadores">
        <LimiteError seccion="los reportes pendientes">
          <Contador
            titulo="Reportes"
            ruta="/moderacion/reportes"
            extra={{ estado: 'pendiente' }}
            a="/reportes"
            texto="Pendientes, de personas y de la IA."
          />
        </LimiteError>
        <LimiteError seccion="las disputas abiertas">
          <Contador titulo="Disputas" ruta="/moderacion/disputas" a="/disputas" texto="Abiertas, con el dinero retenido." />
        </LimiteError>
        <LimiteError seccion="los pagos con error">
          <Contador titulo="Pagos con error" ruta="/moderacion/pagos/eventos" a="/pagos" texto="Avisos de la pasarela sin resolver." />
        </LimiteError>
      </div>
      <p className="pantalla-pie">
        La IA solo marca para revisión: nunca retira ni banea sola. Lo decide una persona desde acá.
      </p>
    </section>
  );
}
