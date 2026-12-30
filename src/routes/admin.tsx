import { createFileRoute, Outlet, Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Sparkles,
  LayoutDashboard,
  Building2,
  LogOut,
  Users,
  MessageSquareWarning,
  ChevronRight,
  FileBarChart2,
  Megaphone,
  Upload,
  GitCompare,
  History,
  ShieldCheck,
  Clock,
  Menu,
  CreditCard,
  BadgeDollarSign,
  ClipboardList,
} from "lucide-react";
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { adminLogout, getCurrentUser } from "@/lib/storage";
import { getCurrentAccountInfo, type AccountUsage } from "@/lib/account";
import { getCurrentProfileStatus } from "@/lib/admin-clientes";
import { useEntitlement } from "@/hooks/use-entitlement";
import { demonstracaoEncerrada, temUsoParaMostrar } from "@/lib/entitlement";
import { AvisoAssinatura } from "@/components/admin/AvisoAssinatura";
import { supabase } from "@/integrations/supabase/client";
import {
  clientesVistosEm,
  contarCadastrosNovos,
  EVENTO_CLIENTES_VISTOS,
} from "@/lib/admin-clientes";
import { toast } from "sonner";
import logoPsicosafety from "@/assets/psicosafety-logo.webp";

export const Route = createFileRoute("/admin")({
  component: AdminLayout,
});

const items = [
  // 1. PAINEL
  {
    to: "/admin",
    label: "Visão geral",
    icon: LayoutDashboard,
    exact: true as boolean,
    group: "",
  },

  // 2. AVALIAÇÕES
  {
    to: "/admin/campanhas",
    label: "Campanhas",
    icon: Megaphone,
    exact: false as boolean,
    group: "Avaliações",
  },
  {
    to: "/admin/questionario",
    label: "Questionário",
    icon: ClipboardList,
    exact: false as boolean,
    group: "Avaliações",
  },
  {
    to: "/admin/import-respostas",
    label: "Importar respostas",
    icon: History,
    exact: false as boolean,
    group: "Avaliações",
  },
  {
    to: "/admin/comparativo",
    label: "Comparativo",
    icon: GitCompare,
    exact: false as boolean,
    group: "Avaliações",
  },

  // 3. CADASTROS
  {
    to: "/admin/empresas",
    label: "Empresas e setores",
    icon: Building2,
    exact: false as boolean,
    group: "Cadastros",
  },

  {
    to: "/admin/usuarios",
    label: "Usuários",
    icon: Users,
    exact: false as boolean,
    group: "Cadastros",
  },
  {
    to: "/admin/import",
    label: "Importar cadastros",
    icon: Upload,
    exact: false as boolean,
    group: "Cadastros",
  },

  // 4. RELATÓRIOS
  {
    to: "/admin/relatorio",
    label: "Relatórios",
    icon: FileBarChart2,
    exact: false as boolean,
    group: "Gestão de riscos",
  },
  {
    to: "/admin/medidas-controle",
    label: "Medidas de controle",
    icon: ShieldCheck,
    exact: false as boolean,
    group: "Gestão de riscos",
  },

  // 5. COMPLIANCE
  {
    to: "/admin/denuncias",
    label: "Canal de denúncia",
    icon: MessageSquareWarning,
    exact: false as boolean,
    group: "Gestão de riscos",
  },

  // 6. ADMINISTRAÇÃO
  {
    to: "/admin/assinar",
    label: "Assinatura",
    icon: CreditCard,
    exact: false as boolean,
    group: "Conta",
  },
  {
    to: "/admin/planos",
    label: "Planos & Stripe",
    icon: BadgeDollarSign,
    exact: false as boolean,
    group: "Dono do sistema",
  },
  {
    to: "/admin/clientes",
    label: "Liberações",
    icon: ShieldCheck,
    exact: false as boolean,
    group: "Dono do sistema",
  },
] as const;

// Itens que também ficam marcados em outras telas (Cadastros tem abas).
const TAMBEM_ATIVO: Record<string, string[]> = {
  "/admin/empresas": ["/admin/setores", "/admin/cargos"],
};
function itemAtivo(it: { to: string; exact: boolean }, path: string) {
  if (it.exact) return path === it.to;
  return path.startsWith(it.to) || (TAMBEM_ATIVO[it.to] ?? []).some((p) => path.startsWith(p));
}

function AdminLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState<string>("");
  const [account, setAccount] = useState<AccountUsage | null>(null);
  const [profileStatus, setProfileStatus] = useState<"pending" | "active" | null>(null);
  // Aviso de cadastros novos (só para o dono do sistema).
  const [novosCadastros, setNovosCadastros] = useState(0);
  const ehDono = account?.accountType === "admin";
  useEffect(() => {
    if (!ehDono) return;
    let ativo = true;
    const atualizar = () =>
      contarCadastrosNovos(clientesVistosEm()).then((n) => {
        if (ativo) setNovosCadastros(n);
      });
    atualizar();
    const intervalo = window.setInterval(atualizar, 60_000);
    window.addEventListener(EVENTO_CLIENTES_VISTOS, atualizar);
    return () => {
      ativo = false;
      window.clearInterval(intervalo);
      window.removeEventListener(EVENTO_CLIENTES_VISTOS, atualizar);
    };
  }, [ehDono, path]);
  // Estado comercial (plano, uso, se pode operar): sempre do entitlement.
  const { ent, carregando: carregandoEnt } = useEntitlement(path);
  // Demonstração encerrada: leva para os planos (uma vez por sessão; depois
  // o aviso no topo continua mostrando o caminho).
  useEffect(() => {
    if (!ent || !demonstracaoEncerrada(ent) || path === "/admin/assinar") return;
    try {
      if (sessionStorage.getItem("psicosafety:demo-encerrada-levou")) return;
      sessionStorage.setItem("psicosafety:demo-encerrada-levou", "1");
    } catch {
      // sem sessionStorage: leva mesmo assim
    }
    navigate({ to: "/admin/assinar" });
  }, [ent, path, navigate]);

  useEffect(() => {
    if (path === "/admin/login") {
      setChecking(false);
      return;
    }
    let mounted = true;
    const verify = async () => {
      const user = await getCurrentUser();
      if (!user) {
        navigate({ to: "/login" });
        return;
      }
      const info = await getCurrentAccountInfo();
      const status = await getCurrentProfileStatus();
      if (!mounted) return;
      if (!info) {
        navigate({ to: "/login" });
        return;
      }
      setEmail(user.email ?? "");
      setAccount(info);
      setProfileStatus(status);
      setChecking(false);
    };
    verify();
    const { data } = supabase.auth.onAuthStateChange((_e, session) => {
      if (!session) navigate({ to: "/login" });
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, [path, navigate]);

  // O retorno do Stripe Checkout (?checkout=success) é tratado na própria tela
  // /admin/assinar, que lê a assinatura gravada pelo webhook. FASE 2: o
  // pagamento não altera profiles.status, então não há liberação a aguardar aqui.

  if (path === "/admin/login") return <Outlet />;

  const logout = async () => {
    await adminLogout();
    navigate({ to: "/login" });
  };

  if (checking) {
    return (
      <div
        className="min-h-screen grid place-items-center"
        style={{ background: "var(--gradient-hero)" }}
      >
        <div className="text-white/80 flex items-center gap-3">
          <span className="h-5 w-5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
          Verificando acesso...
        </div>
      </div>
    );
  }

  // O acesso comercial vem do entitlement (aviso no topo do painel; quem
  // bloqueia é o banco). Esta tela é só o recurso de quando o entitlement
  // não pôde ser lido: aí vale a aprovação manual do cadastro (status).
  if (
    !ent &&
    !carregandoEnt &&
    profileStatus === "pending" &&
    account?.accountType !== "admin" &&
    path !== "/admin/assinar"
  ) {
    return (
      <div className="min-h-screen grid place-items-center px-4 bg-secondary/40">
        <div className="max-w-md text-center space-y-4 bg-background p-8 rounded-xl border shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-100">
            <Clock className="h-7 w-7 text-amber-600" />
          </div>
          <h1 className="text-xl font-semibold">Acesso pendente</h1>
          <p className="text-sm text-muted-foreground">
            Seu acesso ainda não está liberado. Veja os planos disponíveis.
          </p>
          <Button onClick={() => navigate({ to: "/admin/assinar" })} className="mt-2">
            <CreditCard className="h-4 w-4 mr-2" /> Ver planos e assinar
          </Button>
          <div>
            <Button variant="ghost" size="sm" onClick={logout}>
              Sair
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Group nav items
  // Filtra menu por tipo de conta — só admin vê Liberações; empresa direta não vê Empresas/Imports/Usuários
  const ADMIN_ONLY = [
    "/admin/clientes",
    "/admin/usuarios",
    "/admin/import",
    "/admin/import-respostas",
    "/admin/planos",
    "/admin/questionario",
  ];
  const visibleItems = items.filter((it) => {
    if (account?.accountType !== "admin" && ADMIN_ONLY.includes(it.to)) return false;
    // Modelo A: empresa direta também é dona das próprias empresas.
    return true;
  });

  const grouped = visibleItems.reduce<Record<string, (typeof items)[number][]>>((acc, it) => {
    (acc[it.group] = acc[it.group] || []).push(it);
    return acc;
  }, {});

  const current = visibleItems.find((it) => itemAtivo(it, path));

  const initials = (email || "AA").slice(0, 2).toUpperCase();
  const tipoLabel =
    account?.accountType === "consultor"
      ? "Consultor"
      : account?.accountType === "empresa_direta"
        ? "Empresa"
        : "Administrador";

  return (
    <div className="min-h-screen flex bg-background">
      {/* Sidebar */}
      <aside
        className="hidden md:flex w-60 shrink-0 flex-col text-white sticky top-0 h-screen"
        style={{ background: "var(--gradient-hero)" }}
      >
        <div className="flex flex-col h-full">
          <Link to="/admin" className="flex items-center gap-3 px-4 h-16 border-b border-white/10">
            <span className="grid place-items-center rounded-md bg-white h-10 w-12 shrink-0">
              <img src={logoPsicosafety} alt="PSICOSAFETY" className="h-8 w-auto object-contain" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold tracking-tight">PSICOSAFETY</span>
              <span className="block text-xs text-white/55">{tipoLabel}</span>
            </span>
          </Link>

          {ent && temUsoParaMostrar(ent) && (
            <div className="mx-3 mt-3 rounded-lg bg-white/5 border border-white/10 px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider text-white/50">Plano atual</div>
              <div className="text-sm font-semibold text-white truncate">
                {ent.planoNome ?? "—"}
              </div>
              <div className="mt-2 space-y-1.5">
                <UsageBar
                  label="Empresas"
                  used={ent.empresasOcupadas ?? 0}
                  max={ent.maxEmpresas ?? 0}
                />
                <UsageBar
                  label="Respostas no ciclo"
                  used={ent.respostasConsumidas ?? 0}
                  max={ent.quotaMensal ?? 0}
                />
              </div>
            </div>
          )}
          <NavList grouped={grouped} path={path} novosCadastros={novosCadastros} />

          <div className="p-3 border-t border-white/10">
            <div className="flex items-center gap-3 px-2 py-2 rounded-lg bg-white/5">
              <div className="h-8 w-8 rounded-full grid place-items-center text-xs font-semibold bg-white/15">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium truncate">{email || "Usuário"}</div>
                <div className="text-[10px] text-white/50">{tipoLabel}</div>
              </div>
              <Button
                size="icon"
                variant="ghost"
                onClick={logout}
                aria-label="Sair"
                title="Sair"
                className="text-white/70 hover:text-white hover:bg-white/10 h-8 w-8"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Top bar */}
        <header className="hidden md:flex h-16 border-b bg-card sticky top-0 z-20 items-center px-8 gap-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground min-w-0">
            {current?.group ? (
              <>
                <span>{current.group}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              </>
            ) : null}
            <span className="text-foreground font-medium truncate">{current?.label ?? "—"}</span>
          </div>
          <div className="flex-1" />
          <span
            className="hidden lg:inline text-xs text-muted-foreground truncate max-w-[260px]"
            title={email}
          >
            {email}
          </span>
        </header>

        {/* Mobile header */}
        <header className="md:hidden h-14 border-b bg-background flex items-center justify-between px-4 sticky top-0 z-30">
          <div className="flex items-center gap-2">
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Abrir menu">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="p-0 w-[280px] text-white border-0"
                style={{ background: "var(--gradient-hero)" }}
              >
                <div className="flex flex-col h-full">
                  <SheetHeader className="p-4 border-b border-white/10">
                    <SheetTitle className="text-white flex items-center gap-2">
                      <span className="grid place-items-center rounded-md bg-white h-9 w-11 shrink-0">
                        <img src={logoPsicosafety} alt="" className="h-7 w-auto object-contain" />
                      </span>
                      PSICOSAFETY
                    </SheetTitle>
                    <div className="text-[10px] uppercase tracking-widest text-white/50 text-left">
                      {tipoLabel}
                    </div>
                  </SheetHeader>
                  <NavList grouped={grouped} path={path} novosCadastros={novosCadastros} />
                  <div className="p-3 border-t border-white/10">
                    <Button
                      variant="ghost"
                      onClick={logout}
                      className="w-full justify-start text-white/80 hover:text-white hover:bg-white/10"
                    >
                      <LogOut className="h-4 w-4 mr-2" /> Sair
                    </Button>
                  </div>
                </div>
              </SheetContent>
            </Sheet>
            <Link to="/admin" className="font-semibold flex items-center gap-2">
              <img src={logoPsicosafety} alt="PSICOSAFETY" className="h-7 w-auto object-contain" />
              <span className="text-sm">{current?.label ?? "PSICOSAFETY"}</span>
            </Link>
          </div>
          <Button variant="ghost" size="sm" onClick={logout} aria-label="Sair" title="Sair">
            <LogOut className="h-4 w-4" />
          </Button>
        </header>

        {/* Alinhado à esquerda, junto do cabeçalho: com mx-auto, em telas
            largas abria uma faixa vazia entre a sidebar e o conteúdo e o título
            ficava fora do alinhamento do breadcrumb. */}
        <main className="flex-1 min-w-0 overflow-x-hidden p-4 md:p-8 max-w-[1600px] w-full">
          {path !== "/admin/assinar" ? (
            <AvisoAssinatura ent={ent} />
          ) : (
            ent && demonstracaoEncerrada(ent) && <AvisoAssinatura ent={ent} semAcao />
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function UsageBar({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, max)) * 100));
  const danger = pct >= 90;
  return (
    <div>
      <div className="flex justify-between text-[10px] text-white/70">
        <span>{label}</span>
        <span className="tabular-nums font-medium">
          {used}/{max}
        </span>
      </div>
      <div className="h-1 rounded-full bg-white/10 overflow-hidden mt-0.5">
        <div
          className="h-full rounded-full transition-all"
          style={{
            width: `${pct}%`,
            background: danger ? "var(--destructive)" : "oklch(0.8 0.06 245)",
          }}
        />
      </div>
    </div>
  );
}

// Menu lateral. Era escrito duas vezes — uma para o computador, outra para o
// celular — e as cópias já tinham divergido (brilho num, sombra no outro,
// espaçamentos diferentes). Agora é um só.
function NavList({
  grouped,
  path,
  novosCadastros = 0,
}: {
  grouped: Record<string, (typeof items)[number][]>;
  path: string;
  novosCadastros?: number;
}) {
  return (
    <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
      {Object.entries(grouped).map(([group, list]) => (
        <div key={group || "inicio"}>
          {group && (
            <div className="px-3 mb-1.5 text-[11px] font-medium text-white/45">{group}</div>
          )}
          <div className="space-y-0.5">
            {list.map((it) => {
              const active = itemAtivo(it, path);
              return (
                <Link
                  key={it.to}
                  to={it.to}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
                    active
                      ? "bg-white/12 text-white font-medium"
                      : "text-white/70 hover:text-white hover:bg-white/6"
                  }`}
                >
                  <it.icon
                    className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-white/55"}`}
                  />
                  <span className="truncate">{it.label}</span>
                  {it.to === "/admin/clientes" && novosCadastros > 0 && (
                    <span
                      className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white"
                      aria-label={`${novosCadastros} cadastro(s) novo(s)`}
                    >
                      {novosCadastros > 99 ? "99+" : novosCadastros}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
