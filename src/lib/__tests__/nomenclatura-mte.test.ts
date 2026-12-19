import { describe, expect, it } from "vitest";
import { DIMENSIONS, type Dimension } from "@/lib/copsoq";
import { severidadeDaDimensao } from "@/lib/risco-matriz";
import {
  MTE_MAPA,
  MTE_POR_DIM,
  buildAepDataset,
  enquadramentoDaDimensao,
  itensInterfaceCorrespondentes,
  mteParaDim,
} from "@/lib/exports/aep-data";
import type { Resposta } from "@/lib/storage";

// Relação de referência do responsável técnico (Guia MTE), literal e na ordem.
const REFERENCIA: [string, string][] = [
  ["Assédio de qualquer natureza no trabalho", "Transtorno mental"],
  ["Má gestão de mudanças organizacionais", "Transtorno mental; DORT"],
  ["Baixa clareza de papel/função", "Transtorno mental"],
  ["Baixas recompensas e reconhecimento", "Transtorno mental"],
  ["Falta de suporte/apoio no trabalho", "Transtorno mental"],
  ["Baixo controle no trabalho/Falta de autonomia", "Transtorno mental; DORT"],
  ["Baixa justiça organizacional", "Transtorno mental"],
  ["Eventos violentos ou traumáticos", "Transtorno mental"],
  ["Baixa demanda no trabalho (subcarga)", "Transtorno mental"],
  ["Excesso de demandas no trabalho (sobrecarga)", "Transtorno mental; DORT"],
  ["Más relacionamentos no local de trabalho", "Transtorno mental"],
  ["Trabalho em condições de difícil comunicação", "Transtorno mental"],
  ["Trabalho remoto e isolado", "Transtorno mental; Fadiga"],
];
const NOMES = new Set(REFERENCIA.map(([p]) => p));
const CONSEQ = new Map(REFERENCIA);

const dim = (id: string) => DIMENSIONS.find((d) => d.id === id)!;

/** Uma resposta (fictícia) com risco por domínio: 1 = 0%, 3 = 50%, 5 = 100%. */
function resposta(
  dims: Dimension[],
  riscos: Record<string, number>,
  outros = 1,
  setor = "Limpeza",
) {
  const answers: Record<string, number> = {};
  for (const d of dims)
    for (const q of d.questions) {
      const r = riscos[d.id] ?? outros;
      answers[q.id] = q.reverse ? 6 - r : r;
    }
  return { id: "r", setor, cargo: "Auxiliar", answers } as unknown as Resposta;
}

function dataset(dims: Dimension[], respostas: Resposta[]) {
  return buildAepDataset({
    empresa: null,
    empresaNome: "Fictícia",
    setorFiltro: "",
    campanhaNome: "",
    responsavelTecnico: "",
    respostas: respostas.length === 1 ? [respostas[0], { ...respostas[0], id: "r2" }, { ...respostas[0], id: "r3" }] : respostas,
    agruparPorGes: false,
    dimensoes: dims,
  });
}

describe("relação dos 13 fatores do Guia MTE", () => {
  it("o catálogo é exatamente a relação de referência: nomes e consequências literais, na ordem", () => {
    expect(MTE_MAPA.map((m) => [m.perigo, m.consequencia])).toEqual(REFERENCIA);
  });

  it("todo enquadramento por domínio usa um dos 13 nomes com a consequência correspondente", () => {
    for (const [dimId, fatores] of Object.entries(MTE_POR_DIM))
      for (const f of fatores) {
        expect(NOMES.has(f.perigo), `${dimId}: ${f.perigo}`).toBe(true);
        expect(f.consequencia, dimId).toBe(CONSEQ.get(f.perigo));
      }
  });

  it("nenhum perigo usa Saúde e bem-estar, 'Indicador complementar' ou 'não mapeado'", () => {
    for (const fatores of Object.values(MTE_POR_DIM))
      for (const f of fatores)
        expect(f.perigo).not.toMatch(/sa[úu]de|bem-estar|indicador|n[ãa]o mapeado/i);
  });
});

describe("Saúde e bem-estar: só resultado descritivo", () => {
  it("não tem enquadramento nem severidade", () => {
    expect(enquadramentoDaDimensao(dim("saude"))).toEqual({ motivo: "descritivo" });
    expect(severidadeDaDimensao("saude")).toBeNull();
    expect(NOMES.has(mteParaDim("saude").perigo)).toBe(false);
  });

  it("mesmo com o maior percentual, não vira o perigo principal do GES", () => {
    const ds = dataset(DIMENSIONS, [resposta(DIMENSIONS, { saude: 5, relacoes: 3 })]);
    const ges = ds.setores[0];
    expect(ges.fatores.find((f) => f.dim.id === "saude")!.scorePct).toBe(100);
    expect(ges.fatorPrincipal!.dim.id).toBe("relacoes");
    expect(NOMES.has(mteParaDim(ges.fatorPrincipal!.dim.id).perigo)).toBe(true);
  });

  it("o percentual continua no resultado descritivo (seção 06)", () => {
    const r = resposta(DIMENSIONS, { saude: 5 });
    // 3 respostas: um grupo isolado com menos de 3 fica fora dos totais (sigilo).
    const ds = dataset(DIMENSIONS, [r, { ...r, id: "r2" }, { ...r, id: "r3" }]);
    const saude = ds.fatoresGerais.find((f) => f.dim.id === "saude")!;
    expect(saude.scorePct).toBe(100);
    expect(saude.semEnquadramento).toBe("descritivo");
  });
});

