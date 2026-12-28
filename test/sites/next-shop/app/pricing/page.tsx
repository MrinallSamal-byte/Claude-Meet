import { PlanCard } from '@/components/PlanCard';
import { SignupBox } from '@/components/SignupBox';
import { plans } from '@/lib/plans';

export default function Pricing() {
  return (
    <section className="pricing">
      <h1>Tea boxes by post</h1>
      <p className="lead">Pause or stop whenever you like.</p>
      <div className="cards">
        {plans.map((plan) => <PlanCard key={plan.id} plan={plan} />)}
      </div>
      <SignupBox />
    </section>
  );
}
