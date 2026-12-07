import Link from 'next/link';
import { APP_VERSION } from '@/lib/constants';

/** Pie de las páginas de cuenta: «FinanceMe v0.1.6 © 2026» (la versión lleva a Novedades) */
export default function AppFooter({ className = 'mt-10' }: { className?: string }) {
  return (
    <footer className={`${className} text-center text-xs`} style={{ color: 'var(--text-muted)' }}>
      FinanceMe <Link href="/changelog" className="hover:underline">{APP_VERSION}</Link> &copy; {new Date().getFullYear()}
    </footer>
  );
}
