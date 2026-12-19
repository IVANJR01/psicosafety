import { beforeEach, describe, expect, it, vi } from "vitest";
import { avaliacaoVazia } from "@/lib/avaliacao-campo";
import { acaoPlanoVazia } from "@/lib/plano-acao";

type Filtro = { op: "eq" | "is"; coluna: string; valor: unknown };
type Linha = Record<string, unknown> & { id: string };

const SENTINELA = "00000000-0000-0000-0000-000000000000";
const EMPRESA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CAMPANHA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GES = "GES 02 — COSTURA";
const PERIGO = "Excesso de demandas no trabalho (sobrecarga)";

const db = {
  tabelas: {
    aep_avaliacao_campo: [] as Linha[],
    aep_plano_acao: [] as Linha[],
  },
  chamadas: [] as Array<{
    tabela: string;
    metodo: "select" | "insert" | "update";
    payload?: unknown;
    filtros: Filtro[];
  }>,
  selectsVaziosRestantes: 0,
};

function chaveUnica(tabela: string, row: Record<string, unknown>): string {
  const campanha = (row.campanha_id as string | null) ?? SENTINELA;
  const base = `${row.empresa_id}|${campanha}|${row.ges_chave}`;
  return tabela === "aep_plano_acao" ? `${base}|${row.perigo}` : base;
}

function casa(row: Linha, filtros: Filtro[]): boolean {
  return filtros.every((f) => {
    if (f.op === "eq") return row[f.coluna] === f.valor;
    if (f.op === "is") return row[f.coluna] == null && f.valor == null;
    return true;
  });
}

function from(tabela: keyof typeof db.tabelas) {
  const filtros: Filtro[] = [];
  const api = {
    select: (_cols: string) => {
      db.chamadas.push({ tabela, metodo: "select", filtros });
      return api;
    },
    eq: (coluna: string, valor: unknown) => {
      filtros.push({ op: "eq", coluna, valor });
      return api;
    },
    is: (coluna: string, valor: null) => {
      filtros.push({ op: "is", coluna, valor });
      return api;
    },
    maybeSingle: async () => {
      if (db.selectsVaziosRestantes > 0) {
        db.selectsVaziosRestantes -= 1;
        return { data: null, error: null };
      }
      const achados = db.tabelas[tabela].filter((r) => casa(r, filtros));
      if (achados.length > 1) {
        return {
          data: null,
          error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" },
        };
      }
      const row = achados[0];
      return { data: row ? { id: row.id } : null, error: null };
    },
    insert: async (payload: Record<string, unknown>) => {
      db.chamadas.push({ tabela, metodo: "insert", payload, filtros: [] });
      const conflito = db.tabelas[tabela].some((r) => chaveUnica(tabela, r) === chaveUnica(tabela, payload));
      if (conflito) {
        return {
          data: null,
          error: {
            message: "duplicate key value violates unique constraint",
            details:
              "Key (empresa_id, coalesce(campanha_id, '00000000-0000-0000-0000-000000000000'::uuid), ges_chave) already exists.",
            hint: null,
            code: "23505",
          },
        };
      }
      const row: Linha = { id: `id-${db.tabelas[tabela].length + 1}`, ...payload };
      db.tabelas[tabela].push(row);
      return { data: row, error: null };
    },
    update: (payload: Record<string, unknown>) => {
      const filtrosUpdate: Filtro[] = [];
      const upd = {
        eq: (coluna: string, valor: unknown) => {
          filtrosUpdate.push({ op: "eq", coluna, valor });
          return upd;
        },
        then: (resolve: (v: { data: null; error: null }) => void) => {
          db.chamadas.push({ tabela, metodo: "update", payload, filtros: filtrosUpdate });
          const alvo = db.tabelas[tabela].find((r) => casa(r, filtrosUpdate));
          if (alvo) Object.assign(alvo, payload);
          resolve({ data: null, error: null });
        },
      };
      return upd;
    },
  };
  return api;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (tabela: keyof typeof db.tabelas) => from(tabela) },
}));

const { salvarAvaliacaoCampo } = await import("@/lib/avaliacao-campo-db");
const { salvarAcaoPlano } = await import("@/lib/plano-acao-db");

beforeEach(() => {
  db.tabelas.aep_avaliacao_campo = [];
  db.tabelas.aep_plano_acao = [];
  db.chamadas = [];
  db.selectsVaziosRestantes = 0;
});

