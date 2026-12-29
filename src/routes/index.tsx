import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  ArrowRight,
  BarChart3,
  Building2,
  Briefcase,
  Check,
  ClipboardList,
  FileBarChart2,
  FileSearch,
  FileText,
  ListChecks,
  Megaphone,
  ShieldCheck,
  UserCheck,
  AlertTriangle,
  MessageCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { MTE_MAPA } from "@/lib/exports/aep-data";
import { classifyRisco, type Nivel } from "@/lib/risco-matriz";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "PSICOSAFETY — Avaliação psicossocial NR-01, matriz de risco e relatório PGR" },
      {
        name: "description",
        content:
          "Plataforma SaaS para avaliar, classificar e documentar riscos psicossociais conforme NR-01, GRO e PGR. Questionários digitais, matriz de risco automática, dashboards e relatório técnico em poucos cliques.",
      },
      { property: "og:title", content: "PSICOSAFETY — Riscos psicossociais sob controle" },
      {
        property: "og:description",
        content:
          "Do questionário ao PGR em poucos cliques. Avaliação psicossocial estruturada para empresas e consultorias de SST.",
      },
    ],
  }),
  component: Home,
});

// ---------------------------------------------------------------------------
// Página inicial
//
// Reescrita para ser sóbria e verificável. O que saiu, e por quê:
//   - Contador regressivo "oferta por tempo limitado": começava sempre em
//     0d 2h 34m 12s a cada carregamento — todo visitante via "faltam 2h34".
//   - Números de prova social (+3.500 colaboradores, +120 empresas, +95%...)
//     e depoimentos com nome e cargo: escritos à mão no código, sem fonte.
//     Voltam quando houver origem verificável.
//   - Preço "de/por" (De R$ 1.500 -> R$ 0,99, "desconto ativo"): o valor "de"
//     é R$ 5,00 x avaliações, uma referência, não uma oferta existente.
//   - 25 "fatores" e "+40 fatores", com itens fora do Guia MTE (ex.:
//     "Desequilíbrio trabalho-família", que o inventário do AEP já recusa).
//     Agora a lista vem de MTE_MAPA — a mesma do relatório.
//   - "Exportação em PDF e Excel": não existe exportação para Excel.
//   - Seções repetidas (Recursos, O que entregamos, Por que avaliar, Antes e
//     depois, O problema): fundidas.
// ---------------------------------------------------------------------------

const WHATS_DEMO =
  "https://wa.me/5588996349359?text=Ol%C3%A1!%20Quero%20solicitar%20uma%20demonstra%C3%A7%C3%A3o%20da%20PSICOSAFETY.";
const WHATS_ESPECIALISTA =
  "https://wa.me/5588996349359?text=Ol%C3%A1!%20Gostaria%20de%20falar%20com%20um%20especialista%20PSICOSAFETY.";

// Exemplo da abertura. Os níveis NÃO são escritos à mão: vêm de classifyRisco,
// a mesma função que classifica os riscos dentro do sistema.
const exemploInventario: { perigo: string; p: Nivel; s: Nivel }[] = [
  { perigo: "Excesso de demandas no trabalho (sobrecarga)", p: 4, s: 3 },
  { perigo: "Baixo controle no trabalho/Falta de autonomia", p: 3, s: 2 },
  { perigo: "Assédio de qualquer natureza no trabalho", p: 2, s: 5 },
  { perigo: "Baixa clareza de papel/função", p: 2, s: 2 },
];

const exigencias = [
  {
    icon: FileSearch,
    titulo: "Identificar os perigos",
    texto: "Questionário aplicado por setor e função aponta os fatores presentes no trabalho.",
  },
  {
    icon: BarChart3,
    titulo: "Avaliar os riscos",
    texto:
      "Probabilidade e severidade combinadas numa matriz 5 × 5, com nível de risco por perigo.",
  },
  {
    icon: ShieldCheck,
    titulo: "Definir controles",
    texto: "Plano de ação com medidas sugeridas, prazos e prioridades para cada perigo.",
  },
  {
    icon: FileText,
    titulo: "Documentar no PGR",
    texto: "Relatório AEP em PDF, com inventário e plano de ação, para compor o GRO/PGR.",
  },
];

