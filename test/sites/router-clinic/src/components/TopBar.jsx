import { Link } from 'react-router-dom';

export default function TopBar() {
  return (
    <header className="topbar">
      <Link to="/">Sunrise Clinic</Link>
      <Link to="/doctors">Doctors</Link>
      <Link to="/me">My visits</Link>
    </header>
  );
}
