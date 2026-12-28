export function Hero({ title, text }: { title: string; text: string }) {
  return (
    <section className="hero">
      <h1>{title}</h1>
      <p>{text}</p>
      <a className="btn" href="/pricing">Shop now</a>
    </section>
  );
}