const recursos = [
  {
    icon: ClipboardList,
    titulo: "Questionário digital",
    texto: "Aplicação por link, com respostas organizadas por empresa, setor e função.",
  },
  {
    icon: BarChart3,
    titulo: "Matriz de risco",
    texto:
      "Probabilidade × severidade calculadas a partir das respostas, com faixas fixas e documentadas.",
  },
  {
    icon: Building2,
    titulo: "Painel por setor e função",
    texto: "Onde estão os perigos mais críticos, com filtros por empresa, GES e função.",
  },
  {
    icon: FileText,
    titulo: "Relatório AEP em PDF",
    texto: "Inventário de perigos conforme o Guia MTE, classificação e plano de ação.",
  },
  {
    icon: ListChecks,
    titulo: "Plano de ação",
    texto: "Medidas sugeridas por perigo, para o responsável técnico revisar e adotar.",
  },
  {
    icon: Megaphone,
    titulo: "Canal de denúncia",
    texto: "Registro de assédio e violência no trabalho, com consulta por protocolo.",
  },
];

const publicos = [
  {
    icon: Briefcase,
    titulo: "Para consultorias de SST",
    texto: "Atenda várias empresas clientes com o mesmo método.",
    itens: [
      "Várias empresas numa só conta",
      "Painel e relatório por cliente",
      "Mesmo critério de classificação em todas",
      "Plano de ação por empresa",
    ],
  },
  {
    icon: Building2,
    titulo: "Para empresas",
    texto: "Conduza a avaliação psicossocial do seu próprio quadro.",
    itens: [
      "Avaliação por setor (GES) e função",
      "Canal de denúncia para os trabalhadores",
      "Relatório para o PGR da empresa",
      "Histórico das avaliações",
    ],
  },
];

const incluidoEmTodos = ["Relatório AEP em PDF", "Plano de ação", "Canal de denúncia"];

const faqs = [
  {
    q: "A plataforma substitui o PGR?",
    a: "Não. Ela apoia a avaliação, a classificação e a documentação dos riscos psicossociais, e produz o material que compõe o GRO/PGR. O PGR continua sendo da empresa, sob responsabilidade técnica.",
  },
  {
    q: "Preciso ser psicólogo para usar?",
    a: "Não. A plataforma foi feita para profissionais de SST, RH, consultorias e empresas. Conforme o escopo e a interpretação técnica dos resultados, pode ser recomendável envolver profissionais especializados.",
  },
  {
    q: "Como o nível de risco é calculado?",
    a: "Cada perigo recebe probabilidade (a partir das respostas) e severidade (pela natureza do perigo), de 1 a 5. O produto P × S define o nível numa matriz 5 × 5, com faixas fixas: trivial, tolerável, moderado, substancial e intolerável.",
  },
  {
    q: "De onde vem a lista de perigos?",
    a: "Do Guia de Fatores de Riscos Psicossociais do Ministério do Trabalho e Emprego. São os 13 perigos listados no guia, com a mesma redação, usados no inventário do relatório.",
  },
  {
    q: "O relatório já sai pronto?",
    a: "Sai estruturado, com inventário, classificação e plano de ação. As medidas são sugestões: o responsável técnico revisa, ajusta e assina.",
  },
  {
    q: "Posso avaliar por setor?",
    a: "Sim. As avaliações são organizadas por empresa, setor (GES) e função.",
  },
  {
    q: "Serve para consultorias?",
    a: "Sim. Uma mesma conta gerencia várias empresas, cada uma com seu painel e seus relatórios.",
  },
  {
    q: "Como os dados são protegidos?",
    a: "O acesso aos resultados exige login, e cada conta enxerga apenas as próprias empresas. O tratamento segue as boas práticas da LGPD.",
  },
];

type PlanoPublico = {
  id: string;
  nome: string;
  preco_mensal: number;
  max_empresas: number;
  max_avaliacoes: number;
  destaque: boolean | null;
};

const brl = (v: number) =>
  Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Planos vêm do banco (mesma tabela da tela de assinatura), nunca escritos aqui. */
