/** @type {import('tailwindcss').Config} */
import animate from 'tailwindcss-animate';

const hues = ['rose', 'orange', 'fuchsia', 'purple', 'cyan', 'blue', 'emerald', 'teal', 'amber', 'indigo', 'violet'];

export default {
  content: ['./index.html', './App.tsx', './constants.tsx', './components/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  // Contact colours are stored in localStorage and the heart's text colour is derived from them at runtime.
  safelist: hues.flatMap(h => [`text-${h}-300`, `text-${h}-400`, `text-${h}-500`, `from-${h}-300`, `from-${h}-400`, `from-${h}-500`, `to-${h}-400`, `to-${h}-500`, `to-${h}-600`]).concat(['bg-gradient-to-br']),
  theme: {
    extend: {
      keyframes: {
        'pulse-slow': { '0%, 100%': { opacity: '1' }, '50%': { opacity: '0.6' } },
      },
      animation: {
        'pulse-slow': 'pulse-slow 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [animate],
};
