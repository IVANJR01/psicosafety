import { supabase } from "@/integrations/supabase/client";

export const EVIDENCIAS_BUCKET = "evidencias-sst";
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_FALLBACK_DATAURL_BYTES = 750 * 1024;

export type AnexoUploadResult = {
  id: string;
  nome: string;
  tipo: string;
  tamanhoBytes: number;
  dataUrl: string;
  storageBucket?: string;
  storagePath?: string;
  adicionadoEm: string;
  viaStorage: boolean;
};

function genAnexoId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `anx_${crypto.randomUUID()}`;
  }
  return `anx_${Date.now()}`;
}

function sanitizarNomeArquivo(nome: string): string {
  return (nome || "anexo")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 80);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo selecionado."));
    reader.readAsDataURL(file);
  });
}

function isBucketAusenteOuIndisponivel(err: any): boolean {
  const msg = String(err?.message ?? "");
  const status = Number(err?.statusCode ?? err?.status ?? 0);
  return (
    status === 404 ||
    /bucket not found/i.test(msg) ||
    /row-level security/i.test(msg) ||
    /the resource was not found/i.test(msg)
  );
}

/**
 * Envia evidência SST ao bucket privado `evidencias-sst` no Supabase Storage
 * (path `<empresaId>/<escopo>/<timestamp>_<arquivo>`), evitando inflar JSON/PostgreSQL
 * e `localStorage` com base64. Se o bucket ainda não existir no ambiente antes da
 * migration, recorre ao fallback DataURL limitado a 750 KB.
 */
export async function uploadAnexoEvidencia(params: {
  empresaId: string;
  escopo: "campo" | "plano";
  file: File;
}): Promise<AnexoUploadResult> {
  const { empresaId, escopo, file } = params;
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Arquivo acima do limite de 5 MB.");
  }

  const adicionadoEm = new Date().toISOString();
  const safeName = sanitizarNomeArquivo(file.name);
  const path = `${empresaId}/${escopo}/${Date.now()}_${safeName}`;

  if (empresaId && !empresaId.startsWith("mock")) {
    try {
      const { error } = await supabase.storage.from(EVIDENCIAS_BUCKET).upload(path, file, {
        contentType: file.type || "application/octet-stream",
        upsert: false,
      });
      if (!error) {
        return {
          id: genAnexoId(),
          nome: file.name,
          tipo: file.type || "application/octet-stream",
          tamanhoBytes: file.size,
          dataUrl: "",
          storageBucket: EVIDENCIAS_BUCKET,
          storagePath: path,
          adicionadoEm,
          viaStorage: true,
        };
      }
      if (!isBucketAusenteOuIndisponivel(error)) {
        throw error;
      }
    } catch (err: any) {
      if (!isBucketAusenteOuIndisponivel(err)) {
        throw err;
      }
    }
  }

  if (file.size > MAX_FALLBACK_DATAURL_BYTES) {
    throw new Error(
      "Bucket de evidências ainda não habilitado neste banco; reduza o arquivo para até 750 KB ou aplique a migration de Storage.",
    );
  }

  const dataUrl = await readFileAsDataUrl(file);
  return {
    id: genAnexoId(),
    nome: file.name,
    tipo: file.type || "application/octet-stream",
    tamanhoBytes: file.size,
    dataUrl,
    adicionadoEm,
    viaStorage: false,
  };
}

/**
 * Gera URL assinada temporária para anexos no Storage privado ou baixa DataURL legado.
 */
export async function abrirAnexoEvidencia(anexo: {
  nome: string;
  dataUrl?: string;
  storageBucket?: string;
  storagePath?: string;
}): Promise<void> {
  let href = anexo.dataUrl || "";
  if (anexo.storagePath) {
    const bucket = anexo.storageBucket || EVIDENCIAS_BUCKET;
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(anexo.storagePath, 300);
    if (error || !data?.signedUrl) {
      throw new Error(error?.message ?? "Não foi possível abrir o anexo no Storage.");
    }
    href = data.signedUrl;
  }
  if (!href) {
    throw new Error("Anexo sem conteúdo disponível.");
  }
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  if (href.startsWith("data:")) {
    a.download = anexo.nome;
  }
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
