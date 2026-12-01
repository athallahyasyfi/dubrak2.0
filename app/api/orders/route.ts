import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getLocalMenuItems } from '@/lib/store/menu-store';
import { MenuItem, Order, OrderItem } from '@/types';
import { generateLocalDailyQueueCode, saveLocalOrder, getLocalOrders, updateLocalOrderStatus, deleteLocalOrder } from '@/lib/store/order-store';
import { createAdminClient } from '@/lib/supabase/server';
import { checkOrderRateLimit } from '@/lib/security/rate-limit';
import { sanitizeInput } from '@/lib/security/sanitize';
import { getServerSession } from '@/lib/security/auth-store';
import { getStoreStatus } from '@/lib/store/store-status';

// Zod Schema untuk validasi & sanitasi input (OWASP Compliance)
const orderItemModifierSchema = z.object({
  group_title: z.string().max(100),
  option_name: z.string().max(100),
  price: z.number().nonnegative(),
  quantity: z.number().int().positive().optional().default(1),
});

const orderItemSchema = z.object({
  menu_item_id: z.string().min(1),
  item_name: z.string().max(120),
  base_price: z.number().nonnegative(),
  quantity: z.number().int().positive().max(50),
  notes: z.string().max(250).nullable().optional(),
  subtotal: z.number().nonnegative(),
  modifiers: z.array(orderItemModifierSchema).optional(),
});

const baseOrderFields = {
  table_number: z.string().max(20).nullable().optional(),
  pickup_type: z.enum(['AMBIL_SENDIRI', 'DRIVER_OJOL']),
  is_asap: z.boolean(),
  pickup_scheduled_time: z.string().nullable().optional(),
  payment_method: z.enum(['CASH', 'QRIS']).optional().default('QRIS'),
  notes: z.string().max(300).nullable().optional(),
  items: z.array(orderItemSchema).min(1, 'Pesanan minimal memiliki 1 menu'),
};

const createOrderSchema = z.object({
  customer_name: z.string().min(2, 'Nama minimal 2 karakter').max(50),
  customer_phone: z
    .string()
    .trim()
    .refine(
      (val) => /^(08|628)\d{8,13}$/.test(val.replace(/\D/g, '')),
      'Nomor WhatsApp harus valid (awalan 08 atau 628, minimal 10 digit)'
    ),
  ...baseOrderFields,
});

const createKasirOrderSchema = z.object({
  customer_name: z.string().max(50).optional().default(''),
  customer_phone: z.string().max(20).optional().default(''),
  ...baseOrderFields,
});

