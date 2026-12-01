import { NextResponse } from 'next/server';
import {
  getLocalMenuItems,
  getLocalCategories,
  addLocalMenuItem,
  updateLocalMenuItem,
  deleteLocalMenuItem,
  reorderLocalMenuItems,
} from '@/lib/store/menu-store';
import { createAdminClient } from '@/lib/supabase/server';
import { MenuItem } from '@/types';
import { getServerSession } from '@/lib/security/auth-store';

export async function GET() {
  let categories = getLocalCategories();

  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    try {
      const supabase = createAdminClient();

      // Ambil kategori dari Supabase
      const { data: dbCategories } = await supabase
        .from('categories')
        .select('*')
        .order('sort_order', { ascending: true });

      if (dbCategories) {
        categories = dbCategories;
      }

      const { data: dbMenus, error } = await supabase
        .from('menus')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && dbMenus) {
        // Map ke format MenuItem
        const mappedItems: MenuItem[] = dbMenus.map((m: any) => ({
          id: m.id,
          name: m.name,
          category_id: m.category || (categories[0]?.id ?? 'cat-paket'),
          description: m.description,
          base_price: m.price,
          image_url: m.image_url,
          is_available: m.is_available ?? true,
          modifier_groups: m.modifier_groups || [],
        }));

        return NextResponse.json({
          categories,
          menuItems: mappedItems,
        });
      }
    } catch (e) {
      console.warn('Supabase fetch failed, falling back to local store:', e);
    }
  }

  return NextResponse.json({
    categories,
    menuItems: getLocalMenuItems(),
  });
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session || session.role !== 'admin') {
      return NextResponse.json({ error: 'Akses ditolak. Khusus Admin.' }, { status: 401 });
    }

    const body = await request.json();
    const { name, category_id, description, base_price, image_url, modifier_groups } = body;

    if (!name || !base_price || !category_id) {
      return NextResponse.json({ error: 'Nama, kategori, dan harga wajib diisi' }, { status: 400 });
    }

    const newItemId = `item-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newItem: MenuItem = {
      id: newItemId,
      name,
      category_id,
      description: description || null,
      base_price: Number(base_price),
      image_url: image_url || null,
      is_available: true,
      modifier_groups: modifier_groups || [],
    };

    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      const supabase = createAdminClient();
      const { data: dbItem, error } = await supabase
        .from('menus')
        .insert({
          name: newItem.name,
          category: newItem.category_id,
          description: newItem.description,
          price: newItem.base_price,
          image_url: newItem.image_url,
          is_available: true,
          modifier_groups: newItem.modifier_groups,
        })
        .select()
        .single();

      if (error) {
        return NextResponse.json({ error: `Gagal menyimpan menu ke Supabase: ${error.message}` }, { status: 500 });
      }

      addLocalMenuItem({ ...newItem, id: dbItem.id });
      return NextResponse.json({ item: { ...newItem, id: dbItem.id } }, { status: 201 });
    }

    addLocalMenuItem(newItem);
    return NextResponse.json({ item: newItem }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Gagal menambahkan menu' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return NextResponse.json({ error: 'Akses ditolak. Silakan login terlebih dahulu.' }, { status: 401 });
    }

    const body = await request.json();

    if (Array.isArray(body.orderedIds)) {
      if (session.role !== 'admin') {
        return NextResponse.json({ error: 'Akses ditolak. Khusus Admin.' }, { status: 403 });
      }
      const orderedIds: string[] = body.orderedIds;
      reorderLocalMenuItems(orderedIds);
      // shortcut: reuses menus.created_at to store sort order without a schema migration, upgrade to dedicated sort_order column if item creation timestamp is needed
      if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        const supabase = createAdminClient();
        const baseTime = Date.now();
        const results = await Promise.all(
          orderedIds.map((itemId, idx) =>
            supabase
              .from('menus')
              .update({ created_at: new Date(baseTime - idx * 1000).toISOString() })
              .eq('id', itemId)
          )
        );
        const firstErr = results.find((r) => r.error)?.error;
        if (firstErr) {
          return NextResponse.json({ error: `Gagal menyimpan urutan ke Supabase: ${firstErr.message}` }, { status: 500 });
        }
      }
      return NextResponse.json({ success: true });
    }

    const { id, name, category_id, description, base_price, image_url, is_available, modifier_groups } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID menu diperlukan' }, { status: 400 });
    }

    const isStockOnlyUpdate =
      name === undefined &&
      category_id === undefined &&
      description === undefined &&
      base_price === undefined &&
      image_url === undefined &&
      (is_available !== undefined || modifier_groups !== undefined);

    if (session.role !== 'admin' && !isStockOnlyUpdate) {
      return NextResponse.json(
        { error: 'Akses ditolak. Kasir hanya dapat mengubah status stok.' },
        { status: 403 }
      );
    }

    const updatePayload: Partial<MenuItem> = {};
    if (name !== undefined) updatePayload.name = name;
    if (category_id !== undefined) updatePayload.category_id = category_id;
    if (description !== undefined) updatePayload.description = description;
    if (base_price !== undefined) updatePayload.base_price = Number(base_price);
    if (image_url !== undefined) updatePayload.image_url = image_url;
    if (is_available !== undefined) updatePayload.is_available = is_available;
    if (modifier_groups !== undefined) updatePayload.modifier_groups = modifier_groups;

    // Jika role kasir mengubah stok modifier, hanya izinkan update flag is_available (jaga harga & nama tetap asli)
    if (session.role !== 'admin' && Array.isArray(modifier_groups)) {
      let existingGroups: MenuItem['modifier_groups'] = getLocalMenuItems().find((m) => m.id === id)?.modifier_groups;
      if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        const supabase = createAdminClient();
        const { data } = await supabase.from('menus').select('modifier_groups').eq('id', id).maybeSingle();
        if (data?.modifier_groups) existingGroups = data.modifier_groups;
      }
      if (Array.isArray(existingGroups)) {
        const availabilityByOptId = new Map<string, boolean>();
        for (const grp of modifier_groups) {
          for (const opt of grp?.options || []) {
            if (opt?.id && typeof opt.is_available === 'boolean') {
              availabilityByOptId.set(opt.id, opt.is_available);
            }
          }
        }
        updatePayload.modifier_groups = existingGroups.map((grp) => ({
          ...grp,
          options: grp.options.map((opt) => ({
            ...opt,
            is_available: availabilityByOptId.has(opt.id) ? availabilityByOptId.get(opt.id)! : opt.is_available,
          })),
        }));
      } else {
        delete updatePayload.modifier_groups;
      }
    }

    let supaUpdated = false;
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      const supabase = createAdminClient();
      const supaPayload: any = {};
      if (updatePayload.name !== undefined) supaPayload.name = updatePayload.name;
      if (updatePayload.category_id !== undefined) supaPayload.category = updatePayload.category_id;
      if (updatePayload.description !== undefined) supaPayload.description = updatePayload.description;
      if (updatePayload.base_price !== undefined) supaPayload.price = updatePayload.base_price;
      if (updatePayload.image_url !== undefined) supaPayload.image_url = updatePayload.image_url;
      if (updatePayload.is_available !== undefined) supaPayload.is_available = updatePayload.is_available;
      if (updatePayload.modifier_groups !== undefined) supaPayload.modifier_groups = updatePayload.modifier_groups;

      const { error } = await supabase
        .from('menus')
        .update(supaPayload)
        .eq('id', id);
      if (error) {
        return NextResponse.json({ error: `Gagal mengupdate menu di Supabase: ${error.message}` }, { status: 500 });
      }
      supaUpdated = true;
    }

    const updated = updateLocalMenuItem(id, updatePayload);
    if (!updated && !supaUpdated) {
      return NextResponse.json({ error: 'Menu tidak ditemukan' }, { status: 404 });
    }

    return NextResponse.json({ item: updated || { id, ...updatePayload } });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Gagal mengubah menu' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await getServerSession();
    if (!session || session.role !== 'admin') {
      return NextResponse.json({ error: 'Akses ditolak. Khusus Admin.' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'ID menu diperlukan' }, { status: 400 });
    }

    let supaDeleted = false;
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      const supabase = createAdminClient();
      const { error } = await supabase.from('menus').delete().eq('id', id);
      if (error) {
        return NextResponse.json({ error: `Gagal menghapus menu di Supabase: ${error.message}` }, { status: 500 });
      }
      supaDeleted = true;
    }

    const deleted = deleteLocalMenuItem(id);
    return NextResponse.json({ success: supaDeleted || deleted });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Gagal menghapus menu' }, { status: 500 });
  }
}
