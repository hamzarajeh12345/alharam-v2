type LogoProps = { className?: string };

export function BrandLogo({ className = "" }: LogoProps) {
  return <img src="/shahm-logo.jpg" alt="شعار شهم" className={className} />;
}

export function BrandMark({ className = "" }: LogoProps) {
  return <img src="/shahm-mark.jpg" alt="شعار شهم" className={className} />;
}
