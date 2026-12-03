import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Testes de lógica pura (cálculo de risco, formatação). Config separada do
// vite.config.ts para não carregar o plugin do TanStack Start.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // O cliente do Supabase é criado ao importar copsoq.ts; nenhum teste fala
    // com o banco, mas o cliente exige URL e chave para ser instanciado.
    env: {
      VITE_SUPABASE_URL: "https://teste.invalid",
      VITE_SUPABASE_PUBLISHABLE_KEY: "chave-de-teste",
    },
  },
});
