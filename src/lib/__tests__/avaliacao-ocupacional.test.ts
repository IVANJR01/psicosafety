import { beforeEach, describe, expect, it, vi } from "vitest";
import { DIMENSIONS } from "@/lib/copsoq";
import * as pdfLoader from "@/lib/pdf-loader";
import { buildAepDataset } from "@/lib/exports/aep-data";
import { gerarRelatorioAEPpdf } from "@/lib/exports/aep-pdf";
import type { Resposta } from "@/lib/storage";
import {
  autorizarAcessoEmpresaCampo,
  converterRegistrosCampoParaDataset,
  FONTES_EVIDENCIA_CAMPO,
  STATUS_AVALIACAO_INTERNA,
  STATUS_EFETIVO_INTERNO,
  validarInputAvaliacaoOcupacional,
  validarInputEfetivoGes,
} from "@/lib/avaliacao-ocupacional-server";

type SimCmRow = {
  id: string;
  empresa_id: string;
  campanha_id: string | null;
  setor_id: string | null;
  dominio: string | null;
  perigo: string | null;
  control_type: "existente" | "recomendada";
  status: string;
  description: string;
  evidence_description: string | null;
  responsible_name: string | null;
  implementation_date: string | null;
  validated: boolean;
  validated_at: string | null;
  validated_by: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

type SimDedicatedEf = {
  id: string;
  empresa_id: string;
  setor_id: string | null;
  ges: string;
  setor_nome: string;
  num_trabalhadores: number;
  observacao: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

type SimDedicatedAv = {
  id: string;
  empresa_id: string;
  campanha_id: string | null;
  ges: string;
  setor_nome: string | null;
  origem_perigo: "catalogo_mte" | "campo_exclusivo";
  dim_id: string | null;
  perigo: string;
  agente: string;
  consequencia: string;
  prob: number;
  sev: number;
  evidencias: string[];
  evidencia_detalhe: string | null;
  controles_existentes: string;
  justificativa: string;
  medidas_recomendadas: string[];
  responsavel_nome: string;
  data_avaliacao: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

const simState = {
  authUserId: "user-admin-1",
  rolesByUser: new Map<string, string[]>(),
  profileEmpresaByUser: new Map<string, string | null>(),
  empresas: new Map<string, { id: string; owner_user_id: string | null }>(),
  dedicatedMigrated: false,
  dedicatedEfetivos: new Map<string, SimDedicatedEf>(),
  dedicatedAvaliacoes: new Map<string, SimDedicatedAv>(),
  controlMeasures: new Map<string, SimCmRow>(),
  seq: 1,
};

const nextId = (prefix: string) => `${prefix}-${simState.seq++}`;

vi.mock("@/integrations/supabase/auth-middleware", () => ({
  requireSupabaseAuth: { _mocked: true },
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validatorFn: ((input: unknown) => unknown) | null = null;
    const builder = {
      middleware: () => builder,
      validator: (fn: (input: unknown) => unknown) => {
        validatorFn = fn;
        return builder;
      },
      handler: (fn: (ctx: { data: any; context: { userId: string } }) => Promise<unknown>) => {
        return async (req: { data?: unknown }) => {
          const parsed = validatorFn ? validatorFn(req?.data) : req?.data;
          return fn({ data: parsed, context: { userId: simState.authUserId } });
        };
      },
    };
    return builder;
  },
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === "user_roles") {
        return {
          select: () => ({
            eq: async (_c: string, uid: string) => ({
              data: (simState.rolesByUser.get(uid) ?? []).map((role) => ({ role })),
              error: null,
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            eq: (_c: string, uid: string) => ({
              maybeSingle: async () => ({
                data: { empresa_id: simState.profileEmpresaByUser.get(uid) ?? null },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "empresas") {
        return {
          select: () => ({
            eq: (_c: string, eid: string) => ({
              maybeSingle: async () => ({
                data: simState.empresas.get(eid) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "empresa_setores") {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: [],
                error: simState.dedicatedMigrated
                  ? null
                  : { code: "42703", message: "column num_trabalhadores does not exist" },
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: async () => ({
                data: null,
                error: simState.dedicatedMigrated
                  ? null
                  : { code: "42703", message: "column num_trabalhadores does not exist" },
              }),
            }),
          }),
        };
      }
      if (table === "ges_efetivos") {
        const schemaErr = () => ({
          data: null,
          error: { code: "42P01", message: 'relation "public.ges_efetivos" does not exist' },
        });
        return {
          select: () => ({
            eq: (_c: string, empId: string) => ({
              order: async () => {
                if (!simState.dedicatedMigrated) return schemaErr();
                return {
                  data: [...simState.dedicatedEfetivos.values()].filter(
                    (r) => r.empresa_id === empId,
                  ),
                  error: null,
                };
              },
            }),
          }),
          upsert: (payload: any) => ({
            select: () => ({
              single: async () => {
                if (!simState.dedicatedMigrated) return schemaErr();
                const existing = [...simState.dedicatedEfetivos.values()].find(
                  (r) =>
                    r.empresa_id === payload.empresa_id &&
                    r.ges === payload.ges &&
                    r.setor_nome === payload.setor_nome,
                );
                const now = new Date().toISOString();
                const row: SimDedicatedEf = {
                  id: existing?.id ?? nextId("ef"),
                  empresa_id: payload.empresa_id,
                  setor_id: payload.setor_id ?? null,
                  ges: payload.ges,
                  setor_nome: payload.setor_nome,
                  num_trabalhadores: payload.num_trabalhadores,
                  observacao: payload.observacao ?? null,
                  updated_by: payload.updated_by ?? null,
                  created_at: existing?.created_at ?? now,
                  updated_at: now,
                };
                simState.dedicatedEfetivos.set(row.id, row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: any) => ({
            eq: (_c1: string, id: string) => ({
              eq: (_c2: string, empId: string) => ({
                select: () => ({
                  single: async () => {
                    if (!simState.dedicatedMigrated) return schemaErr();
                    const cur = simState.dedicatedEfetivos.get(id);
                    if (!cur || cur.empresa_id !== empId) {
                      return { data: null, error: { message: "not found" } };
                    }
                    const updated = { ...cur, ...payload, updated_at: new Date().toISOString() };
                    simState.dedicatedEfetivos.set(id, updated);
                    return { data: updated, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }
      if (table === "avaliacoes_ocupacionais") {
        const schemaErr = () => ({
          data: null,
          error: {
            code: "42P01",
            message: 'relation "public.avaliacoes_ocupacionais" does not exist',
          },
        });
        return {
          select: () => ({
            eq: (_c: string, empId: string) => {
              const chain: any = {
                order: () => chain,
                or: async () => {
                  if (!simState.dedicatedMigrated) return schemaErr();
                  return {
                    data: [...simState.dedicatedAvaliacoes.values()].filter(
                      (r) => r.empresa_id === empId,
                    ),
                    error: null,
                  };
                },
                then: (resolve: (v: any) => void) => {
                  if (!simState.dedicatedMigrated) return resolve(schemaErr());
                  return resolve({
                    data: [...simState.dedicatedAvaliacoes.values()].filter(
                      (r) => r.empresa_id === empId,
                    ),
                    error: null,
                  });
                },
              };
              return chain;
            },
          }),
          insert: (payload: any) => ({
            select: () => ({
              single: async () => {
                if (!simState.dedicatedMigrated) return schemaErr();
                const now = new Date().toISOString();
                const row: SimDedicatedAv = {
                  ...payload,
                  id: nextId("av"),
                  created_at: now,
                  updated_at: now,
                };
                simState.dedicatedAvaliacoes.set(row.id, row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: any) => ({
            eq: (_c1: string, id: string) => ({
              eq: (_c2: string, empId: string) => ({
                select: () => ({
                  single: async () => {
                    if (!simState.dedicatedMigrated) return schemaErr();
                    const cur = simState.dedicatedAvaliacoes.get(id);
                    if (!cur || cur.empresa_id !== empId) {
                      return { data: null, error: { message: "not found" } };
                    }
                    const updated = { ...cur, ...payload, updated_at: new Date().toISOString() };
                    simState.dedicatedAvaliacoes.set(id, updated);
                    return { data: updated, error: null };
                  },
                }),
              }),
            }),
          }),
          delete: () => ({
            eq: (_c1: string, id: string) => ({
              eq: async (_c2: string, empId: string) => {
                if (!simState.dedicatedMigrated) return schemaErr();
                const cur = simState.dedicatedAvaliacoes.get(id);
                if (cur && cur.empresa_id === empId) simState.dedicatedAvaliacoes.delete(id);
                return { error: null };
              },
            }),
          }),
        };
      }
      if (table === "control_measures") {
        return {
          select: () => {
            const filters: Record<string, any> = {};
            const chain: any = {
              eq: (col: string, val: any) => {
                filters[col] = val;
                return chain;
              },
              in: (col: string, vals: any[]) => {
                filters[`__in_${col}`] = vals;
                return chain;
              },
              order: () => chain,
              then: (resolve: (v: any) => void) => {
                const rows = [...simState.controlMeasures.values()].filter((r) => {
                  if (filters.empresa_id && r.empresa_id !== filters.empresa_id) return false;
                  if (filters.status && r.status !== filters.status) return false;
                  if (filters.dominio && r.dominio !== filters.dominio) return false;
                  if (
                    filters.__in_status &&
                    !filters.__in_status.includes(r.status)
                  ) {
                    return false;
                  }
                  return true;
                });
                resolve({ data: rows, error: null });
              },
            };
            return chain;
          },
          insert: (payload: any) => ({
            select: () => ({
              single: async () => {
                const now = new Date().toISOString();
                const row: SimCmRow = {
                  id: nextId("cm"),
                  empresa_id: payload.empresa_id,
                  campanha_id: payload.campanha_id ?? null,
                  setor_id: payload.setor_id ?? null,
                  dominio: payload.dominio ?? null,
                  perigo: payload.perigo ?? null,
                  control_type: payload.control_type ?? "recomendada",
                  status: payload.status,
                  description: payload.description,
                  evidence_description: payload.evidence_description ?? null,
                  responsible_name: payload.responsible_name ?? null,
                  implementation_date: payload.implementation_date ?? null,
                  validated: Boolean(payload.validated),
                  validated_at: payload.validated_at ?? null,
                  validated_by: payload.validated_by ?? null,
                  notes: payload.notes ?? null,
                  created_by: payload.created_by ?? null,
                  created_at: now,
                  updated_at: now,
                };
                simState.controlMeasures.set(row.id, row);
                return { data: row, error: null };
              },
            }),
          }),
          update: (payload: any) => ({
            eq: (_c1: string, id: string) => ({
              eq: (_c2: string, empId: string) => {
                const run = async () => {
                  const cur = simState.controlMeasures.get(id);
                  if (!cur || cur.empresa_id !== empId) {
                    return { data: null, error: { message: "not found" } };
                  }
                  const updated = { ...cur, ...payload, updated_at: new Date().toISOString() };
                  simState.controlMeasures.set(id, updated);
                  return { data: updated, error: null };
                };
                return {
                  eq: () => ({ select: () => ({ single: run }) }),
                  select: () => ({ single: run }),
                };
              },
            }),
          }),
          delete: () => ({
            eq: (_c1: string, id: string) => ({
              eq: (_c2: string, empId: string) => ({
                eq: async (_c3: string, statusVal: string) => {
                  const cur = simState.controlMeasures.get(id);
                  if (cur && cur.empresa_id === empId && cur.status === statusVal) {
                    simState.controlMeasures.delete(id);
                  }
                  return { error: null };
                },
              }),
            }),
          }),
        };
      }
      throw new Error(`Tabela não simulada: ${table}`);
    },
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u-1" } } }) },
    from: () => {
      const chain: any = {
        select: () => chain,
        order: () => chain,
        eq: () => chain,
        then: (resolve: (v: any) => void) =>
          resolve({
            data: [...simState.controlMeasures.values()],
            error: null,
          }),
      };
      return chain;
    },
  },
}));

import {
  excluirAvaliacaoOcupacional,
  getRegistrosCampoEmpresa,
  salvarAvaliacaoOcupacional,
  salvarEfetivoGes,
} from "@/lib/avaliacao-ocupacional.functions";
import { listControlMeasures } from "@/lib/control-measures";

const semDemandas = DIMENSIONS.filter((d) => d.id !== "demandas");

function criarResposta(
  dims: typeof DIMENSIONS,
  valor: number,
  extra: Record<string, unknown> = {},
): Resposta {
  const answers: Record<string, number> = {};
  for (const d of dims) for (const q of d.questions) answers[q.id] = valor;
  return {
    id: `resp-${Math.random()}`,
    setor: "Costura",
    cargo: "Costureira",
    answers,
    ...extra,
  } as unknown as Resposta;
}

describe("Avaliação ocupacional em campo, persistência e integração AEP PDF", () => {
  beforeEach(() => {
    simState.authUserId = "user-admin-1";
    simState.rolesByUser.clear();
    simState.profileEmpresaByUser.clear();
    simState.empresas.clear();
    simState.dedicatedMigrated = false;
    simState.dedicatedEfetivos.clear();
    simState.dedicatedAvaliacoes.clear();
    simState.controlMeasures.clear();

    simState.rolesByUser.set("user-admin-1", ["admin"]);
    simState.rolesByUser.set("user-tec-dono", ["tecnico"]);
    simState.rolesByUser.set("user-tec-outro", ["tecnico"]);
    simState.rolesByUser.set("user-empresa", ["empresa"]);
    simState.rolesByUser.set("user-vis", ["visualizador"]);

    simState.empresas.set("emp-1", { id: "emp-1", owner_user_id: "user-tec-dono" });
    simState.empresas.set("emp-2", { id: "emp-2", owner_user_id: "user-tec-outro" });
    simState.profileEmpresaByUser.set("user-empresa", "emp-1");
  });

  it("valida regras RBAC por papel e propriedade da empresa", () => {
    expect(
      autorizarAcessoEmpresaCampo({
        userRoles: ["admin"],
        userId: "user-admin-1",
        empresaId: "emp-2",
        empresaOwnerUserId: "user-tec-outro",
      }),
    ).toEqual({ ok: true, role: "admin" });

    expect(
      autorizarAcessoEmpresaCampo({
        userRoles: ["tecnico"],
        userId: "user-tec-dono",
        empresaId: "emp-1",
        empresaOwnerUserId: "user-tec-dono",
      }),
    ).toEqual({ ok: true, role: "tecnico" });

    const negadoOutroTec = autorizarAcessoEmpresaCampo({
      userRoles: ["tecnico"],
      userId: "user-tec-outro",
      empresaId: "emp-1",
      empresaOwnerUserId: "user-tec-dono",
    });
    expect(negadoOutroTec.ok).toBe(false);

    const negadoEmpresa = autorizarAcessoEmpresaCampo({
      userRoles: ["empresa"],
      userId: "user-empresa",
      empresaId: "emp-1",
      empresaOwnerUserId: "user-tec-dono",
      profileEmpresaId: "emp-1",
    });
    expect(negadoEmpresa.ok).toBe(false);
  });

  it("valida campos obrigatórios de efetivo e avaliação ocupacional P×S", () => {
    expect(() =>
      validarInputEfetivoGes({
        empresaId: "emp-1",
        ges: "GES 01",
        setorNome: "Costura",
        numTrabalhadores: 0,
      }),
    ).toThrow(/inteiro/i);

    expect(() =>
      validarInputAvaliacaoOcupacional({
        empresaId: "emp-1",
        ges: "GES 01",
        origemPerigo: "catalogo_mte",
        perigo: "Baixo controle no trabalho/Falta de autonomia",
        agente: "Ritmo rígido sem pausas",
        consequencia: "Transtorno mental",
        prob: 3,
        sev: 4,
        evidencias: [],
        controlesExistentes: "Sem controles",
        justificativa: "Justificativa técnica válida com detalhe suficiente.",
        responsavelNome: "Eng. Maria Silva",
        dataAvaliacao: "2026-12-15",
      }),
    ).toThrow(/evidência/i);

    const ok = validarInputAvaliacaoOcupacional({
      empresaId: "emp-1",
      ges: "GES 01",
      setorNome: "Costura",
      origemPerigo: "catalogo_mte",
      perigo: "Baixo controle no trabalho/Falta de autonomia",
      agente: "Ritmo rígido verificado no posto",
      consequencia: "Transtorno mental; DORT",
      prob: 3,
      sev: 4,
      evidencias: [FONTES_EVIDENCIA_CAMPO[0], FONTES_EVIDENCIA_CAMPO[2]],
      controlesExistentes: "Pausa regulamentar parcial",
      justificativa: "Observação direta e diálogo confirmaram baixa autonomia operacional.",
      responsavelNome: "Eng. Maria Silva - CREA 12345",
      dataAvaliacao: "2026-12-15",
    });
    expect(ok.dimId).toBe("organizacao");
    expect(ok.prob).toBe(3);
    expect(ok.sev).toBe(4);
  });

  it("persiste efetivo e avaliação em modo compatível antes da migration sem vazar em listControlMeasures", async () => {
    simState.dedicatedMigrated = false;

    const ef = await salvarEfetivoGes({
      data: {
        empresaId: "emp-1",
        ges: "GES 01",
        setorNome: "Costura",
        numTrabalhadores: 14,
        observacao: "Folha mensal dez/2026",
      },
    });
    expect(ef.numTrabalhadores).toBe(14);

    const av = await salvarAvaliacaoOcupacional({
      data: {
        empresaId: "emp-1",
        ges: "GES 01",
        setorNome: "Costura",
        origemPerigo: "catalogo_mte",
        perigo: "Baixo controle no trabalho/Falta de autonomia",
        agente: "Ritmo imposto por lote com baixa autonomia",
        consequencia: "Transtorno mental; DORT",
        prob: 3,
        sev: 4,
        evidencias: ["Observação das atividades", "Diálogo com trabalhadores"],
        controlesExistentes: "Revezamento parcial sem pausas autônomas",
        justificativa: "Inspeção em campo demonstrou restrição real de decisão sobre pausas.",
        responsavelNome: "Téc. Carlos Alberto",
        dataAvaliacao: "2026-12-15",
      },
    });

    const carregado = await getRegistrosCampoEmpresa({ data: { empresaId: "emp-1" } });
    expect(carregado.armazenamento).toBe("compatibilidade_control_measures");
    expect(carregado.efetivos).toHaveLength(1);
    expect(carregado.avaliacoes).toHaveLength(1);
    expect(carregado.avaliacoes[0].id).toBe(av.id);

    // listControlMeasures público não pode retornar os marcadores internos __*
    const medidasPublicas = await listControlMeasures({ empresa_id: "emp-1" });
    expect(
      medidasPublicas.some(
        (m) =>
          String(m.status) === STATUS_EFETIVO_INTERNO ||
          String(m.status) === STATUS_AVALIACAO_INTERNA,
      ),
    ).toBe(false);

    // Usuário sem permissão (tecnico de outra empresa) é bloqueado no servidor
    simState.authUserId = "user-tec-outro";
    await expect(getRegistrosCampoEmpresa({ data: { empresaId: "emp-1" } })).rejects.toThrow(
      /Acesso negado/i,
    );

    // Volta admin e exclui registro
    simState.authUserId = "user-admin-1";
    await excluirAvaliacaoOcupacional({ data: { id: av.id, empresaId: "emp-1" } });
    const aposExclusao = await getRegistrosCampoEmpresa({ data: { empresaId: "emp-1" } });
    expect(aposExclusao.avaliacoes).toHaveLength(0);
  });

  it("persiste e consulta nas tabelas dedicadas quando a migration já foi aplicada", async () => {
    simState.dedicatedMigrated = true;
    simState.authUserId = "user-tec-dono";

    await salvarEfetivoGes({
      data: {
        empresaId: "emp-1",
        ges: "GES 02",
        setorNome: "Loja",
        numTrabalhadores: 2,
      },
    });

    const av = await salvarAvaliacaoOcupacional({
      data: {
        empresaId: "emp-1",
        ges: "GES 02",
        setorNome: "Loja",
        origemPerigo: "campo_exclusivo",
        perigo: "Atendimento sob pressão contínua em caixa único",
        agente: "Fila contínua sem apoio nos horários de pico observada em visita",
        consequencia: "Estresse agudo e desgaste emocional",
        prob: 4,
        sev: 3,
        evidencias: ["Observação das atividades", "Entrevistas"],
        controlesExistentes: "Sem escala de reforço nos horários de pico",
        justificativa: "Visita de campo comprovou sobrecarga contínua em caixa único.",
        medidasRecomendadas: ["Implantar escala de apoio no horário de pico"],
        responsavelNome: "Eng. Ana Paula",
        dataAvaliacao: "2026-12-14",
      },
    });

    const carregado = await getRegistrosCampoEmpresa({ data: { empresaId: "emp-1" } });
    expect(carregado.armazenamento).toBe("tabelas_dedicadas");
    expect(carregado.efetivos).toHaveLength(1);
    expect(carregado.avaliacoes).toHaveLength(1);
    expect(carregado.avaliacoes[0].id).toBe(av.id);
    expect(carregado.avaliacoes[0].origemPerigo).toBe("campo_exclusivo");
  });

  it("integra os 6 cenários no dataset e no PDF AEP a partir dos registros persistidos", async () => {
    simState.dedicatedMigrated = true;

    // Cenário 1: GES 01 com >= 3 respostas (4 resp. / 10 trab.) e P×S fundamentado
    await salvarEfetivoGes({
      data: { empresaId: "emp-1", ges: "GES 01", setorNome: "Costura", numTrabalhadores: 10 },
    });
    // Cenário 2: GES 02 com 1-2 respostas (2 resp. / 2 trab.) e evidência de campo
    await salvarEfetivoGes({
      data: { empresaId: "emp-1", ges: "GES 02", setorNome: "Expedicao", numTrabalhadores: 2 },
    });
    // Cenário 3: GES 03 com 0 respostas (0 resp. / 3 trab.) e evidência de campo
    await salvarEfetivoGes({
      data: { empresaId: "emp-1", ges: "GES 03", setorNome: "Manutencao", numTrabalhadores: 3 },
    });
    // Cenário 6: GES 04 com 2 respostas e SEM evidência de campo -> avaliação pendente
    await salvarEfetivoGes({
      data: { empresaId: "emp-1", ges: "GES 04", setorNome: "Portaria", numTrabalhadores: 2 },
    });

    // Avaliação confirmada no domínio mapeado do GES 01 (Cenários 1 e 5)
    await salvarAvaliacaoOcupacional({
      data: {
        empresaId: "emp-1",
        ges: "GES 01",
        setorNome: "Costura",
        origemPerigo: "catalogo_mte",
        perigo: "Baixo controle no trabalho/Falta de autonomia",
        agente: "Ritmo cadenciado sem margem de ajuste pelo operador",
        consequencia: "Transtorno mental; DORT",
        prob: 3,
        sev: 4,
        evidencias: ["Observação das atividades", "Diálogo com trabalhadores"],
        controlesExistentes: "Supervisão direta com pausas fixas insuficientes",
        justificativa: "Análise ergonômica confirmou ausência de autonomia no ritmo do posto.",
        responsavelNome: "Eng. Roberto Lima",
        dataAvaliacao: "2026-12-10",
      },
    });

    // Perigo exclusivo em campo no GES 02 (1-2 respostas) (Cenários 2 e 4)
    await salvarAvaliacaoOcupacional({
      data: {
        empresaId: "emp-1",
        ges: "GES 02",
        setorNome: "Expedicao",
        origemPerigo: "campo_exclusivo",
        perigo: "Conflito operacional por janelas de carga simultâneas",
        agente: "Acúmulo de romaneios urgentes observado no cais de expedição",
        consequencia: "Fadiga mental e risco de erro operacional",
        prob: 4,
        sev: 3,
        evidencias: ["Entrevistas", "Análise das condições reais de trabalho"],
        controlesExistentes: "Sem triagem prévia de horários de coleta",
        justificativa: "Entrevista e observação no cais mostraram picos críticos sem controle.",
        medidasRecomendadas: ["Escalonar janelas de expedição por transportadora"],
        responsavelNome: "Eng. Roberto Lima",
        dataAvaliacao: "2026-12-11",
      },
    });

    // GES 03 com 0 respostas no questionário e evidência direta (Cenário 3)
    await salvarAvaliacaoOcupacional({
      data: {
        empresaId: "emp-1",
        ges: "GES 03",
        setorNome: "Manutencao",
        origemPerigo: "catalogo_mte",
        perigo: "Excesso de demandas no trabalho (sobrecarga)",
        agente: "Atendimento emergencial contínuo observado na oficina",
        consequencia: "Transtorno mental; DORT",
        prob: 4,
        sev: 4,
        evidencias: ["Verificação dos controles existentes", "Observação das atividades"],
        controlesExistentes: "Sem plantão alternado formalizado",
        justificativa: "Verificação de ordens de serviço comprovou sobrecarga habitual.",
        responsavelNome: "Eng. Roberto Lima",
        dataAvaliacao: "2026-12-12",
      },
    });

    const carregado = await getRegistrosCampoEmpresa({ data: { empresaId: "emp-1" } });
    const integrado = converterRegistrosCampoParaDataset(
      carregado.efetivos,
      carregado.avaliacoes,
      semDemandas,
    );

    const respostasSim: Resposta[] = [
      ...Array.from({ length: 4 }, (_, i) =>
        criarResposta(semDemandas, 2, { id: `c-${i}`, setor: "Costura", cargo: "Costureira" }),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        criarResposta(semDemandas, 3, { id: `e-${i}`, setor: "Expedicao", cargo: "Conferente" }),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        criarResposta(semDemandas, 2, { id: `p-${i}`, setor: "Portaria", cargo: "Porteiro" }),
      ),
    ];

    const textosPdf: string[] = [];
    const origCarregar = pdfLoader.carregarJsPdf;
    const loaderSpy = vi.spyOn(pdfLoader, "carregarJsPdf").mockImplementation(async () => {
      const { jsPDF: RealJsPDF, autoTable } = await origCarregar();
      class SpyJsPDF extends RealJsPDF {
        constructor(options?: ConstructorParameters<typeof RealJsPDF>[0]) {
          super(options);
          const origText = this.text.bind(this) as (...args: unknown[]) => SpyJsPDF;
          this.text = ((text: string | string[], ...rest: unknown[]) => {
            if (Array.isArray(text)) textosPdf.push(...text.map(String));
            else textosPdf.push(String(text));
            return origText(text, ...rest);
          }) as unknown as SpyJsPDF["text"];
          this.save = (() => this) as unknown as SpyJsPDF["save"];
        }
      }
      return { jsPDF: SpyJsPDF as unknown as typeof RealJsPDF, autoTable };
    });

    try {
      const ds = buildAepDataset({
        empresa: null,
        empresaNome: "Empresa Integrada Campo SA",
        setorFiltro: "Todos",
        campanhaNome: "Campanha 2026",
        responsavelTecnico: "Eng. Roberto Lima",
        respostas: respostasSim,
        gesPorSetor: {
          "|COSTURA": "01",
          "|EXPEDICAO": "02",
          "|MANUTENCAO": "03",
          "|PORTARIA": "04",
        },
        gesCadastrados: [
          { codigoEmpresa: "", setor: "Costura", ges: "01" },
          { codigoEmpresa: "", setor: "Expedicao", ges: "02" },
          { codigoEmpresa: "", setor: "Manutencao", ges: "03" },
          { codigoEmpresa: "", setor: "Portaria", ges: "04" },
        ],
        trabalhadoresPorGes: integrado.trabalhadoresPorGes,
        avaliacoesOcupacionais: integrado.avaliacoesOcupacionais,
        evidenciasCampoPorGes: integrado.evidenciasCampoPorGes,
        agruparPorGes: true,
        dimensoes: semDemandas,
      });

      const ges1 = ds.setores.find((s) => s.ges === "01")!;
      const ges2 = ds.setores.find((s) => s.ges === "02")!;
      const ges3 = ds.setores.find((s) => s.ges === "03")!;
      const ges4 = ds.setores.find((s) => s.ges === "04")!;

      expect(ges1.trabalhadoresCadastrados).toBe(10);
      expect(ges1.participacaoPct).toBe(40);
      expect(ges1.baixaParticipacao).toBe(true);
      expect(ges2.microEfetivo).toBe(true);
      expect(ges3.n).toBe(0);
      expect(ges4.microEfetivo).toBe(true);
      expect(ges4.riscosCampoExtras ?? []).toHaveLength(0);

      await gerarRelatorioAEPpdf(ds, { throwOnError: true, incluirGraficos: false });
      const pdfTexto = textosPdf.join("\n").replace(/\s+/g, " ");

      // Verifica presença dos 6 cenários no PDF final
      expect(pdfTexto).toContain("P3 × S4 = 12 (MODERADO)");
      expect(pdfTexto).toContain("Conflito operacional por janelas de carga simultâneas");
      expect(pdfTexto).toContain("P4 × S3 = 12 (MODERADO)");
      expect(pdfTexto).toContain("P4 × S4 = 16 (INTOLERÁVEL)");
      expect(pdfTexto).toContain("Eng. Roberto Lima");
      expect(pdfTexto).toContain("10/12/2026");
      expect(pdfTexto).toContain("Avaliação ocupacional (P×S): Pendente de verificação em campo.");
    } finally {
      loaderSpy.mockRestore();
    }
  });
});
