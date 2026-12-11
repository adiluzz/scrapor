import { LogoMark } from "@/components/brand/Logo";

export type AdBrand = {
  name: string;
  logoKey?: string | null;
  primaryColor?: string | null;
};

/**
 * House creative shown while probing networks and when no network fills.
 */
export default function HouseAdPlaceholder({
  brand,
  variant = "banner",
  className = "",
}: {
  brand?: AdBrand | null;
  variant?: "banner" | "tile";
  className?: string;
}) {
  const name = brand?.name?.trim() || "This site";
  const accent = brand?.primaryColor || "#D4AF37";

  return (
    <div
      className={`box-border flex h-full w-full flex-col items-center justify-center gap-2 border border-dashed border-zinc-700/80 bg-zinc-900/90 px-3 text-center ${className}`}
      aria-hidden
    >
      <LogoMark
        logoKey={brand?.logoKey}
        primaryColor={brand?.primaryColor}
        className={variant === "tile" ? "h-10 w-10" : "h-8 w-8"}
      />
      <p
        className={`font-semibold tracking-wide text-zinc-200 ${
          variant === "tile" ? "text-sm sm:text-base" : "text-xs sm:text-sm"
        }`}
      >
        Your ad here
      </p>
      <p className="max-w-[14rem] text-[10px] leading-snug text-zinc-500 sm:text-[11px]">
        Advertise on{" "}
        <span style={{ color: accent }} className="font-medium">
          {name}
        </span>
      </p>
    </div>
  );
}
