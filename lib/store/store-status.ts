import { createAdminClient } from '@/lib/supabase/server';

export const STORE_OPEN_TIME = '09:45';
export const STORE_CLOSE_TIME = '18:45';

const OPEN_MINUTES = 9 * 60 + 45;
const CLOSE_MINUTES = 18 * 60 + 45;

export interface StoreStatus {
  isOpen: boolean;
  manualClosed: boolean;
  withinHours: boolean;
  openTime: string;
  closeTime: string;
  reason: string | null;
}

declare global {
  var __STORE_MANUAL_CLOSED__: boolean | undefined;
  var __TEST_CLOCK__: string | number | undefined;
}

export function isWithinOperatingHours(now?: Date): boolean {
  const refDate = now ?? (global.__TEST_CLOCK__ ? new Date(global.__TEST_CLOCK__) : new Date());
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(refDate);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const totalMinutes = hour * 60 + minute;

  return totalMinutes >= OPEN_MINUTES && totalMinutes <= CLOSE_MINUTES;
}

export async function getStoreStatus(): Promise<StoreStatus> {
  let manualClosed = global.__STORE_MANUAL_CLOSED__ ?? false;

  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from('store_settings')
        .select('manual_closed')
        .eq('id', 'default')
        .maybeSingle();

      if (!error && data && typeof data.manual_closed === 'boolean') {
        manualClosed = data.manual_closed;
        global.__STORE_MANUAL_CLOSED__ = manualClosed;
      }
    } catch {
      // Fallback ke memori lokal bila tabel store_settings belum dibuat
    }
  }

  const withinHours = isWithinOperatingHours();
  const isOpen = !manualClosed && withinHours;
  const reason = manualClosed
    ? 'Outlet sedang ditutup sementara oleh kasir.'
    : !withinHours
      ? `Outlet sedang tutup. Jam pemesanan: ${STORE_OPEN_TIME} – ${STORE_CLOSE_TIME} WIB.`
      : null;

  return {
    isOpen,
    manualClosed,
    withinHours,
    openTime: STORE_OPEN_TIME,
    closeTime: STORE_CLOSE_TIME,
    reason,
  };
}

export async function setStoreManualClosed(closed: boolean): Promise<{ status: StoreStatus; error?: string }> {
  global.__STORE_MANUAL_CLOSED__ = closed;

  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const supabase = createAdminClient();
    const { error } = await supabase
      .from('store_settings')
      .upsert(
        { id: 'default', manual_closed: closed, updated_at: new Date().toISOString() },
        { onConflict: 'id' }
      );

    if (error) {
      return {
        status: await getStoreStatus(),
        error: `Gagal menyimpan status toko ke Supabase: ${error.message}`,
      };
    }
  }

  return { status: await getStoreStatus() };
}
