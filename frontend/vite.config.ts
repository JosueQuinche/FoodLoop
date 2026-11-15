import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/** El proxy evita problemas de CORS y deja el frontend hablando a /api.
 *  FOODLOOP_API permite apuntarlo a otro puerto (lo usa la revisión
 *  automática de la interfaz para no chocar con un prototipo abierto). */
export default defineConfig({
  plugins: [react()],
  base: "./",
  server: {
    port: 5173,
    proxy: { "/api": { target: process.env.FOODLOOP_API ?? "http://localhost:3001", changeOrigin: true } },
  },
});
