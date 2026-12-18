import { describe, expect, it, vi } from "vitest";
import * as pdfLoader from "@/lib/pdf-loader";
import {
  gerarCsvQuestionario,
  gerarPdfQuestionario,
  montarLinhasQuestionario,
  type DimensaoExport,
  type OpcaoExport,
  type PerguntaExport,
  type VersaoExport,
} from "@/lib/exports/questionario-export";

const versoes: VersaoExport[] = [
  { id: "v1", codigo: "interno-v1", nome: "Interno v1", vigente: true },
];

const dims: DimensaoExport[] = [
  {
    id: "d-org",
    slug: "organizacao",
    titulo: "Organização",
    ordem: 2,
    ativo: true,
    versao_id: "v1",
  },
  {
    id: "d-dem",
    slug: "demandas",
    titulo: "Exigências laborais",
    ordem: 1,
    ativo: true,
    versao_id: null,
  },
];

const pergs: PerguntaExport[] = [
  {
    id: "p-o1",
    dimensao_id: "d-org",
    codigo: "o1",
    texto: "Você sabe o que é esperado de você?",
    escala: "grau",
    reverse: true,
    ordem: 1,
    ativo: true,
  },
  {
    id: "p-d1",
    dimensao_id: "d-dem",
    codigo: "d1",
    texto: "Carga acumulada; pressão constante?",
    escala: "custom",
    reverse: false,
    ordem: 1,
    ativo: true,
  },
];

const opcs: OpcaoExport[] = [
  { pergunta_id: "p-d1", valor: 5, rotulo: "Sempre", ordem: 1 },
  { pergunta_id: "p-d1", valor: 1, rotulo: "Nunca", ordem: 2 },
];

describe("exportação de perguntas do questionário", () => {
  it("ordena dimensões e perguntas e resolve escala padrão e personalizada", () => {
    const linhas = montarLinhasQuestionario(dims, pergs, opcs, versoes);
    expect(linhas).toHaveLength(2);
    // Versão em uso primeiro; bloco sem versão por último, fora do link.
    expect(linhas[0]).toMatchObject({
      versao: "interno-v1 (vigente)",
      emUso: true,
      codigo: "o1",
      escalaTipo: "Grau / Intensidade",
      invertida: true,
    });
    expect(linhas[0].opcoesTexto).toContain("5=Em grande medida");
    expect(linhas[1]).toMatchObject({
      versao: "Sem versão",
      emUso: false,
      codigo: "d1",
      escalaTipo: "Personalizada",
      opcoesTexto: "5=Sempre | 1=Nunca",
      invertida: false,
    });
  });

  it("gera CSV com BOM UTF-8 e escape de ponto-e-vírgula", () => {
    const linhas = montarLinhasQuestionario(dims, pergs, opcs, versoes);
    const csv = gerarCsvQuestionario(linhas);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Carga acumulada; pressão constante?"');
    expect(csv).toContain("interno-v1 (vigente)");
  });

  it("gera PDF das perguntas com todas as linhas", async () => {
    const textos: string[] = [];
    const saved: string[] = [];
    const orig = pdfLoader.carregarJsPdf;
    const spy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await orig();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textos.push(...text.map(String));
            else textos.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = ((name?: string) => {
            saved.push(name ?? "");
            return this;
          }) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      await gerarPdfQuestionario(dims, pergs, opcs, versoes);
      const all = textos.join(" ").replace(/\s+/g, " ");
      expect(all).toContain("PSICOSAFETY");
      expect(all).toContain("Você sabe o que é esperado de você?");
      expect(all).toContain("Carga acumulada; pressão constante?");
      expect(saved).toEqual(["questionario-perguntas.pdf"]);
    } finally {
      spy.mockRestore();
    }
  });
});
