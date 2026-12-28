import { Hero } from '@/components/Hero';
import { ProductGrid } from '@/components/ProductGrid';
import { SignupBox } from '@/components/SignupBox';

export default function Home() {
  return (
    <>
      <Hero title="Tea that takes its time" text="Small farms, slow drying, honest prices." />
      <ProductGrid limit={4} />
      <SignupBox />
    </>
  );
}