const updateOrderSchema = z.object({
  id: z.string().min(1, 'ID pesanan wajib diisi'),
  status: z.enum(['MENUNGGU_BAYAR', 'DIPROSES', 'SIAP_DIAMBIL', 'SELESAI', 'BATAL']),
  payment_method: z.enum(['CASH', 'QRIS']).optional(),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');

  if (!id) {
    const session = await getServerSession();
    if (!session) {
      return NextResponse.json(
        { error: 'Akses ditolak. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }
  }

  const date = searchParams.get('date');
  const isDay = Boolean(date && /^\d{4}-\d{2}-\d{2}$/.test(date));
  const isMonth = Boolean(date && /^\d{4}-\d{2}$/.test(date));

  let startISO = '';
  let endISO = '';
  if (isDay && date) {
    startISO = `${date}T00:00:00+07:00`;
    endISO = `${date}T23:59:59.999+07:00`;
  } else if (isMonth && date) {
    const [y, m] = date.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    startISO = `${date}-01T00:00:00+07:00`;
    endISO = `${date}-${String(lastDay).padStart(2, '0')}T23:59:59.999+07:00`;
  }

  // Coba ambil dari Supabase jika env terisi
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const supabase = createAdminClient();
      if (id) {
        const { data, error } = await supabase
          .from('orders')
          .select('*')
          .eq('id', id)
          .single();
        if (!error && data) return NextResponse.json({ order: data });
      } else {
        let query = supabase
          .from('orders')
          .select('*')
          .order('created_at', { ascending: false });

        if (startISO && endISO) {
          query = query
            .gte('created_at', startISO)
            .lte('created_at', endISO);
        } else {
          query = query.limit(500);
        }

        const { data, error } = await query;
        if (!error && data) return NextResponse.json({ orders: data });
      }
    } catch (e) {
      console.warn('Supabase fetch failed, falling back to local store:', e);
    }
  }

  // Fallback ke local store
  const localOrders = getLocalOrders();
  if (id) {
    const found = localOrders.find((o) => o.id === id);
    if (!found) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    return NextResponse.json({ order: found });
  }

  const filteredLocal = (isDay || isMonth) && date
    ? localOrders.filter((o) =>
        new Date(o.created_at)
          .toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
          .startsWith(date)
      )
    : localOrders;

  return NextResponse.json({ orders: filteredLocal });
}

async function getActiveCatalog(): Promise<MenuItem[]> {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const supabase = createAdminClient();
      const { data: dbMenus, error } = await supabase
        .from('menus')
        .select('id, name, category, price, is_available, modifier_groups');
      if (!error && Array.isArray(dbMenus) && dbMenus.length > 0) {
        return dbMenus.map((m: any) => ({
          id: m.id,
          name: m.name,
          category_id: m.category || '',
          description: null,
          base_price: m.price,
          image_url: null,
          is_available: m.is_available ?? true,
          modifier_groups: m.modifier_groups || [],
        }));
      }
    } catch (err) {
      console.warn('Supabase catalog fetch failed, falling back to local catalog:', err);
    }
  }
  return getLocalMenuItems();
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.json();
    const staffSession = await getServerSession();
    const isKasirOrder = Boolean(staffSession && rawBody?.source === 'kasir');

    if (!isKasirOrder) {
      // Cek jam operasional (09:45 - 18:45 WIB) & sakelar buka/tutup toko
      const storeStatus = await getStoreStatus();
      if (!storeStatus.isOpen) {
        return NextResponse.json(
          { error: storeStatus.reason || 'Outlet sedang tutup.' },
          { status: 403 }
        );
      }

      // Rate Limiting Anti-Spam (OWASP Guideline)
      const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
                       request.headers.get('x-real-ip') ||
                       '127.0.0.1';

      const rateLimitCheck = checkOrderRateLimit(clientIp);
      if (!rateLimitCheck.allowed) {
        return NextResponse.json({ error: rateLimitCheck.message }, { status: 429 });
      }
    }

    const validated = isKasirOrder
      ? createKasirOrderSchema.parse(rawBody)
      : createOrderSchema.parse(rawBody);

    // Sanitasi input string (Anti-XSS)
    const sanitizedName = sanitizeInput(validated.customer_name) || 'Pelanggan Kasir';
    const sanitizedPhone = validated.customer_phone.trim() || '-';
    const sanitizedNotes = validated.notes ? sanitizeInput(validated.notes) : null;

    // Hitung ulang harga di sisi server (Anti-Tampering)
    let calculatedTotal = 0;
    const validatedItems: OrderItem[] = [];
    const currentCatalog = await getActiveCatalog();

    for (const item of validated.items) {
      const originalMenu = currentCatalog.find((m) => m.id === item.menu_item_id);
      if (!originalMenu) {
        return NextResponse.json(
          { error: `Menu "${item.item_name}" tidak ditemukan.` },
          { status: 400 }
        );
      }
      if (originalMenu.is_available === false) {
        return NextResponse.json(
          { error: `Menu "${originalMenu.name}" sedang habis.` },
          { status: 400 }
        );
      }

      const basePrice = originalMenu.base_price;
      let modifierTotal = 0;
      const validModifiers: any[] = [];

      if (item.modifiers && item.modifiers.length > 0) {
        for (const mod of item.modifiers) {
          const modQty = mod.quantity || 1;
          const matchedGroup = originalMenu.modifier_groups?.find((g) => g.title === mod.group_title);
          const foundOpt = matchedGroup
            ? matchedGroup.options.find((o) => o.name === mod.option_name)
            : originalMenu.modifier_groups?.flatMap((g) => g.options).find((o) => o.name === mod.option_name);
          if (!foundOpt) {
            return NextResponse.json(
              { error: `Opsi "${mod.option_name}" pada menu "${originalMenu.name}" tidak ditemukan.` },
              { status: 400 }
            );
          }
          if (foundOpt.is_available === false) {
            return NextResponse.json(
              { error: `Opsi "${foundOpt.name}" sedang habis.` },
              { status: 400 }
            );
          }

          const verifiedPrice = foundOpt.price;
          modifierTotal += verifiedPrice * modQty;
          validModifiers.push({
            id: `mod-${Math.random().toString(36).substr(2, 6)}`,
            group_title: mod.group_title,
            option_name: foundOpt.name,
            price: verifiedPrice,
            quantity: modQty,
          });
        }
      }

      if (originalMenu.modifier_groups) {
        for (const grp of originalMenu.modifier_groups) {
          const hasAvailableOptions = grp.options.some((o) => o.is_available !== false);
          if (grp.is_required && hasAvailableOptions) {
            const selectedInGroup = validModifiers.filter(
              (vm) => vm.group_title === grp.title || grp.options.some((o) => o.name === vm.option_name)
            );
            if (selectedInGroup.length < Math.max(1, grp.min_selection || 1)) {
              return NextResponse.json(
                { error: `Pilihan "${grp.title}" pada menu "${originalMenu.name}" wajib dipilih.` },
                { status: 400 }
              );
            }
          }
        }
      }

      const itemSubtotal = (basePrice + modifierTotal) * item.quantity;
      calculatedTotal += itemSubtotal;

      validatedItems.push({
        id: `item-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        order_id: '',
        menu_item_id: item.menu_item_id,
        item_name: originalMenu.name,
        base_price: basePrice,
        quantity: item.quantity,
        notes: item.notes ? sanitizeInput(item.notes) : null,
        subtotal: itemSubtotal,
        modifiers: validModifiers,
      });
    }

    const orderId = `order-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    const { queueNumber, queueCode } = generateLocalDailyQueueCode();
    const nowIso = new Date().toISOString();
    const initialStatus = isKasirOrder ? 'DIPROSES' : 'MENUNGGU_BAYAR';
    const initialPaidAt = isKasirOrder ? nowIso : null;

    const newOrder: Order = {
      id: orderId,
      daily_queue_number: queueNumber,
      queue_code: queueCode,
      table_number: validated.table_number || null,
      customer_name: sanitizedName,
      customer_phone: sanitizedPhone,
      pickup_type: validated.pickup_type,
      is_asap: validated.is_asap,
      pickup_scheduled_time: validated.pickup_scheduled_time || null,
      notes: sanitizedNotes,
      status: initialStatus,
      total_amount: calculatedTotal,
      payment_method: validated.payment_method || (isKasirOrder ? 'CASH' : 'QRIS'),
      paid_at: initialPaidAt,
      created_at: nowIso,
      items: validatedItems.map((i) => ({ ...i, order_id: orderId })),
    };

    // Jika Supabase terkoneksi, simpan ke Postgres
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      const supabase = createAdminClient();
      const { data: dbOrder, error: orderErr } = await supabase
        .from('orders')
        .insert({
          queue_code: '',
          customer_name: newOrder.customer_name,
          customer_phone: newOrder.customer_phone,
          table_number: newOrder.table_number,
          pickup_type: newOrder.pickup_type,
          is_asap: newOrder.is_asap,
          pickup_scheduled_time: newOrder.pickup_scheduled_time,
          payment_method: newOrder.payment_method,
          notes: newOrder.notes,
          status: initialStatus,
          paid_at: initialPaidAt,
          total_amount: calculatedTotal,
          items: validatedItems,
        })
        .select()
        .single();

      if (orderErr) {
        return NextResponse.json(
          { error: `Gagal menyimpan pesanan ke database: ${orderErr.message}` },
          { status: 500 }
        );
      }

      return NextResponse.json({ order: dbOrder }, { status: 201 });
    }

    // Simpan ke local store
    saveLocalOrder(newOrder);

    return NextResponse.json({ order: newOrder }, { status: 201 });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues.map((i) => i.message).join(', ') },
        { status: 400 }
      );
    }
    console.error('Order error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

// Endpoint untuk update status pesanan (Konfirmasi Bayar / Selesai / Siap)
export async function PATCH(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return NextResponse.json({ error: 'Akses ditolak. Silakan login sebagai kasir atau admin.' }, { status: 401 });
    }

    const { id, status, payment_method } = updateOrderSchema.parse(await request.json());

    // Jika Supabase
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      const supabase = createAdminClient();
      const updatePayload: any = { status };
      if (payment_method) {
        updatePayload.payment_method = payment_method;
        updatePayload.paid_at = new Date().toISOString();
      }
      const { data, error } = await supabase
        .from('orders')
        .update(updatePayload)
        .eq('id', id)
        .select('*')
        .single();
      if (error) {
        return NextResponse.json(
          { error: `Gagal mengupdate pesanan di database: ${error.message}` },
          { status: 500 }
        );
      }
      return NextResponse.json({ order: data });
    }

    const updated = updateLocalOrderStatus(id, status, payment_method);
    if (!updated) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    return NextResponse.json({ order: updated });
  } catch (e: any) {
    if (e instanceof z.ZodError) {
      return NextResponse.json(
        { error: e.issues.map((i) => i.message).join(', ') },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// Endpoint untuk menghapus transaksi pesanan (Khusus Admin)
export async function DELETE(request: Request) {
  try {
    const session = await getServerSession();
    if (!session || session.role !== 'admin') {
      return NextResponse.json({ error: 'Akses ditolak. Khusus Admin.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'ID transaksi pesanan diperlukan' }, { status: 400 });
    }

    let supaDeleted = false;
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      const supabase = createAdminClient();
      const { error } = await supabase.from('orders').delete().eq('id', id);
      if (error) {
        return NextResponse.json(
          { error: `Gagal menghapus pesanan di database: ${error.message}` },
          { status: 500 }
        );
      }
      supaDeleted = true;
    }

    const deleted = deleteLocalOrder(id);
    return NextResponse.json({ success: supaDeleted || deleted });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Gagal menghapus pesanan' }, { status: 500 });
  }
}
