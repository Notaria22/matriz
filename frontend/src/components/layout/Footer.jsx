const Footer = () => (
  <footer className="border-t border-gray-200 py-1">
    <div className="flex items-center justify-center gap-5 text-sm text-gray-700">
      <span>Todos los derechos reservados</span>
      <span className="text-gray-400">·</span>
      <span>Desarrollado por</span>
      <span className="h-8 w-px bg-gray-300" />
      <img
        src="/lexdata-logo.svg"
        alt="Lexdata Services"
        className="h-24 object-contain"
      />
    </div>
  </footer>
);

export default Footer;
