import { useMemo, useState, type ReactNode } from 'react';

export type Direccion = 'asc' | 'desc';
export type Orden<C extends string> = { columna: C; direccion: Direccion } | null;
type Valor = string | number | null | undefined;

const comparador = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

function comparar(a: Valor, b: Valor) {
  // Lo que no tiene dato va siempre al final, en las dos direcciones
  const vacioA = a === null || a === undefined || a === '';
  const vacioB = b === null || b === undefined || b === '';
  if (vacioA || vacioB) return vacioA === vacioB ? 0 : vacioA ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return comparador.compare(String(a), String(b));
}

/**
 * Ordena una lista por columna sin pedir nada al servidor. Tocar la misma
 * columna alterna ascendente, descendente y el orden original de la API.
 * El orden es estable: a igual valor se respeta el orden en que llegaron.
 */
export function useOrden<T, C extends string>(items: T[], valores: Record<C, (item: T) => Valor>) {
  const [orden, setOrden] = useState<Orden<C>>(null);

  const ordenados = useMemo(() => {
    if (!orden) return items;
    const valor = valores[orden.columna];
    const signo = orden.direccion === 'asc' ? 1 : -1;
    return items
      .map((item, i) => ({ item, i, v: valor(item) }))
      .sort((x, y) => {
        const vacio = x.v === null || x.v === undefined || x.v === '' || y.v === null || y.v === undefined || y.v === '';
        const c = comparar(x.v, y.v);
        return (vacio ? c : c * signo) || x.i - y.i;
      })
      .map((x) => x.item);
    // valores es un objeto nuevo en cada render; lo que importa es la columna elegida
  }, [items, orden]);

  const alternar = (columna: C) =>
    setOrden((o) => {
      if (!o || o.columna !== columna) return { columna, direccion: 'asc' };
      return o.direccion === 'asc' ? { columna, direccion: 'desc' } : null;
    });

  return { ordenados, orden, alternar };
}

const ETIQUETA: Record<Direccion, string> = { asc: 'de menor a mayor', desc: 'de mayor a menor' };

/** Encabezado de columna que ordena al tocarlo. */
export function Encabezado<C extends string>({
  columna,
  orden,
  onAlternar,
  num,
  children,
}: {
  columna: C;
  orden: Orden<C>;
  onAlternar: (columna: C) => void;
  num?: boolean;
  children: ReactNode;
}) {
  const activa = orden?.columna === columna ? orden.direccion : null;
  const siguiente = !activa ? 'de menor a mayor' : activa === 'asc' ? 'de mayor a menor' : 'como llegó';
  return (
    <th scope="col" className={num ? 'num' : undefined} aria-sort={activa === 'asc' ? 'ascending' : activa === 'desc' ? 'descending' : 'none'}>
      <button type="button" className={`orden-boton${activa ? ' activa' : ''}`} onClick={() => onAlternar(columna)}>
        {children}
        <span className="orden-icono" aria-hidden="true">
          {activa === 'asc' ? '↑' : activa === 'desc' ? '↓' : '↕'}
        </span>
        <span className="solo-lector">
          {activa ? `, ordenada ${ETIQUETA[activa]}` : ''}. Ordenar {siguiente}
        </span>
      </button>
    </th>
  );
}

/** Si la lista viene por paginas, el orden solo aplica a lo ya cargado: se dice. */
export function AvisoOrdenParcial({ ordenando, hayMas }: { ordenando: boolean; hayMas: boolean }) {
  if (!ordenando || !hayMas) return null;
  return <p className="ayuda">El orden aplica a lo ya cargado. Con «Cargar más» se suma el resto y se vuelve a ordenar.</p>;
}
