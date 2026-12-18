import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

export const Route = createFileRoute("/contato")({
  head: () => ({
    meta: [
      { title: "Contato | PSICOSAFETY" },
      { name: "description", content: "Fale com nossa equipe sobre conformidade com a NR-01." },
    ],
  }),
  component: Contato,
});

const WHATSAPP = "5588996349359";

const schema = z.object({
  nome: z.string().trim().min(2, "Informe seu nome").max(100),
  email: z.string().trim().email("E-mail inválido").max(255),
  mensagem: z.string().trim().min(10, "Mensagem muito curta").max(1000),
});

function Contato() {
  const [form, setForm] = useState({ nome: "", email: "", mensagem: "" });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = schema.safeParse(form);
    if (!r.success) {
      toast.error(r.error.issues[0].message);
      return;
    }
    // Não há backend de e-mail: a mensagem segue pelo WhatsApp já usado no
    // site. Antes o formulário dizia "enviada" sem enviar nada.
    const d = r.data;
    const texto = `Olá! Sou ${d.nome} (${d.email}).\n\n${d.mensagem}`;
    const url = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;
    const aberta = window.open(url, "_blank", "noopener,noreferrer");
    if (!aberta) window.location.href = url;
    toast.success("Abrindo o WhatsApp com sua mensagem. Basta tocar em enviar.");
  };

  return (
    <div className="container mx-auto px-4 py-12 max-w-2xl">
      <h1 className="text-4xl font-bold">Contato</h1>
      <p className="mt-3 text-muted-foreground">
        Tire dúvidas sobre a aplicação da NR-01 na sua empresa.
      </p>

      <Card className="mt-8">
        <CardContent className="pt-6">
          <form onSubmit={submit} className="space-y-4">
            <div>
              <Label htmlFor="nome">Nome</Label>
              <Input
                id="nome"
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                maxLength={100}
              />
            </div>
            <div>
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                maxLength={255}
              />
            </div>
            <div>
              <Label htmlFor="mensagem">Mensagem</Label>
              <Textarea
                id="mensagem"
                rows={5}
                value={form.mensagem}
                onChange={(e) => setForm({ ...form, mensagem: e.target.value })}
                maxLength={1000}
              />
            </div>
            <Button type="submit" className="w-full">
              Enviar pelo WhatsApp
            </Button>
            <p className="text-xs text-muted-foreground text-center">
              Sua mensagem abre no WhatsApp da equipe PSICOSAFETY, pronta para enviar.
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
