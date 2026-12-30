import { supabase } from "@/integrations/supabase/client";
import { buscarTodas } from "@/lib/paginacao";

export type ClienteRow = {
  user_id: string;
  email: string;
  display_name: string | null;
  account_type: "admin" | "consultor" | "empresa_direta";
  status: "pending" | "active";
  created_at: string;
  plan_id: string | null;
  plan_nome: string | null;
  plan_tipo: string | null;
  max_empresas: number | null;
  max_avaliacoes: number | null;
  preco_mensal: number | null;
  empresas_usadas: number;
  avaliacoes_usadas: number;
  /** Demonstração liberada pelo administrador (fim do prazo), ou null. */
  demo_ate: string | null;
  demo_plan_nome: string | null;
  /** Assinatura paga e em dia (Stripe): libera o acesso sem aprovação manual. */
  pago: boolean;
  pago_plan_nome: string | null;
  pago_ate: string | null;
};

/** Situação da assinatura que conta como paga e em dia. */
export const STATUS_PAGO = ["active", "trialing"] as const;

/** Demonstração no prazo? */
export function demoVigente(r: Pick<ClienteRow, "demo_ate">, agora = new Date()): boolean {
  return !!r.demo_ate && new Date(r.demo_ate).getTime() > agora.getTime();
}

/** Libera (ou prorroga) a demonstração. Só administrador; o banco confere. */
type RpcSemTipo = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ error: { message: string } | null }>;
const rpc = supabase.rpc.bind(supabase) as unknown as RpcSemTipo;

export async function liberarDemonstracao(userId: string, planId: string, dias: number) {
  const { error } = await rpc("liberar_demonstracao", {
    _user_id: userId,
    _plan_id: planId,
    _dias: dias,
  });
  if (error) throw error;
}

/** Encerra a demonstração agora. Dados e respostas ficam guardados. */
export async function encerrarDemonstracao(userId: string) {
  const { error } = await rpc("encerrar_demonstracao", { _user_id: userId });
  if (error) throw error;
}

export async function listClientes(): Promise<ClienteRow[]> {
  // 1. profiles + plans
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("user_id, email, display_name, account_type, status, created_at, plan_id")
    .order("created_at", { ascending: false });
  if (error) throw error;

  const { data: plans } = await supabase.from("plans" as any).select("*");
  const planMap = new Map<string, any>((plans ?? []).map((p: any) => [p.id, p]));

  // Demonstrações (tabela nova: se ainda não existir, segue sem elas).
  type Demo = { user_id: string; plan_id: string; ate: string };
  const { data: demos } = await supabase
    .from("demonstracoes" as never)
    .select("user_id, plan_id, ate");
  const demoMap = new Map<string, Demo>(
    ((demos ?? []) as unknown as Demo[]).map((d) => [d.user_id, d]),
  );

  // Assinaturas pagas (o admin lê todas pela política "Admin le assinaturas").
  type Assin = {
    user_id: string;
    status: string;
    plan_id: string | null;
    current_period_end: string | null;
  };
  const { data: assins } = await supabase
    .from("assinaturas" as never)
    .select("user_id, status, plan_id, current_period_end");
  const pagoMap = new Map<string, Assin>(
    ((assins ?? []) as unknown as Assin[])
      .filter((a) => (STATUS_PAGO as readonly string[]).includes(a.status))
      .map((a) => [a.user_id, a]),
  );

  // 2. empresas — para contar por owner
  const { data: empresas } = await supabase.from("empresas").select("id, owner_user_id");
  const empByOwner = new Map<string, string[]>();
  (empresas ?? []).forEach((e: any) => {
    if (!e.owner_user_id) return;
    const arr = empByOwner.get(e.owner_user_id) ?? [];
    arr.push(e.id);
    empByOwner.set(e.owner_user_id, arr);
  });

  // 3. respostas — contagem por empresa
  const respostas = await buscarTodas((de, ate) =>
    supabase.from("respostas").select("id, empresa_id").order("id").range(de, ate),
  );
  const respByEmpresa = new Map<string, number>();
  (respostas ?? []).forEach((r: any) => {
    respByEmpresa.set(r.empresa_id, (respByEmpresa.get(r.empresa_id) ?? 0) + 1);
  });

  return (profiles ?? []).map((p: any) => {
    const pago = pagoMap.get(p.user_id);
    // Quem pagou: o plano que vale é o da assinatura, não o do cadastro.
    const planId = pago?.plan_id ?? p.plan_id;
    const plan = planId ? planMap.get(planId) : null;
    const ownedEmpresas = empByOwner.get(p.user_id) ?? [];
    let avaliacoes = 0;
    // Conta "empresa_direta" não tem owner_user_id, então não há como ligar o
    // profile às suas empresas aqui: o contador fica com o que `empByOwner`
    // devolveu, normalmente 0, exibido como "—". Antes isto era um `if` vazio
    // com este mesmo texto dentro, o que sugeria um cálculo que não existia.
    const empresasUsadas = ownedEmpresas.length;
    ownedEmpresas.forEach((id) => {
      avaliacoes += respByEmpresa.get(id) ?? 0;
    });
    return {
      user_id: p.user_id,
      email: p.email,
      display_name: p.display_name,
      account_type: p.account_type,
      status: p.status,
      created_at: p.created_at,
      plan_id: planId,
      plan_nome: plan?.nome ?? null,
      plan_tipo: plan?.tipo ?? null,
      max_empresas: plan?.max_empresas ?? null,
      max_avaliacoes: plan?.max_avaliacoes ?? null,
      preco_mensal: plan ? Number(plan.preco_mensal) : null,
      empresas_usadas: empresasUsadas,
      avaliacoes_usadas: avaliacoes,
      demo_ate: demoMap.get(p.user_id)?.ate ?? null,
      demo_plan_nome: planMap.get(demoMap.get(p.user_id)?.plan_id ?? "")?.nome ?? null,
      pago: !!pago,
      pago_plan_nome: pago ? (planMap.get(pago.plan_id ?? "")?.nome ?? null) : null,
      pago_ate: pago?.current_period_end ?? null,
    };
  });
}

