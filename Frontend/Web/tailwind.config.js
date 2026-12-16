/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'dnb-primary': '#10b981',       // Emerald Neon Green
        'dnb-secondary': '#a855f7',     // Electric Purple
        'dnb-accent': '#22c55e',        // Toxic Green
        'dnb-purple': '#9333ea',        // Vivid Violet
        'dnb-purple-dark': '#581c87',   // Deep Smokey Purple
        'dnb-dark': '#0c0d14',          // Smokey Obsidian Charcoal
        'dnb-darker': '#07080d',        // Deep Smokey Void
        'dnb-smoke': '#151722',         // Smokey Slate Surface
        'dnb-smoke-light': '#252838',   // Smokey Rim Border
        'dnb-smoke-glass': 'rgba(16, 18, 28, 0.82)',
      },
      fontFamily: {
        'sans': ['Mononoki', 'monospace'],
        'mono': ['Mononoki', 'monospace'],
        'orbitron': ['Orbitron', 'monospace'],
        'inter': ['Inter', 'sans-serif'],
        'mononoki': ['Mononoki', 'monospace'],
      },
      animation: {
        'pulse-glow': 'pulse-glow 2s ease-in-out infinite',
        'float': 'float 3s ease-in-out infinite',
        'matrix-rain': 'matrix-rain linear infinite',
      },
      keyframes: {
        'pulse-glow': {
          '0%, 100%': {
            boxShadow: '0 0 5px var(--dnb-primary)',
          },
          '50%': {
            boxShadow: '0 0 20px var(--dnb-primary), 0 0 30px var(--dnb-primary)',
          },
        },
        'float': {
          '0%, 100%': {
            transform: 'translateY(0)',
          },
          '50%': {
            transform: 'translateY(-10px)',
          },
        },
        'matrix-rain': {
          '0%': {
            transform: 'translateY(-100vh)',
            opacity: '0',
          },
          '10%': {
            opacity: '1',
          },
          '90%': {
            opacity: '1',
          },
          '100%': {
            transform: 'translateY(100vh)',
            opacity: '0',
          },
        },
      },
      backgroundImage: {
        'cyber-grid': 'linear-gradient(rgba(0, 255, 136, 0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(0, 255, 136, 0.03) 1px, transparent 1px)',
      },
      backgroundSize: {
        'cyber-grid': '50px 50px',
      },
    },
  },
  plugins: [],
}