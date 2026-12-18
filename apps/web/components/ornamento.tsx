// Símbolo do nível de cada paleta (docs/05-atelie.md, "Ornamentos"; D-040). Os três SVGs ficam
// no HTML e o CSS (globals.css) mostra só o da paleta ativa pelas variáveis --orn-*.
// Usar a partir de 20 px de largura: em 16 px os louros da G perdem detalhe.
const FORMA = 'fill-none stroke-current text-xp h-auto shrink-0';

export function Ornamento({ className = 'w-8' }: { className?: string }) {
  const comum = `${FORMA} ${className}`;
  return (
    <>
      <svg
        className={`orn-e ${comum}`}
        viewBox="0 0 24 16"
        strokeWidth="1.6"
        strokeLinecap="round"
        aria-hidden="true"
        data-ornamento="tokyo"
      >
        <path
          d="M12 .8C12.7 5.6 13.9 6.9 18.4 8 13.9 9.1 12.7 10.4 12 15.2 11.3 10.4 10.1 9.1 5.6 8 10.1 6.9 11.3 5.6 12 .8Z"
          fill="currentColor"
          stroke="none"
        />
        <path d="M3 8h1.4M19.6 8H21" />
        <circle cx="2.5" cy="3" r="1" fill="currentColor" stroke="none" />
        <circle cx="21.5" cy="13" r="1" fill="currentColor" stroke="none" />
      </svg>
      <svg
        className={`orn-g ${comum}`}
        viewBox="0 0 24 16"
        strokeWidth="1.6"
        strokeLinecap="round"
        aria-hidden="true"
        data-ornamento="borgonha"
      >
        <path strokeWidth="1.1" d="M12 14.6C6 14.2 2.8 10 3 5.4M12 14.6C18 14.2 21.2 10 21 5.4" />
        <g fill="currentColor" stroke="none">
          {FOLHAS.map((transform) => (
            <path key={transform} d="M0 0Q2.2 -1.55 4.4 0Q2.2 1.55 0 0Z" transform={transform} />
          ))}
        </g>
      </svg>
      <svg
        className={`orn-h ${comum}`}
        viewBox="0 0 24 16"
        strokeWidth="1.6"
        strokeLinecap="round"
        aria-hidden="true"
        data-ornamento="verde"
      >
        <path d="M3 5.5 7.2 13M7.6 4 9.7 13M12 3v10M16.4 4l-2.1 9M21 5.5 16.8 13" />
        <circle cx="3" cy="4" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="7.6" cy="2.6" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="12" cy="1.8" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="16.4" cy="2.6" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="21" cy="4" r="1.5" fill="currentColor" stroke="none" />
        <ellipse cx="12" cy="14.2" rx="6.5" ry="1.6" fill="currentColor" stroke="none" />
      </svg>
    </>
  );
}

// As 14 folhas dos louros da paleta G (docs/assets/ornamentos/ornamento-g.svg).
const FOLHAS = [
  'translate(8.45 13.82) rotate(-190.08)',
  'translate(8.45 13.82) rotate(-126.08)',
  'translate(5.36 11.77) rotate(-166.19)',
  'translate(5.36 11.77) rotate(-102.19)',
  'translate(3.52 8.85) rotate(-142.15)',
  'translate(3.52 8.85) rotate(-78.15)',
  'translate(3 5.4) rotate(-87.51)',
  'translate(15.55 13.82) rotate(370.08)',
  'translate(15.55 13.82) rotate(306.08)',
  'translate(18.64 11.77) rotate(346.19)',
  'translate(18.64 11.77) rotate(282.19)',
  'translate(20.48 8.85) rotate(322.15)',
  'translate(20.48 8.85) rotate(258.15)',
  'translate(21 5.4) rotate(267.51)',
];
