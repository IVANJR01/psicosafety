import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { executarOcultacaoRespostaServer } from "@/lib/admin-respostas-server";

/**
 * Estado transacional simulado em memória espelhando a semântica SQL da função
 * `public.ocultar_resposta_auditada` (regra nº 1: nada é apagado) + middleware `requireSupabaseAuth`.
 */
type SimResposta = {
  id: string;
  empresa_id: string;
  codigo_empresa: string;
  setor: string | null;
  funcao: string | null;
};

type SimAudit = {
  id: string;
  resposta_id: string;
  empresa_id: string;
  motivo: string;
  excluido_por: string;
};

const simDb = {
  authUserId: "11111111-1111-4111-8111-111111111111",
  rolesByUser: new Map<string, string[]>(),
  respostas: new Map<string, SimResposta>(),
  audits: [] as SimAudit[],
  ocultas: new Set<string>(),
  forceAuditInsertFailure: false,
  onBeforeLockHook: null as null | (() => void),
};

vi.mock("@/integrations/supabase/auth-middleware", () => ({
  requireSupabaseAuth: {
    _mocked: true,
  },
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
          return fn({
            data: parsed,
            context: { userId: simDb.authUserId },
          });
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
            eq: async (_col: string, uid: string) => ({
              data: (simDb.rolesByUser.get(uid) ?? []).map((role) => ({ role })),
              error: null,
            }),
          }),
        };
      }
      if (table === "respostas") {
        return {
          select: () => ({
            eq: (_col: string, rid: string) => ({
              maybeSingle: async () => ({
                data: simDb.respostas.get(rid) ?? null,
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Acesso inesperado à tabela ${table} fora da RPC transacional`);
    },
    rpc: async (fnName: string, args: Record<string, any>) => {
      if (fnName !== "ocultar_resposta_auditada") {
        return { data: null, error: { code: "42883", message: `RPC desconhecida: ${fnName}` } };
      }

      // Hook opcional para simular concorrência (TOCTOU) entre o pre-check e o `FOR UPDATE`.
      if (simDb.onBeforeLockHook) {
        const hook = simDb.onBeforeLockHook;
        simDb.onBeforeLockHook = null;
        hook();
      }

      // Simula atomicidade transacional SQL: clone de trabalho commitado apenas no final.
      const snapshotRespostas = new Map(simDb.respostas);
      const snapshotAudits = [...simDb.audits];
      const snapshotOcultas = new Set(simDb.ocultas);

      const actor = String(args.p_admin_user_id ?? "");
      if (!actor) {
        return { data: null, error: { code: "42501", message: "permissao_negada_admin" } };
      }
      const roles = simDb.rolesByUser.get(actor) ?? [];
      if (!roles.includes("admin")) {
        return { data: null, error: { code: "42501", message: "permissao_negada_admin" } };
      }

      const motivo = String(args.p_motivo ?? "").trim();
      if (motivo.length < 10) {
        return { data: null, error: { code: "22023", message: "motivo_invalido" } };
      }

      const row = snapshotRespostas.get(args.p_resposta_id);
      if (!row) {
        return { data: null, error: { code: "P0002", message: "resposta_nao_encontrada" } };
      }

      if (args.p_empresa_id && row.empresa_id !== args.p_empresa_id) {
        return { data: null, error: { code: "42501", message: "empresa_divergente" } };
      }

      if (row.setor && row.setor.trim().length > 0) {
        return {
          data: null,
          error: { code: "42501", message: "resposta_com_setor_proibe_exclusao" },
        };
      }

      if (simDb.forceAuditInsertFailure) {
        // Falha na gravação da auditoria aborta a transação sem deletar `respostas`.
        return {
          data: null,
          error: { code: "42501", message: "audit_insert_failed_rollback" },
        };
      }

      const auditId = "aaaa1111-1111-4111-8111-111111111111";
      snapshotAudits.push({
        id: auditId,
        resposta_id: row.id,
        empresa_id: row.empresa_id,
        motivo,
        excluido_por: actor,
      });
      snapshotOcultas.add(row.id);

      // Commit atômico
      simDb.audits = snapshotAudits;
      simDb.respostas = snapshotRespostas;
      simDb.ocultas = snapshotOcultas;

      return {
        data: { ok: true, audit_id: auditId, resposta_id: row.id },
        error: null,
      };
    },
  },
}));

const { ocultarRespostaExcepcionalAdmin } = await import("@/lib/admin-respostas.functions");

const UUID_RESP_ORFA = "22222222-2222-4222-8222-222222222222";
const UUID_RESP_COM_SETOR = "33333333-3333-4333-8333-333333333333";
const UUID_EMP_1 = "44444444-4444-4444-8444-444444444444";
const UUID_EMP_2 = "55555555-5555-4555-8555-555555555555";
const UUID_ADMIN = "11111111-1111-4111-8111-111111111111";
const UUID_TECNICO = "66666666-6666-4666-8666-666666666666";
const UUID_CONSULTOR = "77777777-7777-4777-8777-777777777777";
const UUID_VISUALIZADOR = "88888888-8888-4888-8888-888888888888";

async function expectHttpError(fn: () => Promise<unknown>, expectedStatus: number) {
  try {
    await fn();
    throw new Error(`Esperava HTTP ${expectedStatus}, mas a chamada foi concluída.`);
  } catch (err) {
    expect(err).toBeInstanceOf(Response);
    expect((err as Response).status).toBe(expectedStatus);
  }
}

describe("segurança e atomicidade: ocultarRespostaExcepcionalAdmin e RLS", () => {
  beforeEach(() => {
    simDb.ocultas = new Set();
    simDb.authUserId = UUID_ADMIN;
    simDb.rolesByUser = new Map([
      [UUID_ADMIN, ["admin"]],
      [UUID_TECNICO, ["tecnico"]],
      [UUID_CONSULTOR, ["consultor"]],
      [UUID_VISUALIZADOR, ["visualizador"]],
    ]);
    simDb.respostas = new Map([
      [
        UUID_RESP_ORFA,
        {
          id: UUID_RESP_ORFA,
          empresa_id: UUID_EMP_1,
          codigo_empresa: "MGH",
          setor: null,
          funcao: null,
        },
      ],
      [
        UUID_RESP_COM_SETOR,
        {
          id: UUID_RESP_COM_SETOR,
          empresa_id: UUID_EMP_1,
          codigo_empresa: "MGH",
          setor: "Costura",
          funcao: "Costureira",
        },
      ],
    ]);
    simDb.audits = [];
    simDb.forceAuditInsertFailure = false;
    simDb.onBeforeLockHook = null;
  });

  it("1. usuário não administrador recebe 403 ao chamar diretamente a Server Function", async () => {
    for (const nonAdminId of [UUID_TECNICO, UUID_CONSULTOR, UUID_VISUALIZADOR]) {
      simDb.authUserId = nonAdminId;
      await expectHttpError(
        () =>
          (ocultarRespostaExcepcionalAdmin as any)({
            data: {
              respostaId: UUID_RESP_ORFA,
              empresaId: UUID_EMP_1,
              motivo: "Tentativa direta fora do perfil administrador.",
            },
          }),
        403,
      );
    }
    expect(simDb.respostas.has(UUID_RESP_ORFA)).toBe(true);
    expect(simDb.audits).toHaveLength(0);
  });

  it("2. administrador tentando excluir resposta que já possui setor recebe 403 e preserva registro", async () => {
    await expectHttpError(
      () =>
        (ocultarRespostaExcepcionalAdmin as any)({
          data: {
            respostaId: UUID_RESP_COM_SETOR,
            empresaId: UUID_EMP_1,
            motivo: "Tentativa em resposta já vinculada a setor.",
          },
        }),
      403,
    );
    expect(simDb.respostas.has(UUID_RESP_COM_SETOR)).toBe(true);
    expect(simDb.audits).toHaveLength(0);
  });

  it("3. identificador de resposta pertencente a outra empresa é bloqueado com 403 (anti-IDOR)", async () => {
    await expectHttpError(
      () =>
        (ocultarRespostaExcepcionalAdmin as any)({
          data: {
            respostaId: UUID_RESP_ORFA,
            empresaId: UUID_EMP_2,
            motivo: "Tentativa cruzada apontando empresa diversa.",
          },
        }),
      403,
    );
    expect(simDb.respostas.has(UUID_RESP_ORFA)).toBe(true);
    expect(simDb.audits).toHaveLength(0);
  });

  it("4. falha na gravação da auditoria impede a ocultação (rollback completo)", async () => {
    simDb.forceAuditInsertFailure = true;

    await expectHttpError(
      () =>
        (ocultarRespostaExcepcionalAdmin as any)({
          data: {
            respostaId: UUID_RESP_ORFA,
            empresaId: UUID_EMP_1,
            motivo: "Registro de teste preenchido durante homologação.",
          },
        }),
      500,
    );

    // Registro em `respostas` permanece íntegro; nenhum registro órfão ou auditoria parcial.
    expect(simDb.respostas.has(UUID_RESP_ORFA)).toBe(true);
    expect(simDb.ocultas.size).toBe(0);
    expect(simDb.audits).toHaveLength(0);
  });

  it("5a. alteração concorrente (setor preenchido antes do lock FOR UPDATE) aborta com 409", async () => {
    simDb.onBeforeLockHook = () => {
      const r = simDb.respostas.get(UUID_RESP_ORFA)!;
      simDb.respostas.set(UUID_RESP_ORFA, { ...r, setor: "Costura" });
    };

    await expectHttpError(
      () =>
        (ocultarRespostaExcepcionalAdmin as any)({
          data: {
            respostaId: UUID_RESP_ORFA,
            empresaId: UUID_EMP_1,
            motivo: "Registro de teste antes de outro usuário categorizar.",
          },
        }),
      409,
    );

    expect(simDb.respostas.get(UUID_RESP_ORFA)?.setor).toBe("Costura");
    expect(simDb.audits).toHaveLength(0);
  });

  it("5b. exclusão concorrente antes do lock FOR UPDATE aborta com 409 sem duplicar auditoria", async () => {
    simDb.onBeforeLockHook = () => {
      simDb.respostas.delete(UUID_RESP_ORFA);
    };

    await expectHttpError(
      () =>
        (ocultarRespostaExcepcionalAdmin as any)({
          data: {
            respostaId: UUID_RESP_ORFA,
            empresaId: UUID_EMP_1,
            motivo: "Exclusão concorrente simultânea do mesmo registro.",
          },
        }),
      409,
    );

    expect(simDb.audits).toHaveLength(0);
  });

  it("6. administrador autorizado oculta resposta órfã (sem apagar) com auditoria persistida", async () => {
    const res = await (ocultarRespostaExcepcionalAdmin as any)({
      data: {
        respostaId: UUID_RESP_ORFA,
        empresaId: UUID_EMP_1,
        motivo: "Resposta de teste preenchida durante homologação sem setor.",
      },
    });

    expect(res).toEqual({
      ok: true,
      id: UUID_RESP_ORFA,
      auditId: "aaaa1111-1111-4111-8111-111111111111",
    });
    // Regra nº 1: a resposta continua guardada; só passa a ficar oculta.
    expect(simDb.respostas.has(UUID_RESP_ORFA)).toBe(true);
    expect(simDb.ocultas.has(UUID_RESP_ORFA)).toBe(true);
    expect(simDb.audits).toHaveLength(1);
    expect(simDb.audits[0]).toMatchObject({
      resposta_id: UUID_RESP_ORFA,
      empresa_id: UUID_EMP_1,
      motivo: "Resposta de teste preenchida durante homologação sem setor.",
      excluido_por: UUID_ADMIN,
    });
  });

  it("7. orquestrador server-side rejeita qualquer divergência mesmo em chamada direta sem RPC", async () => {
    const rpcSpy = vi.fn();
    await expectHttpError(
      () =>
        executarOcultacaoRespostaServer(
          {
            fetchUserRoles: async () => ["admin"],
            fetchRespostaMeta: async () => ({
              id: UUID_RESP_ORFA,
              empresa_id: UUID_EMP_1,
              setor: null,
            }),
            executarRpcAtomica: rpcSpy,
          },
          {
            userId: UUID_ADMIN,
            respostaId: UUID_RESP_ORFA,
            empresaId: UUID_EMP_2,
            motivo: "Tentativa com empresa trocada no payload.",
          },
        ),
      403,
    );
    expect(rpcSpy).not.toHaveBeenCalled();
  });

  it("8. ausência de acesso direto indevido a `respostas` nas rotas/componentes e cobertura na proposta RLS", () => {
    const rootDir = path.resolve(__dirname, "..", "..", "..");
    const checkDirs = [
      path.join(rootDir, "src", "routes"),
      path.join(rootDir, "src", "components"),
    ];

    const offending: string[] = [];
    for (const dir of checkDirs) {
      for (const file of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!file.isFile() || !/\.(ts|tsx)$/.test(file.name)) continue;
        const full = path.join(file.parentPath ?? (file as any).path, file.name);
        const content = fs.readFileSync(full, "utf8");
        if (/supabase\s*\.from\(\s*["']respostas["']\s*\)\s*\.(select|delete)/.test(content)) {
          offending.push(path.relative(rootDir, full));
        }
        if (/listRespostas(?:Empresa)?\s*\(/.test(content)) {
          offending.push(`legacy-list:${path.relative(rootDir, full)}`);
        }
      }
    }

    expect(offending).toEqual([]);
  });

  it("9. regra nº 1: nenhum código em src apaga respostas nem chama a RPC antiga de exclusão", () => {
    const rootDir = path.resolve(__dirname, "..", "..", "..");
    const src = path.join(rootDir, "src");
    const achados: string[] = [];
    for (const file of fs.readdirSync(src, { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || !/\.(ts|tsx)$/.test(file.name)) continue;
      const full = path.join(file.parentPath ?? (file as any).path, file.name);
      if (full.includes("__tests__")) continue;
      const c = fs.readFileSync(full, "utf8").replace(/\s+/g, " ");
      if (/from\( ?["']respostas["'] ?\)[^;]*?\.delete\(/.test(c))
        achados.push(`delete:${file.name}`);
      if (/excluir_resposta_excepcional_auditada["']/.test(c)) achados.push(`rpc:${file.name}`);
    }
    expect(achados).toEqual([]);
  });
});
