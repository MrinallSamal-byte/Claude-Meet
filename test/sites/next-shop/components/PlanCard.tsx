import { price } from '@/lib/format';
import type { Plan } from '@/lib/plans';

export function PlanCard({ plan }: { plan: Plan }) {
  return (
    <div className="plan">
      <h2>{plan.name}</h2>
      <p className="plan-price">{price(plan.cents)} a month</p>
      <button className="btn">Choose this box</button>
    </div>
  );
}
