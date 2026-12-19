import type { ReactNode } from 'react';
import type { PerfilResumido } from '../lib/tipos';

export type Tono = 'neutro' | 'ok' | 'aviso' | 'peligro' | 'ia' | 'info';

export function Insignia({ tono = 'neutro', children }: { tono?: Tono; children: ReactNode }) {
  return <span className={`insignia insignia-${tono}`}>{children}</span>;
}

export function Persona({ perfil }: { perfil: PerfilResumido }) {
  return (
    <span className="persona">
      <span className="persona-nombre">{perfil.nombre}</span>
      <span className="persona-handle">
        @{perfil.handle}
        {perfil.es_artista ? ' · artista' : ' · cliente'}
        {perfil.verificado ? ' · verificado' : ''}
      </span>
    </span>
  );
}

/** Texto que el usuario escribio: se respeta el salto de linea y se corta si es muy largo. */
export function TextoUsuario({ children }: { children: string }) {
  return <p className="texto-usuario">{children}</p>;
}

export function Dato({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <div className="dato">
      <dt>{etiqueta}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function CopiarId({ id }: { id: string }) {
  return (
    <button
      type="button"
      className="copiar"
      title="Copiar el identificador"
      onClick={() => navigator.clipboard?.writeText(id).catch(() => undefined)}>
      <code>{id.slice(0, 8)}</code>
      <span className="solo-lector">Copiar el identificador completo</span>
    </button>
  );
}
