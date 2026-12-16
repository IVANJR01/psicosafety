export type WebhookDbClient = {
  from: (table: string) => any;
};

const inFlightLocks = new Map<string, Promise<unknown>>();

export async function comLockPorChave<T>(chave: string, fn: () => Promise<T>): Promise<T> {
  const prev = inFlightLocks.get(chave) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  inFlightLocks.set(chave, next);
  try {
    return await next;
  } finally {
    if (inFlightLocks.get(chave) === next) {
      inFlightLocks.delete(chave);
    }
  }
}

function isTabelaAusenteError(err: any): boolean {
  const code = String(err?.code ?? "");
  const msg = String(err?.message ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    /stripe_events.*does not exist/i.test(msg) ||
    /Could not find the table/i.test(msg)
  );
}

/**
 * Registra o `event.id` para idempotência persistida quando a tabela `stripe_events`
 * existir no banco, ignorando replays duplicados (`23505`). Se a tabela ainda não
 * tiver sido criada por migration, prossegue sem erro e apoia-se na trava atômica
 * por empresa/perfil.
 */
export async function registrarOuDetectarEventoDuplicado(
  db: WebhookDbClient,
  eventId: string,
  eventType: string,
): Promise<{ duplicado: boolean }> {
  if (!eventId) return { duplicado: false };
  try {
    const { error } = await db.from("stripe_events").insert({
      id: eventId,
      event_type: eventType,
      processed_at: new Date().toISOString(),
    });
    if (!error) return { duplicado: false };
    if (String(error.code) === "23505") {
      return { duplicado: true };
    }
    if (isTabelaAusenteError(error)) {
      return { duplicado: false };
    }
    throw error;
  } catch (err: any) {
    if (String(err?.code) === "23505") return { duplicado: true };
    if (isTabelaAusenteError(err)) return { duplicado: false };
    throw err;
  }
}

/**
 * Ativa assinatura e vincula uma única empresa para contas `empresa_direta`
 * de forma idempotente e protegida contra execução simultânea (ex.:
 * `checkout.session.completed` + `customer.subscription.created` no mesmo instante).
 */
export async function ativarEVincularEmpresaIdempotente(
  db: WebhookDbClient,
  userId: string,
  patch: Record<string, any>,
): Promise<{ empresaId: string | null; criadaAgora: boolean }> {
  return comLockPorChave(`stripe-user:${userId}`, async () => {
    const { error: updErr } = await db
      .from("profiles")
      .update(patch)
      .eq("user_id", userId);
    if (updErr) throw updErr;

    const { data: prof, error: profErr } = await db
      .from("profiles")
      .select("user_id, email, display_name, account_type, empresa_id, status")
      .eq("user_id", userId)
      .maybeSingle();
    if (profErr) throw profErr;
    if (!prof) return { empresaId: null, criadaAgora: false };
    if (prof.status !== "active") return { empresaId: prof.empresa_id ?? null, criadaAgora: false };
    if (prof.account_type !== "empresa_direta") {
      return { empresaId: prof.empresa_id ?? null, criadaAgora: false };
    }
    if (prof.empresa_id) {
      return { empresaId: prof.empresa_id, criadaAgora: false };
    }

    // Verifica se outra requisição concorrente já criou empresa para este owner
    const { data: existente } = await db
      .from("empresas")
      .select("id")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existente?.id) {
      await db
        .from("profiles")
        .update({ empresa_id: existente.id })
        .eq("user_id", userId)
        .is("empresa_id", null);
      return { empresaId: existente.id, criadaAgora: false };
    }

    const nome = prof.display_name || prof.email || "Minha Empresa";
    const codigo = `E${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
    const { data: emp, error: empErr } = await db
      .from("empresas")
      .insert({ nome, codigo, owner_user_id: userId, email: prof.email })
      .select("id")
      .single();

    if (empErr || !emp) {
      throw new Error(empErr?.message ?? "Falha ao criar empresa no webhook Stripe");
    }

    // Vincula somente se empresa_id continuar NULL; se outra instância venceu a corrida,
    // remove a duplicata excedente e mantém a empresa vencedora.
    const { data: linked } = await db
      .from("profiles")
      .update({ empresa_id: emp.id })
      .eq("user_id", userId)
      .is("empresa_id", null)
      .select("empresa_id")
      .maybeSingle();

    if (!linked) {
      const { data: profAtual } = await db
        .from("profiles")
        .select("empresa_id")
        .eq("user_id", userId)
        .maybeSingle();
      if (profAtual?.empresa_id && profAtual.empresa_id !== emp.id) {
        await db.from("empresas").delete().eq("id", emp.id);
        return { empresaId: profAtual.empresa_id, criadaAgora: false };
      }
    }

    return { empresaId: emp.id, criadaAgora: true };
  });
}
