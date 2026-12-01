'use client';

import React, { useRef, useState } from 'react';
import { Category, MenuItem, ModifierGroup, ModifierOption } from '@/types';
import { Layers, Plus, Trash2, Upload, X } from 'lucide-react';

interface MenuEditorModalProps {
  editingItem: MenuItem | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function MenuEditorModal({
  editingItem,
  categories,
  onClose,
  onSaved,
}: MenuEditorModalProps) {
  const [formName, setFormName] = useState(editingItem?.name || '');
  const [formCategory, setFormCategory] = useState(editingItem?.category_id || categories[0]?.id || '');
  const [formPrice, setFormPrice] = useState(editingItem ? editingItem.base_price.toString() : '');
  const [formDescription, setFormDescription] = useState(editingItem?.description || '');
  const [formImageUrl, setFormImageUrl] = useState(editingItem?.image_url || '');
  const [formModifierGroups, setFormModifierGroups] = useState<ModifierGroup[]>(
    editingItem?.modifier_groups ? JSON.parse(JSON.stringify(editingItem.modifier_groups)) : []
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [imageProcessing, setImageProcessing] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [showInlineAddCategory, setShowInlineAddCategory] = useState(!editingItem && categories.length === 0);
  const [inlineCategoryName, setInlineCategoryName] = useState('');
  const [categoryLoading, setCategoryLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      alert('Mohon pilih file gambar yang valid (JPG/JPEG/PNG).');
      return;
    }

    setImageProcessing(true);
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      if (!result) {
        setImageProcessing(false);
        return;
      }

      const img = new Image();
      img.onload = () => {
        const maxDim = 800;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          setFormImageUrl(canvas.toDataURL('image/jpeg', 0.82));
        } else {
          setFormImageUrl(result);
        }
        setImageProcessing(false);
      };
      img.onerror = () => {
        setFormImageUrl(result);
        setImageProcessing(false);
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  };

  const handleQuickAddCategory = async () => {
    if (!inlineCategoryName.trim()) return;
    setCategoryLoading(true);
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: inlineCategoryName.trim() }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal menambahkan kategori');
      }
      const data = await res.json();
      await onSaved();
      if (data.category?.id) setFormCategory(data.category.id);
      setInlineCategoryName('');
      setShowInlineAddCategory(false);
    } catch (err: any) {
      alert(err.message || 'Gagal menambahkan kategori');
    } finally {
      setCategoryLoading(false);
    }
  };

  const addModifierGroup = (type: 'sambal' | 'addon') => {
    const newGroupId = `grp-${Date.now()}`;
    const newGroup: ModifierGroup = {
      id: newGroupId,
      menu_item_id: editingItem?.id || '',
      title: type === 'sambal' ? 'Pilihan Sambal' : 'Extra Add-ons',
      is_required: type === 'sambal',
      min_selection: type === 'sambal' ? 1 : 0,
      max_selection: type === 'sambal' ? 1 : 10,
      options: [
        {
          id: `opt-${Date.now()}`,
          group_id: newGroupId,
          name: '',
          price: 0,
          is_available: true,
        },
      ],
    };
    setFormModifierGroups((prev) => [...prev, newGroup]);
  };

  const removeModifierGroup = (groupId: string) => {
    setFormModifierGroups((prev) => prev.filter((g) => g.id !== groupId));
  };

  const updateModifierGroupTitle = (groupId: string, title: string) => {
    setFormModifierGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, title } : g))
    );
  };

  const addModifierOption = (groupId: string) => {
    const newOption: ModifierOption = {
      id: `opt-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      group_id: groupId,
      name: '',
      price: 0,
      is_available: true,
    };
    setFormModifierGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, options: [...g.options, newOption] } : g))
    );
  };

  const removeModifierOption = (groupId: string, optionId: string) => {
    setFormModifierGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, options: g.options.filter((opt) => opt.id !== optionId) }
          : g
      )
    );
  };

  const updateModifierOption = (groupId: string, optionId: string, name: string, price: number) => {
    setFormModifierGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? {
              ...g,
              options: g.options.map((opt) =>
                opt.id === optionId ? { ...opt, name, price } : opt
              ),
            }
          : g
      )
    );
  };

  const handleSaveMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName || !formPrice) {
      alert('Nama dan harga menu wajib diisi');
      return;
    }

    const cleanedGroups: ModifierGroup[] = formModifierGroups
      .map((g) => ({
        ...g,
        options: g.options.filter((opt) => opt.name && opt.name.trim() !== ''),
      }))
      .filter((g) => g.options.length > 0);

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/menu', {
        method: editingItem ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingItem ? { id: editingItem.id } : {}),
          name: formName,
          category_id: formCategory,
          base_price: Number(formPrice),
          description: formDescription,
          image_url: formImageUrl,
          modifier_groups: cleanedGroups,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || (editingItem ? 'Gagal mengubah menu' : 'Gagal menambahkan menu'));
      }

      await onSaved();
      onClose();
    } catch (err: any) {
      alert(err.message || 'Terjadi kesalahan');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-lg max-w-2xl w-full p-5 shadow-xl border border-[#E6DCD5] space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-[#EFE8E2]">
          <h3 className="font-semibold text-base text-[#1C1917]">
            {editingItem ? 'Edit Menu' : 'Tambah Menu'}
          </h3>
          <button onClick={onClose} className="p-1 rounded text-[#78716C] hover:text-[#1C1917]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveMenu} className="space-y-4 text-xs">
          {/* Data Pokok Menu */}
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="font-medium text-[#44403C] block">Nama Menu *</label>
              <input
                type="text"
                required
                placeholder="Nama menu"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-[#DCD2CB] bg-[#FAF6F3] focus:bg-white focus:outline-hidden focus:border-[#D9381E] text-xs font-medium"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-medium text-[#44403C] block">Kategori *</label>
                  <button
                    type="button"
                    onClick={() => setShowInlineAddCategory(!showInlineAddCategory)}
                    className="text-[11px] font-semibold text-[#D9381E] hover:underline flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Kategori Baru</span>
                  </button>
                </div>

                {categories.length === 0 || showInlineAddCategory ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      placeholder="Nama kategori baru"
                      value={inlineCategoryName}
                      onChange={(e) => setInlineCategoryName(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-md border border-[#D9381E] bg-white text-xs font-medium focus:outline-hidden"
                      autoFocus={categories.length === 0}
                    />
                    <button
                      type="button"
                      onClick={handleQuickAddCategory}
                      disabled={categoryLoading || !inlineCategoryName.trim()}
                      className="bg-[#D9381E] hover:bg-[#C02E16] text-white px-2.5 py-1.5 rounded-md text-xs font-semibold disabled:opacity-50 transition"
                    >
                      Simpan
                    </button>
                    {categories.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowInlineAddCategory(false);
                          setInlineCategoryName('');
                        }}
                        className="p-1.5 text-[#78716C] hover:text-[#1C1917]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-md border border-[#DCD2CB] bg-[#FAF6F3] focus:bg-white focus:outline-hidden focus:border-[#D9381E] text-xs font-medium"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label className="font-medium text-[#44403C] block">Harga Dasar (Rp) *</label>
                <input
                  type="number"
                  required
                  placeholder="Harga"
                  value={formPrice}
                  onChange={(e) => setFormPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border border-[#DCD2CB] bg-[#FAF6F3] focus:bg-white focus:outline-hidden focus:border-[#D9381E] text-xs font-mono font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-medium text-[#44403C] block">Deskripsi Menu</label>
              <textarea
                rows={2}
                placeholder="Deskripsi"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-[#DCD2CB] bg-[#FAF6F3] focus:bg-white focus:outline-hidden focus:border-[#D9381E] text-xs"
              />
            </div>

            {/* Foto Menu JPG */}
            <div className="space-y-1.5">
              <label className="font-medium text-[#44403C] block text-xs">
                Foto Menu (Format JPG / JPEG / PNG)
              </label>

              <input
                type="file"
                ref={fileInputRef}
                accept="image/jpeg,image/jpg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processImageFile(file);
                }}
              />

              {formImageUrl ? (
                <div className="space-y-2">
                  <div className="relative rounded-md overflow-hidden border border-[#E6DCD5] bg-[#FAF6F3] aspect-video max-h-48 flex items-center justify-center">
                    <img src={formImageUrl} alt="Preview Menu" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setFormImageUrl('')}
                      className="absolute top-2 right-2 p-1.5 bg-black/60 hover:bg-black/80 text-white rounded-md transition"
                      title="Hapus foto"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#DCD2CB] bg-white hover:bg-stone-50 text-xs font-semibold text-[#1C1917] transition"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#D9381E]" />
                      <span>Pilih Foto JPG Lain</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormImageUrl('')}
                      className="text-[11px] text-[#D9381E] hover:underline font-medium"
                    >
                      Hapus Foto
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file) processImageFile(file);
                  }}
                  className="border-2 border-dashed border-[#DCD2CB] hover:border-[#D9381E] bg-[#FAF6F3] hover:bg-[#FCEAE6]/30 rounded-lg p-5 text-center cursor-pointer transition space-y-2"
                >
                  <div className="w-10 h-10 rounded-full bg-white border border-[#E6DCD5] mx-auto flex items-center justify-center text-[#D9381E]">
                    {imageProcessing ? (
                      <div className="w-5 h-5 border-2 border-[#D9381E] border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Upload className="w-5 h-5" />
                    )}
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-semibold text-xs text-[#1C1917]">
                      {imageProcessing ? 'Memproses foto JPG...' : 'Klik atau Tarik Foto JPG ke Sini'}
                    </p>
                    <p className="text-[11px] text-[#78716C]">
                      Mendukung JPG, JPEG, PNG (otomatis dikompres &amp; dioptimasi)
                    </p>
                  </div>
                </div>
              )}

              <div className="pt-1">
                {!showUrlInput ? (
                  <button
                    type="button"
                    onClick={() => setShowUrlInput(true)}
                    className="text-[11px] text-[#78716C] hover:text-[#D9381E] transition underline"
                  >
                    Atau masukkan URL link gambar
                  </button>
                ) : (
                  <div className="space-y-1 pt-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-medium text-[#78716C]">URL Link Gambar</label>
                      <button
                        type="button"
                        onClick={() => setShowUrlInput(false)}
                        className="text-[10px] text-[#78716C] hover:text-[#1C1917]"
                      >
                        Tutup
                      </button>
                    </div>
                    <input
                      type="url"
                      placeholder="https://..."
                      value={formImageUrl}
                      onChange={(e) => setFormImageUrl(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-md border border-[#DCD2CB] bg-white focus:outline-hidden focus:border-[#D9381E] text-xs"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Kustomisasi Pilihan Sambal & Add-ons */}
          <div className="pt-3 border-t border-[#EFE8E2] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-xs text-[#1C1917] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#D9381E]" />
                <span>Pilihan Sambal &amp; Add-on</span>
              </h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => addModifierGroup('sambal')}
                  className="text-[11px] font-semibold text-[#D9381E] bg-[#FCEAE6] hover:bg-[#F5D0C8] px-2 py-1 rounded border border-[#F5D0C8] flex items-center gap-1 transition"
                >
                  <Plus className="w-3 h-3" />
                  <span>+ Grup Sambal</span>
                </button>
                <button
                  type="button"
                  onClick={() => addModifierGroup('addon')}
                  className="text-[11px] font-semibold text-[#44403C] bg-[#FAF6F3] hover:bg-[#EFE8E2] px-2 py-1 rounded border border-[#E6DCD5] flex items-center gap-1 transition"
                >
                  <Plus className="w-3 h-3" />
                  <span>+ Grup Add-on</span>
                </button>
              </div>
            </div>

            {formModifierGroups.length === 0 ? (
              <div className="p-3 text-center rounded border border-dashed border-[#E6DCD5] text-[11px] text-[#78716C]">
                Belum ada pilihan sambal atau extra add-on untuk menu ini.
              </div>
            ) : (
              <div className="space-y-3">
                {formModifierGroups.map((group) => (
                  <div
                    key={group.id}
                    className="bg-[#FAF6F3] p-3 rounded-lg border border-[#E6DCD5] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={group.title}
                          onChange={(e) => updateModifierGroupTitle(group.id, e.target.value)}
                          className="font-semibold text-xs text-[#1C1917] bg-white px-2 py-1 rounded border border-[#DCD2CB] focus:border-[#D9381E] focus:outline-hidden"
                        />
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-mono border ${
                            group.is_required
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-stone-100 text-stone-600 border-stone-200'
                          }`}
                        >
                          {group.is_required ? 'Wajib (1 Opsi)' : 'Opsional (Topping)'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeModifierGroup(group.id)}
                        className="p-1 text-red-600 hover:text-red-700 hover:bg-red-50 rounded"
                        title="Hapus Grup"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1.5 pl-2 border-l-2 border-[#D9381E]/30">
                      {group.options.map((opt) => (
                        <div key={opt.id} className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Nama opsi"
                            value={opt.name}
                            onChange={(e) =>
                              updateModifierOption(group.id, opt.id, e.target.value, opt.price)
                            }
                            className="flex-1 bg-white px-2 py-1 rounded border border-[#DCD2CB] text-xs focus:border-[#D9381E] focus:outline-hidden"
                          />
                          <div className="flex items-center gap-1 w-28">
                            <span className="text-[11px] text-[#78716C] font-mono">Rp</span>
                            <input
                              type="number"
                              placeholder="0"
                              value={opt.price === 0 ? '' : opt.price}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateModifierOption(
                                  group.id,
                                  opt.id,
                                  opt.name,
                                  val === '' ? 0 : Number(val)
                                );
                              }}
                              className="w-full bg-white px-2 py-1 rounded border border-[#DCD2CB] text-xs font-mono tabular-nums focus:border-[#D9381E] focus:outline-hidden"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removeModifierOption(group.id, opt.id)}
                            className="p-1 text-[#78716C] hover:text-red-600"
                            title="Hapus Opsi"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() => addModifierOption(group.id)}
                        className="text-[11px] font-semibold text-[#D9381E] hover:underline flex items-center gap-1 mt-1"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Tambah Opsi</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#EFE8E2] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-md border border-[#DCD2CB] font-medium text-[#57534E] hover:bg-[#FAF6F3]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 bg-[#D9381E] hover:bg-[#C02E16] text-white font-semibold py-2 px-4 rounded-md transition disabled:opacity-50"
            >
              {isSubmitting ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Tambah Menu'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
