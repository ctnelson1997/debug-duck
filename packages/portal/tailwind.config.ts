import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        duck: '#F5C518',
      },
    },
  },
  plugins: [],
};

export default config;
