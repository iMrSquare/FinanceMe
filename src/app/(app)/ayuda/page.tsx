import PageHeader from '@/components/ui/PageHeader';
import AyudaClient from './AyudaClient';

export const metadata = { title: 'Ayuda' };

export default function AyudaPage() {
  return (
    <div className="max-w-6xl fm-neutro">
      <PageHeader title="Ayuda" subtitle="Cómo funciona FinanceMe y cómo sacarle partido" />
      <AyudaClient />
    </div>
  );
}
