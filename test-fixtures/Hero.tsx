"use client";

import { useEffect, useRef } from "react";
import { useStore } from "@/lib/store";
import { Magnetic } from "./Magnetic";

export function Hero() {
  const { setStep, reset } = useStore();
  const bgRef = useRef<HTMLDivElement>(null);

  function start() {
    reset();
    setStep("quiz");
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    let raf = 0;
    function update() {
      const node = bgRef.current;
      if (!node) return;
      const offset = Math.min(window.scrollY * 0.28, 180);
      node.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0) scale(1.08)`;
      raf = 0;
    }
    function onScroll() {
      if (raf) return;
      raf = window.requestAnimationFrame(update);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
    
  }, []);

  return (
    <section
      id="top"
      className="relative min-h-[100vh] w-full overflow-hidden"
      style={{ background: "var(--amanecer)" }}
    >
      {/* Fondo cielo con parallax */}
      <div
        ref={bgRef}
        aria-hidden
        className="absolute inset-0 will-change-transform"
        style={{
          backgroundImage: "url('/img/hero-bg.png')",
          backgroundSize: "cover",
          backgroundPosition: "center 25%",
          transform: "scale(1.08)",
        }}
      />

      {/* Fade inferior hacia amanecer */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0"
        style={{
          height: "45%",
          background:
            "linear-gradient(to top, #FAF7F0 0%, rgba(250,247,240,0.85) 30%, transparent 100%)",
        }}
      />

      {/* Contenido */}
      <div className="relative z-10 mx-auto flex min-h-[100vh] max-w-[1280px] items-center pl-0 pr-6 pb-24 pt-28 md:pl-0 md:pr-10">
        <div className="w-full">
          <div className="max-w-[560px]">
            {/* Headline */}
            <h1
              className="font-hero"
              style={{
                fontSize: "clamp(38px, 4.4vw, 60px)",
                lineHeight: 1.02,
                letterSpacing: "-0.035em",
                color: "var(--tinta)",
              }}
            >
              <span style={{ display: "block", whiteSpace: "nowrap" }}>
                Luke es el experto en seguridad
              </span>
              <span style={{ display: "block", whiteSpace: "nowrap" }}>
                que tu empresa necesita
              </span>
            </h1>

            {/* Subtítulo */}
            <p
              className="font-body"
              style={{
                marginTop: 28,
                fontSize: 17,
                lineHeight: 1.6,
                color: "#6B6357",
              }}
            >
              <span style={{ display: "block", whiteSpace: "nowrap" }}>Detecta riesgos, ordena prioridades y los convierte</span>
              <span style={{ display: "block", whiteSpace: "nowrap" }}>en acciones concretas.</span>
            </p>

            {/* CTA */}
            <div style={{ marginTop: 48 }}>
              <Magnetic>
                <button
                  type="button"
                  onClick={start}
                  className="btn-yellow"
                  style={{ fontSize: 15, padding: "13px 28px" }}
                >
                  Empezar diagnóstico
                </button>
              </Magnetic>
            </div>
          </div>

          {/* Columna derecha — vacía, el cielo lleva el visual */}
          <div className="hidden lg:block" />

        </div>
      </div>

      {/* Triad inferior — firma de marca */}
      <div
        className="absolute bottom-7 left-0 right-0 z-10 px-40"
        style={{ textAlign: "center" }}
      >
        <p
          style={{
            fontFamily: "'Manrope', system-ui, sans-serif",
            fontSize: 12,
            fontWeight: 500,
            letterSpacing: "0.28em",
            textTransform: "uppercase",
            color: "rgba(107,99,87,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <span style={{ color: "rgba(245,200,66,0.7)", fontSize: 10 }}>✦</span>
            Iluminar
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <span style={{ color: "rgba(245,200,66,0.7)", fontSize: 10 }}>✦</span>
            Proteger
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <span style={{ color: "rgba(245,200,66,0.7)", fontSize: 10 }}>✦</span>
            Crecer
          </span>
        </p>
      </div>
    </section>
  );
}
