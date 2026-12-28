import { Link } from 'react-router-dom';

export default function DoctorCard({ doctor }) {
  return (
    <article className="doctor-card">
      <h3>{doctor.name}</h3>
      <p>{doctor.speciality}</p>
      <Link to={`/doctors/${doctor.id}`}>See profile</Link>
    </article>
  );
}
