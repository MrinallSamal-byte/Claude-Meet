import { BrowserRouter, Route, Routes } from 'react-router-dom';
import TopBar from './components/TopBar';
import BottomBar from './components/BottomBar';
import Home from './pages/Home';
import Doctors from './pages/Doctors';
import DoctorProfile from './pages/DoctorProfile';
import Booking from './pages/Booking';
import Dashboard from './pages/Dashboard';

export default function App() {
  return (
    <BrowserRouter>
      <TopBar />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/doctors" element={<Doctors />} />
        <Route path="/doctors/:id" element={<DoctorProfile />} />
        <Route path="/book" element={<Booking />} />
        <Route path="/me" element={<Dashboard />} />
      </Routes>
      <BottomBar />
    </BrowserRouter>
  );
}
