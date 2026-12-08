type LogoProps = { className?: string };

export function BrandLogo({ className = "" }: LogoProps) {
  return <img src="/haram-logo.jpg" alt="شعار الهرم" className={className} />;
}

export function BrandMark({ className = "" }: LogoProps) {
  return <img src="/haram-mark.svg" alt="شعار الهرم" className={className} />;
}

export function BrandBanner({ className = "" }: LogoProps) {
  return <img src="/haram-banner.jpg" alt="الهرم — AL HARAM" className={className} />;
}
