import { useState } from "react";
import { toast } from "sonner";
import { abrirAnexoEvidencia, uploadAnexoEvidencia } from "@/lib/evidencias-storage";
import {
  CheckCircle2,
  Edit3,
  History,
  Paperclip,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  chaveEscopoMedida,
  deveGerarSugestoes,
  EFICACIA_CONTROLE_LABEL,
  normalizarTextoDedup,
  obterSugestoesParaDominio,
  RESPOSTA_CONTROLE_LABEL,
  STATUS_ACAO_LABEL,
  STATUS_ACAO_OPTIONS,
  type AcaoPreventivaAprovada,
  type EficaciaControle,
  type RespostaControleExistente,
  type StatusAcaoPreventiva,
  type SugestaoCatalogo,
} from "@/lib/medidas-preventivas";
import {
  adicionarAnexoAcao,
  adicionarSugestaoCatalogo,
  aprovarSugestaoParaPlano,
  atualizarAcaoAprovada,
  buscarControleExistente,
  registrarControleExistente,
  rejeitarSugestao,
  removerAnexoAcao,
  type MedidasPreventivasState,
} from "@/lib/medidas-preventivas-store";

type Props = {
  store: MedidasPreventivasState;
  onChangeStore: (next: MedidasPreventivasState) => void;
  empresaId: string;
  codigoEmpresa: string;
  setor: string;
  ges: string;
  dominioId: string;
  dominioTitulo: string;
  scorePct: number;
  nRespostas: number;
  fatorRisco: string;
  ehDescritivo?: boolean;
  podeEditarSst: boolean;
  usuarioAtual?: string;
};

