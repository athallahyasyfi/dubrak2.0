'use client';

import React, { useState } from 'react';
import { Category, MenuItem } from '@/types';
import { Check, Edit2, Plus, Tag, Trash2, X } from 'lucide-react';

interface CategoryManagerModalProps {
  categories: Category[];
  menuItems: MenuItem[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

export function CategoryManagerModal({
  categories,
  menuItems,
  onClose,
  onChanged,
}: CategoryManagerModalProps) {
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [loading, setLoading] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setLoading(true);
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCategoryName.trim() }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal menambahkan kategori');
      }
      setNewCategoryName('');
      await onChanged();
    } catch (err: any) {
      alert(err.message || 'Terjadi kesalahan saat menambahkan kategori');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editingCategoryName.trim()) return;
    setLoading(true);
    try {
      const res = await fetch('/api/categories', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name: editingCategoryName.trim() }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal mengubah kategori');
      }
      setEditingCategoryId(null);
      await onChanged();
    } catch (err: any) {
      alert(err.message || 'Terjadi kesalahan saat mengubah kategori');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string, catName: string) => {
    const count = menuItems.filter((m) => m.category_id === id).length;
    const msg = count > 0
      ? `Kategori "${catName}" memiliki ${count} menu. Yakin ingin menghapus kategori ini?`
      : `Hapus kategori "${catName}"?`;
    if (!confirm(msg)) return;

    setLoading(true);
    try {
      const res = await fetch(`/api/categories?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal menghapus kategori');
      }
      await onChanged();
    } catch (err: any) {
      alert(err.message || 'Terjadi kesalahan saat menghapus kategori');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-lg max-w-lg w-full p-5 shadow-xl border border-[#E6DCD5] space-y-4 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between pb-3 border-b border-[#EFE8E2]">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#D9381E]" />
            <h3 className="font-semibold text-base text-[#1C1917]">Kelola Kategori Menu</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded text-[#78716C] hover:text-[#1C1917]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleAdd} className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Nama kategori baru"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            className="flex-1 px-3 py-2 rounded-md border border-[#DCD2CB] bg-[#FAF6F3] focus:bg-white focus:outline-hidden focus:border-[#D9381E] text-xs font-medium"
          />
          <button
            type="submit"
            disabled={loading || !newCategoryName.trim()}
            className="bg-[#D9381E] hover:bg-[#C02E16] text-white px-3 py-2 rounded-md text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah</span>
          </button>
        </form>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {categories.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#78716C]">
              Belum ada kategori. Silakan tambahkan kategori di atas.
            </div>
          ) : (
            categories.map((c) => {
              const itemCount = menuItems.filter((m) => m.category_id === c.id).length;
              const isEditing = editingCategoryId === c.id;

              return (
                <div
                  key={c.id}
                  className="flex items-center justify-between p-3 rounded-md border border-[#EFE8E2] bg-[#FAF6F3]/60 hover:bg-[#FAF6F3] transition"
                >
                  {isEditing ? (
                    <div className="flex items-center gap-2 flex-1 mr-2">
                      <input
                        type="text"
                        value={editingCategoryName}
                        onChange={(e) => setEditingCategoryName(e.target.value)}
                        className="flex-1 px-2.5 py-1 rounded border border-[#D9381E] bg-white text-xs font-medium focus:outline-hidden"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdate(c.id)}
                        disabled={loading || !editingCategoryName.trim()}
                        className="p-1.5 text-emerald-700 bg-emerald-50 rounded hover:bg-emerald-100 transition"
                        title="Simpan"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCategoryId(null)}
                        className="p-1.5 text-[#78716C] hover:text-[#1C1917] rounded"
                        title="Batal"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2.5">
                        <span className="font-semibold text-xs text-[#1C1917]">{c.name}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white text-[#78716C] border border-[#E6DCD5]">
                          {itemCount} menu
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCategoryId(c.id);
                            setEditingCategoryName(c.name);
                          }}
                          className="p-1.5 text-[#78716C] hover:text-[#1C1917] rounded hover:bg-white transition"
                          title="Ubah Nama"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(c.id, c.name)}
                          className="p-1.5 text-red-600 hover:text-red-700 rounded hover:bg-red-50 transition"
                          title="Hapus Kategori"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="pt-3 border-t border-[#EFE8E2] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md border border-[#DCD2CB] text-xs font-semibold text-[#57534E] hover:bg-[#FAF6F3] transition"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
