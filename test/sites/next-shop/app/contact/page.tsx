import { ContactForm } from '@/components/ContactForm';

export default function Contact() {
  return (
    <section>
      <h1>Say hello</h1>
      <ContactForm />
      <a className="btn btn-dark" href="tel:">Get in touch</a>
    </section>
  );
}
