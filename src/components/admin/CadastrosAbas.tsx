import { Link, useRouterState } from "@tanstack/react-router";

// Empresas, Setores e Funções são uma só área de cadastro: as três telas
// ganham as mesmas abas no topo, e o menu mostra um item só ("Cadastros").
const ABAS = [
  { to: "/admin/empresas", label: "Empresas" },
  { to: "/admin/setores", label: "Setores / GES" },
  { to: "/admin/cargos", label: "Funções / Cargos" },
] as const;

export function CadastrosAbas() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav aria-label="Cadastros" className="mb-4 -mx-1 overflow-x-auto">
      <div className="inline-flex min-w-full gap-1 border-b px-1">
        {ABAS.map((a) => {
          const ativa = path.startsWith(a.to);
          return (
            <Link
              key={a.to}
              to={a.to}
              aria-current={ativa ? "page" : undefined}
              className={`whitespace-nowrap px-3 py-2 text-sm -mb-px border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t ${
                ativa
                  ? "border-primary text-foreground font-medium"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {a.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
