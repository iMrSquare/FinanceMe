/** Meses que se pueden elegir en el Resumen (?mes=AAAA-MM) */
export interface MesRef { anio: number; mes: number }

export const claveMes = (m: MesRef) => m.anio * 12 + m.mes;
export const mismoMes = (a: MesRef, b: MesRef) => claveMes(a) === claveMes(b);
export const mesAnterior = (m: MesRef): MesRef => (m.mes === 1 ? { anio: m.anio - 1, mes: 12 } : { anio: m.anio, mes: m.mes - 1 });
export const mesParam = (m: MesRef) => `${m.anio}-${String(m.mes).padStart(2, '0')}`;

/** Los meses creados más el mes en curso, del más antiguo al más reciente */
export function opcionesMes(existentes: MesRef[], actual: MesRef): MesRef[] {
  const porClave = new Map<number, MesRef>();
  for (const m of [...existentes, actual]) porClave.set(claveMes(m), { anio: m.anio, mes: m.mes });
  return [...porClave.values()].sort((a, b) => claveMes(a) - claveMes(b));
}

/** El mes pedido en la dirección si es uno de los posibles; si no, el mes en curso */
export function mesElegido(param: string | string[] | undefined, opciones: MesRef[], actual: MesRef): MesRef {
  const m = typeof param === 'string' ? /^(\d{4})-(\d{1,2})$/.exec(param) : null;
  if (!m) return actual;
  const pedido = { anio: Number(m[1]), mes: Number(m[2]) };
  return opciones.some(o => mismoMes(o, pedido)) ? pedido : actual;
}

/** Nombres de los meses. Aquí y no en ResumenParts: importarlo de allí arrastraba Chart.js a pantallas sin gráficos */
export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
