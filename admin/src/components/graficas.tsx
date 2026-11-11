import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

// Graficas en SVG hechas a mano: la CSP del panel solo admite scripts propios.
// Reglas (guia de visualizacion): un solo tono por grafica, nunca dos escalas en
// un eje, linea de 2px, barras de hasta 24px con la punta redondeada, grilla de
// 1px recesiva, tooltip al pasar o al enfocar, y siempre una vista de tabla.

const compacto = new Intl.NumberFormat('es-CR', { notation: 'compact', maximumFractionDigits: 1 });
const entero = new Intl.NumberFormat('es-CR');

/** Tope de eje redondo: 0 / 5 / 10, 0 / 50 / 100, 0 / 2 mil / 4 mil. */
function topeRedondo(maximo: number) {
  if (maximo <= 0) return 1;
  const potencia = 10 ** Math.floor(Math.log10(maximo));
  const paso = [1, 2, 2.5, 5, 10].find((m) => m * potencia >= maximo) ?? 10;
  return paso * potencia;
}

const etiquetaEje = (n: number) => (Math.abs(n) >= 10_000 ? compacto.format(n) : entero.format(n));

function useAncho<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => setAncho(Math.floor(e?.contentRect.width ?? 0)));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, ancho] as const;
}

/** Tooltip: el valor manda, la etiqueta acompaña. */
function Tooltip({ x, y, ancho, valor, etiqueta }: { x: number; y: number; ancho: number; valor: string; etiqueta: string }) {
  // Se da vuelta cerca del borde derecho para no salirse de la tarjeta
  const izquierda = x > ancho - 140;
  return (
    <div className="grafica-tooltip" role="presentation" style={{ left: x, top: y, transform: `translate(${izquierda ? 'calc(-100% - 10px)' : '10px'}, -50%)` }}>
      <strong>{valor}</strong>
      <span>{etiqueta}</span>
    </div>
  );
}

export type Punto = { etiqueta: string; etiquetaLarga?: string; valor: number };

const ALTO = 180;
const M = { arriba: 12, derecha: 12, abajo: 26, izquierda: 48 };

