import Link from 'next/link';
import { nav } from '@/lib/nav';

export function Header() {
  return (
    <header className="site-header">
      <Link href="/" className="logo">Kettle &amp; Leaf</Link>
      <nav>{nav.map((n) => <Link key={n.href} href={n.href}>{n.label}</Link>)}</nav>
      <Link className="btn" href="/pricing">Shop now</Link>
    </header>
  );
}
