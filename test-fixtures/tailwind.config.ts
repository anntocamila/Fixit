import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        amanecer: "#FAF7F0",
        estrella: "#F5C842",
        "estrella-soft": "#FBE89D",
        tinta: "#1A1A1A",
        noche: "#0A0A0A",
        sol: "#FF8C42",
        penumbra: "#6B6357",
        bruma: "#E8E2D0",
        rojo: "#E24B4A",
        naranja: "#BA7517",
        verde: "#1D9E75",
      },
      fontFamily: {
        display: ["Manrope", "system-ui", "sans-serif"],
        body: ["Inter", "system-ui", "sans-serif"],
        mono: ["'Space Mono'", "ui-monospace", "monospace"],
      },
      letterSpacing: {
        tightest: "-0.035em",
      },
    },
  },
  plugins: [],
};

export default config;
