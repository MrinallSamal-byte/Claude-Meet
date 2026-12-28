// What a meeting pointed at, and where a developer would go. "want" is any acceptable first
// place, 'ask' means a careful developer would ask.
const P = (page, part, visible = [], address = '') => ({ words: '', page, part, visible, address });
export default [
  // --- Next.js shop: route groups, shared components, texts in JSON and data files
  ['next-shop', 'headline on the start page, text passed as a prop', 'Make the big line on the home page smaller.', P('home page', 'headline', ['Tea that takes its time']), ['app/page.tsx']],
  ['next-shop', 'the same button in header and hero, hero meant by the words beside it', 'Change the hero button text to “Browse the teas”.', P('home', 'button in the hero', ['Shop now', 'Small farms, slow drying, honest prices.']), ['components/Hero.tsx', 'app/page.tsx']],
  ['next-shop', 'the same button in header and hero, nobody said which', 'Change the button to “Browse the teas”.', P('home', 'button', ['Shop now']), 'ask'],
  ['next-shop', 'nickname for a page', 'Change the lead text on the boxes page.', P('the boxes page', 'text under the title', ['Pause or stop whenever you like.']), ['app/pricing/page.tsx']],
  ['next-shop', 'a price in a data file, found by its card', 'The regular box becomes $22.', P('pricing', 'price', ['Regular box', '$24.00']), ['lib/plans.ts']],
  ['next-shop', 'button inside a card component', 'Rename the button on the plan cards to “Start with this box”.', P('pricing', 'button', ['Choose this box'], 'localhost:3000/pricing'), ['components/PlanCard.tsx']],
  ['next-shop', 'same text on two pages, address decides', 'Change the button on the about page to “Write to us”.', P('', 'button', ['Get in touch'], 'http://localhost:3000/about'), ['app/about/page.tsx']],
  ['next-shop', 'same text on two pages, page name decides', 'Change the contact page button to “Call us”.', P('contact', 'button', ['Get in touch']), ['app/contact/page.tsx']],
  ['next-shop', 'same text on two pages, nothing decides', 'Change that button to “Call us”.', P('', 'button', ['Get in touch']), 'ask'],
  ['next-shop', 'footer text in a translation file', 'The footer should say “Free shipping above ₹999”.', P('home', 'footer', ['Free shipping in India']), ['messages/en.json']],
  ['next-shop', 'page inside a route group', 'Change “On its way” to “Shipped” on the orders page.', P('orders', 'badge', ['On its way'], 'localhost:3000/orders'), ['components/OrderRow.tsx']],
  ['next-shop', 'menu label in a data file', 'Rename “Our story” in the menu to “About us”.', P('home', 'menu', ['Tea boxes', 'Our story', 'Contact']), ['lib/nav.ts']],
  ['next-shop', 'page title, same words as the menu', 'Change the title of the about page to “Who we are”.', P('about', 'page title', ['Our story'], '/about'), ['app/about/page.tsx']],
  ['next-shop', 'text split by a label', 'The hint under the contact form should say one day.', P('contact', 'hint under the form', ['We reply within two days.']), ['components/ContactForm.tsx']],
  ['next-shop', 'wrong page was on screen first, address of the later one', 'Change the lead line to “Skip a month any time”.', P('tea boxes by post', 'lead line', ['Pause or stop whenever you like.'], 'localhost:3000/pricing'), ['app/pricing/page.tsx']],
  ['next-shop', 'shared box on two pages', 'The sign-up box should offer 15%.', P('pricing', 'sign-up box', ['Get 10% off your first order']), ['components/SignupBox.tsx']],
  ['next-shop', 'words that are nowhere in the project', 'Change the red ribbon text.', P('home', 'ribbon', ['Mega sale ends tonight']), 'ask'],
  // --- React Router clinic
  ['router-clinic', 'headline', 'Change the headline to “Care near you”.', P('landing page', 'headline', ['Care close to home']), ['src/pages/Home.jsx']],
  ['router-clinic', 'same button on three pages, page named', 'On the profile page the button should say “Book with this doctor”.', P('doctor profile', 'button', ['Book a visit', '₹600 for a first visit']), ['src/pages/DoctorProfile.jsx']],
  ['router-clinic', 'same button on three pages, address with an id', 'That button should say “Book with this doctor”.', P('', 'button', ['Book a visit'], 'localhost:5173/doctors/2'), ['src/pages/DoctorProfile.jsx']],
  ['router-clinic', 'same button on three pages, nobody said which', 'The booking button should say “Book now”.', P('', 'button', ['Book a visit']), 'ask'],
  ['router-clinic', 'nickname from the page heading', 'On the my visits page, change the empty text to “No visits yet”.', P('my visits', 'empty text', ['Nothing booked yet.']), ['src/pages/Dashboard.jsx']],
  ['router-clinic', 'footer hours', 'The clinic closes at 9 PM now.', P('home', 'footer', ['Open every day, 8 AM to 8 PM']), ['src/components/BottomBar.jsx']],
  ['router-clinic', 'link inside a list card', 'The link on the doctor cards should say “View profile”.', P('doctors list', 'link', ['See profile', 'Dr. Lina Das']), ['src/components/DoctorCard.jsx']],
  ['router-clinic', 'placeholder in a search box', 'The search box should say “Search doctors”.', P('doctors', 'search box', ['Search by name or speciality']), ['src/pages/Doctors.jsx']],
  ['router-clinic', 'fee', 'First visits cost ₹500.', P('profile', 'fee', ['₹600 for a first visit']), ['src/pages/DoctorProfile.jsx']],
  ['router-clinic', 'the menu and a page share a name', 'Rename the page title “Our doctors” to “Meet the team”.', P('doctors', 'title', ['Our doctors'], '/doctors'), ['src/pages/Doctors.jsx']],
  ['router-clinic', 'data in a plain JS file', 'Dr. Lina Das is “Children and teens” now.', P('doctors', 'card', ['Dr. Lina Das', 'Children']), ['src/doctors.js']],
  ['router-clinic', 'only the kind of thing was said', 'Make the form button wider.', P('book', 'confirm button', ['Confirm booking']), ['src/pages/Booking.jsx']],
];
