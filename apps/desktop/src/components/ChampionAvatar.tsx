import { useEffect, useState } from "react";
import { api } from "../api";

type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl" | "fill";

const SIZE_CLASS: Record<AvatarSize, string> = {
  xs: "h-8 w-8 text-[10px]",
  sm: "h-10 w-10 text-xs",
  md: "h-12 w-12 text-sm",
  lg: "h-16 w-16 text-lg",
  xl: "h-24 w-24 text-2xl",
  fill: "h-full w-full text-sm",
};

interface ChampionAvatarProps {
  champion: { key?: number; name: string; imagePath: string };
  size?: AvatarSize;
  className?: string;
  dimmed?: boolean;
}

export function ChampionAvatar({
  champion,
  size = "md",
  className = "",
  dimmed = false,
}: ChampionAvatarProps) {
  const [failed, setFailed] = useState(false);
  const [src, setSrc] = useState(champion.imagePath);
  const [triedCache, setTriedCache] = useState(false);
  const initials = champion.name.slice(0, 2).toUpperCase();

  useEffect(() => {
    setFailed(false);
    setSrc(champion.imagePath);
    setTriedCache(false);
  }, [champion.imagePath]);

  // La app empaqueta los retratos de la semilla. Si aparece un campeón nuevo,
  // la sincronización lo descarga y aquí se recupera como data URL.
  async function handleError() {
    if (!triedCache && typeof champion.key === "number") {
      setTriedCache(true);
      const portrait = await api.championPortrait(champion.key).catch(() => null);
      if (portrait) {
        setSrc(portrait);
        return;
      }
    }
    setFailed(true);
  }

  return (
    <span
      className={`portrait relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-line/90 bg-surface2 font-bold text-muted ${
        SIZE_CLASS[size]
      } ${dimmed ? "opacity-45 grayscale" : ""} ${className}`}
    >
      {failed ? (
        <span aria-hidden="true">{initials}</span>
      ) : (
        <img
          key={src}
          src={src}
          alt={champion.name}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={handleError}
          className="h-full w-full object-cover"
        />
      )}
    </span>
  );
}
