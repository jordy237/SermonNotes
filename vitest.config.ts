import { defineConfig } from "vitest/config";

// Tests unitaires de la logique pure (crypto, validation, sessions, formatage).
// Node 20+ fournit WebCrypto, identique à celui des Workers pour les primitives utilisées.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
