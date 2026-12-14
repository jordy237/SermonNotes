import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { cloudflare } from "@cloudflare/vite-plugin";

// Le plugin Cloudflare exécute le Worker (worker/index.ts) dans le runtime workerd
// pendant `npm run dev` : l'API et le frontend tournent ensemble, comme en production.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
});
