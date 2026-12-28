import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getMeuEntitlement } from "@/lib/billing.functions";
import type { Entitlement } from "@/lib/entitlement";

/**
 * Entitlement da conta logada (plano, uso e se pode operar).
 * `ent` fica null enquanto carrega ou se a leitura falhar (por exemplo,
 * antes de a migration existir no banco): a tela não deve liberar nada a
 * mais por isso — quem bloqueia é o banco.
 */
export function useEntitlement(chave?: unknown) {
  const ler = useServerFn(getMeuEntitlement);
  const [ent, setEnt] = useState<Entitlement | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    ler()
      .then((r) => {
        if (!ativo) return;
        setEnt(r && typeof r === "object" && "situacao" in r ? r : null);
      })
      .catch(() => {
        if (ativo) setEnt(null);
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [ler, chave]);

  return { ent, carregando };
}
