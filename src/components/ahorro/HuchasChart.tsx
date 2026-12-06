'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Chart, BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip,
} from 'chart.js';
import Section from '@/components/ui/Section';
import { EmptyState } from '@/components/ui/Feedback';
import { formatEUR } from '@/lib/format';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip);

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MAX_MESES = 12;

export interface HuchaChartData { id: number; nombre: string; emoji: string | null; saldo_inicial: number }
export interface HuchaMesTotal { hucha_id: number; anio: number; mes: number; aportado: number; retirado: number }

const clave = (anio: number, mes: number) => anio * 12 + (mes - 1);

/** Serie mensual: aportado, retirado y saldo a fin de mes de la selección (todas o una hucha) */
export function serieHuchas(huchas: HuchaChartData[], movs: HuchaMesTotal[], meses: { anio: number; mes: number }[], huchaId: number | null) {
  const sel = huchaId == null ? huchas : huchas.filter(h => h.id === huchaId);
  const ids = new Set(sel.map(h => h.id));
  const propios = movs.filter(m => ids.has(m.hucha_id));
  const claves = [...new Set([...meses.map(m => clave(m.anio, m.mes)), ...propios.map(m => clave(m.anio, m.mes))])].sort((a, b) => a - b);
  if (!claves.length) return [];
  // Últimos 12 meses con datos, contando también los huecos entre ellos
  const fin = claves[claves.length - 1];
  const ini = Math.max(claves[0], fin - MAX_MESES + 1);
  let saldo = sel.reduce((s, h) => s + h.saldo_inicial, 0)
    + propios.filter(m => clave(m.anio, m.mes) < ini).reduce((s, m) => s + m.aportado - m.retirado, 0);
  const out: { label: string; aportado: number; retirado: number; saldo: number }[] = [];
  for (let k = ini; k <= fin; k++) {
    const delMes = propios.filter(m => clave(m.anio, m.mes) === k);
    const aportado = delMes.reduce((s, m) => s + m.aportado, 0);
    const retirado = delMes.reduce((s, m) => s + m.retirado, 0);
    saldo += aportado - retirado;
    out.push({ label: `${MESES_CORTOS[k % 12]} ${String(Math.floor(k / 12)).slice(2)}`, aportado, retirado, saldo });
  }
  return out;
}

