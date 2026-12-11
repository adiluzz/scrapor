import { LogoMark } from "@/components/brand/Logo";

export type AdBrand = {
  name: string;
  logoKey?: string | null;
  primaryColor?: string | null;
};

/**
 * House creative shown while probing networks and when no network fills.
 * Full-bleed muscle collage + brand overlay; fills the entire slot/tile.
 */
export default function HouseAdPlaceholder({
  brand,
  variant = "banner",
  className = "",
}: {
  brand?: AdBrand | null;
  variant?: "banner" | "tile" | "leaderboard" | "sticky";
  className?: string;
}) {
  const name = brand?.name?.trim() || "This site";
  const accent = brand?.primaryColor || "#D4AF37";
  const compact = variant === "leaderboard" || variant === "sticky";

  return (
    <div
      className={`relative box-border flex h-full min-h-0 w-full flex-col items-center justify-center overflow-hidden text-center ${className}`}
      aria-hidden
    >
      <div
        className="absolute inset-0 bg-zinc-950 bg-cover bg-center"
        style={{
          backgroundImage:
            "image-set(url('/ads/house-muscle-collage.webp') type('image/webp'), url('/ads/house-muscle-collage.jpg') type('image/jpeg'))",
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(9,9,11,0.55) 0%, rgba(9,9,11,0.78) 55%, rgba(9,9,11,0.92) 100%)",
        }}
      />
      <div
        className={`relative z-10 flex flex-col items-center ${
          compact ? "gap-0.5 px-2 py-1" : "gap-2 px-3 py-4"
        }`}
      >
        <LogoMark
          logoKey={brand?.logoKey}
          primaryColor={brand?.primaryColor}
          className={
            variant === "tile"
              ? "h-11 w-11 drop-shadow"
              : compact
                ? "h-6 w-6 drop-shadow"
                : "h-9 w-9 drop-shadow"
          }
        />
        <p
          className={`font-semibold tracking-wide text-zinc-50 drop-shadow ${
            variant === "tile"
              ? "text-base sm:text-lg"
              : compact
                ? "text-[11px] sm:text-xs"
                : "text-sm sm:text-base"
          }`}
        >
          Your ad here
        </p>
        {!compact && (
          <p className="max-w-[16rem] text-[11px] leading-snug text-zinc-300/90 sm:text-xs">
            Advertise on{" "}
            <span style={{ color: accent }} className="font-medium">
              {name}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