function usePlanosPublicos() {
  const [planos, setPlanos] = useState<PlanoPublico[] | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    supabase
      .from("plans")
      .select("id, nome, preco_mensal, max_empresas, max_avaliacoes, destaque")
      .eq("ativo", true)
      .order("preco_mensal", { ascending: true })
      .then(({ data, error }) => {
        if (!vivo) return;
        if (error) setErro(true);
        else setPlanos((data ?? []) as unknown as PlanoPublico[]);
      });
    return () => {
      vivo = false;
    };
  }, []);
  return { planos, erro };
}

const NIVEIS: Nivel[] = [1, 2, 3, 4, 5];

/** A matriz 5 × 5 do produto. As cores vêm de classifyRisco, a função do sistema. */
function MatrizViva() {
  const [foco, setFoco] = useState<{ p: Nivel; s: Nivel } | null>({ p: 4, s: 4 });
  const atual = foco ? classifyRisco(foco.p, foco.s) : null;
  return (
    <div className="w-full max-w-[460px]">
      <div className="flex gap-3">
        <div className="flex flex-col justify-between py-1 text-[11px] text-white/50 tabular-nums">
          {[...NIVEIS].reverse().map((n) => (
            <span key={n} className="h-full flex items-center">
              {n}
            </span>
          ))}
        </div>
        <div
          className="grid grid-cols-5 gap-1.5 sm:gap-2 flex-1"
          role="grid"
          aria-label="Matriz de probabilidade por severidade"
        >
          {[...NIVEIS].reverse().map((p) =>
            NIVEIS.map((sv) => {
              const r = classifyRisco(p, sv);
              const ativo = foco?.p === p && foco?.s === sv;
              const atraso = (p + sv) * 55;
              return (
                <button
                  key={`${p}-${sv}`}
                  type="button"
                  onMouseEnter={() => setFoco({ p, s: sv })}
                  onFocus={() => setFoco({ p, s: sv })}
                  aria-label={`Probabilidade ${p}, severidade ${sv}: ${r.label}`}
                  style={{ animationDelay: `${atraso}ms` }}
                  className={cn(
                    "lp-cell aspect-square rounded-md text-xs sm:text-sm font-semibold tabular-nums grid place-items-center",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1b3d]",
                    r.cls,
                    ativo ? "ring-2 ring-white ring-offset-2 ring-offset-[#0e1b3d]" : "opacity-90",
                  )}
                >
                  {r.nivel}
                </button>
              );
            }),
          )}
        </div>
      </div>
      <div className="mt-2 ml-6 grid grid-cols-5 text-center text-[11px] text-white/50 tabular-nums">
        {NIVEIS.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
      <p className="mt-2 ml-6 text-xs text-white/60">
        Horizontal: severidade. Vertical: probabilidade. Passe o mouse ou toque numa célula.
      </p>
      <div
        className="mt-5 rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm"
        aria-live="polite"
      >
        {atual && foco ? (
          <>
            P {foco.p} × S {foco.s} = <strong className="tabular-nums">{atual.nivel}</strong>
            <span className="text-white/60"> · nível </span>
            <strong>{atual.label}</strong>
          </>
        ) : null}
      </div>
    </div>
  );
}

const SETORES_EXEMPLO: { setor: string; p: Nivel; s: Nivel; respostas: number }[] = [
  { setor: "Atendimento", p: 4, s: 4, respostas: 38 },
  { setor: "Produção", p: 3, s: 4, respostas: 64 },
  { setor: "Logística", p: 3, s: 3, respostas: 22 },
  { setor: "Administrativo", p: 2, s: 3, respostas: 17 },
  { setor: "Comercial", p: 2, s: 2, respostas: 15 },
];

