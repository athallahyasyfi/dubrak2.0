'use client';

import React, { useState } from 'react';
import { Order } from '@/types';
import { Banknote, CreditCard, Trash2 } from 'lucide-react';

interface AdminReportTabProps {
  orders: Order[];
  dateFilter: string;
  todayWIB: string;
  thisMonthWIB: string;
  onDateFilterChange: (nextDate: string) => void;
  onDeleteOrder: (orderId: string, queueCode: string, customerName: string) => void;
}

export function AdminReportTab({
  orders,
  dateFilter,
  todayWIB,
  thisMonthWIB,
  onDateFilterChange,
  onDeleteOrder,
}: AdminReportTabProps) {
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'CASH' | 'QRIS'>('ALL');

  const paidOrders = orders.filter((o) => ['DIPROSES', 'SIAP_DIAMBIL', 'SELESAI'].includes(o.status));
  const totalOmzet = paidOrders.reduce((sum, o) => sum + o.total_amount, 0);
  const cashOmzet = paidOrders.filter((o) => o.payment_method === 'CASH').reduce((sum, o) => sum + o.total_amount, 0);
  const qrisOmzet = paidOrders.filter((o) => o.payment_method === 'QRIS').reduce((sum, o) => sum + o.total_amount, 0);

  const filteredReportOrders = orders.filter((o) => {
    if (paymentFilter === 'CASH') return o.payment_method === 'CASH';
    if (paymentFilter === 'QRIS') return o.payment_method === 'QRIS';
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Filter Periode Tanggal */}
      <div className="bg-white p-3.5 rounded-lg border border-[#E6DCD5] flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold text-[#1C1917]">Periode Laporan:</span>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={/^\d{4}-\d{2}-\d{2}$/.test(dateFilter) ? dateFilter : ''}
            onChange={(e) => onDateFilterChange(e.target.value || todayWIB)}
            className="px-2.5 py-1.5 rounded-md border border-[#DCD2CB] bg-white text-xs font-mono text-[#1C1917]"
            title="Filter per Tanggal"
          />
          <input
            type="month"
            value={/^\d{4}-\d{2}$/.test(dateFilter) ? dateFilter : ''}
            onChange={(e) => onDateFilterChange(e.target.value || thisMonthWIB)}
            className="px-2.5 py-1.5 rounded-md border border-[#DCD2CB] bg-white text-xs font-mono text-[#1C1917]"
            title="Filter per Bulan"
          />
          <button
            onClick={() => onDateFilterChange(todayWIB)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition ${
              dateFilter === todayWIB
                ? 'bg-[#D9381E] text-white border-[#D9381E] font-semibold'
                : 'bg-[#FAF6F3] text-[#57534E] border-[#DCD2CB] hover:bg-[#EFE8E2]'
            }`}
          >
            Hari Ini
          </button>
          <button
            onClick={() => onDateFilterChange(thisMonthWIB)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition ${
              dateFilter === thisMonthWIB
                ? 'bg-[#D9381E] text-white border-[#D9381E] font-semibold'
                : 'bg-[#FAF6F3] text-[#57534E] border-[#DCD2CB] hover:bg-[#EFE8E2]'
            }`}
          >
            Bulan Ini
          </button>
          <button
            onClick={() => onDateFilterChange('ALL')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition ${
              dateFilter === 'ALL'
                ? 'bg-[#1C1917] text-white border-[#1C1917] font-semibold'
                : 'bg-[#FAF6F3] text-[#57534E] border-[#DCD2CB] hover:bg-[#EFE8E2]'
            }`}
          >
            Semua Hari
          </button>
        </div>
      </div>

      {/* Ringkasan Metrik */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-lg border border-[#E6DCD5] space-y-1">
          <span className="text-xs font-medium text-[#78716C] block">
            {dateFilter === 'ALL'
              ? 'Total Omzet Keseluruhan'
              : dateFilter === todayWIB
                ? 'Total Omzet Hari Ini'
                : dateFilter === thisMonthWIB
                  ? 'Total Omzet Bulan Ini'
                  : /^\d{4}-\d{2}$/.test(dateFilter)
                    ? `Total Omzet Bulan (${dateFilter})`
                    : `Total Omzet (${dateFilter})`}
          </span>
          <div className="text-xl font-mono font-bold text-[#D9381E] tabular-nums">
            Rp {totalOmzet.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-[#78716C]">Semua pesanan yang terbayar</p>
        </div>

        <div className="bg-white p-4 rounded-lg border border-[#E6DCD5] space-y-1">
          <span className="text-xs font-medium text-[#78716C] block">Penerimaan Kasir (Tunai)</span>
          <div className="text-xl font-mono font-bold text-emerald-700 tabular-nums">
            Rp {cashOmzet.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-[#78716C]">Pembayaran cash di meja kasir</p>
        </div>

        <div className="bg-white p-4 rounded-lg border border-[#E6DCD5] space-y-1">
          <span className="text-xs font-medium text-[#78716C] block">Penerimaan QRIS</span>
          <div className="text-xl font-mono font-bold text-blue-600 tabular-nums">
            Rp {qrisOmzet.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-[#78716C]">Pembayaran non-tunai</p>
        </div>

        <div className="bg-white p-4 rounded-lg border border-[#E6DCD5] space-y-1">
          <span className="text-xs font-medium text-[#78716C] block">Total Pesanan Masuk</span>
          <div className="text-xl font-mono font-bold text-[#1C1917] tabular-nums">{orders.length}</div>
          <p className="text-[11px] text-[#78716C]">
            {dateFilter === 'ALL'
              ? 'Maks. 500 transaksi terakhir'
              : dateFilter === todayWIB
                ? 'Seluruh antrean hari ini'
                : dateFilter === thisMonthWIB
                  ? 'Seluruh antrean bulan ini'
                  : `Antrean periode ${dateFilter}`}
          </p>
        </div>
      </div>

      {/* Tabel Riwayat */}
      <div className="bg-white rounded-lg border border-[#E6DCD5] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#EFE8E2] flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold text-sm text-[#1C1917]">Riwayat Transaksi Pesanan</h3>
          <div className="flex items-center gap-1 bg-[#FAF6F3] p-1 rounded-md border border-[#E6DCD5]">
            <button
              onClick={() => setPaymentFilter('ALL')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition ${
                paymentFilter === 'ALL'
                  ? 'bg-white text-[#1C1917] font-semibold shadow-2xs border border-[#E6DCD5]'
                  : 'text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              Semua ({orders.length})
            </button>
            <button
              onClick={() => setPaymentFilter('CASH')}
              className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition ${
                paymentFilter === 'CASH'
                  ? 'bg-emerald-600 text-white font-semibold shadow-2xs'
                  : 'text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" />
              <span>Cash ({orders.filter((o) => o.payment_method === 'CASH').length})</span>
            </button>
            <button
              onClick={() => setPaymentFilter('QRIS')}
              className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition ${
                paymentFilter === 'QRIS'
                  ? 'bg-blue-600 text-white font-semibold shadow-2xs'
                  : 'text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>QRIS ({orders.filter((o) => o.payment_method === 'QRIS').length})</span>
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF6F3] text-[#57534E] font-semibold border-b border-[#EFE8E2]">
              <tr>
                <th className="py-2.5 px-4">No. Pesanan</th>
                <th className="py-2.5 px-4">Waktu</th>
                <th className="py-2.5 px-4">Pelanggan</th>
                <th className="py-2.5 px-4">Jam Pickup</th>
                <th className="py-2.5 px-4">Total</th>
                <th className="py-2.5 px-4">Metode</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE8E2]">
              {filteredReportOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#78716C]">
                    Belum ada transaksi dengan metode pembayaran ini.
                  </td>
                </tr>
              ) : (
                filteredReportOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#FAF6F3]/60">
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#D9381E] tabular-nums">{o.queue_code}</td>
                    <td className="py-2.5 px-4 font-mono text-[#78716C] tabular-nums whitespace-nowrap">
                      {new Date(o.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}{' '}
                      {new Date(o.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#1C1917]">
                      {o.customer_name} <span className="text-[#78716C] font-mono">({o.customer_phone})</span>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#1C1917]">
                      {o.is_asap ? (
                        <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-[11px]">
                          Langsung Dimasak
                        </span>
                      ) : (
                        <span className="font-mono text-[#D9381E] bg-[#FCEAE6] px-2 py-0.5 rounded border border-[#F5D0C8] text-[11px]">
                          Jam {o.pickup_scheduled_time}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#1C1917] tabular-nums">
                      Rp {o.total_amount.toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-4 font-medium">{o.payment_method || '-'}</td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#FCEAE6] text-[#D9381E]">
                        {o.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      <button
                        onClick={() => onDeleteOrder(o.id, o.queue_code, o.customer_name)}
                        className="p-1 rounded text-red-600 hover:text-red-700 hover:bg-red-50 transition"
                        title="Hapus Transaksi"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
