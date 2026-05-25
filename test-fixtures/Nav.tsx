"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";

export function Nav({ onLogin }: { onLogin: () => void }) {
  const { setStep, reset, userEmail } = useStore();
  const [scrolled, setScrolled] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function start() {
    reset();
    setStep("quiz");
  }

  const isLoggedIn = Boolean(userEmail);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "border-b border-bruma bg-amanecer/90 backdrop-blur-md"
          : ""
      }`}
    >
      <div className="mx-auto flex h-[68px] max-w-[1280px] items-center justify-between pl-0 pr-6 pt-7 md:pl-0 md:pr-10">
        {/* Logo */}
        <a href="#top" className="flex items-center gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/img/luke-logo.png"
            alt=""
            aria-hidden
            className="h-12 w-12"
            style={{ filter: "brightness(0)", marginRight: -10, marginLeft: -4 }}
          />
          <span
            className="font-display text-[17px] md:text-xl"
            style={{
              fontWeight: 700,
              letterSpacing: "-0.02em",
              color: "var(--tinta)",
              marginTop: -3,
            }}
          >
            Luke
          </span>
        </a>

        <div className="flex items-center gap-4">
          {!isLoggedIn && (
            <NavLink href="#problema">Cómo funciona</NavLink>
          )}

          {isLoggedIn ? (
            <button
              type="button"
              onClick={() => router.push("/dashboard")}
              className="hidden items-center gap-1.5 rounded-full border px-4 py-2 font-display text-[13.5px] font-medium transition-colors md:inline-flex"
              style={{
                borderColor: scrolled ? "var(--bruma)" : "rgba(26,26,26,0.18)",
                color: "var(--tinta)",
              }}
            >
              Ir al dashboard →
            </button>
          ) : (
            <button
              type="button"
              onClick={onLogin}
              title="Para clientes que ya tienen cuenta activa"
              className="hidden items-center gap-1.5 rounded-full border px-4 py-2 font-display text-[13.5px] font-medium transition-colors md:inline-flex"
              style={{
                borderColor: scrolled ? "var(--bruma)" : "rgba(26,26,26,0.18)",
                color: "var(--tinta)",
              }}
            >
              <svg
                width="11"
                height="11"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden
              >
                <rect x="3" y="7" width="10" height="7" rx="1.4" />
                <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
              </svg>
              Acceder
            </button>
          )}

          {!isLoggedIn && (
            <button
              type="button"
              onClick={start}
              className="btn-yellow !px-5 !py-2.5 !text-[14px]"
            >
              Empezar
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function NavLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      className="group relative text-[14.5px] font-medium transition-colors hover:text-estrella"
      style={{ color: "var(--tinta)" }}
    >
      {children}
      <span
        aria-hidden
        className="absolute -bottom-1 left-0 h-[1.5px] w-full origin-left scale-x-0 transition-transform duration-300 ease-out group-hover:scale-x-100"
        style={{ background: "var(--estrella)" }}
      />
    </a>
  );
}
