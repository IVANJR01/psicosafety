import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/admin/PageHeader";

export const Route = createFileRoute("/admin/planos")({
  head: () => ({
    meta: [{ title: "Planos & Stripe | PSICOSAFETY" }, { name: "robots", content: "noindex" }],
  }),
  component: PlanosPage,
});

function PlanosPage() {
  const [plans, setPlans] = useState<any[]>([]);

  const reload = async () => {
    const { data } = await supabase
      .from("plans" as any)
      .select("*")
      .order("tipo")
      .order("preco_mensal");
    setPlans((data ?? []) as any[]);
  };
  useEffect(() => {
    reload();
  }, []);

  return (
    <div>
      <PageHeader
        title="Planos & Stripe"
        description={
          <>
            O preço de cada plano no Stripe não é mais digitado aqui: ele é criado pelo script{" "}
            <code>scripts-stripe-setup.mjs</code> (modo teste) e ligado ao plano na tabela{" "}
            <code>plan_stripe_prices</code>, lida só pelo servidor.
          </>
        }
      />
      <Card>
        <CardContent className="pt-6 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Plano</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Preço</TableHead>
                <TableHead>Limites</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.nome}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{p.tipo}</Badge>
                  </TableCell>
                  <TableCell>R$ {Number(p.preco_mensal).toFixed(2)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {p.max_empresas} emp · {p.max_avaliacoes} aval
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardContent className="pt-6 text-sm space-y-2">
          <div className="font-semibold">Webhook do Stripe</div>
          <p className="text-muted-foreground">
            No Stripe → Developers → Webhooks → <em>Add endpoint</em>, configure a URL:
          </p>
          <code className="block bg-muted p-2 rounded text-xs break-all">
            {typeof window !== "undefined" ? window.location.origin : ""}/api/public/stripe-webhook
          </code>
          <p className="text-muted-foreground">
            Eventos: <code>checkout.session.completed</code>,{" "}
            <code>checkout.session.async_payment_succeeded</code>,{" "}
            <code>checkout.session.async_payment_failed</code>, <code>customer.subscription.*</code>
            , <code>invoice.paid</code>, <code>invoice.payment_failed</code>,{" "}
            <code>invoice.payment_action_required</code>. Depois copie o{" "}
            <strong>Signing secret</strong> e cadastre-o você mesmo nas variáveis de ambiente do
            servidor como <code>STRIPE_WEBHOOK_SECRET</code> — nunca o envie por chat ou e-mail.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
