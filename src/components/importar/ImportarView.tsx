'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Button from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import { CategoryBadge } from '@/components/ui/Chips';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import { UploadIcon } from '@/components/icons';
import ImportarExtracto from '@/components/cuentas/ImportarExtracto';
import { TIPO_LABEL, type Cuenta } from '@/components/cuentas/comunes';
import { formatEUR } from '@/lib/format';

/** Importar: tus cuentas, cada una con su botón para subir el extracto del banco */
export default function ImportarView({ scope, canEdit = true }: { scope: 'personal' | 'hogar'; canEdit?: boolean }) {
  const toast = useToast();
  const [cuentas, setCuentas] = useState<Cuenta[] | null>(null);
  const [importar, setImportar] = useState<Cuenta | null>(null);
  const cargar = useCallback(() => fetch(`/api/${scope}/cuentas`).then(r => r.json()).then(d => setCuentas(d?.cuentas ?? [])).catch(() => setCuentas([])), [scope]);
  useEffect(() => { cargar(); }, [cargar]);

  return (
    <div>
      <PageHeader title="Importar" subtitle="Sube el extracto de cada banco: se apuntan los movimientos y el saldo de cada día" />
      {cuentas === null ? <SkeletonRows rows={4} /> : cuentas.length === 0 ? (
        <section className="fm-card"><EmptyState title="Aún no hay cuentas" text="Crea tus cuentas para poder importar sus extractos."
          action={<Button href={`/${scope}/cuentas`}>Ir a Cuentas</Button>} /></section>
      ) : (
        <section className="fm-card" aria-label="Cuentas">
          <ul className="fm-list fm-list-always">
            {cuentas.map(c => (
              <li key={c.id} className="fm-list-item">
                <CategoryBadge color={c.color} bank />
                <span className="fm-list-body">
                  <Link href={`/${scope}/cuentas/${c.id}`} className="fm-list-title hover:underline">{c.nombre}</Link>
                  <span className="fm-list-meta">{TIPO_LABEL[c.tipo] ?? 'Cuenta'} · {formatEUR(c.saldo_actual ?? 0)}</span>
                </span>
                {canEdit && <Button size="sm" icon={<UploadIcon />} onClick={() => setImportar(c)}>Importar extracto</Button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {importar && <ImportarExtracto scope={scope} cuenta={{ id: importar.id, nombre: importar.nombre }} onClose={() => setImportar(null)}
        onDone={msg => { setImportar(null); toast(msg); cargar(); }} />}
    </div>
  );
}
