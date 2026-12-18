'use client';
import type { ReactNode } from 'react';
import Summary from '@/components/ui/Summary';
import { formatEUR } from '@/lib/format';
import type { TarjetasResumen as Datos } from '@/lib/resumenTarjetas';
import { Variacion } from './ResumenParts';

interface Props {
  scope: 'personal' | 'hogar';
  anio: number;
  mes: number;
  /** «noviembre» */
  mesNombre: string;
  /** El mes está creado (si no, sus cifras salen como «—») */
  hayMes: boolean;
  cargando?: boolean;
  datos: Datos | null;
  ingresos: number;
  gastos: number;
  /** Gastos del mes que aún no han venido */
  porVenir: number;
  /** Ingresos y gastos del mes anterior, para comparar */
  previo: { ingresos: number; gastos: number } | null;
  /** Qué poner bajo los ingresos (en Hogar, las aportaciones de cada persona) */
  ingresosSub?: ReactNode;
  /** Aportado en el mes (con lo pendiente), lo que aún está pendiente y lo retirado */
  ahorro: { aportado: number; pendiente: number; retirado: number };
  total: { saldo: number; huchas: number; anio: number; enElAnio: number; meta: number };
}

/** Pastilla de variación frente al mes anterior, junto al título */
const frente = (antes: number | undefined, ahora: number, subirEsBueno?: boolean) =>
  antes != null && antes > 0 ? <Variacion actual={ahora} antes={antes} subirEsBueno={subirEsBueno} /> : undefined;

/** Las tarjetas de cifras del Resumen: cuentas, ingresos, gastos, presupuesto y ahorro (iguales en Personal y Hogar) */
export default function TarjetasResumen(p: Props) {
  const v = (x: string) => (p.cargando ? '—' : x);
  const vm = (x: string) => (p.cargando || !p.hayMes ? '—' : x);
  const base = `/${p.scope}`;
  const mesHref = `${base}/mes/${p.anio}/${p.mes}`;
  const cuentas = p.datos?.cuentas;
  const pres = p.datos?.presupuesto ?? null;
  const ahorroPlan = p.ahorro.aportado;
  const ahorroHecho = p.ahorro.aportado - p.ahorro.pendiente;
  const junta = (...xs: ReactNode[]) => {
    const f = xs.filter(Boolean);
    return f.length ? f.map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>) : null;
  };
  const hayFrente = !p.cargando && p.hayMes;
  const sinContar = cuentas?.fuera?.n ? ` Sin contar ${cuentas.fuera.n} cuenta${cuentas.fuera.n !== 1 ? 's' : ''} (${formatEUR(cuentas.fuera.saldo)}).` : '';

  return (
    <Summary
      principalPrimero
      label="Dinero en cuentas"
      value={v(cuentas ? formatEUR(cuentas.saldo) : '—')}
      tone={cuentas && cuentas.saldo < 0 ? 'out' : 'neutral'}
      note={p.cargando || !cuentas ? 'Cargando…'
        : !cuentas.n ? 'Aún no tienes cuentas'
        : Math.abs(cuentas.proyectado - cuentas.saldo) >= 0.005
          ? `Hoy, en ${cuentas.n} cuenta${cuentas.n !== 1 ? 's' : ''}. Con lo pendiente, ${formatEUR(cuentas.proyectado)}.${sinContar}`
          : `Hoy, en ${cuentas.n} cuenta${cuentas.n !== 1 ? 's' : ''}. No hay nada pendiente.${sinContar}`}
      href={`${base}/cuentas`}
      stats={[
        { label: 'Ingresos', value: vm(formatEUR(p.ingresos)), tone: 'in', href: mesHref,
          extra: hayFrente ? frente(p.previo?.ingresos, p.ingresos, true) : undefined,
          sub: !p.hayMes ? 'Mes sin crear' : p.ingresosSub ?? (p.ingresos > 0 ? 'Lo que ha entrado' : 'Sin ingresos') },
        { label: 'Gastos', value: vm(formatEUR(p.gastos)), tone: 'out', href: mesHref,
          extra: hayFrente ? frente(p.previo?.gastos, p.gastos) : undefined,
          sub: !p.hayMes ? 'Mes sin crear' : p.porVenir >= 0.005 ? `${formatEUR(p.porVenir)} aún por venir` : p.gastos > 0 ? 'Todo ha venido' : 'Sin gastos' },
        pres
          ? { label: 'Presupuesto', value: v(formatEUR(pres.gastado)), tone: pres.gastado > pres.limite + 0.005 ? 'out' : 'neutral', barra: pres.limite > 0 ? pres.gastado / pres.limite : 0,
              href: `${base}/plan?ver=limites`,
              sub: `de ${formatEUR(pres.limite)} · ${pres.pasadas ? `${pres.pasadas} categoría${pres.pasadas !== 1 ? 's' : ''} pasada${pres.pasadas !== 1 ? 's' : ''}` : 'todo dentro del límite'}` }
          : { label: 'Presupuesto', value: '—', href: `${base}/plan?ver=limites`, sub: p.cargando ? '' : `Sin presupuesto en ${p.mesNombre}: créalo` },
        { label: 'Ahorro del mes', value: vm(formatEUR(ahorroHecho)), tone: 'saving', href: mesHref,
          barra: p.hayMes && p.ahorro.pendiente >= 0.005 ? ahorroHecho / ahorroPlan : undefined,
          sub: !p.hayMes ? 'Mes sin crear' : junta(
            p.ahorro.pendiente >= 0.005 ? `de ${formatEUR(ahorroPlan)} previsto` : ahorroHecho > 0 ? 'Aportado al ahorro' : 'Sin aportaciones',
            p.ahorro.retirado >= 0.005 ? `${formatEUR(p.ahorro.retirado)} retirado` : null) },
        { label: 'Total ahorrado', value: v(formatEUR(p.total.saldo)), tone: 'saving', href: `${base}/modulos/huchas`,
          barra: p.total.meta > 0 ? p.total.enElAnio / p.total.meta : undefined,
          sub: `${p.total.huchas ? `${p.total.huchas} cuenta${p.total.huchas !== 1 ? 's' : ''} de ahorro` : 'Sin cuentas de ahorro'} · ${p.total.meta > 0 ? `${Math.round((p.total.enElAnio / p.total.meta) * 100)} % de la meta ${p.total.anio}` : `${formatEUR(p.total.enElAnio)} en ${p.total.anio}`}` },
      ]}
    />
  );
}
