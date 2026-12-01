import { Order } from '@/types';

// Global singleton in-memory store for dev/testing when Supabase env is not configured yet
declare global {
  var __GLOBAL_ORDERS__: Order[] | undefined;
  var __GLOBAL_DAILY_COUNTER__: { date: string; counter: number } | undefined;
}

if (!global.__GLOBAL_ORDERS__) {
  global.__GLOBAL_ORDERS__ = [];
}

if (!global.__GLOBAL_DAILY_COUNTER__) {
  global.__GLOBAL_DAILY_COUNTER__ = {
    date: new Date().toISOString().split('T')[0],
    counter: 0,
  };
}

export function getLocalOrders(): Order[] {
  return global.__GLOBAL_ORDERS__ || [];
}

export function saveLocalOrder(order: Order): Order {
  if (!global.__GLOBAL_ORDERS__) global.__GLOBAL_ORDERS__ = [];
  global.__GLOBAL_ORDERS__.unshift(order);
  return order;
}

export function updateLocalOrderStatus(
  id: string,
  status: Order['status'],
  paymentMethod?: 'CASH' | 'QRIS'
): Order | null {
  if (!global.__GLOBAL_ORDERS__) return null;
  const order = global.__GLOBAL_ORDERS__.find((o) => o.id === id);
  if (!order) return null;

  order.status = status;
  if (paymentMethod) {
    order.payment_method = paymentMethod;
    order.paid_at = new Date().toISOString();
  }
  return order;
}

export function deleteLocalOrder(id: string): boolean {
  if (!global.__GLOBAL_ORDERS__) return false;
  const initialLength = global.__GLOBAL_ORDERS__.length;
  global.__GLOBAL_ORDERS__ = global.__GLOBAL_ORDERS__.filter((o) => o.id !== id);
  return global.__GLOBAL_ORDERS__.length < initialLength;
}

export function generateLocalDailyQueueCode(): { queueNumber: number; queueCode: string } {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  if (!global.__GLOBAL_DAILY_COUNTER__ || global.__GLOBAL_DAILY_COUNTER__.date !== today) {
    global.__GLOBAL_DAILY_COUNTER__ = { date: today, counter: 0 };
  }
  global.__GLOBAL_DAILY_COUNTER__.counter += 1;
  const num = global.__GLOBAL_DAILY_COUNTER__.counter;

  return {
    queueNumber: num,
    queueCode: `#DB-${String(num).padStart(3, '0')}`,
  };
}
