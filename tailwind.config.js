/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Segoe UI Variable Text"',
          '"Segoe UI Variable Display"',
          '"Segoe UI"',
          "system-ui",
          "sans-serif",
        ],
        mono: ['"Cascadia Code"', '"JetBrains Mono"', "Consolas", "monospace"],
      },
      colors: {
        aether: {
          accent: "#4CC2FF",
          mint: "#38D9A9",
          amber: "#F59E0B",
          coral: "#F43F5E",
          violet: "#A78BFA",
        },
      },
    },
  },
  plugins: [],
};
