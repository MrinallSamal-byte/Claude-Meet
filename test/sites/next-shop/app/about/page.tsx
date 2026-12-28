import Image from 'next/image';

export default function About() {
  return (
    <article>
      <h1>Our story</h1>
      <Image src="/farm.jpg" alt="The farm in Munnar" width={960} height={420} />
      <p>We started with one kettle and a borrowed van in 2016.</p>
      <a className="btn btn-dark" href="/contact">Get in touch</a>
    </article>
  );
}