export async function setClienteStatus(userId: string, status: "active" | "pending") {
  const { error } = await supabase.rpc("admin_set_user_status" as any, {
    p_user_id: userId,
    p_status: status,
  });
  if (error) throw error;
}

export async function setClientePlan(userId: string, planId: string | null) {
  const { error } = await supabase.rpc("admin_set_user_plan" as any, {
    p_user_id: userId,
    p_plan_id: planId,
  });
  if (error) throw error;
}

export async function getCurrentProfileStatus(): Promise<"pending" | "active" | null> {
  const { data, error } = await supabase.rpc("current_profile_status" as any);
  if (error) return null;
  return (data as any) ?? null;
}

// ---------------------------------------------------------------------------
// Aviso de cadastros novos para o dono do sistema.
// "Visto em" fica no navegador: é só para o aviso, não decide acesso.
// ---------------------------------------------------------------------------
const CHAVE_VISTO = "psicosafety:clientes-vistos-em";
export const EVENTO_CLIENTES_VISTOS = "psicosafety:clientes-vistos";

/** Última vez que o admin abriu Liberações (padrão: 7 dias atrás). */
export function clientesVistosEm(agora = new Date()): string {
  try {
    const v = localStorage.getItem(CHAVE_VISTO);
    if (v && !Number.isNaN(Date.parse(v))) return v;
  } catch {
    // sem localStorage: usa o padrão
  }
  return new Date(agora.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
}

export function marcarClientesVistos(agora = new Date()) {
  try {
    localStorage.setItem(CHAVE_VISTO, agora.toISOString());
  } catch {
    // sem localStorage: o aviso só não zera
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENTO_CLIENTES_VISTOS));
}

/** Quantos cadastros (não admin) entraram depois de `desde`. */
export async function contarCadastrosNovos(desde: string): Promise<number> {
  const { count, error } = await supabase
    .from("profiles")
    .select("user_id", { count: "exact", head: true })
    .neq("account_type", "admin")
    .gt("created_at", desde);
  if (error) return 0;
  return count ?? 0;
}
