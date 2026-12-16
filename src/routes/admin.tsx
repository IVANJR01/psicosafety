import { createFileRoute, Outlet, Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Sparkles,
  LayoutDashboard,
  Building2,
  LogOut,
  Layers,
  Briefcase,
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
import { supabase } from "@/integrations/supabase/client";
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

  // 2. AVALIAÇÃO & AEP (operação diária)
  {
    to: "/admin/campanhas",
    label: "Campanhas",
    icon: Megaphone,
    exact: false as boolean,
    group: "Avaliação & AEP",
  },
  {
    to: "/admin/questionario",
    label: "Questionário",
    icon: ClipboardList,
    exact: false as boolean,
    group: "Avaliação & AEP",
  },
  {
    to: "/admin/relatorio",
    label: "Relatórios & AEP",
    icon: FileBarChart2,
    exact: false as boolean,
    group: "Avaliação & AEP",
  },
  {
    to: "/admin/denuncias",
    label: "Canal de denúncia",
    icon: MessageSquareWarning,
    exact: false as boolean,
    group: "Avaliação & AEP",
  },

  // 3. CADASTROS
  {
    to: "/admin/empresas",
    label: "Empresas",
    icon: Building2,
    exact: false as boolean,
    group: "Cadastros",
  },
  {
    to: "/admin/setores",
    label: "Setores / GES",
    icon: Layers,
    exact: false as boolean,
    group: "Cadastros",
  },
  {
    to: "/admin/cargos",
    label: "Funções / Cargos",
    icon: Briefcase,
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

  // 4. AVANÇADO & CONTA (colapsável por padrão para evitar excesso de itens)
  {
    to: "/admin/import-respostas",
    label: "Importar respostas",
    icon: History,
    exact: false as boolean,
    group: "Avançado & Conta",
  },
  {
    to: "/admin/comparativo",
    label: "Comparativo",
    icon: GitCompare,
    exact: false as boolean,
    group: "Avançado & Conta",
  },
  {
    to: "/admin/medidas-controle",
    label: "Medidas de controle",
    icon: ShieldCheck,
    exact: false as boolean,
    group: "Avançado & Conta",
  },
  {
    to: "/admin/assinar",
    label: "Assinatura",
    icon: CreditCard,
    exact: false as boolean,
    group: "Avançado & Conta",
  },
  {
    to: "/admin/planos",
    label: "Planos & Stripe",
    icon: BadgeDollarSign,
    exact: false as boolean,
    group: "Avançado & Conta",
  },
  {
    to: "/admin/clientes",
    label: "Liberações",
    icon: ShieldCheck,
    exact: false as boolean,
    group: "Avançado & Conta",
  },
  {
    to: "/admin/import",
    label: "Importar CSV",
    icon: Upload,
    exact: false as boolean,
    group: "Avançado & Conta",
  },
] as const;

function AdminLayout() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState<string>("");
  const [account, setAccount] = useState<AccountUsage | null>(null);
  const [profileStatus, setProfileStatus] = useState<"pending" | "active" | null>(null);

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

  // Após retornar do Stripe Checkout (?checkout=success), aguarda o webhook
  // atualizar o profile e libera o usuário automaticamente.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("checkout") !== "success") return;
    let cancelled = false;
    let attempts = 0;
    const poll = async () => {
      while (!cancelled && attempts < 15) {
        attempts++;
        const status = await getCurrentProfileStatus();
        if (status === "active") {
          setProfileStatus("active");
          toast.success("Assinatura confirmada! Acesso liberado.");
          url.searchParams.delete("checkout");
          window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
          navigate({ to: "/admin" });
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (!cancelled) {
        toast.message("Pagamento recebido. Finalizando liberação…", {
          description: "Se demorar, recarregue a página em alguns segundos.",
        });
      }
    };
    poll();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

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

  // Bloqueio: cadastros pendentes → oferece assinatura via Stripe (libera automaticamente após pagamento)
  if (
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
          <h1 className="text-xl font-semibold">Ative sua conta</h1>
          <p className="text-sm text-muted-foreground">
            Escolha um plano e libere o acesso ao painel imediatamente após o pagamento.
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
    if (account?.accountType === "empresa_direta") {
      return !["/admin/empresas"].includes(it.to);
    }
    return true;
  });

  const grouped = visibleItems.reduce<Record<string, (typeof items)[number][]>>((acc, it) => {
    (acc[it.group] = acc[it.group] || []).push(it);
    return acc;
  }, {});

  const current = visibleItems.find((it) => (it.exact ? path === it.to : path.startsWith(it.to)));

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

          {account?.plan && (
            <div className="mx-3 mt-3 rounded-lg bg-white/5 border border-white/10 px-3 py-2.5">
              <div className="text-[10px] uppercase tracking-wider text-white/50">Plano atual</div>
              <div className="text-sm font-semibold text-white truncate">{account.plan.nome}</div>
              <div className="mt-2 space-y-1.5">
                {account.accountType !== "consultor" && (
                  <UsageBar
                    label="Empresas"
                    used={account.empresasUsadas}
                    max={account.plan.max_empresas}
                  />
                )}
                <UsageBar
                  label="Avaliações"
                  used={account.avaliacoesUsadas}
                  max={account.plan.max_avaliacoes}
                />
              </div>
            </div>
          )}
          <NavList grouped={grouped} path={path} />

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
                  <NavList grouped={grouped} path={path} />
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

        <main className="flex-1 p-4 md:p-8 max-w-[1600px] w-full mx-auto">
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
}: {
  grouped: Record<string, (typeof items)[number][]>;
  path: string;
}) {
  return (
    <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
      {Object.entries(grouped).map(([group, list]) => {
        const isCollapsedGroup = group === "Avançado & Conta";
        const hasActive = list.some((it) => (it.exact ? path === it.to : path.startsWith(it.to)));

        const renderLinks = () => (
          <div className="space-y-0.5">
            {list.map((it) => {
              const active = it.exact ? path === it.to : path.startsWith(it.to);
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
                </Link>
              );
            })}
          </div>
        );

        if (isCollapsedGroup) {
          return (
            <details key={group} open={hasActive} className="group">
              <summary className="px-3 mb-1.5 text-[11px] font-medium text-white/45 cursor-pointer select-none hover:text-white/70 list-none flex items-center justify-between">
                <span>{group}</span>
                <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
              </summary>
              {renderLinks()}
            </details>
          );
        }

        return (
          <div key={group || "inicio"}>
            {group && (
              <div className="px-3 mb-1.5 text-[11px] font-medium text-white/45">{group}</div>
            )}
            {renderLinks()}
          </div>
        );
      })}
    </nav>
  );
}
