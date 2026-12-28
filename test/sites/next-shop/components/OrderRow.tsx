import { price } from '@/lib/format';

export function OrderRow({ order }: { order: { id: string; cents: number; state: string } }) {
  return (
    <tr>
      <td>{order.id}</td>
      <td>{price(order.cents)}</td>
      <td><span className="badge">{order.state === 'sent' ? 'On its way' : 'Packing'}</span></td>
    </tr>
  );
}
