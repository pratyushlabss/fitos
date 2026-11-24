// The shared 1-bit dither filter. Film grain is a tiled body background in globals.css.
export function Texture() {
  return (
    <>
      <svg aria-hidden="true" width="0" height="0" className="absolute">
        <defs>
          <filter id="fitos-dither" colorInterpolationFilters="sRGB">
            <feColorMatrix type="saturate" values="0" />
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="3" result="noise" />
            <feColorMatrix in="noise" type="saturate" values="0" result="mono" />
            <feComposite in="SourceGraphic" in2="mono" operator="arithmetic" k1="0" k2="1" k3="0.45" k4="-0.22" />
            <feComponentTransfer>
              <feFuncR type="discrete" tableValues="0 1" />
              <feFuncG type="discrete" tableValues="0 1" />
              <feFuncB type="discrete" tableValues="0 1" />
            </feComponentTransfer>
          </filter>
        </defs>
      </svg>
    </>
  );
}
