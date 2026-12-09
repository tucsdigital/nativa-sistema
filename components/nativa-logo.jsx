"use client";

import Image from "next/image";

/**
 * Logo Nativa (impresión): usa la imagen de impresión en public/.
 * - Siempre → public/nativa_logo_impresion.jpeg
 */
export function NativaLogo({
  className,
  width = 48,
  height = 48,
  showTagline = false, // mantenido por compatibilidad (no se usa)
  alt = "Nativa",
  ...props
}) {
  const src = "/nativa_logo_impresion.jpeg";
  return (
    <Image
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={className}
      aria-hidden="true"
      unoptimized
      {...props}
    />
  );
}

/**
 * Isotipo Nativa: usa el SVG original de public/nativa-isotipo.svg.
 */
export function NativaIsotipo({
  className,
  size = 48,
  alt = "Nativa",
  ...props
}) {
  return (
    <Image
      src="/nativa-isotipo.svg"
      alt={alt}
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      unoptimized
      {...props}
    />
  );
}
