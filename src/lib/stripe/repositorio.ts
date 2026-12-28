/**
 * Acesso ao banco usado pelo fluxo do Stripe. A interface permite testar o
 * checkout e o webhook sem banco real (implementação em memória nos testes).
 *
 * A implementação Supabase usa o service_role e fica só no servidor.
 */
import type { ModoStripe } from "./config";
import type { AssinaturaRow } from "./assinatura";

export type PerfilCobranca = {
  user_id: string;
  email: string | null;
  /** Tipo da conta (permissões). NÃO decide quais planos podem ser comprados. */
  account_type: string;
  /** Papel `admin` em user_roles — conferido no servidor, nunca vindo do navegador. */
  papel_admin: boolean;
};

export type PlanoCobranca = {
  id: string;
  nome: string;
  /** null = catálogo comercial (qualquer tipo de conta). */
  tipo: string | null;
  ativo: boolean;
};

/** Plano como aparece na tela de assinatura. */
export type PlanoVitrine = PlanoCobranca & {
  preco_mensal: number;
  max_avaliacoes: number;
  max_empresas: number;
  descricao: string | null;
  recursos: string[];
  destaque: boolean;
};

export type PrecoPlano = {
  plan_id: string;
  stripe_price_id: string;
  stripe_product_id: string;
  valor_centavos: number;
  intervalo: string;
  intervalo_qtd: number;
};

export type InicioEvento = "novo" | "ja_concluido" | "reprocessar";

export type ConclusaoEvento = {
  status: "processado" | "ignorado" | "erro";
  motivo?: string | null;
  objeto_id?: string | null;
  user_id?: string | null;
};

export interface RepositorioCobranca {
  buscarPerfil(userId: string): Promise<PerfilCobranca | null>;
  buscarPlano(planId: string): Promise<PlanoCobranca | null>;
  /** Catálogo comercial: todos os planos ativos, iguais para qualquer tipo de conta. */
  listarPlanosAtivos(): Promise<PlanoVitrine[]>;
  buscarPrecoDoPlano(planId: string, modo: ModoStripe): Promise<PrecoPlano | null>;
  listarPrecos(modo: ModoStripe): Promise<PrecoPlano[]>;
  buscarPlanoPorPreco(priceId: string, modo: ModoStripe): Promise<string | null>;

  buscarCliente(userId: string, modo: ModoStripe): Promise<string | null>;
  /** Grava se não existir; devolve o customer que ficou gravado. */
  salvarCliente(userId: string, modo: ModoStripe, customerId: string): Promise<string>;
  buscarUsuarioPorCliente(customerId: string, modo: ModoStripe): Promise<string | null>;

  buscarAssinatura(userId: string, modo: ModoStripe): Promise<AssinaturaRow | null>;
  salvarAssinatura(row: AssinaturaRow): Promise<void>;

  iniciarEvento(e: {
    id: string;
    tipo: string;
    modo: ModoStripe;
    criadoEm: string;
  }): Promise<InicioEvento>;
  concluirEvento(id: string, c: ConclusaoEvento): Promise<void>;
}

// ---------------------------------------------------------------------------
// Implementação Supabase (service_role)
// ---------------------------------------------------------------------------

// O cliente gerado do Supabase ainda não conhece as tabelas novas desta fase
// (a migration não foi aplicada), então o construtor de consultas fica sem tipo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ClienteSupabase = { from: (t: string) => any };

function falha(etapa: string, error: { message: string } | null): never {
  throw new Error(`${etapa}: ${error?.message ?? "erro desconhecido"}`);
}

