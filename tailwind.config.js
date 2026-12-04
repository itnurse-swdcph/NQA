/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: { extend: { fontFamily: { sans: ["IBM Plex Sans Thai", "Inter", "sans-serif"] }, colors: { brand: { 50: "#effcf9", 100: "#d7f5ee", 500: "#0d9488", 600: "#0f766e", 700: "#115e59" } } } },
  plugins: [],
};