import Button from '../components/Button';

export default function Booking() {
  return (
    <form>
      <h1>Choose a time</h1>
      <select name="slot"><option>Morning</option><option>Evening</option></select>
      <label><input type="checkbox" /> Send me a reminder by SMS</label>
      <Button>Confirm booking</Button>
      <p className="small">You can cancel up to two hours before.</p>
    </form>
  );
}
