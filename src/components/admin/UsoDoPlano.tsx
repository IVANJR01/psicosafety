import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { getMeuEntitlement } from "@/lib/billing.functions";
import { ROTULO_SITUACAO, temUsoParaMostrar, type Entitlement } from "@/lib/entitlement";

function pct(usado: number, total: number): number {
  if (total <= 0) return 100;
  return Math.min(100, Math.round((usado / total) * 100));
}

function data(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString("pt-BR") : "—";
}

/**
 * Uso do plano no ciclo atual: empresas ativas e respostas consumidas.
 * Só informa — quem bloqueia é o banco. Se a leitura falhar (por exemplo,
 * antes da migration de entitlement existir), o painel simplesmente não
 * aparece e o resto da tela continua funcionando.
 */
export function UsoDoPlano() {
  const ler = useServerFn(getMeuEntitlement);
  const [ent, setEnt] = useState<Entitlement | null>(null);

  useEffect(() => {
    let ativo = true;
    ler()
      .then((r) => {
        // Se o middleware recusar, a função devolve um texto em vez do objeto.
        if (ativo && r && typeof r === "object" && "situacao" in r) setEnt(r);
      })
      .catch(() => {
        if (ativo) setEnt(null);
      });
    return () => {
      ativo = false;
    };
  }, [ler]);

  if (!ent || !temUsoParaMostrar(ent)) return null;

  const empresas = ent.empresasOcupadas ?? 0;
  const maxEmpresas = ent.maxEmpresas ?? 0;
  const usadas = ent.respostasConsumidas ?? 0;
  const quota = ent.quotaMensal ?? 0;

  return (
    <section
      aria-labelledby="uso-do-plano"
      className="mb-6 rounded-xl border bg-card p-5 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="uso-do-plano" className="font-semibold">
          Uso do plano neste ciclo
        </h2>
        <span className="text-xs text-muted-foreground">
          {data(ent.cicloInicio)} a {data(ent.cicloFim)} ·{" "}
          {ent.demonstracao
            ? `Demonstração até ${data(ent.demonstracaoAte)}`
            : ROTULO_SITUACAO[ent.situacao]}
        </span>
      </div>

      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-muted-foreground">Empresas ativas</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums">
            {empresas} de {maxEmpresas}
          </dd>
          <Progress
            value={pct(empresas, maxEmpresas)}
            aria-label={`Empresas ativas: ${empresas} de ${maxEmpresas}`}
            className="mt-2"
          />
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Respostas coletadas</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums">
            {usadas} de {quota}
          </dd>
          <Progress
            value={pct(usadas, quota)}
            aria-label={`Respostas coletadas: ${usadas} de ${quota}`}
            className="mt-2"
          />
        </div>
      </dl>

      {!ent.aplicaLimites && (
        <p className="mt-4 text-xs text-muted-foreground">
          Informativo: os limites do plano ainda não estão sendo aplicados.
        </p>
      )}
      {ent.aplicaLimites && !ent.podeColetar && (
        <p className="mt-4 text-sm text-amber-800">
          Novas campanhas estão bloqueadas neste ciclo. Os dados coletados continuam disponíveis.
        </p>
      )}
    </section>
  );
}