/** Una sola serie en el tiempo: linea con un lavado debajo y una cruz que lee el dia. */
export function SerieTiempo({ puntos, formato, nombre }: { puntos: Punto[]; formato: (n: number) => string; nombre: string }) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const idDesc = useId();
  const n = puntos.length;
  const ancho2 = Math.max(ancho, 200);
  const plotW = ancho2 - M.izquierda - M.derecha;
  const plotH = ALTO - M.arriba - M.abajo;
  const tope = topeRedondo(Math.max(0, ...puntos.map((p) => p.valor)));
  const x = (i: number) => M.izquierda + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v: number) => M.arriba + plotH - (v / tope) * plotH;
  const linea = puntos.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.valor).toFixed(1)}`).join(' ');
  const area = n > 0 ? `${linea} L${x(n - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z` : '';
  const ticks = [0, tope / 2, tope];
  // Primera, del medio y ultima fecha: sin amontonar etiquetas
  const marcasX = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : puntos.map((_, i) => i);

  const mover = (clientX: number, rect: DOMRect) => {
    if (n === 0) return;
    const rel = clientX - rect.left - M.izquierda;
    setActivo(Math.max(0, Math.min(n - 1, Math.round((rel / plotW) * (n - 1)))));
  };
  const teclado = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') setActivo((a) => Math.min(n - 1, (a ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setActivo((a) => Math.max(0, (a ?? n) - 1));
    else if (e.key === 'Home') setActivo(0);
    else if (e.key === 'End') setActivo(n - 1);
    else return;
    e.preventDefault();
  };
  const p = activo !== null ? puntos[activo] : undefined;
  const ultimo = puntos[n - 1];

  return (
    <div ref={ref} className="grafica">
      {ancho > 0 && (
        <svg
          width={ancho2}
          height={ALTO}
          role="img"
          aria-label={`${nombre}: línea por día`}
          aria-describedby={idDesc}
          tabIndex={0}
          onKeyDown={teclado}
          onFocus={() => setActivo((a) => a ?? n - 1)}
          onBlur={() => setActivo(null)}
          onPointerMove={(e) => mover(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setActivo(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grafica-grilla" x1={M.izquierda} x2={ancho2 - M.derecha} y1={y(t)} y2={y(t)} />
              <text className="grafica-eje" x={M.izquierda - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {etiquetaEje(t)}
              </text>
            </g>
          ))}
          {marcasX.map((i) => (
            <text
              key={i}
              className="grafica-eje"
              x={x(i)}
              y={ALTO - 6}
              textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}>
              {puntos[i]?.etiqueta}
            </text>
          ))}
          <path className="grafica-area" d={area} />
          <path className="grafica-linea" d={linea} />
          {ultimo && <circle className="grafica-punto" cx={x(n - 1)} cy={y(ultimo.valor)} r={4} />}
          {p && activo !== null && (
            <>
              <line className="grafica-cruz" x1={x(activo)} x2={x(activo)} y1={M.arriba} y2={ALTO - M.abajo} />
              <circle className="grafica-punto" cx={x(activo)} cy={y(p.valor)} r={4} />
            </>
          )}
        </svg>
      )}
      {p && activo !== null && (
        <Tooltip x={x(activo)} y={y(p.valor)} ancho={ancho2} valor={formato(p.valor)} etiqueta={p.etiquetaLarga ?? p.etiqueta} />
      )}
      <p id={idDesc} className="solo-lector">
        Con las flechas se recorre día por día. Los valores también están en la tabla.
      </p>
    </div>
  );
}

/** Columnas de un solo tono (dia de la semana, hora): la mas alta lleva su valor. */
export function Columnas({ puntos, nombre, cadaEtiqueta = 1 }: { puntos: Punto[]; nombre: string; cadaEtiqueta?: number }) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const n = puntos.length;
  const ancho2 = Math.max(ancho, 200);
  const plotW = ancho2 - M.izquierda - M.derecha;
  const plotH = ALTO - M.arriba - M.abajo;
  const maximo = Math.max(0, ...puntos.map((p) => p.valor));
  const tope = topeRedondo(maximo);
  const banda = plotW / Math.max(n, 1);
  const grosor = Math.min(24, banda - 2);
  const y = (v: number) => M.arriba + plotH - (v / tope) * plotH;
  const iMax = puntos.findIndex((p) => p.valor === maximo && maximo > 0);

  // Punta redondeada de 4px y base recta sobre la linea del cero
  const columna = (i: number, v: number) => {
    const x0 = M.izquierda + i * banda + (banda - grosor) / 2;
    const y0 = y(v);
    const base = y(0);
    const r = Math.min(4, grosor / 2, base - y0);
    if (v <= 0) return '';
    return `M${x0},${base} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + grosor - r} Q${x0 + grosor},${y0} ${x0 + grosor},${y0 + r} V${base} Z`;
  };

  const p = activo !== null ? puntos[activo] : undefined;
  return (
    <div ref={ref} className="grafica">
      {ancho > 0 && (
        <svg width={ancho2} height={ALTO} role="group" aria-label={nombre}>
          {[0, tope / 2, tope].map((t) => (
            <g key={t}>
              <line className="grafica-grilla" x1={M.izquierda} x2={ancho2 - M.derecha} y1={y(t)} y2={y(t)} />
              <text className="grafica-eje" x={M.izquierda - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {etiquetaEje(t)}
              </text>
            </g>
          ))}
          {puntos.map((pt, i) => (
            <g key={pt.etiqueta}>
              <path className={`grafica-columna${activo === i ? ' activa' : ''}`} d={columna(i, pt.valor)} />
              {i % cadaEtiqueta === 0 && (
                <text className="grafica-eje" x={M.izquierda + i * banda + banda / 2} y={ALTO - 6} textAnchor="middle">
                  {pt.etiqueta}
                </text>
              )}
              {i === iMax && (
                <text className="grafica-valor" x={M.izquierda + i * banda + banda / 2} y={y(pt.valor) - 6} textAnchor="middle">
                  {entero.format(pt.valor)}
                </text>
              )}
              {/* Zona sensible de toda la banda, mas grande que la columna */}
              <rect
                className="grafica-zona"
                x={M.izquierda + i * banda}
                y={M.arriba}
                width={banda}
                height={plotH}
                tabIndex={0}
                role="img"
                aria-label={`${pt.etiquetaLarga ?? pt.etiqueta}: ${entero.format(pt.valor)}`}
                onPointerEnter={() => setActivo(i)}
                onPointerLeave={() => setActivo(null)}
                onFocus={() => setActivo(i)}
                onBlur={() => setActivo(null)}
              />
            </g>
          ))}
        </svg>
      )}
      {p && activo !== null && (
        <Tooltip
          x={M.izquierda + activo * banda + banda / 2}
          y={y(p.valor)}
          ancho={ancho2}
          valor={entero.format(p.valor)}
          etiqueta={p.etiquetaLarga ?? p.etiqueta}
        />
      )}
    </div>
  );
}

/** Barras horizontales de un solo tono, con el valor en la punta. */
export function Barras({ filas }: { filas: { etiqueta: string; valor: number; texto: string }[] }) {
  const maximo = Math.max(0, ...filas.map((f) => f.valor));
  return (
    <ul className="barras">
      {filas.map((f) => (
        <li key={f.etiqueta} className="barra-fila">
          <span className="barra-etiqueta">{f.etiqueta}</span>
          <span className="barra-pista" aria-hidden="true">
            {f.valor > 0 && <span className="barra-relleno" style={{ width: `${maximo ? (f.valor / maximo) * 100 : 0}%` }} />}
          </span>
          <span className="barra-valor">{f.texto}</span>
        </li>
      ))}
    </ul>
  );
}

/** La vista de tabla de cada grafica: ningun valor queda solo en el tooltip. */
export function VerTabla({ columnas, filas }: { columnas: string[]; filas: (string | number)[][] }) {
  return (
    <details className="ver-tabla">
      <summary>Ver como tabla</summary>
      <div className="tabla-contenedor">
        <table className="tabla tabla-compacta">
          <thead>
            <tr>
              {columnas.map((c, i) => (
                <th key={c} scope="col" className={i > 0 ? 'num' : undefined}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={i}>
                {f.map((v, j) => (
                  <td key={j} className={j > 0 ? 'num' : undefined}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function Tarjeta({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: ReactNode }) {
  return (
    <section className="tarjeta tarjeta-grafica">
      <div>
        <h2>{titulo}</h2>
        {subtitulo && <p className="ayuda">{subtitulo}</p>}
      </div>
      {children}
    </section>
  );
}
