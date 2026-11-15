"use client";

// NightScene — the shared night-graveyard atmosphere (revenant-hardening
// Requirement 14.1, 15.7). The home hero and the ritual stage both set their
// scene with the same sky gradient, drifting fog, glowing moon, and silhouette
// graveyard horizon, so the ritual stage is no longer a flat dark page but the
// same world as the landing hero (just dimmer, behind the acts).
//
// It is PURELY decorative: the whole scene is aria-hidden and encodes no datum
// (the theme rule in .kiro/steering/product.md — decoration that encodes
// nothing stays minimal and out of the accessibility tree). Motion is fog drift
// only (transform/opacity), paused under prefers-reduced-motion by the global
// MotionConfig and the `motion-reduce:animate-none` utilities. `intensity`
// scales the whole scene's opacity so the stage can sit it far in the
// background while the hero shows it at full strength.

export function NightScene({
  intensity = 1,
  showMoon = true,
}: {
  /** 0..1 overall opacity of the scene, so the ritual stage can dim it. */
  intensity?: number;
  showMoon?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      style={{ opacity: intensity }}
    >
      {/* Slow parallax fog layers drifting near the horizon. */}
      <div className="fog-layer-a absolute inset-x-[-10%] bottom-24 h-48 bg-[radial-gradient(60%_100%_at_50%_100%,rgba(120,140,180,0.18),transparent_70%)] blur-2xl motion-reduce:animate-none" />
      <div className="fog-layer-b absolute inset-x-[-10%] bottom-10 h-56 bg-[radial-gradient(70%_100%_at_50%_100%,rgba(90,110,150,0.22),transparent_70%)] blur-2xl motion-reduce:animate-none" />

      {showMoon ? (
        <div className="absolute right-[4%] top-[2%] h-28 w-28 sm:right-[8%] sm:top-[10%] sm:h-72 sm:w-72">
          <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_50%,rgba(238,243,255,0.55)_0%,rgba(238,243,255,0.16)_34%,rgba(238,243,255,0)_70%)]" />
          <div className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#eef3ff] opacity-90 shadow-[0_0_40px_10px_rgba(238,243,255,0.25)] sm:h-24 sm:w-24">
            <div className="absolute right-[-14%] top-[-10%] h-full w-full rounded-full bg-sky-0/55" />
          </div>
        </div>
      ) : null}

      {/* Silhouette graveyard horizon: hills, tombstones, a dead tree, and a
          glowing moon, drawn full-bleed along the bottom. */}
      <svg
        className="absolute inset-x-0 bottom-0 h-[42%] w-full"
        viewBox="0 0 1440 320"
        preserveAspectRatio="xMidYMax slice"
      >
        <path
          d="M0,180 Q 240,130 520,165 T 1040,150 T 1440,170 L1440,320 L0,320 Z"
          fill="#0b1120"
          opacity="0.8"
        />
        <path d="M0,230 Q 360,200 720,224 T 1440,218 L1440,320 L0,320 Z" fill="#070a12" />
        <g fill="#070a12" transform="translate(150,150)">
          <path d="M0,80 L6,20 L10,80 Z" />
          <path
            d="M6,40 L-18,18 M6,52 L26,26 M6,30 L-6,8 M6,34 L20,10"
            stroke="#070a12"
            strokeWidth="3"
            fill="none"
          />
        </g>
        <g fill="#070a12">
          <path d="M360,236 v-40 a16,16 0 0 1 32,0 v40 Z" />
          <path d="M430,240 v-30 a12,12 0 0 1 24,0 v30 Z" />
          <rect x="520" y="212" width="8" height="30" />
          <rect x="512" y="220" width="24" height="6" />
          <path d="M960,236 v-44 a18,18 0 0 1 36,0 v44 Z" />
          <rect x="1050" y="214" width="8" height="28" />
          <rect x="1042" y="222" width="24" height="6" />
          <path d="M1120,238 v-34 a14,14 0 0 1 28,0 v34 Z" />
        </g>
      </svg>
    </div>
  );
}
