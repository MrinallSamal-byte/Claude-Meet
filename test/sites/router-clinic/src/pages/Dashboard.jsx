import Button from '../components/Button';

export default function Dashboard() {
  return (
    <main>
      <h1>My visits</h1>
      <p className="empty">Nothing booked yet.</p>
      <Button to="/book">Book a visit</Button>
    </main>
  );
}
