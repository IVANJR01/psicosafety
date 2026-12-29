import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { SiteLayout } from "@/components/SiteLayout";
import { Toaster } from "@/components/ui/sonner";
import { DialogoProvider } from "@/components/DialogoProvider";
import { useEffect } from "react";
import { loadDimensions } from "@/lib/copsoq";

// Imagem de compartilhamento servida pelo próprio app (public/og-image.png).
// Com VITE_PUBLIC_APP_ORIGIN definido vira URL absoluta, que é o que os
// crawlers de redes sociais esperam.
const OG_IMAGE = `${import.meta.env.VITE_PUBLIC_APP_ORIGIN ?? ""}/og-image.png`;

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que você procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

// `error` chega como `unknown` desde o @tanstack/react-start 1.168.61: o tipo
// passou a refletir que um throw pode lançar qualquer coisa, não só Error.
// Aqui ele só vai para o console, então `unknown` basta — a UI não lê o erro.
function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">Esta página não carregou</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Algo deu errado. Tente novamente ou volte ao início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent"
          >
            Início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "PSICOSAFETY — Gestão de Riscos Psicossociais" },
      {
        name: "description",
        content:
          "Plataforma para gestão de fatores de riscos psicossociais relacionados ao trabalho conforme NR-01.",
      },
      { property: "og:title", content: "PSICOSAFETY — Gestão de Riscos Psicossociais" },
      { name: "twitter:title", content: "PSICOSAFETY — Gestão de Riscos Psicossociais" },
      {
        property: "og:description",
        content:
          "Plataforma para gestão de fatores de riscos psicossociais relacionados ao trabalho conforme NR-01.",
      },
      {
        name: "twitter:description",
        content:
          "Plataforma para gestão de fatores de riscos psicossociais relacionados ao trabalho conforme NR-01.",
      },
      { property: "og:image", content: OG_IMAGE },
      { name: "twitter:image", content: OG_IMAGE },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
      { rel: "icon", type: "image/png", sizes: "512x512", href: "/favicon.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Inter:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const path = useRouterState({ select: (s) => s.location.pathname });
  // Rotas sem o layout institucional (questionário, admin e portal da empresa
  // têm seu próprio chrome — antes o portal aparecia dentro do site público,
  // com "Entrar" e "Falar com especialista" para quem já estava logado)
  const bare = path.startsWith("/q/") || path.startsWith("/admin") || path.startsWith("/empresa");

  useEffect(() => {
    loadDimensions();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <DialogoProvider>{bare ? <Outlet /> : <SiteLayout />}</DialogoProvider>
      <Toaster />
    </QueryClientProvider>
  );
}
