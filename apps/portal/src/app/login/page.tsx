'use client';

import { useRouter } from 'next/navigation';
import {
  StaffLoginCard,
  StaffSession,
} from '@/components/StaffLoginCard';

const ROLE_DEFAULT_ROUTE: Record<string, { path: string; storageKey: string }> = {
  ADMIN: { path: '/admin', storageKey: 'sunnix_admin_session' },
  SUPERVISOR: { path: '/supervisor', storageKey: 'sunnix_supervisor_session' },
  WAITER: { path: '/waiter', storageKey: 'sunnix_waiter_session' },
  KITCHEN: { path: '/kds/cocina', storageKey: 'sunnix_kds_cocina_session' },
  BAR: { path: '/kds/barra', storageKey: 'sunnix_kds_barra_session' },
  CASHIER: { path: '/cashier', storageKey: 'sunnix_cashier_session' },
};

export default function UnifiedLoginPage() {
  const router = useRouter();

  const handleAuthenticated = (session: StaffSession) => {
    const target = ROLE_DEFAULT_ROUTE[session.user.role] ?? {
      path: '/waiter',
      storageKey: 'sunnix_waiter_session',
    };
    const serialized = JSON.stringify(session);
    sessionStorage.setItem('sunnix_portal_session', serialized);
    sessionStorage.setItem(target.storageKey, serialized);
    if (session.user.role === 'ADMIN' || session.user.role === 'SUPERVISOR') {
      sessionStorage.setItem('sunnix_admin_session', serialized);
      sessionStorage.setItem('sunnix_supervisor_session', serialized);
      sessionStorage.setItem('sunnix_cashier_session', serialized);
      sessionStorage.setItem('sunnix_waiter_session', serialized);
    }
    router.push(target.path);
  };

  return (
    <StaffLoginCard
      title="Ingreso al Portal del Restaurante"
      defaultEmail="admin@argento.com"
      onAuthenticated={handleAuthenticated}
    />
  );
}