describe("salvarAvaliacaoCampo", () => {
  const setor = {
    ...avaliacaoVazia(GES),
    processo: "Costura em linha",
    expostos: 12,
    ajustesP: {
      [PERIGO]: {
        p: 2,
        justificativa: "Vista em campo: ritmo menor que o questionário.",
        medidas: "Controle de jornada",
        exposicao: "8 h",
      },
    },
  };

  it("insere quando campanha_id é null e não há linha", async () => {
    await salvarAvaliacaoCampo(EMPRESA, null, setor);
    expect(db.chamadas.some((c) => c.metodo === "insert")).toBe(true);
    expect(db.chamadas.some((c) => c.metodo === "update")).toBe(false);
    expect(db.tabelas.aep_avaliacao_campo).toHaveLength(1);
    expect(db.tabelas.aep_avaliacao_campo[0].campanha_id).toBeNull();
    expect(db.tabelas.aep_avaliacao_campo[0].ges_chave).toBe(GES);
    expect(db.chamadas.find((c) => c.metodo === "select")?.filtros).toEqual(
      expect.arrayContaining([
        { op: "eq", coluna: "empresa_id", valor: EMPRESA },
        { op: "eq", coluna: "ges_chave", valor: GES },
        { op: "is", coluna: "campanha_id", valor: null },
      ]),
    );
  });

  it("atualiza por id quando já existe linha com campanha_id null", async () => {
    db.tabelas.aep_avaliacao_campo.push({
      id: "existente-nulo",
      empresa_id: EMPRESA,
      campanha_id: null,
      ges_chave: GES,
      processo: "antigo",
    });
    await salvarAvaliacaoCampo(EMPRESA, null, { ...setor, processo: "novo processo" });
    expect(db.chamadas.some((c) => c.metodo === "insert")).toBe(false);
    const upd = db.chamadas.find((c) => c.metodo === "update");
    expect(upd?.filtros).toEqual([{ op: "eq", coluna: "id", valor: "existente-nulo" }]);
    expect(db.tabelas.aep_avaliacao_campo[0].processo).toBe("novo processo");
    expect(db.tabelas.aep_avaliacao_campo).toHaveLength(1);
  });

  it("insere e atualiza com campanha_id preenchido, sem misturar com a linha nula", async () => {
    db.tabelas.aep_avaliacao_campo.push({
      id: "linha-nula",
      empresa_id: EMPRESA,
      campanha_id: null,
      ges_chave: GES,
    });
    await salvarAvaliacaoCampo(EMPRESA, CAMPANHA, setor);
    expect(db.tabelas.aep_avaliacao_campo).toHaveLength(2);
    expect(db.tabelas.aep_avaliacao_campo[1].campanha_id).toBe(CAMPANHA);
    await salvarAvaliacaoCampo(EMPRESA, CAMPANHA, { ...setor, processo: "visita 2" });
    expect(db.tabelas.aep_avaliacao_campo).toHaveLength(2);
    expect(db.tabelas.aep_avaliacao_campo[1].processo).toBe("visita 2");
    expect(db.tabelas.aep_avaliacao_campo[0].processo).toBeUndefined();
  });

  it("em concorrência 23505, busca de novo e atualiza por id", async () => {
    db.tabelas.aep_avaliacao_campo.push({
      id: "corrida",
      empresa_id: EMPRESA,
      campanha_id: null,
      ges_chave: GES,
      processo: "primeiro",
    });
    db.selectsVaziosRestantes = 1;
    await salvarAvaliacaoCampo(EMPRESA, null, { ...setor, processo: "depois da corrida" });
    expect(db.chamadas.filter((c) => c.metodo === "insert")).toHaveLength(1);
    expect(db.chamadas.filter((c) => c.metodo === "update")).toHaveLength(1);
    expect(db.tabelas.aep_avaliacao_campo.find((r) => r.id === "corrida")?.processo).toBe(
      "depois da corrida",
    );
  });
});

describe("salvarAcaoPlano", () => {
  const acao = {
    ...acaoPlanoVazia(GES, PERIGO, "Pausas programadas"),
    responsavel: "Supervisão",
    prazo: "60 dias",
  };

  it("insere com campanha_id null e atualiza na segunda gravação", async () => {
    await salvarAcaoPlano(EMPRESA, null, acao);
    expect(db.tabelas.aep_plano_acao).toHaveLength(1);
    expect(db.tabelas.aep_plano_acao[0].campanha_id).toBeNull();
    await salvarAcaoPlano(EMPRESA, null, { ...acao, responsavel: "RH" });
    expect(db.tabelas.aep_plano_acao).toHaveLength(1);
    expect(db.tabelas.aep_plano_acao[0].responsavel).toBe("RH");
    expect(db.chamadas.find((c) => c.metodo === "select")?.filtros).toEqual(
      expect.arrayContaining([
        { op: "eq", coluna: "perigo", valor: PERIGO },
        { op: "is", coluna: "campanha_id", valor: null },
      ]),
    );
  });

  it("grava campanha preenchida em linha própria", async () => {
    await salvarAcaoPlano(EMPRESA, null, acao);
    await salvarAcaoPlano(EMPRESA, CAMPANHA, { ...acao, responsavel: "Campanha" });
    expect(db.tabelas.aep_plano_acao).toHaveLength(2);
    expect(db.tabelas.aep_plano_acao.map((r) => r.campanha_id)).toEqual([null, CAMPANHA]);
  });

  it("em concorrência 23505 no plano, atualiza por id", async () => {
    db.tabelas.aep_plano_acao.push({
      id: "plano-corrida",
      empresa_id: EMPRESA,
      campanha_id: null,
      ges_chave: GES,
      perigo: PERIGO,
      medidas: "antiga",
    });
    db.selectsVaziosRestantes = 1;
    await salvarAcaoPlano(EMPRESA, null, { ...acao, medidas: "nova medida" });
    expect(db.tabelas.aep_plano_acao).toHaveLength(1);
    expect(db.tabelas.aep_plano_acao[0].medidas).toBe("nova medida");
  });
});
