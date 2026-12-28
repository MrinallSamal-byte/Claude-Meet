'use client';
export function ContactForm() {
  return (
    <form>
      <label>Your name <input name="name" /></label>
      <label>Message <textarea name="message" /></label>
      <button className="btn">Send</button>
      <p className="hint">We reply within two days.</p>
    </form>
  );
}
