import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    // libraries change rarely, so keep them in their own long-cached file
    rollupOptions: {
      output: {
        manualChunks: { vendor: ["react", "react-dom", "gsap", "@gsap/react", "lenis"] },
      },
    },
  },
});
