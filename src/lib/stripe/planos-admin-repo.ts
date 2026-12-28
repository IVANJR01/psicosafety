/**
 * Implementação Supabase (service_role) do repositório da Central de Planos.
 * Leituras diretas; escritas SÓ pelas funções SQL admin_* (que revalidam o
 * papel admin e registram a auditoria).
 */
import type { ModoStripe } from "./config";
import {
  erroDoBanco,
  type AuditoriaPlano,
  type PlanoAdmin,
  type PrecoVinculado,
  type RepoPlanosAdmin,
  type UsoPlano,
} from "./planos-admin";

// O cliente gerado ainda não conhece as colunas e funções novas (migration
// pendente), então o construtor de consultas fica sem tipo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ClienteSupabase = { from: (t: string) => any; rpc: (fn: string, args: object) => any };

type LinhaPlano = Record<string, unknown>;

export function planoDaLinha(r: LinhaPlano): PlanoAdmin {
  return {
    id: String(r.id),
    nome: String(r.nome ?? ""),
    tipo: String(r.tipo ?? ""),
    preco_mensal: Number(r.preco_mensal ?? 0),
    max_empresas: Number(r.max_empresas ?? 0),
    max_avaliacoes: Number(r.max_avaliacoes ?? 0),
    ativo: r.ativo !== false,
    // Antes da migration da Central estas colunas não existem: valores neutros.
    destaque: r.destaque === true,
    descricao: typeof r.descricao === "string" ? r.descricao : null,
    recursos: Array.isArray(r.recursos) ? (r.recursos as unknown[]).map(String) : [],
    stripe_price_id_legado: typeof r.stripe_price_id === "string" ? r.stripe_price_id : null,
    updated_at: typeof r.updated_at === "string" ? r.updated_at : null,
  };
}

function falha(etapa: string, error: { message: string } | null): never {
  throw new Error(`${etapa}: ${error?.message ?? "erro desconhecido"}`);
}

export function repoPlanosSupabase(db: ClienteSupabase): RepoPlanosAdmin {
  return {
    async papeis(userId) {
      const { data, error } = await db.from("user_roles").select("role").eq("user_id", userId);
      if (error) falha("ler papéis", error);
      return (data ?? []).map((r: { role: unknown }) => String(r.role));
    },

    async listarPlanos() {
      const { data, error } = await db
        .from("plans")
        .select("*")
        .order("tipo")
        .order("preco_mensal");
      if (error) falha("listar planos", error);
      return (data ?? []).map(planoDaLinha);
    },

    async buscarPlano(id) {
      const { data, error } = await db.from("plans").select("*").eq("id", id).maybeSingle();
      if (error) falha("ler plano", error);
      return data ? planoDaLinha(data) : null;
    },

    async listarPrecosAtivos() {
      const { data, error } = await db
        .from("plan_stripe_prices")
        .select(
          "plan_id, modo, stripe_price_id, stripe_product_id, valor_centavos, intervalo, intervalo_qtd, created_at",
        )
        .eq("ativo", true);
      if (error) falha("listar prices", error);
      return (data ?? []) as PrecoVinculado[];
    },

    async contarUso() {
      const [perfis, assinaturas] = await Promise.all([
        db.from("profiles").select("plan_id").not("plan_id", "is", null),
        db.from("assinaturas").select("plan_id, status").not("plan_id", "is", null),
      ]);
      if (perfis.error) falha("contar perfis", perfis.error);
      if (assinaturas.error) falha("contar assinaturas", assinaturas.error);
      const out: Record<string, UsoPlano> = {};
      const item = (id: string) => (out[id] ??= { perfis: 0, assinaturas: 0 });
      for (const r of perfis.data ?? []) item(r.plan_id).perfis++;
      for (const r of assinaturas.data ?? []) {
        if (r.status !== "canceled" && r.status !== "incomplete_expired")
          item(r.plan_id).assinaturas++;
      }
      return out;
    },

    async editarPlano(usuario, planId, patch) {
      const { data, error } = await db.rpc("admin_editar_plano", {
        _usuario: usuario,
        _plan_id: planId,
        _dados: patch,
      });
      if (error) throw erroDoBanco(error.message);
      return planoDaLinha(data as LinhaPlano);
    },

    async vincularPreco(usuario, a) {
      const { error } = await db.rpc("admin_vincular_preco_stripe", {
        _usuario: usuario,
        _plan_id: a.planId,
        _modo: a.modo,
        _product_id: a.productId,
        _price_id: a.priceId,
        _valor_centavos: a.valorCentavos,
        _intervalo: a.intervalo,
        _intervalo_qtd: a.intervaloQtd,
        _atualizar_preco_exibido: a.atualizarPrecoExibido,
      });
      if (error) throw erroDoBanco(error.message);
    },

    async desvincularPreco(usuario, planId, modo: ModoStripe) {
      const { data, error } = await db.rpc("admin_desvincular_preco_stripe", {
        _usuario: usuario,
        _plan_id: planId,
        _modo: modo,
      });
      if (error) throw erroDoBanco(error.message);
      return Number(data ?? 0);
    },

    async listarAuditoria(planId, limite) {
      let q = db
        .from("plan_auditoria")
        .select(
          "id, plan_id, plan_nome, usuario_email, campo, valor_anterior, valor_novo, origem, criado_em",
        )
        .order("criado_em", { ascending: false })
        .limit(limite);
      if (planId) q = q.eq("plan_id", planId);
      const { data, error } = await q;
      if (error) falha("ler auditoria", error);
      return (data ?? []) as AuditoriaPlano[];
    },

    async ultimoEventoStripe() {
      const { data, error } = await db
        .from("stripe_events")
        .select("id, event_type, status, recebido_em")
        .order("recebido_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) falha("ler eventos", error);
      return data
        ? { id: data.id, tipo: data.event_type, status: data.status, recebido_em: data.recebido_em }
        : null;
    },
  };
}
