import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = {
  /** Que parte se rompio, para el mensaje: "el chat", "los cobros"... */
  seccion: string;
  children: ReactNode;
  /** Si cambia, el limite se reinicia solo (por ejemplo, al cambiar de pantalla). */
  clave?: unknown;
};

type Estado = { error: Error | null; clave: unknown };

/**
 * Si una seccion falla al dibujarse, se cae solo esa seccion: el resto de la
 * pantalla sigue funcionando y la seccion ofrece reintentar.
 */
export class LimiteError extends Component<Props, Estado> {
  state: Estado = { error: null, clave: this.props.clave };

  static getDerivedStateFromError(error: Error): Partial<Estado> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, estado: Estado): Partial<Estado> | null {
    return props.clave !== estado.clave ? { error: null, clave: props.clave } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Solo en la consola del navegador: nada de datos a servicios externos
    console.error(`Falla al mostrar ${this.props.seccion}`, error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="estado estado-error" role="alert">
        <p className="estado-titulo">No pudimos mostrar {this.props.seccion}.</p>
        <p className="estado-texto">El resto del panel sigue funcionando.</p>
        <button type="button" className="boton boton-secundario" onClick={() => this.setState({ error: null })}>
          Reintentar
        </button>
      </div>
    );
  }
}
