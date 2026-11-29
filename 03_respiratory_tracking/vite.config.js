import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' supaya build bisa disajikan dari sub-path GitHub Pages
// (…/stm-if25-40305-123140066/03_respiratory_tracking/) tanpa mengubah konfigurasi.
export default defineConfig({
  base: './',
  plugins: [react()],
});
