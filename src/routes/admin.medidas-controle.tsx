import { createFileRoute, Link } from "@tanstack/react-router";
import { SkeletonTabela } from "@/components/ui/skeleton";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/PageHeader";
import { supabase } from "@/integrations/supabase/client";
import { getCurrentAccountInfo } from "@/lib/account";
import {
  STATUS_PLANO,
  STATUS_PLANO_ROTULO,
  statusPlanoValido,
  type AcaoPlano,
  type StatusPlano,
} from "@/lib/plano-acao";

export const Route = createFileRoute("/admin/medidas-controle")({
  head: () => ({
    meta: [{ title: "Medidas de Controle | Painel" }, { name: "robots", content: "noindex" }],
  }),
  component: MedidasControlePage,
});

type EmpresaRow = { id: string; nome: string; codigo: string };

type LinhaAcao = AcaoPlano & { empresa_id: string };

function MedidasControlePage() {
  const [empresas, setEmpresas] = useState<EmpresaRow[]>([]);
  const [rows, setRows] = useState<LinhaAcao[]>([]);
  const [loading, setLoading] = useState(true);
  const [fEmpresa, setFEmpresa] = useState("todas");
  const [fSetor, setFSetor] = useState("todos");
  const [fStatus, setFStatus] = useState("todos");

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setLoading(true);
      try {
        const info = await getCurrentAccountInfo();
        let empQ = supabase.from("empresas").select("id, nome, codigo").order("nome");
        if (info && info.accountType !== "admin") {
          const { data: u } = await supabase.auth.getUser();
          if (u.user) empQ = empQ.eq("owner_user_id", u.user.id);
        }
        const [e, a] = await Promise.all([
          empQ,
          supabase
            .from("aep_plano_acao")
            .select(
              "empresa_id, ges_chave, perigo, medidas, responsavel, prazo, acompanhamento, afericao, status",
            )
            .order("atualizado_em", { ascending: false }),
        ]);
        if (cancelado) return;
        setEmpresas((e.data ?? []) as EmpresaRow[]);
        setRows(
          (
            (a.data ?? []) as Array<{
              empresa_id: string;
              ges_chave: string;
              perigo: string;
              medidas: string | null;
              responsavel: string | null;
              prazo: string | null;
              acompanhamento: string | null;
              afericao: string | null;
              status: string | null;
            }>
          ).map((r) => ({
            empresa_id: r.empresa_id,
            gesChave: r.ges_chave,
            perigo: r.perigo,
            medidas: r.medidas ?? "",
            responsavel: r.responsavel ?? "",
            prazo: r.prazo ?? "",
            acompanhamento: r.acompanhamento ?? "",
            afericao: r.afericao ?? "",
            status: statusPlanoValido(r.status) ? r.status : "pendente",
          })),
        );
      } catch (err: unknown) {
        const mensagem = err instanceof Error ? err.message : String(err);
        toast.error("Falha ao carregar o acompanhamento", { description: mensagem });
      } finally {
        if (!cancelado) setLoading(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  const empresaMap = useMemo(() => new Map(empresas.map((e) => [e.id, e])), [empresas]);
  const setores = useMemo(() => {
    const nomes = new Set(
      rows.filter((r) => fEmpresa === "todas" || r.empresa_id === fEmpresa).map((r) => r.gesChave),
    );
    return [...nomes].sort((a, b) => a.localeCompare(b, "pt"));
  }, [rows, fEmpresa]);

  const filtrados = useMemo(
    () =>
      rows.filter((r) => {
        if (fEmpresa !== "todas" && r.empresa_id !== fEmpresa) return false;
        if (fSetor !== "todos" && r.gesChave !== fSetor) return false;
        if (fStatus !== "todos" && r.status !== fStatus) return false;
        return true;
      }),
    [rows, fEmpresa, fSetor, fStatus],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Medidas de controle"
        description="Acompanhamento das ações do Plano de Ação (riscos com R ≥ 9). Crie e edite em Relatórios → Plano de Ação — não redigite domínio, nível ou perigo aqui."
        actions={
          <Button asChild>
            <Link to="/admin/relatorio">
              Abrir Relatórios <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        }
      />

      <Card>
        <CardContent className="pt-6 grid gap-3 md:grid-cols-3">
          <div>
            <label htmlFor="ac-emp" className="text-xs font-medium mb-1 block">
              Empresa
            </label>
            <Select
              value={fEmpresa}
              onValueChange={(v) => {
                setFEmpresa(v);
                setFSetor("todos");
              }}
            >
              <SelectTrigger id="ac-emp">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas</SelectItem>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="ac-setor" className="text-xs font-medium mb-1 block">
              Setor / GES
            </label>
            <Select value={fSetor} onValueChange={setFSetor}>
              <SelectTrigger id="ac-setor">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {setores.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="ac-status" className="text-xs font-medium mb-1 block">
              Status
            </label>
            <Select value={fStatus} onValueChange={setFStatus}>
              <SelectTrigger id="ac-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {STATUS_PLANO.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_PLANO_ROTULO[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <SkeletonTabela />
      ) : filtrados.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              Nenhuma ação salva neste recorte. Abra Relatórios, aba Plano de Ação, e use Editar em
              cada risco com R ≥ 9.
            </p>
            <Button asChild variant="outline">
              <Link to="/admin/relatorio">Ir para Relatórios</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-6">
            <Table scrollLabel="Ações do plano">
              <TableHeader>
                <TableRow>
                  <TableHead>Empresa</TableHead>
                  <TableHead>GES</TableHead>
                  <TableHead>Perigo</TableHead>
                  <TableHead>Medidas propostas</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead>Prazo</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtrados.map((r) => (
                  <TableRow key={`${r.empresa_id}-${r.gesChave}-${r.perigo}`}>
                    <TableCell className="text-sm">
                      {empresaMap.get(r.empresa_id)?.nome ?? r.empresa_id}
                    </TableCell>
                    <TableCell className="text-sm font-medium">{r.gesChave}</TableCell>
                    <TableCell className="text-sm">{r.perigo}</TableCell>
                    <TableCell className="text-sm whitespace-pre-line">
                      {r.medidas || "—"}
                    </TableCell>
                    <TableCell className="text-sm">{r.responsavel || "—"}</TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{r.prazo || "—"}</TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {STATUS_PLANO_ROTULO[r.status as StatusPlano]}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
