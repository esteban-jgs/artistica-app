import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Cargando } from '../components/estados';
import { useSesion } from '../lib/sesion';

export function Ingresar() {
  const { estado, ingresar } = useSesion();
  const ubicacion = useLocation();
  const [correo, setCorreo] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (estado.tipo === 'dentro') {
    const destino = (ubicacion.state as { desde?: string } | null)?.desde;
    // Solo rutas internas: nunca un destino que salga del panel
    return <Navigate to={destino?.startsWith('/') && !destino.startsWith('//') ? destino : '/'} replace />;
  }

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    if (!correo.trim() || !clave) {
      setError('Completá el correo y la contraseña.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      await ingresar(correo, clave);
      setClave('');
    } catch (causa) {
      setError(causa instanceof Error ? causa.message : 'No pudimos ingresar.');
    } finally {
      setEnviando(false);
    }
  };

  const aviso = estado.tipo === 'fuera' ? estado.aviso : undefined;

  return (
    <main className="ingreso">
      <form className="ingreso-tarjeta" onSubmit={enviar} noValidate>
        <div className="marca">
          <span className="marca-sello" aria-hidden="true">
            AT
          </span>
          <span className="marca-nombre">ArtísTica</span>
        </div>
        <h1 className="ingreso-titulo">Moderación</h1>
        <p className="ingreso-texto">Solo para cuentas de administración. Todo lo que se resuelve acá queda registrado con tu cuenta.</p>

        {estado.tipo === 'cargando' ? (
          <Cargando filas={3} etiqueta="Revisando la sesión" />
        ) : (
          <>
            {aviso && (
              <p className="nota nota-aviso" role="status">
                {aviso}
              </p>
            )}
            <div className="campo">
              <label htmlFor="correo">Correo</label>
              <input
                id="correo"
                type="email"
                autoComplete="username"
                inputMode="email"
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
                aria-invalid={Boolean(error) && !correo.trim()}
                required
              />
            </div>
            <div className="campo">
              <label htmlFor="clave">Contraseña</label>
              <input
                id="clave"
                type="password"
                autoComplete="current-password"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                aria-invalid={Boolean(error) && !clave}
                required
              />
            </div>
            {error && (
              <p className="nota nota-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="boton boton-primario boton-ancho" disabled={enviando}>
              {enviando ? 'Ingresando…' : 'Ingresar'}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
