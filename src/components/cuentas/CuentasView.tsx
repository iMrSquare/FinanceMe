'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import Section from '@/components/ui/Section';
import { CategoryBadge } from '@/components/ui/Chips';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import { formatEUR } from '@/lib/format';
import {
  ModalCuenta, ModalTransferencia, ObjetivoCuenta, TIPO_LABEL, cuentaVacia, guardarCuenta, guardarTransferencia, transfVacia, enviar, hoyIso, useGuardando,
  type Ambito, type Cuenta, type FormCuenta, type FormTransf,
} from './comunes';

interface Datos { cuentas: Cuenta[]; sinCuenta: { gastos: number; ingresos: number }; fechaPorDefecto?: string }

export default function CuentasView({ scope = 'personal', canEdit = true }: { scope?: Ambito; canEdit?: boolean }) {
  const toast = useToast();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [formCuenta, setFormCuenta] = useState<FormCuenta | null>(null);
  const [formTransf, setFormTransf] = useState<FormTransf | null>(null);
  const { saving, conGuardando } = useGuardando();

  const cargar = useCallback(() => fetch(`/api/${scope}/cuentas`).then(r => r.json()).then(d => setDatos(d?.cuentas ? d : { cuentas: [], sinCuenta: { gastos: 0, ingresos: 0 } })).catch(() => {}), [scope]);
  useEffect(() => { cargar(); }, [cargar]);

  async function onGuardarCuenta() {
    if (!formCuenta) return;
    const err = await conGuardando(() => guardarCuenta(formCuenta, scope));
    if (err) { toast(err, 'error'); return; }
    toast('Cuenta guardada'); setFormCuenta(null); cargar();
  }
  async function onGuardarTransf() {
    if (!formTransf) return;
    const err = await conGuardando(() => guardarTransferencia(formTransf, scope));
    if (err) { toast(err, 'error'); return; }
    toast('Transferencia guardada'); setFormTransf(null); cargar();
  }
  async function asignar(que: 'gastos' | 'ingresos', cuenta: Cuenta) {
    const res = await enviar(`/api/${scope}/cuentas`, 'POST', { asignar: que, cuenta_id: cuenta.id });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { toast(d.error ?? 'No se pudo asignar', 'error'); return; }
    toast(`${d.cambiados} ${que} pasan a ${cuenta.nombre}`); cargar();
  }

  const cuentas = datos?.cuentas ?? [];
  // El total, como en el Resumen: sin las cuentas que no suman en «Dinero en cuentas»
  const suman = cuentas.filter(c => c.principal || c.suma_en_total !== 0);
  const fuera = cuentas.length - suman.length;
  const total = suman.reduce((s, c) => s + (c.saldo_actual ?? 0), 0);
  const proyectado = suman.reduce((s, c) => s + (c.saldo_proyectado ?? 0), 0);
  const principal = cuentas.find(c => c.principal);
  const sin = datos?.sinCuenta;

  return (
    <div>
      <PageHeader title="Cuentas" subtitle={scope === 'hogar'
        ? 'El saldo de cada cuenta de la casa con sus gastos, aportaciones y transferencias'
        : 'El saldo de cada cuenta con sus gastos, ingresos y transferencias'}
        actions={canEdit && <>
          {cuentas.length > 1 && (
            <button type="button" className="fm-res-btn" aria-label="Transferencia" onClick={() => setFormTransf(transfVacia(undefined, cuentas))}>
              <ArrowLeftRight aria-hidden="true" /><span>Transferencia</span>
            </button>
          )}
          <Button variant="add" icon={<Plus aria-hidden="true" />} onClick={() => setFormCuenta(cuentaVacia(datos?.fechaPorDefecto ?? hoyIso()))} compactOnMobile>Nueva cuenta</Button>
        </>} />

      {datos === null ? <SkeletonRows rows={4} /> : cuentas.length === 0 ? (
        <section className="fm-card">
          <EmptyState title="Sin cuentas" text="Crea tus cuentas (banco, tarjeta, efectivo…) con su saldo para ver cómo evoluciona."
            action={canEdit ? <Button variant="add" icon={<Plus aria-hidden="true" />} onClick={() => setFormCuenta(cuentaVacia(datos?.fechaPorDefecto ?? hoyIso()))}>Nueva cuenta</Button> : undefined} />
        </section>
      ) : (
        <>
          <Summary label="Saldo total" value={formatEUR(total)} tone={total < 0 ? 'out' : 'neutral'}
            stats={[
              { label: 'Proyectado', value: formatEUR(proyectado), tone: proyectado < 0 ? 'out' : 'neutral', sub: 'con lo pendiente de cobrar y pagar' },
              { label: 'Cuentas', value: String(cuentas.length), sub: [principal ? `Principal: ${principal.nombre}` : '', fuera ? `${fuera} sin sumar en el total` : ''].filter(Boolean).join(' · ') || undefined },
            ]} />

          {canEdit && sin && principal && (sin.gastos > 0 || sin.ingresos > 0) && (
            <div className="fm-card p-4 mb-6 flex flex-wrap items-center gap-3" role="status">
              <p className="flex-1 min-w-[16rem] text-sm" style={{ color: 'var(--text-secondary)' }}>
                {[sin.gastos ? `${sin.gastos} gasto${sin.gastos !== 1 ? 's' : ''}` : '', sin.ingresos ? `${sin.ingresos} ingreso${sin.ingresos !== 1 ? 's' : ''}` : ''].filter(Boolean).join(' y ')}
                {' '}no están en ninguna cuenta y no cuentan en ningún saldo. Puedes elegir su cuenta en el Mes o pasarlos todos a la principal.
              </p>
              <span className="flex gap-2 flex-wrap">
                {sin.ingresos > 0 && <Button size="sm" onClick={() => asignar('ingresos', principal)}>Ingresos a {principal.nombre}</Button>}
                {sin.gastos > 0 && <Button size="sm" onClick={() => asignar('gastos', principal)}>Gastos a {principal.nombre}</Button>}
              </span>
            </div>
          )}

          <Section id="cuentas-lista" title="Tus cuentas" count={cuentas.length}>
            <ul className="fm-list fm-list-always">
              {cuentas.map(c => {
                const pendiente = (c.saldo_proyectado ?? 0) - (c.saldo_actual ?? 0);
                return (
                  <li key={c.id}>
                    <Link href={`/${scope}/cuentas/${c.id}`} className="fm-list-item hover:bg-[var(--row-hover)]">
                      <CategoryBadge color={c.color} bank />
                      <span className="fm-list-body">
                        <span className="fm-list-title flex items-center gap-2">
                          <span className="truncate">{c.nombre}</span>
                          {!!c.principal && <span className="px-2 py-0.5 rounded-full text-[11.5px] font-medium" style={{ background: 'var(--row-hover)', color: 'var(--text-muted)' }}>Principal</span>}
                        </span>
                        <span className="fm-list-meta">{TIPO_LABEL[c.tipo] ?? 'Cuenta'}{c.suma_en_total === 0 && !c.principal ? ' · no suma en el total' : ''}{Math.abs(pendiente) >= 0.005 ? ` · proyectado ${formatEUR(c.saldo_proyectado ?? 0)}` : ''}</span>
                        <ObjetivoCuenta c={c} />
                      </span>
                      <span className={`fm-list-amount ${(c.saldo_actual ?? 0) < 0 ? 'text-money-out' : ''}`}>{formatEUR(c.saldo_actual ?? 0)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Section>
        </>
      )}

      {formCuenta && <ModalCuenta scope={scope} form={formCuenta} setForm={setFormCuenta} onClose={() => setFormCuenta(null)} onSave={onGuardarCuenta} saving={saving} />}
      {formTransf && <ModalTransferencia form={formTransf} setForm={setFormTransf} cuentas={cuentas} onClose={() => setFormTransf(null)} onSave={onGuardarTransf} saving={saving} />}
    </div>
  );
}
