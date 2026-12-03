import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

// O build gera dist/client + dist/server. Em produção o site roda na Vercel;
// fora dela, o servidor Node em server/node.mjs serve o build (npm start).
// O caminho opcional para Cloudflare Workers (@cloudflare/vite-plugin +
// wrangler) foi removido: não era usado e trazia 4 alertas de segurança altos
// (ws, miniflare, wrangler) para o npm audit.

export default defineConfig(async ({ mode }) => {
  // O código de servidor (client.server.ts, auth-middleware.ts) lê process.env.
  // O Vite só expõe as VITE_* para o cliente, então em dev as variáveis do .env
  // precisam ser copiadas para process.env na mão — na Lovable quem fazia isso
  // era a plataforma.
  for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ""))) {
    process.env[key] ??= value;
  }

  return {
    server: {
      // host: true = 0.0.0.0. O "::" que vinha do sandbox da Lovable quebra em
      // ambiente sem IPv6 (container, CI, algumas VPS).
      host: true,
      port: Number(process.env.PORT ?? 8080),
    },
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
      // Uma única cópia de React e do TanStack no bundle — duas cópias quebram
      // hooks e o contexto do router.
      dedupe: [
        "react",
        "react-dom",
        "@tanstack/react-router",
        "@tanstack/react-start",
        "@tanstack/react-query",
      ],
    },
    plugins: [
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tailwindcss(),
      tanstackStart({
        // src/server.ts embrulha o handler de SSR para transformar erro 500 cru
        // na página de erro da marca.
        server: { entry: "server" },
      }),
      viteReact(),
    ],
  };
});
