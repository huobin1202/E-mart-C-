import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Transform the app and every page as soon as the dev server starts, so the first visit of each
    // page does not wait for Vite to compile it on demand.
    warmup: {
      clientFiles: ["./src/main.jsx", "./src/App.jsx", "./src/pages/**/*.jsx", "./src/components/**/*.jsx"],
    },
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5099", // địa chỉ backend .NET
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
