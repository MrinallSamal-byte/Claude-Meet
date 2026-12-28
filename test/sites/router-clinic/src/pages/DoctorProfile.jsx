import Button from '../components/Button';

export default function DoctorProfile() {
  return (
    <main>
      <h1>Doctor profile</h1>
      <h2>Fees</h2>
      <p className="fee">₹600 for a first visit</p>
      <Button to="/book">Book a visit</Button>
    </main>
  );
}
