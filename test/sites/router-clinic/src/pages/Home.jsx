import { Link } from 'react-router-dom';
import Button from '../components/Button';

export default function Home() {
  return (
    <main>
      <h1 className="headline">Care close to home</h1>
      <p>Same-day visits in Bhubaneswar and Cuttack.</p>
      <Button to="/book">Book a visit</Button>
      <section className="reasons">
        <h2>Why families stay with us</h2>
        <p>Doctors who remember your name.</p>
      </section>
      <Link to="/doctors">Meet the doctors</Link>
    </main>
  );
}