export default function HuchasChart({ huchas, movimientos, meses }: { huchas: HuchaChartData[]; movimientos: HuchaMesTotal[]; meses: { anio: number; mes: number }[] }) {
  const [huchaId, setHuchaId] = useState<number | null>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const chart = useRef<Chart | null>(null);
  const serie = useMemo(() => serieHuchas(huchas, movimientos, meses, huchaId), [huchas, movimientos, meses, huchaId]);
  const seleccion = huchaId != null && huchas.some(h => h.id === huchaId) ? huchaId : null;

  useEffect(() => {
    if (serie.length < 1) return;
    function build() {
      const cs = getComputedStyle(document.documentElement);
      const v = (k: string) => cs.getPropertyValue(k).trim();
      const [grid, tick, saving, out, text] = [v('--divider'), v('--text-muted'), v('--saving'), v('--money-out'), v('--text-primary')];
      chart.current?.destroy();
      if (!ref.current) return;
      const eur = (n: number) => `${n.toLocaleString('es-ES', { maximumFractionDigits: 0 })} €`;
      // Los dos ejes con el cero a la misma altura: lo retirado ocupa bajo el cero la misma
      // proporción en los dos, así la línea del saldo nunca parece negativa sin serlo
      const maxAp = Math.max(...serie.map(x => x.aportado), 0);
      const maxRet = Math.max(...serie.map(x => x.retirado), 0);
      const maxSaldo = Math.max(...serie.map(x => x.saldo), 0);
      const minSaldo = Math.min(...serie.map(x => x.saldo), 0);
      const arriba = maxAp || maxRet || 1;
      const abajo = maxRet / arriba; // fracción bajo el cero respecto a la de arriba
      const topSaldo = (maxSaldo || 1) * 1.1;
      const ejes = {
        mov: { min: -Math.max(maxRet, arriba * abajo) * 1.1, max: arriba * 1.1 },
        saldo: { min: Math.min(-topSaldo * abajo, minSaldo * 1.1), max: topSaldo },
      };
      chart.current = new Chart(ref.current, {
        data: {
          labels: serie.map(s => s.label),
          datasets: [
            { type: 'line', label: 'Saldo', data: serie.map(s => s.saldo), yAxisID: 'saldo', borderColor: text, backgroundColor: text,
              tension: 0.3, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2, order: 0 },
            { type: 'bar', label: 'Aportado', data: serie.map(s => s.aportado), yAxisID: 'mov', backgroundColor: saving, borderRadius: 4, maxBarThickness: 28, stack: 'mov', order: 1 },
            { type: 'bar', label: 'Retirado', data: serie.map(s => -s.retirado), yAxisID: 'mov', backgroundColor: out, borderRadius: 4, maxBarThickness: 28, stack: 'mov', order: 1 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              filter: item => item.dataset.label === 'Saldo' || Math.abs(item.parsed.y as number) >= 0.005,
              callbacks: { label: ctx => ` ${ctx.dataset.label}: ${formatEUR(Math.abs(ctx.parsed.y as number))}` },
            },
          },
          scales: {
            x: { stacked: true, grid: { display: false }, ticks: { color: tick } },
            mov: { ...ejes.mov, position: 'left', stacked: true, grid: { color: grid }, border: { display: false },
              title: { display: true, text: 'Aportado / retirado', color: tick, font: { size: 11 } }, ticks: { color: tick, callback: val => eur(Number(val)) } },
            saldo: { ...ejes.saldo, position: 'right', grid: { display: false }, border: { display: false },
              title: { display: true, text: 'Saldo', color: tick, font: { size: 11 } },
              ticks: { color: tick, callback: val => (Number(val) < 0 && minSaldo >= 0 ? '' : eur(Number(val))) } },
          },
        },
      });
    }
    build();
    const obs = new MutationObserver(build);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    return () => { obs.disconnect(); chart.current?.destroy(); };
  }, [serie]);

  const leyenda = (color: string, texto: string, linea = false) => (
    <span className="inline-flex items-center gap-1.5">
      <span className={linea ? 'w-3 h-0.5 rounded' : 'w-2.5 h-2.5 rounded-sm'} style={{ background: color }} aria-hidden="true" />{texto}
    </span>
  );
  const ultimo = serie[serie.length - 1];

  return (
    <Section id="huchas-evolucion" title="Mes a mes" tone="saving"
      actions={huchas.length > 1 ? (
        <>
          <label htmlFor="huchas-sel" className="sr-only">Hucha de la gráfica</label>
          <select id="huchas-sel" className="fm-input !w-auto !min-h-9 !py-1.5 text-sm" value={seleccion ?? ''} onChange={e => setHuchaId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Todas las huchas</option>
            {huchas.map(h => <option key={h.id} value={h.id}>{h.emoji ? `${h.emoji} ` : ''}{h.nombre}</option>)}
          </select>
        </>
      ) : undefined}>
      {serie.length < 1 ? (
        <EmptyState title="Aún no hay meses" text="La gráfica aparece cuando crees meses y apuntes en ellos lo que aportas o retiras." />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 sm:px-5 pt-3 text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {leyenda('var(--text-primary)', 'Saldo a fin de mes', true)}
            {leyenda('var(--saving)', 'Aportado')}
            {leyenda('var(--money-out)', 'Retirado')}
          </div>
          <div className="px-3 sm:px-5 py-4" style={{ height: 280 }}>
            <canvas ref={ref} role="img"
              aria-label={`Huchas de ${serie[0].label} a ${ultimo.label}: saldo final ${formatEUR(ultimo.saldo)}; aportado ${formatEUR(serie.reduce((s, x) => s + x.aportado, 0))}, retirado ${formatEUR(serie.reduce((s, x) => s + x.retirado, 0))}`} />
          </div>
        </>
      )}
    </Section>
  );
}
