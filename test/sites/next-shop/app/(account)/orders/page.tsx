import { OrderRow } from '@/components/OrderRow';
import { orders } from '@/lib/orders';

export default function Orders() {
  return (
    <section>
      <h1>Your orders</h1>
      <table>
        <tbody>{orders.map((o) => <OrderRow key={o.id} order={o} />)}</tbody>
      </table>
    </section>
  );
}