/** Painel ilustrativo: dados fictícios, níveis calculados por classifyRisco. */
function PainelExemplo() {
  const total = SETORES_EXEMPLO.reduce((a, x) => a + x.respostas, 0);
  return (
    <div className="rounded-2xl border bg-card shadow-[0_24px_60px_-24px_rgba(14,27,61,0.35)]">
      <div className="flex items-center gap-2 border-b px-5 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        <span className="ml-3 text-xs text-muted-foreground">Painel · Empresa Exemplo Ltda.</span>
      </div>
      <div className="grid grid-cols-3 divide-x border-b">
        {[
          { v: total.toLocaleString("pt-BR"), l: "respostas" },
          { v: String(SETORES_EXEMPLO.length), l: "setores" },
          { v: "13", l: "perigos avaliados" },
        ].map((k) => (
          <div key={k.l} className="px-5 py-4">
            <div className="lp-display text-2xl font-bold tabular-nums">{k.v}</div>
            <div className="text-xs text-muted-foreground">{k.l}</div>
          </div>
        ))}
      </div>
      <div className="px-5 py-4">
        <div className="text-sm font-semibold">Maior nível de risco por setor</div>
        <ul className="mt-3 space-y-3">
          {SETORES_EXEMPLO.map((x) => {
            const r = classifyRisco(x.p, x.s);
            return (
              <li
                key={x.setor}
                className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm"
              >
                <span className="truncate">{x.setor}</span>
                <span className="h-2.5 rounded-full bg-muted overflow-hidden">
                  <span
                    className={cn("block h-full rounded-full", r.cls)}
                    style={{ width: `${(r.nivel / 25) * 100}%` }}
                  />
                </span>
                <span className={cn("rounded px-2 py-0.5 text-[11px] font-semibold", r.soft)}>
                  {r.label}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** Capa ilustrativa do relatório AEP (dados fictícios). */
function RelatorioExemplo() {
  return (
    <div className="relative mx-auto w-full max-w-[340px] lg:mt-6">
      <div
        className="absolute inset-0 translate-x-3 translate-y-3 rounded-lg border bg-muted"
        aria-hidden
      />
      <div className="relative rounded-lg border bg-white text-[#0e1b3d] shadow-[0_24px_60px_-24px_rgba(14,27,61,0.45)] flex flex-col">
        <div className="lp-ink rounded-t-lg px-6 py-5">
          <div className="text-[11px] text-white/60">Relatório técnico · PDF</div>
          <div className="lp-display mt-1 text-xl font-bold leading-tight">
            Avaliação de Fatores de Riscos Psicossociais
          </div>
        </div>
        <div className="px-6 py-5 text-xs space-y-1.5 flex-1">
          <div className="font-semibold text-sm">Empresa Exemplo Ltda.</div>
          <div className="text-slate-500">NR-01 · GRO/PGR · Guia MTE</div>
          <div className="pt-4 space-y-2">
            {[
              "Inventário de perigos",
              "Matriz probabilidade × severidade",
              "Resultados por setor e função",
              "Plano de ação com prazos",
            ].map((t) => (
              <div key={t} className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                {t}
              </div>
            ))}
          </div>
        </div>
        <div className="border-t px-6 py-3 text-[11px] text-slate-500">
          Responsável técnico: assinatura
        </div>
      </div>
    </div>
  );
}

function Home() {
  const navigate = useNavigate();
  const { planos, erro } = usePlanosPublicos();

  const assinar = (nome: string) => {
    try {
      sessionStorage.setItem("pendingPlan", nome);
    } catch {
      // Sem sessionStorage (modo privado restrito): segue sem pré-selecionar o plano.
    }
    navigate({ to: "/admin/assinar" });
  };

  return (
    <div className="bg-background">
      {/* ABERTURA: a matriz de risco é o objeto principal */}
      <section className="lp-ink relative overflow-hidden">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-24 grid gap-14 lg:grid-cols-[1.1fr_1fr] lg:items-center">
          <div>
            <p className="text-sm text-white/70">
              NR-01 e Guia MTE de Fatores de Riscos Psicossociais
            </p>
            <h1 className="lp-display mt-5 text-[2.6rem] leading-[1.02] sm:text-6xl lg:text-[4.4rem] font-extrabold">
              Cada risco psicossocial com nota, nível e plano de ação.
            </h1>
            <p className="mt-6 text-lg text-white/75 max-w-xl leading-relaxed">
              Aplique o questionário por setor e função, veja os perigos classificados na matriz
              probabilidade × severidade e entregue o relatório AEP em PDF para o PGR.
            </p>
            <div className="mt-9 flex flex-col sm:flex-row gap-3">
              <Button
                asChild
                size="lg"
                className="h-12 px-7 text-base bg-white text-[#0e1b3d] hover:bg-white/90"
              >
                <a href="#planos">Ver planos e preços</a>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="h-12 px-7 text-base bg-transparent text-white border-white/30 hover:bg-white/10 hover:text-white"
              >
                <a href={WHATS_DEMO} target="_blank" rel="noopener noreferrer">
                  Pedir demonstração
                </a>
              </Button>
            </div>
            <p className="mt-6 text-sm text-white/55">
              Pagamento por cartão ou Pix. Cancele quando quiser.
            </p>
          </div>
          <div className="flex lg:justify-end">
            <MatrizViva />
          </div>
        </div>
      </section>

      {/* NR-01: a exigência já vale */}
      <section className="bg-amber-50 border-b border-amber-200 text-amber-950">
        <div className="container mx-auto px-5 sm:px-6 py-6 flex flex-col md:flex-row md:items-center gap-4 md:gap-8">
          <AlertTriangle className="h-7 w-7 shrink-0 text-amber-600" aria-hidden />
          <p className="flex-1 leading-relaxed">
            <strong>A exigência já vale.</strong> Desde 26 de maio de 2026 a fiscalização do
            trabalho verifica se o PGR inclui os fatores de riscos psicossociais (NR-01, alterada
            pela Portaria MTE nº 1.419/2024). Sem essa avaliação, a empresa pode ser autuada.
          </p>
          <Button asChild className="shrink-0 bg-amber-950 text-amber-50 hover:bg-amber-900">
            <a href="#planos">Começar a avaliação</a>
          </Button>
        </div>
      </section>

      {/* O QUE A NR-01 EXIGE (sequência real: etapas do gerenciamento) */}
      <section className="border-b">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-20">
          <h2 className="lp-display text-3xl md:text-4xl font-bold max-w-2xl">
            O que a NR-01 pede, e onde a plataforma faz isso por você
          </h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {exigencias.map((e, i) => (
              <li key={e.titulo} className="border-t-2 border-foreground pt-5">
                <span className="lp-display text-4xl font-bold text-primary tabular-nums">
                  {i + 1}
                </span>
                <h3 className="mt-3 font-semibold text-lg">{e.titulo}</h3>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{e.texto}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* O QUE ENTREGA + exemplo de inventário */}
      <section id="recursos" className="scroll-mt-20 bg-muted/40 border-b">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-20 grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-start">
          <div>
            <h2 className="lp-display text-3xl md:text-4xl font-bold">
              Do link do questionário ao relatório assinado
            </h2>
            <ul className="mt-8 divide-y border-y">
              {recursos.map((r) => (
                <li key={r.titulo} className="flex gap-4 py-4">
                  <r.icon className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-semibold">{r.titulo}</h3>
                    <p className="mt-0.5 text-sm text-muted-foreground">{r.texto}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border bg-card shadow-[0_24px_60px_-24px_rgba(14,27,61,0.35)] lg:sticky lg:top-24">
            <div className="flex items-center justify-between px-5 py-4 border-b">
              <div>
                <div className="text-sm font-semibold">Inventário de perigos</div>
                <div className="text-xs text-muted-foreground">Setor de produção, exemplo</div>
              </div>
              <FileText className="h-4 w-4 text-muted-foreground" />
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="font-medium px-5 py-2.5">Perigo (Guia MTE)</th>
                  <th className="font-medium px-2 py-2.5 text-center">P</th>
                  <th className="font-medium px-2 py-2.5 text-center">S</th>
                  <th className="font-medium px-5 py-2.5 text-right">Nível</th>
                </tr>
              </thead>
              <tbody>
                {exemploInventario.map((l) => {
                  const r = classifyRisco(l.p, l.s);
                  return (
                    <tr key={l.perigo} className="border-t">
                      <td className="px-5 py-3 leading-snug">{l.perigo}</td>
                      <td className="px-2 py-3 text-center tabular-nums">{l.p}</td>
                      <td className="px-2 py-3 text-center tabular-nums">{l.s}</td>
                      <td className="px-5 py-3 text-right">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${r.soft}`}
                        >
                          {r.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="px-5 py-3 border-t text-xs text-muted-foreground">
              Exemplo ilustrativo. No sistema, P vem das respostas e S da natureza do perigo.
            </div>
          </div>
        </div>
      </section>

      {/* O QUE VOCÊ RECEBE: painel e relatório (dados fictícios) */}
      <section className="border-b overflow-hidden">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-20">
          <div className="max-w-2xl">
            <h2 className="lp-display text-3xl md:text-4xl font-bold">O que você recebe</h2>
            <p className="mt-3 text-muted-foreground text-lg">
              Um painel com o nível de risco de cada setor e o relatório AEP em PDF, pronto para o
              responsável técnico revisar e assinar.
            </p>
          </div>
          <div className="mt-10 grid gap-6 lg:grid-cols-[1.4fr_1fr] items-start">
            <PainelExemplo />
            <RelatorioExemplo />
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Telas ilustrativas, com empresa e números fictícios.
          </p>
        </div>
      </section>

      {/* PARA QUEM */}
      <section className="border-b">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-20">
          <h2 className="lp-display text-3xl md:text-4xl font-bold">Para quem é</h2>
          <div className="mt-10 grid gap-10 md:grid-cols-2">
            {publicos.map((p) => (
              <div key={p.titulo}>
                <p.icon className="h-6 w-6 text-primary" />
                <h3 className="mt-3 text-xl font-semibold">{p.titulo}</h3>
                <p className="mt-1 text-muted-foreground">{p.texto}</p>
                <ul className="mt-5 space-y-2.5 text-sm">
                  {p.itens.map((t) => (
                    <li key={t} className="flex items-start gap-2">
                      <Check className="h-4 w-4 text-success mt-0.5 shrink-0" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PLANOS (do banco) */}
      <section id="planos" className="scroll-mt-20 lp-ink">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-24">
          <div className="max-w-2xl">
            <h2 className="lp-display text-4xl md:text-5xl font-extrabold">
              Escolha o tamanho da sua operação
            </h2>
            <p className="mt-4 text-white/70 text-lg">
              Mensal, sem fidelidade. Todos os planos têm relatório AEP, plano de ação e canal de
              denúncia.
            </p>
          </div>

          {erro && (
            <p className="mt-10 rounded-lg border border-white/20 px-4 py-3 text-white/80">
              Não foi possível carregar os planos agora. Atualize a página ou{" "}
              <a
                href={WHATS_ESPECIALISTA}
                className="underline"
                target="_blank"
                rel="noopener noreferrer"
              >
                fale com a equipe
              </a>
              .
            </p>
          )}

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:items-stretch">
            {planos === null && !erro
              ? Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-[360px] rounded-2xl bg-white/5 animate-pulse" />
                ))
              : (planos ?? []).map((pl) => {
                  const destaque = !!pl.destaque;
                  return (
                    <div
                      key={pl.id}
                      className={cn(
                        "relative flex flex-col rounded-2xl p-6",
                        destaque
                          ? "bg-white text-[#0e1b3d] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] lg:-my-4 lg:py-10"
                          : "border border-white/15 bg-white/[0.03]",
                      )}
                    >
                      {destaque && (
                        <span className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
                          Mais escolhido
                        </span>
                      )}
                      <h3 className="lp-display text-2xl font-bold">{pl.nome}</h3>
                      <div className="mt-5 flex items-baseline gap-1.5">
                        <span
                          className={cn(
                            "text-sm",
                            destaque ? "text-[#0e1b3d]/60" : "text-white/60",
                          )}
                        >
                          R$
                        </span>
                        <span className="lp-display text-5xl font-extrabold tabular-nums">
                          {brl(pl.preco_mensal)}
                        </span>
                        <span
                          className={cn(
                            "text-sm",
                            destaque ? "text-[#0e1b3d]/60" : "text-white/60",
                          )}
                        >
                          /mês
                        </span>
                      </div>
                      <ul className="mt-6 space-y-2.5 text-sm flex-1">
                        <li className="flex gap-2">
                          <Building2 className="h-4 w-4 mt-0.5 shrink-0" />
                          {pl.max_empresas === 1
                            ? "1 empresa"
                            : `Até ${pl.max_empresas.toLocaleString("pt-BR")} empresas`}
                        </li>
                        <li className="flex gap-2">
                          <ClipboardList className="h-4 w-4 mt-0.5 shrink-0" />
                          {pl.max_avaliacoes.toLocaleString("pt-BR")} respostas por mês
                        </li>
                        {incluidoEmTodos.map((t) => (
                          <li key={t} className="flex gap-2">
                            <Check
                              className={cn(
                                "h-4 w-4 mt-0.5 shrink-0",
                                destaque ? "text-success" : "text-emerald-300",
                              )}
                            />
                            {t}
                          </li>
                        ))}
                      </ul>
                      <Button
                        size="lg"
                        onClick={() => assinar(pl.nome)}
                        className={cn(
                          "mt-8 h-12 w-full text-base font-semibold",
                          destaque
                            ? "bg-primary text-primary-foreground hover:bg-primary/90"
                            : "bg-white text-[#0e1b3d] hover:bg-white/90",
                        )}
                      >
                        Assinar {pl.nome}
                      </Button>
                    </div>
                  );
                })}
          </div>
          <p className="mt-10 text-sm text-white/60">
            Cartão de crédito ou Pix Automático, processado pelo Stripe. Precisa de mais empresas?{" "}
            <a
              href={WHATS_ESPECIALISTA}
              target="_blank"
              rel="noopener noreferrer"
              className="text-white underline"
            >
              Fale com a equipe
            </a>
            .
          </p>
        </div>
      </section>

      {/* PERIGOS DO GUIA MTE */}
      <section id="fatores" className="scroll-mt-20 border-b">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-20">
          <h2 className="lp-display text-3xl md:text-4xl font-bold max-w-2xl">
            Os {MTE_MAPA.length} perigos do Guia MTE, com a redação original
          </h2>
          <ol className="mt-8 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3 border-t">
            {MTE_MAPA.map((f, i) => (
              <li key={f.perigo} className="flex gap-3 py-3 border-b text-sm">
                <span className="w-6 shrink-0 tabular-nums text-muted-foreground">{i + 1}.</span>
                <span>{f.perigo}</span>
              </li>
            ))}
          </ol>
          <Link
            to="/fatores-de-risco"
            className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            Entenda cada fator
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-muted/40">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-20 grid gap-10 lg:grid-cols-[1fr_2fr]">
          <h2 className="lp-display text-3xl md:text-4xl font-bold">Perguntas frequentes</h2>
          <Accordion type="single" collapsible className="rounded-xl border bg-card px-5">
            {faqs.map((f, i) => (
              <AccordionItem
                key={f.q}
                value={`faq-${i}`}
                className={i === faqs.length - 1 ? "border-b-0" : ""}
              >
                <AccordionTrigger className="text-left font-medium">{f.q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* FECHAMENTO */}
      <section className="lp-ink">
        <div className="container mx-auto px-5 sm:px-6 py-16 md:py-20 flex flex-col md:flex-row md:items-center md:justify-between gap-8">
          <h2 className="lp-display text-3xl md:text-5xl font-extrabold max-w-2xl leading-[1.05]">
            Comece a avaliação psicossocial ainda hoje.
          </h2>
          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <Button
              asChild
              size="lg"
              className="h-12 px-7 text-base bg-white text-[#0e1b3d] hover:bg-white/90"
            >
              <a href="#planos">Ver planos</a>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 px-7 text-base bg-transparent text-white border-white/30 hover:bg-white/10 hover:text-white"
            >
              <a href={WHATS_ESPECIALISTA} target="_blank" rel="noopener noreferrer">
                Falar com especialista
              </a>
            </Button>
          </div>
        </div>
      </section>
      {/* WhatsApp fixo */}
      <a
        href={WHATS_ESPECIALISTA}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Falar no WhatsApp"
        className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-full bg-[#25D366] px-4 py-3 text-sm font-semibold text-[#073b1f] shadow-[0_10px_30px_-8px_rgba(0,0,0,0.45)] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0e1b3d]"
      >
        <MessageCircle className="h-5 w-5" aria-hidden />
        <span className="hidden sm:inline">Falar no WhatsApp</span>
      </a>
    </div>
  );
}
