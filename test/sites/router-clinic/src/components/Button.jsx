import { Link } from 'react-router-dom';
import '../styles/button.css';

export default function Button({ to, children }) {
  return to ? <Link className="button" to={to}>{children}</Link> : <button className="button">{children}</button>;
}