export function SugestoesPlanoAcaoPanel({
  store,
  onChangeStore,
  empresaId,
  codigoEmpresa,
  setor,
  ges,
  dominioId,
  dominioTitulo,
  scorePct,
  nRespostas,
  fatorRisco,
  ehDescritivo,
  podeEditarSst,
  usuarioAtual = "Responsável Técnico — SST",
}: Props) {
  const regra = deveGerarSugestoes({ nRespostas, scorePct, dominioId, ehDescritivo });
  const controleAtual = buscarControleExistente(store, { empresaId, setor, dominioId });

  const [respostaCtrl, setRespostaCtrl] = useState<RespostaControleExistente>(
    controleAtual?.resposta ?? "nao_verificada",
  );
  const [descCtrl, setDescCtrl] = useState(controleAtual?.descricao ?? "");
  const [evidCtrl, setEvidCtrl] = useState(controleAtual?.evidencia ?? "");
  const [implCtrl, setImplCtrl] = useState<boolean>(controleAtual?.implementado ?? false);
  const [eficCtrl, setEficCtrl] = useState<EficaciaControle>(controleAtual?.eficacia ?? "nao_avaliada");

  const [editandoSugestaoId, setEditandoSugestaoId] = useState<string | null>(null);
  const [textoEditado, setTextoEditado] = useState("");
  const [medidaCustom, setMedidaCustom] = useState("");
  const [abrirCustom, setAbrirCustom] = useState(false);
  const [salvarNoCatalogo, setSalvarNoCatalogo] = useState(false);

  if (!regra.gerar) {
    return (
      <p className="text-xs text-muted-foreground py-1">
        {regra.motivo}
      </p>
    );
  }

  const escopo = chaveEscopoMedida({ empresaId, setor, dominioId });
  const sugestoes = obterSugestoesParaDominio(dominioId, scorePct, store.catalogoCustom);

  const acoesDoEscopo = store.acoes.filter(
    (a) =>
      chaveEscopoMedida({ empresaId: a.empresaId, setor: a.setor, dominioId: a.dominioId }) === escopo,
  );
  const rejeitadasIds = new Set(
    store.rejeitadas
      .filter(
        (r) =>
          chaveEscopoMedida({ empresaId: r.empresaId, setor: r.setor, dominioId: r.dominioId }) === escopo,
      )
      .map((r) => r.sugestaoId),
  );
  const aprovadasTitulos = new Set(
    acoesDoEscopo
      .filter((a) => a.status !== "cancelada")
      .map((a) => normalizarTextoDedup(a.medidaPreventiva)),
  );

  const controleEficazExistente =
    controleAtual?.resposta === "sim_existe" && controleAtual?.eficacia === "eficaz";

  const salvarControle = (respOverride?: RespostaControleExistente) => {
    const resp = respOverride ?? respostaCtrl;
    setRespostaCtrl(resp);
    const next = registrarControleExistente(
      store,
      {
        empresaId,
        codigoEmpresa,
        setor,
        ges,
        dominioId,
        dominioTitulo,
        fatorRisco,
        resposta: resp,
        descricao: descCtrl,
        evidencia: evidCtrl,
        implementado: implCtrl,
        eficacia: eficCtrl,
      },
      usuarioAtual,
    );
    onChangeStore(next);
    toast.success(`Verificação de controle salva (${RESPOSTA_CONTROLE_LABEL[resp]}).`);
  };

  const aprovarMedida = (
    titulo: string,
    origem: "sugestao" | "personalizada" | "melhoria_controle",
    sugestaoId?: string,
  ) => {
    const res = aprovarSugestaoParaPlano(
      store,
      {
        empresaId,
        codigoEmpresa,
        setor,
        ges,
        dominioId,
        dominioTitulo,
        fatorRisco,
        medidaPreventiva: titulo,
        origem,
        sugestaoId,
      },
      usuarioAtual,
    );
    if (res.duplicada) {
      toast.info("Esta medida já está no Plano de Ação deste setor/domínio.");
      return;
    }
    onChangeStore(res.state);
    setEditandoSugestaoId(null);
    setTextoEditado("");
    toast.success("Medida aprovada e adicionada ao Plano de Ação.");
  };

  const handleRejeitar = (s: SugestaoCatalogo) => {
    const next = rejeitarSugestao(
      store,
      {
        empresaId,
        setor,
        ges,
        dominioId,
        sugestaoId: s.id,
        titulo: s.titulo,
      },
      usuarioAtual,
    );
    onChangeStore(next);
    toast.info("Sugestão rejeitada (não será incluída no Plano de Ação nem no PDF).");
  };

  const handleAdicionarCustom = () => {
    const limpo = medidaCustom.trim();
    if (!limpo) return;
    let next = store;
    if (salvarNoCatalogo) {
      next = adicionarSugestaoCatalogo(next, dominioId, limpo);
    }
    const res = aprovarSugestaoParaPlano(
      next,
      {
        empresaId,
        codigoEmpresa,
        setor,
        ges,
        dominioId,
        dominioTitulo,
        fatorRisco,
        medidaPreventiva: limpo,
        origem: "personalizada",
      },
      usuarioAtual,
    );
    if (res.duplicada) {
      toast.info("Esta medida já consta no Plano de Ação.");
      return;
    }
    onChangeStore(res.state);
    setMedidaCustom("");
    setAbrirCustom(false);
    toast.success("Medida personalizada adicionada ao Plano de Ação.");
  };

  return (
    <div className="space-y-4 pt-1">
      {/* 1. Resumo objetivo */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
        <div>
          <span className="font-semibold">Fator de risco: </span>
          <span>{fatorRisco}</span>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full font-medium ${
            regra.prioritario ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
          }`}
        >
          {scorePct}% · {regra.prioritario ? "ALTO (Prioritário)" : "MÉDIO"}
        </span>
      </div>

      {/* 2. Confirmação de controle existente */}
      <div className="rounded-md border p-3 space-y-2.5 bg-background">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span>ESSA MEDIDA JÁ EXISTE NA EMPRESA?</span>
          </div>
          {controleAtual && (
            <span className="text-[11px] px-2 py-0.5 rounded bg-muted text-muted-foreground">
              Atual: {RESPOSTA_CONTROLE_LABEL[controleAtual.resposta]}
              {controleAtual.resposta === "sim_existe" || controleAtual.resposta === "existe_parcialmente"
                ? ` · ${EFICACIA_CONTROLE_LABEL[controleAtual.eficacia]}`
                : ""}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {(
            [
              "sim_existe",
              "existe_parcialmente",
              "nao_existe",
              "nao_verificada",
            ] as RespostaControleExistente[]
          ).map((op) => (
            <Button
              key={op}
              type="button"
              size="sm"
              variant={respostaCtrl === op ? "default" : "outline"}
              className="h-8 text-xs justify-start"
              disabled={!podeEditarSst}
              onClick={() => salvarControle(op)}
            >
              {RESPOSTA_CONTROLE_LABEL[op]}
            </Button>
          ))}
        </div>

        {(respostaCtrl === "sim_existe" || respostaCtrl === "existe_parcialmente") && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <div>
              <Label className="text-[11px]">Descrição do controle existente</Label>
              <Input
                value={descCtrl}
                disabled={!podeEditarSst}
                onChange={(e) => setDescCtrl(e.target.value)}
                placeholder="Ex.: Reuniões semanais de alinhamento"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-[11px]">Evidência (quando disponível)</Label>
              <Input
                value={evidCtrl}
                disabled={!podeEditarSst}
                onChange={(e) => setEvidCtrl(e.target.value)}
                placeholder="Ex.: Ata / lista de presença"
                className="h-8 text-xs"
              />
            </div>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={implCtrl}
                  disabled={!podeEditarSst}
                  onChange={(e) => setImplCtrl(e.target.checked)}
                />
                Implementado
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Select
                value={eficCtrl}
                disabled={!podeEditarSst}
                onValueChange={(v) => setEficCtrl(v as EficaciaControle)}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Eficácia" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="nao_avaliada">Não avaliada</SelectItem>
                  <SelectItem value="eficaz">Eficaz</SelectItem>
                  <SelectItem value="parcialmente_eficaz">Parcialmente eficaz</SelectItem>
                  <SelectItem value="ineficaz">Ineficaz</SelectItem>
                </SelectContent>
              </Select>
              {podeEditarSst && (
                <Button type="button" size="sm" variant="secondary" className="h-8 text-xs" onClick={() => salvarControle()}>
                  Salvar
                </Button>
              )}
            </div>
          </div>
        )}

        {controleEficazExistente && (
          <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5">
            Controle existente registrado como eficaz. Nenhuma ação duplicada será gerada automaticamente.
          </p>
        )}
        {controleAtual &&
          (controleAtual.resposta === "existe_parcialmente" ||
            (controleAtual.resposta === "sim_existe" && controleAtual.eficacia !== "eficaz")) && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
              Controle parcial ou não eficaz: avalie as sugestões abaixo para aprovar melhorias no Plano de Ação.
            </p>
          )}
      </div>

      {/* 3. Sugestões de medidas (aprovação explícita) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold">
            Sugestões de medidas preventivas {regra.prioritario ? "(Prioritárias)" : ""}
          </p>
          {podeEditarSst && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => setAbrirCustom((v) => !v)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" /> Medida personalizada
            </Button>
          )}
        </div>

        {abrirCustom && podeEditarSst && (
          <div className="rounded-md border p-2.5 space-y-2 bg-muted/20">
            <Input
              value={medidaCustom}
              onChange={(e) => setMedidaCustom(e.target.value)}
              placeholder="Descreva a medida preventiva personalizada"
              className="h-8 text-xs"
            />
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={salvarNoCatalogo}
                  onChange={(e) => setSalvarNoCatalogo(e.target.checked)}
                />
                Salvar também no catálogo do domínio
              </label>
              <div className="flex gap-1.5">
                <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setAbrirCustom(false)}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" className="h-7 text-xs" onClick={handleAdicionarCustom}>
                  Adicionar ao Plano de Ação
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          {sugestoes.map((s) => {
            const rejeitada = rejeitadasIds.has(s.id);
            const jaAprovada = aprovadasTitulos.has(normalizarTextoDedup(s.titulo));
            const editando = editandoSugestaoId === s.id;
            if (rejeitada) return null;

            return (
              <div
                key={s.id}
                className="rounded-md border px-3 py-2 text-xs flex flex-col gap-2 bg-background"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-medium">{s.titulo}</span>
                  {jaAprovada ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                      <CheckCircle2 className="h-3 w-3" /> Aprovada no plano
                    </span>
                  ) : (
                    podeEditarSst && (
                      <div className="flex items-center gap-1 flex-wrap">
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-[11px]"
                          onClick={() =>
                            aprovarMedida(
                              s.titulo,
                              controleAtual?.resposta === "existe_parcialmente"
                                ? "melhoria_controle"
                                : "sugestao",
                              s.id,
                            )
                          }
                        >
                          Adicionar ao Plano de Ação
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          onClick={() => {
                            setEditandoSugestaoId(editando ? null : s.id);
                            setTextoEditado(s.titulo);
                          }}
                        >
                          <Edit3 className="h-3 w-3 mr-1" /> Editar medida
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-[11px] text-destructive"
                          onClick={() => handleRejeitar(s)}
                        >
                          <XCircle className="h-3 w-3 mr-1" /> Rejeitar
                        </Button>
                      </div>
                    )
                  )}
                </div>

                {editando && podeEditarSst && (
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={textoEditado}
                      onChange={(e) => setTextoEditado(e.target.value)}
                      className="h-8 text-xs flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => aprovarMedida(textoEditado, "sugestao", s.id)}
                    >
                      Aprovar editada
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Acompanhamento das ações aprovadas */}
      {acoesDoEscopo.length > 0 && (
        <div className="space-y-2 pt-1">
          <p className="text-xs font-semibold">
            Ações aprovadas no Plano de Ação ({acoesDoEscopo.length})
          </p>
          <div className="space-y-2">
            {acoesDoEscopo.map((acao) => (
              <AcaoAprovadaCard
                key={acao.id}
                empresaId={empresaId}
                acao={acao}
                podeEditarSst={podeEditarSst}
                onUpdate={(patch) => {
                  const res = atualizarAcaoAprovada(store, acao.id, patch, usuarioAtual);
                  if (res.erro) {
                    toast.error(res.erro);
                    return;
                  }
                  onChangeStore(res.state);
                  toast.success("Ação atualizada.");
                }}
                onAddAnexo={(anexo) => {
                  onChangeStore(adicionarAnexoAcao(store, acao.id, anexo, usuarioAtual));
                }}
                onRemoveAnexo={(anexoId) => {
                  onChangeStore(removerAnexoAcao(store, acao.id, anexoId, usuarioAtual));
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AcaoAprovadaCard({
  empresaId,
  acao,
  podeEditarSst,
  onUpdate,
  onAddAnexo,
  onRemoveAnexo,
}: {
  empresaId: string;
  acao: AcaoPreventivaAprovada;
  podeEditarSst: boolean;
  onUpdate: (
    patch: Partial<
      Pick<
        AcaoPreventivaAprovada,
        | "medidaPreventiva"
        | "responsavel"
        | "prazo"
        | "status"
        | "evidenciaImplementacao"
        | "dataImplementacao"
        | "verificacaoEficacia"
        | "justificativaCancelamento"
      >
    >,
  ) => void;
  onAddAnexo: (anexo: {
    nome: string;
    tipo: string;
    tamanhoBytes: number;
    dataUrl: string;
    storageBucket?: string;
    storagePath?: string;
  }) => void;
  onRemoveAnexo: (anexoId: string) => void;
}) {
  const [medida, setMedida] = useState(acao.medidaPreventiva);
  const [responsavel, setResponsavel] = useState(acao.responsavel);
  const [prazo, setPrazo] = useState(acao.prazo);
  const [status, setStatus] = useState<StatusAcaoPreventiva>(acao.status);
  const [evidencia, setEvidencia] = useState(acao.evidenciaImplementacao);
  const [dataImpl, setDataImpl] = useState(acao.dataImplementacao);
  const [eficacia, setEficacia] = useState(acao.verificacaoEficacia);
  const [justificativa, setJustificativa] = useState(acao.justificativaCancelamento ?? "");
  const [verHistorico, setVerHistorico] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const up = await uploadAnexoEvidencia({
        empresaId: empresaId || acao.empresaId,
        escopo: "plano",
        file,
      });
      onAddAnexo({
        nome: up.nome,
        tipo: up.tipo,
        tamanhoBytes: up.tamanhoBytes,
        dataUrl: up.dataUrl,
        storageBucket: up.storageBucket,
        storagePath: up.storagePath,
      });
      toast.success(up.viaStorage ? "Evidência enviada ao Storage." : "Evidência anexada.");
    } catch (err: any) {
      toast.error(err?.message ?? "Erro ao anexar evidência.");
    }
  };

  return (
    <div className="rounded-md border p-3 space-y-2.5 bg-muted/10 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 space-y-1">
          <Input
            value={medida}
            disabled={!podeEditarSst}
            onChange={(e) => setMedida(e.target.value)}
            className="h-8 text-xs font-medium"
          />
        </div>
        <span className="px-2 py-1 rounded bg-primary/10 text-primary font-medium whitespace-nowrap">
          {STATUS_ACAO_LABEL[acao.status]}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <Label className="text-[11px]">Responsável</Label>
          <Input
            value={responsavel}
            disabled={!podeEditarSst}
            onChange={(e) => setResponsavel(e.target.value)}
            className="h-8 text-xs"
          />
        </div>
        <div>
          <Label className="text-[11px]">Prazo</Label>
          <Input
            value={prazo}
            disabled={!podeEditarSst}
            onChange={(e) => setPrazo(e.target.value)}
            placeholder="Ex.: 30 dias / 2026-12-30"
            className="h-8 text-xs"
          />
        </div>
        <div>
          <Label className="text-[11px]">Status</Label>
          <Select
            value={status}
            disabled={!podeEditarSst}
            onValueChange={(v) => setStatus(v as StatusAcaoPreventiva)}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_ACAO_OPTIONS.map((op) => (
                <SelectItem key={op.value} value={op.value}>
                  {op.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {status === "cancelada" && (
        <div>
          <Label className="text-[11px] text-destructive">Justificativa do cancelamento *</Label>
          <Input
            value={justificativa}
            disabled={!podeEditarSst}
            onChange={(e) => setJustificativa(e.target.value)}
            placeholder="Informe o motivo do cancelamento"
            className="h-8 text-xs"
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <Label className="text-[11px]">Data de implementação</Label>
          <Input
            type="date"
            value={dataImpl}
            disabled={!podeEditarSst}
            onChange={(e) => setDataImpl(e.target.value)}
            className="h-8 text-xs"
          />
        </div>
        <div>
          <Label className="text-[11px]">Evidência de implementação</Label>
          <Input
            value={evidencia}
            disabled={!podeEditarSst}
            onChange={(e) => setEvidencia(e.target.value)}
            placeholder="Registro, ata, foto..."
            className="h-8 text-xs"
          />
        </div>
        <div>
          <Label className="text-[11px]">Verificação de eficácia</Label>
          <Input
            value={eficacia}
            disabled={!podeEditarSst}
            onChange={(e) => setEficacia(e.target.value)}
            placeholder="Resultado da verificação"
            className="h-8 text-xs"
          />
        </div>
      </div>

      {/* Anexos */}
      <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
        <div className="flex items-center gap-2 flex-wrap">
          {podeEditarSst && (
            <label className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] cursor-pointer hover:bg-muted">
              <Paperclip className="h-3 w-3" /> Anexar evidência
              <input
                type="file"
                accept="image/*,.pdf,.doc,.docx"
                className="hidden"
                onChange={handleFileChange}
              />
            </label>
          )}
          {acao.anexos.map((anx) => (
            <span
              key={anx.id}
              className="inline-flex items-center gap-1 bg-muted px-2 py-0.5 rounded text-[11px]"
            >
              <button
                type="button"
                onClick={() =>
                  abrirAnexoEvidencia(anx).catch((err: any) =>
                    toast.error(err?.message ?? "Falha ao abrir evidência."),
                  )
                }
                className="underline text-left hover:text-primary"
              >
                {anx.nome}
              </button>
              {podeEditarSst && (
                <button
                  type="button"
                  onClick={() => onRemoveAnexo(anx.id)}
                  className="text-destructive ml-0.5"
                  aria-label={`Remover ${anx.nome}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 text-[11px]"
            onClick={() => setVerHistorico((v) => !v)}
          >
            <History className="h-3 w-3 mr-1" /> Histórico ({acao.historico.length})
          </Button>
          {podeEditarSst && (
            <Button
              type="button"
              size="sm"
              className="h-7 text-[11px]"
              onClick={() =>
                onUpdate({
                  medidaPreventiva: medida,
                  responsavel,
                  prazo,
                  status,
                  evidenciaImplementacao: evidencia,
                  dataImplementacao: dataImpl,
                  verificacaoEficacia: eficacia,
                  justificativaCancelamento: justificativa,
                })
              }
            >
              Salvar ação
            </Button>
          )}
        </div>
      </div>

      {verHistorico && (
        <div className="border-t pt-2 space-y-1 text-[11px] text-muted-foreground">
          {acao.historico.map((h) => (
            <div key={h.id}>
              <span className="font-medium text-foreground">
                {new Date(h.data).toLocaleString("pt-BR")}
              </span>{" "}
              · {h.usuario} · <strong>{h.acao}:</strong> {h.detalhe}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
