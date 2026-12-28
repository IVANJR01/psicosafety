import { supabase } from "@/integrations/supabase/client";

export type AccountType = "admin" | "consultor" | "empresa_direta";

/** Plano legado (profiles.plan_id). Só para telas administrativas antigas. */
export type PlanInfo = {
  plan_id: string | null;
  nome: string | null;
  tipo: AccountType | null;
  max_empresas: number;
  max_avaliacoes: number;
  preco_mensal: number;
};

/**
 * Tipo de conta e contagens para exibição. NÃO traz plano nem limites:
 * a fonte comercial é o entitlement (getMeuEntitlement / useEntitlement).
 * profiles.plan_id e profiles.status não decidem nada comercial.
 */
export type AccountUsage = {
  accountType: AccountType;
  empresasUsadas: number;
  avaliacoesUsadas: number;
};

export async function getCurrentAccountInfo(): Promise<AccountUsage | null> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("account_type")
    .eq("user_id", user.id)
    .maybeSingle();

  const accountType = ((profile as any)?.account_type ?? "empresa_direta") as AccountType;

  let empresasUsadas = 0;
  let avaliacoesUsadas = 0;

  if (accountType === "admin") {
    const { count: ec } = await supabase
      .from("empresas")
      .select("id", { count: "exact", head: true });
    const { count: rc } = await supabase
      .from("respostas")
      .select("id", { count: "exact", head: true });
    empresasUsadas = ec ?? 0;
    avaliacoesUsadas = rc ?? 0;
  } else {
    // Modelo A: consultor e empresa direta são donos das próprias empresas.
    const { data: emps } = await supabase
      .from("empresas")
      .select("id")
      .eq("owner_user_id", user.id);
    const ids = (emps ?? []).map((e: any) => e.id);
    empresasUsadas = ids.length;
    if (ids.length) {
      const { count } = await supabase
        .from("respostas")
        .select("id", { count: "exact", head: true })
        .in("empresa_id", ids);
      avaliacoesUsadas = count ?? 0;
    }
  }

  return { accountType, empresasUsadas, avaliacoesUsadas };
}

export async function listPlans(tipo?: AccountType) {
  let q = supabase
    .from("plans" as any)
    .select("*")
    .eq("ativo", true)
    .order("preco_mensal");
  if (tipo) q = q.eq("tipo", tipo);
  const { data } = await q;
  return (data ?? []) as any[];
}
