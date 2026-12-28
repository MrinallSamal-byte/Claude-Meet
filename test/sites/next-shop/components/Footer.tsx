import en from '@/messages/en.json';

export function Footer() {
  return (
    <footer className="site-footer">
      <p>{en.footer.shipping}</p>
      <p>{en.footer.copyright}</p>
    </footer>
  );
}
