"use client";

// AURA thinking on a short question (3 Dec 2026, owner): only its mark, with a soft
// rounded AURA-gradient glow breathing behind it - never spins. The step-by-step
// planning lines are kept for real planning (Today's Plan my day), not plain chat.

import Image from "next/image";
import { useEffect, useRef } from "react";
import { gsap, motionOK } from "@/lib/gsap";

export default function AuraThinking({ label = "AURA is thinking" }: { label?: string }) {
  const glow = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!glow.current || !motionOK()) return;
    const t = gsap.to(glow.current, { scale: 1.3, opacity: 0.2, duration: 0.9, ease: "sine.inOut", repeat: -1, yoyo: true });
    return () => {
      t.kill();
    };
  }, []);
  return (
    <span role="status" aria-label={label} className="relative inline-flex size-[max(2rem,26px)] shrink-0">
      <span ref={glow} aria-hidden="true" className="absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,var(--color-aura-1),var(--color-aura-2),var(--color-aura-3),var(--color-aura-4),var(--color-aura-1))] opacity-45 blur-[2px]" />
      <span className="relative flex size-full items-center justify-center overflow-hidden rounded-full bg-black">
        <Image src="/aura-mark.png" alt="" width={56} height={56} className="size-full" />
      </span>
    </span>
  );
}
