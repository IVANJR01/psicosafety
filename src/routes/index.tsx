import { createFileRoute, Link } from "@tanstack/react-router";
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

const passos = [
  {
    icon: ClipboardList,
    titulo: "Cadastre a empresa",
    texto: "Setores (GES) e funções avaliados.",
  },
  {
    icon: UserCheck,
    titulo: "Envie o questionário",
    texto: "Link único por campanha, em qualquer aparelho.",
  },
  { icon: BarChart3, titulo: "Acompanhe os resultados", texto: "Por empresa, setor e função." },
  {
    icon: ListChecks,
    titulo: "Revise a classificação",
    texto: "Matriz P × S e inventário de perigos.",
  },
  { icon: FileBarChart2, titulo: "Emita o relatório", texto: "AEP em PDF com plano de ação." },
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

const planos = [
  {
    nome: "Mensal",
    desc: "Para começar.",
    preco: "R$ 0,99",
    capacidade: ["Até 300 avaliações por mês", "R$ 297,00 por mês"],
    cta: "Começar",
    destaque: false,
  },
  {
    nome: "Semestral",
    desc: "Previsibilidade por seis meses.",
    preco: "R$ 0,79",
    capacidade: ["Até 3.000 avaliações no semestre", "R$ 2.370,00 à vista ou 6× de R$ 395,00"],
    cta: "Assinar semestral",
    destaque: false,
  },
  {
    nome: "Anual",
    desc: "Menor custo por avaliação.",
    preco: "R$ 0,59",
    capacidade: ["Até 12.000 avaliações no ano", "R$ 7.080,00 à vista ou 12× de R$ 590,00"],
    cta: "Assinar anual",
    destaque: true,
  },
];
const incluidoEmTodos = ["Várias empresas", "Plano de ação", "Relatório AEP em PDF"];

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

function Secao({
  id,
  titulo,
  subtitulo,
  children,
  tom = "claro",
}: {
  id?: string;
  titulo: string;
  subtitulo?: string;
  children: React.ReactNode;
  tom?: "claro" | "suave";
}) {
  return (
    <section
      id={id}
      className={`scroll-mt-20 border-t py-16 md:py-20 ${tom === "suave" ? "bg-muted/50" : "bg-background"}`}
    >
      <div className="container mx-auto px-5 sm:px-6">
        <div className="max-w-2xl">
          <h2 className="text-2xl md:text-3xl font-semibold tracking-tight">{titulo}</h2>
          {subtitulo && <p className="mt-3 text-muted-foreground">{subtitulo}</p>}
        </div>
        <div className="mt-8 md:mt-10">{children}</div>
      </div>
    </section>
  );
}

function Home() {
  return (
    <div className="bg-background">
      {/* ABERTURA */}
      <section className="bg-background py-14 md:py-20">
        <div className="container mx-auto px-5 sm:px-6 grid gap-12 lg:grid-cols-[1.05fr_1fr] lg:items-center">
          <div>
            <p className="text-sm font-medium text-primary">
              NR-01 · Guia MTE de Fatores de Riscos Psicossociais
            </p>
            <h1 className="mt-4 text-3xl sm:text-4xl md:text-5xl font-semibold tracking-tight leading-[1.1]">
              Avaliação de riscos psicossociais para o PGR, do questionário ao relatório.
            </h1>
            <p className="mt-5 text-lg text-muted-foreground max-w-xl">
              Coleta por setor e função, inventário de perigos conforme o Guia MTE, matriz de
              probabilidade × severidade e plano de ação — registrados e rastreáveis para compor o
              GRO/PGR da empresa.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row gap-3">
              <Button asChild size="lg" className="h-11 px-6">
                <a href={WHATS_DEMO} target="_blank" rel="noopener noreferrer">
                  Solicitar demonstração <ArrowRight className="h-4 w-4" />
                </a>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-11 px-6">
                <Link to="/como-funciona">Ver como funciona</Link>
              </Button>
            </div>
            <ul className="mt-8 grid gap-2 text-sm text-muted-foreground">
              {[
                "Questionário com link único por campanha",
                "Resultados por empresa, setor (GES) e função",
                "Relatório AEP em PDF, com plano de ação",
              ].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-success shrink-0" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          {/* Exemplo de inventário — ilustrativo, com níveis da função real */}
          <div className="rounded-xl border bg-card shadow-[var(--shadow-elegant)]">
            <div className="flex items-center justify-between px-5 py-4 border-b">
              <div>
                <div className="text-sm font-semibold">Inventário de perigos</div>
                <div className="text-xs text-muted-foreground">GES 01 · Produção</div>
              </div>
              <span className="text-xs text-muted-foreground">Exemplo ilustrativo</span>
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
              Exemplo ilustrativo de matriz 5 × 5 após avaliação ocupacional (P × S definidos em campo).
            </div>
          </div>
        </div>
      </section>

      {/* O QUE A NR-01 EXIGE */}
      <Secao
        titulo="O que a NR-01 exige, etapa por etapa"
        subtitulo="Desde a atualização da NR-01, os fatores de riscos psicossociais entram no gerenciamento de riscos ocupacionais. A plataforma cobre cada etapa."
        tom="suave"
      >
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {exigencias.map((e, i) => (
            <li
              key={e.titulo}
              className="rounded-xl border bg-card p-5 flex gap-4 lg:flex-col lg:gap-3"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-accent text-accent-foreground">
                <e.icon className="h-4 w-4" />
              </span>
              <div>
                <h3 className="font-semibold">
                  <span className="text-muted-foreground font-medium">{i + 1}.</span> {e.titulo}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">{e.texto}</p>
              </div>
            </li>
          ))}
        </ol>
      </Secao>

      {/* COMO FUNCIONA */}
      <Secao titulo="Como funciona" subtitulo="Cinco passos, do cadastro da empresa ao relatório.">
        <ol className="overflow-hidden rounded-xl border bg-card divide-y sm:divide-y-0 sm:divide-x sm:flex">
          {passos.map((p, i) => (
            <li key={p.titulo} className="flex gap-4 p-4 sm:flex-1 sm:flex-col sm:gap-3 sm:p-5">
              <div className="flex items-center gap-2 text-primary shrink-0">
                <p.icon className="h-4 w-4" />
                <span className="text-xs font-semibold tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-semibold">{p.titulo}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{p.texto}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-6">
          <Link
            to="/como-funciona"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            Ver o passo a passo completo <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </Secao>

      {/* RECURSOS */}
      <Secao id="recursos" titulo="O que a plataforma entrega" tom="suave">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {recursos.map((r) => (
            <div key={r.titulo} className="rounded-xl border bg-card p-5 flex gap-4">
              <r.icon className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <div>
                <h3 className="font-semibold">{r.titulo}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{r.texto}</p>
              </div>
            </div>
          ))}
        </div>
      </Secao>

      {/* PERIGOS DO GUIA MTE */}
      <Secao
        id="fatores"
        titulo={`Os ${MTE_MAPA.length} perigos do Guia MTE`}
        subtitulo="A lista do Guia de Fatores de Riscos Psicossociais do MTE, com a redação original — a mesma usada no inventário do relatório."
      >
        <ol className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3 border-t">
          {MTE_MAPA.map((f, i) => (
            <li key={f.perigo} className="flex gap-3 py-3 border-b text-sm">
              <span className="w-6 shrink-0 tabular-nums text-muted-foreground">{i + 1}.</span>
              <span>{f.perigo}</span>
            </li>
          ))}
        </ol>
        <div className="mt-6">
          <Link
            to="/fatores-de-risco"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            Entenda cada fator <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </Secao>

      {/* PARA QUEM */}
      <Secao titulo="Para quem é" tom="suave">
        <div className="grid gap-4 md:grid-cols-2">
          {publicos.map((p) => (
            <div key={p.titulo} className="rounded-xl border bg-card p-6 flex flex-col">
              <p.icon className="h-5 w-5 text-primary" />
              <h3 className="mt-3 text-lg font-semibold">{p.titulo}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{p.texto}</p>
              <ul className="mt-5 space-y-2 text-sm flex-1">
                {p.itens.map((t) => (
                  <li key={t} className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-success mt-0.5 shrink-0" />
                    {t}
                  </li>
                ))}
              </ul>
              <a
                href="#planos"
                className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                Ver planos <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          ))}
        </div>
      </Secao>

      {/* PLANOS */}
      <Secao
        id="planos"
        titulo="Planos"
        subtitulo="Preço por avaliação respondida. Sem fidelidade."
      >
        <div className="grid gap-4 md:grid-cols-3">
          {planos.map((pl) => (
            <div
              key={pl.nome}
              className={`rounded-xl bg-card p-6 flex flex-col ${pl.destaque ? "border-2 border-primary" : "border"}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{pl.nome}</h3>
                {pl.destaque && (
                  <span className="rounded bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground">
                    Menor custo
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{pl.desc}</p>
              <div className="mt-5 flex items-baseline gap-1">
                <span className="text-3xl font-semibold tracking-tight">{pl.preco}</span>
                <span className="text-sm text-muted-foreground">/avaliação</span>
              </div>
              <ul className="mt-5 space-y-2 text-sm flex-1">
                {pl.capacidade.map((c) => (
                  <li key={c} className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-success mt-0.5 shrink-0" />
                    {c}
                  </li>
                ))}
              </ul>
              <Button asChild variant={pl.destaque ? "default" : "outline"} className="mt-6 w-full">
                <Link to="/admin/assinar">{pl.cta}</Link>
              </Button>
            </div>
          ))}
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          Incluído em todos: {incluidoEmTodos.join(" · ")}. Precisa de outro formato?{" "}
          <Link to="/contato" className="font-medium text-primary hover:underline">
            Fale com a equipe
          </Link>
          .
        </p>
      </Secao>

      {/* FAQ */}
      <Secao titulo="Perguntas frequentes" tom="suave">
        <Accordion type="single" collapsible className="max-w-3xl rounded-xl border bg-card px-5">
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
      </Secao>

      {/* FECHAMENTO */}
      <section className="border-t py-16 md:py-20" style={{ background: "var(--gradient-hero)" }}>
        <div className="container mx-auto px-5 sm:px-6 flex flex-col md:flex-row md:items-center md:justify-between gap-8">
          <div className="max-w-xl">
            <h2 className="text-2xl md:text-3xl font-semibold tracking-tight text-white">
              Comece a avaliação psicossocial da sua empresa.
            </h2>
            <p className="mt-3 text-white/70">
              Mostramos a plataforma com um exemplo do seu setor e tiramos as dúvidas sobre a NR-01.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <Button asChild size="lg" variant="secondary" className="h-11 px-6">
              <a href={WHATS_DEMO} target="_blank" rel="noopener noreferrer">
                Solicitar demonstração
              </a>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-11 px-6 bg-transparent text-white border-white/30 hover:bg-white/10 hover:text-white"
            >
              <a href={WHATS_ESPECIALISTA} target="_blank" rel="noopener noreferrer">
                Falar com especialista
              </a>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
