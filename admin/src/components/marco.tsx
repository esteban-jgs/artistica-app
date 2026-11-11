import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useSesion } from '../lib/sesion';
import { useTema, type Tema } from '../lib/tema';
import { Confirmar } from './confirmar';
import { LimiteError } from './limite-error';

const SECCIONES = [
  { a: '/', texto: 'Inicio', fin: true },
  { a: '/reportes', texto: 'Reportes' },
  { a: '/disputas', texto: 'Disputas' },
  { a: '/pagos', texto: 'Pagos con error' },
  { a: '/analitica', texto: 'Analítica' },
  { a: '/cuentas', texto: 'Cuentas', pronto: true },
];

const TEMAS: { valor: Tema; texto: string }[] = [
  { valor: 'sistema', texto: 'Sistema' },
  { valor: 'claro', texto: 'Claro' },
  { valor: 'oscuro', texto: 'Oscuro' },
];

export function Marco() {
  const { estado, salir } = useSesion();
  const [tema, setTema] = useTema();
  const [confirmarSalida, setConfirmarSalida] = useState(false);
  const ubicacion = useLocation();
  const perfil = estado.tipo === 'dentro' ? estado.perfil : null;

  return (
    <div className="marco">
      <a href="#contenido" className="saltar">
        Ir al contenido
      </a>
      <header className="cabecera">
        <div className="marca">
          <span className="marca-sello" aria-hidden="true">
            AT
          </span>
          <span className="marca-nombre">ArtísTica</span>
          <span className="marca-area">Moderación</span>
        </div>
        <div className="cabecera-derecha">
          <label className="selector-tema">
            <span className="solo-lector">Tema</span>
            <select value={tema} onChange={(e) => setTema(e.target.value as Tema)}>
              {TEMAS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  Tema: {t.texto}
                </option>
              ))}
            </select>
          </label>
          {perfil && (
            <span className="quien" title={`@${perfil.handle}`}>
              {perfil.nombre}
            </span>
          )}
          <button type="button" className="boton boton-secundario" onClick={() => setConfirmarSalida(true)}>
            Cerrar sesión
          </button>
        </div>
      </header>

      <nav className="lateral" aria-label="Secciones">
        <ul>
          {SECCIONES.map((s) => (
            <li key={s.a}>
              <NavLink to={s.a} end={s.fin} className={({ isActive }) => `enlace-lateral${isActive ? ' activo' : ''}`}>
                <span>{s.texto}</span>
                {s.pronto && <span className="insignia insignia-aviso">Pronto</span>}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <main id="contenido" className="contenido" tabIndex={-1}>
        <LimiteError seccion="esta pantalla" clave={ubicacion.pathname}>
          <Outlet />
        </LimiteError>
      </main>

      <Confirmar
        abierto={confirmarSalida}
        titulo="¿Cerrar la sesión?"
        textoConfirmar="Cerrar sesión"
        onConfirmar={() => {
          setConfirmarSalida(false);
          salir();
        }}
        onCancelar={() => setConfirmarSalida(false)}>
        <p>Se borra todo lo cargado en esta pestaña. Para volver hay que ingresar de nuevo.</p>
      </Confirmar>
    </div>
  );
}
