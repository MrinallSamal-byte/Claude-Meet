import DoctorCard from '../components/DoctorCard';
import { doctors } from '../doctors';

export default function Doctors() {
  return (
    <main>
      <h1>Our doctors</h1>
      <input className="search" placeholder="Search by name or speciality" />
      {doctors.map((d) => <DoctorCard key={d.id} doctor={d} />)}
    </main>
  );
}
