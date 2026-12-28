import { products } from '@/lib/products';
import { price } from '@/lib/format';

export function ProductGrid({ limit }: { limit: number }) {
  return (
    <ul className="grid">
      {products.slice(0, limit).map((p) => (
        <li key={p.id}>
          <h3>{p.name}</h3>
          <span>{price(p.cents)}</span>
          <button className="btn">Add to basket</button>
        </li>
      ))}
    </ul>
  );
}
