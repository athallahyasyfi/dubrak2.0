import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerSession } from '@/lib/security/auth-store';
import { getStoreStatus, setStoreManualClosed } from '@/lib/store/store-status';

const toggleSchema = z.object({
  manualClosed: z.boolean(),
});

export async function GET() {
  const status = await getStoreStatus();
  return NextResponse.json(status, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function PATCH(request: Request) {
  try {
    const session = await getServerSession();
    if (!session || session.role !== 'admin') {
      return NextResponse.json(
        { error: 'Akses ditolak. Khusus Admin.' },
        { status: 401 }
      );
    }

    const { manualClosed } = toggleSchema.parse(await request.json());
    const result = await setStoreManualClosed(manualClosed);

    if (result.error) {
      return NextResponse.json({ error: result.error, ...result.status }, { status: 500 });
    }

    return NextResponse.json(result.status);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Input tidak valid' }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || 'Gagal mengubah status toko' }, { status: 500 });
  }
}