describe("GES sem domínio enquadrado: sem linha artificial", () => {
  it("GES em que só Saúde e um domínio não mapeado têm respostas fica sem fator principal", () => {
    const naoMapeado: Dimension = {
      id: "clima_xyz",
      title: "Clima institucional (fictício)",
      description: "",
      questions: [{ id: "x1", text: "?", scale: DIMENSIONS[0].questions[0].scale }],
    };
    const dims = [dim("saude"), naoMapeado];
    const ds = dataset(dims, [resposta(dims, { saude: 5, clima_xyz: 5 })]);
    const ges = ds.setores[0];
    expect(ges.fatorPrincipal).toBeNull();
    expect(ges.riscoMaior).toBeNull();
    expect(ds.fatoresGerais.map((f) => f.semEnquadramento)).toEqual(["descritivo", "nao_mapeado"]);
    expect(Object.values(ds.contagemNiveis).every((v) => v === 0)).toBe(true);
  });
});

describe("Interface trabalho-indivíduo → sobrecarga só com itens correspondentes", () => {
  it("no questionário padrão, i2 e i3 sustentam o enquadramento; i1 (satisfação) não", () => {
    expect(itensInterfaceCorrespondentes(dim("interface")).map((q) => q.id)).toEqual(["i2", "i3"]);
    const enq = enquadramentoDaDimensao(dim("interface"));
    expect(enq).toEqual({
      fator: expect.objectContaining({
        agente: "Interferência do trabalho na vida pessoal",
        perigo: "Excesso de demandas no trabalho (sobrecarga)",
        consequencia: "Transtorno mental; DORT",
      }),
    });
  });

  it("instrumento com só o item de satisfação: Interface não é enquadrada e não gera linha", () => {
    const soSatisfacao: Dimension = {
      ...dim("interface"),
      questions: dim("interface").questions.filter((q) => q.id === "i1"),
    };
    expect(enquadramentoDaDimensao(soSatisfacao)).toEqual({ motivo: "sem_itens_correspondentes" });
    const dims = [soSatisfacao, dim("relacoes")];
    const ds = dataset(dims, [resposta(dims, { interface: 5, relacoes: 2 })]);
    expect(ds.setores[0].fatorPrincipal!.dim.id).toBe("relacoes");
  });

  it("instrumento próprio com outro código mas o mesmo texto aprovado: enquadrada", () => {
    const outroCodigo: Dimension = {
      ...dim("interface"),
      questions: [{ ...dim("interface").questions[2], id: "INT_07" }],
    };
    expect("fator" in enquadramentoDaDimensao(outroCodigo)).toBe(true);
  });

  it("código i2/i3 com outro conteúdo NÃO sustenta o enquadramento (vale o texto)", () => {
    const reaproveitado: Dimension = {
      ...dim("interface"),
      questions: [
        { ...dim("interface").questions[1], text: "Você está satisfeito com seu salário?" },
        { ...dim("interface").questions[2], text: "Seu local de trabalho é limpo e organizado?" },
      ],
    };
    expect(reaproveitado.questions.map((q) => q.id)).toEqual(["i2", "i3"]);
    expect(itensInterfaceCorrespondentes(reaproveitado)).toEqual([]);
    expect(enquadramentoDaDimensao(reaproveitado)).toEqual({ motivo: "sem_itens_correspondentes" });
  });

  it("o texto aprovado é reconhecido apesar de diferenças de caixa, acento e espaços", () => {
    const variacao: Dimension = {
      ...dim("interface"),
      questions: [
        {
          ...dim("interface").questions[2],
          id: "Q17",
          text: "  VOCÊ SENTE QUE O TRABALHO EXIGE TEMPO QUE FARIA FALTA  PARA A VIDA PESSOAL? ",
        },
      ],
    };
    expect(itensInterfaceCorrespondentes(variacao)).toHaveLength(1);
  });

  it("o enquadramento não depende do percentual: 0% ou 100%, a regra é a mesma", () => {
    for (const r of [1, 5]) {
      const dims = [dim("interface")];
      const ds = dataset(dims, [resposta(dims, { interface: r })]);
      expect(ds.setores[0].fatorPrincipal?.dim.id, `risco ${r}`).toBe("interface");
    }
  });
});
