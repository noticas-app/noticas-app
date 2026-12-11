/**
 * La marca: una notica con la esquina doblada y un trazo de tinta.
 * Funciona sola (icono, favicon, notificación) o junto al nombre.
 */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <path
        d="M11.5 9.2c13.6-.9 27.4-.8 41.2.3.9 11.8 1 23.4.5 34.9L42.9 54.6c-10.4.6-20.8.5-31.2-.4-.9-15-1-30-.2-45z"
        fill="#F5E6A8"
        stroke="#37332F"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path d="M53.2 44.4 42.9 54.6c.2-3.6.1-7 0-10.3 3.4.2 6.9.2 10.3.1z" fill="#B97963" stroke="#37332F" strokeWidth="2.6" strokeLinejoin="round" />
      <path
        d="M20 28.5c3-2.6 5.9-2.9 7.4-.7 1.6 2.3-.8 5.6 1.9 6.4 2.6.8 4.6-3.6 7.6-3.4 2.4.2 3 2.7 5.3 2.4"
        fill="none"
        stroke="#37332F"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <LogoMark size={26} />
      <span className="font-serif text-[1.35rem] font-medium leading-none tracking-tight" style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1, "opsz" 48' }}>
        Noticas
      </span>
    </span>
  );
}
