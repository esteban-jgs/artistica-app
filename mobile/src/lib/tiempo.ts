const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

// "hace 5 min", "hace 2 h", "ayer"... el mismo formato que usan los datos de prueba
export function haceCuanto(fecha: string | Date, ahora = Date.now()) {
  const pasado = Math.max(0, ahora - new Date(fecha).getTime());
  if (pasado < MINUTO) return 'ahora';
  if (pasado < HORA) return `hace ${Math.floor(pasado / MINUTO)} min`;
  if (pasado < DIA) return `hace ${Math.floor(pasado / HORA)} h`;
  if (pasado < 2 * DIA) return 'ayer';
  if (pasado < 7 * DIA) return `hace ${Math.floor(pasado / DIA)} d`;
  if (pasado < 30 * DIA) return `hace ${Math.floor(pasado / (7 * DIA))} sem`;
  if (pasado < 365 * DIA) {
    const meses = Math.floor(pasado / (30 * DIA));
    return `hace ${meses} ${meses === 1 ? 'mes' : 'meses'}`;
  }
  const anios = Math.floor(pasado / (365 * DIA));
  return `hace ${anios} ${anios === 1 ? 'año' : 'años'}`;
}

// 1340 -> "1.3k", como los conteos de la demo
export function conteoCorto(valor: number) {
  if (valor < 1000) return String(valor);
  if (valor < 1_000_000) return `${(valor / 1000).toFixed(valor < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(valor / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}