export function repositorioSupabase(db: ClienteSupabase): RepositorioCobranca {
  return {
    async buscarPerfil(userId) {
      const { data, error } = await db
        .from("profiles")
        .select("user_id, email, account_type")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) falha("ler perfil", error);
      if (!data) return null;
      const { data: papel, error: errPapel } = await db
        .from("user_roles")
        .select("role")
        .eq("user_id", userId)
        .eq("role", "admin")
        .maybeSingle();
      if (errPapel) falha("ler papel", errPapel);
      return { ...data, papel_admin: !!papel };
    },

    async buscarPlano(planId) {
      const { data, error } = await db
        .from("plans")
        .select("id, nome, tipo, ativo")
        .eq("id", planId)
        .maybeSingle();
      if (error) falha("ler plano", error);
      return data ?? null;
    },

    async listarPlanosAtivos() {
      const { data, error } = await db
        .from("plans")
        // "*": descricao/recursos/destaque só existem depois da migration da
        // Central de Planos; antes dela os campos saem com valores neutros.
        .select("*")
        .eq("ativo", true)
        .order("preco_mensal");
      if (error) falha("listar planos", error);
      return (data ?? []).map((p: Record<string, unknown>): PlanoVitrine => ({
        id: String(p.id),
        nome: String(p.nome),
        tipo: p.tipo == null ? null : String(p.tipo),
        ativo: p.ativo !== false,
        preco_mensal: Number(p.preco_mensal),
        max_avaliacoes: Number(p.max_avaliacoes),
        max_empresas: Number(p.max_empresas),
        descricao: typeof p.descricao === "string" ? p.descricao : null,
        recursos: Array.isArray(p.recursos) ? p.recursos.map(String) : [],
        destaque: p.destaque === true,
      }));
    },

    async buscarPrecoDoPlano(planId, modo) {
      const { data, error } = await db
        .from("plan_stripe_prices")
        .select(
          "plan_id, stripe_price_id, stripe_product_id, valor_centavos, intervalo, intervalo_qtd",
        )
        .eq("plan_id", planId)
        .eq("modo", modo)
        .eq("ativo", true)
        .maybeSingle();
      if (error) falha("ler preço do plano", error);
      return data ?? null;
    },

    async listarPrecos(modo) {
      const { data, error } = await db
        .from("plan_stripe_prices")
        .select(
          "plan_id, stripe_price_id, stripe_product_id, valor_centavos, intervalo, intervalo_qtd",
        )
        .eq("modo", modo)
        .eq("ativo", true);
      if (error) falha("listar preços", error);
      return data ?? [];
    },

    async buscarPlanoPorPreco(priceId, modo) {
      // Preço desativado continua identificando o plano de assinaturas antigas.
      const { data, error } = await db
        .from("plan_stripe_prices")
        .select("plan_id")
        .eq("stripe_price_id", priceId)
        .eq("modo", modo)
        .maybeSingle();
      if (error) falha("ler plano do preço", error);
      return data?.plan_id ?? null;
    },

    async buscarCliente(userId, modo) {
      const { data, error } = await db
        .from("stripe_clientes")
        .select("stripe_customer_id")
        .eq("user_id", userId)
        .eq("modo", modo)
        .maybeSingle();
      if (error) falha("ler cliente stripe", error);
      return data?.stripe_customer_id ?? null;
    },

    async salvarCliente(userId, modo, customerId) {
      const { error } = await db
        .from("stripe_clientes")
        .upsert(
          { user_id: userId, modo, stripe_customer_id: customerId },
          { onConflict: "user_id,modo", ignoreDuplicates: true },
        );
      if (error) falha("gravar cliente stripe", error);
      const atual = await this.buscarCliente(userId, modo);
      return atual ?? customerId;
    },

    async buscarUsuarioPorCliente(customerId, modo) {
      const { data, error } = await db
        .from("stripe_clientes")
        .select("user_id")
        .eq("stripe_customer_id", customerId)
        .eq("modo", modo)
        .maybeSingle();
      if (error) falha("ler usuário do cliente", error);
      return data?.user_id ?? null;
    },

    async buscarAssinatura(userId, modo) {
      const { data, error } = await db
        .from("assinaturas")
        .select("*")
        .eq("user_id", userId)
        .eq("modo", modo)
        .maybeSingle();
      if (error) falha("ler assinatura", error);
      return data ?? null;
    },

    async salvarAssinatura(row) {
      const { error } = await db
        .from("assinaturas")
        .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "user_id,modo" });
      if (error) falha("gravar assinatura", error);
    },

    async iniciarEvento(e) {
      const { error } = await db.from("stripe_events").insert({
        id: e.id,
        event_type: e.tipo,
        modo: e.modo,
        status: "processando",
        stripe_criado_em: e.criadoEm,
      });
      if (!error) return "novo";
      // 23505 = chave duplicada: o evento já chegou antes.
      if ((error as { code?: string }).code !== "23505") falha("registrar evento", error);
      const { data, error: e2 } = await db
        .from("stripe_events")
        .select("status, tentativas")
        .eq("id", e.id)
        .maybeSingle();
      if (e2) falha("ler evento", e2);
      if (data && (data.status === "processado" || data.status === "ignorado"))
        return "ja_concluido";
      const { error: e3 } = await db
        .from("stripe_events")
        .update({ status: "processando", tentativas: (data?.tentativas ?? 1) + 1 })
        .eq("id", e.id);
      if (e3) falha("atualizar evento", e3);
      return "reprocessar";
    },

    async concluirEvento(id, c) {
      const { error } = await db
        .from("stripe_events")
        .update({
          status: c.status,
          motivo: c.motivo ?? null,
          objeto_id: c.objeto_id ?? null,
          user_id: c.user_id ?? null,
          processed_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (error) falha("concluir evento", error);
    },
  };
}
