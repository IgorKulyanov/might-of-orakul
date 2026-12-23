import { useEffect, useRef } from "react";
import { attachBurnFlame } from "../game/burnFlameLoop";

/** Лёгкий canvas поверх горящей карты или портрета оракула. Клики проходят сквозь. */
export function BurnFlameCanvas({ active }: { active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!active || !canvas) return;
    return attachBurnFlame(canvas);
  }, [active]);
  if (!active) return null;
  return <canvas ref={ref} className="fx-burn-canvas" aria-hidden />;
}
