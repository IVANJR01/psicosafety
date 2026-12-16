import { describe, expect, it } from "vitest";
import {
  fetchAllPaginado,
  filtroRespostasEmpresasPostgrest,
} from "@/lib/supabase-paginacao";

describe("paginação determinística (> 1.000 linhas) e suporte a vínculos órfãos", () => {
  it("pagina lotes de 1.000 linhas com empates em created_at sem omissão nem duplicidade", async () => {
    const mesmoTimestamp = "2026-12-09T12:00:00.000Z";
    const banco = Array.from({ length: 2350 }, (_, i) => ({
      id: `resp-${String(i).padStart(4, "0")}`,
      created_at: mesmoTimestamp,
      empresa_id: i < 2000 ? "emp-1" : null,
      codigo_empresa: "MGH01",
    }));
    // Simula ordenação determinística (created_at desc, id desc)
    const ordenado = [...banco].sort((a, b) => b.id.localeCompare(a.id));

    const rangesChamados: Array<[number, number]> = [];
    const resultado = await fetchAllPaginado(async (from, to) => {
      rangesChamados.push([from, to]);
      // Simula um item duplicado na borda entre lote 1 e 2 por inserção concorrente
      if (from === 1000) {
        return {
          data: [ordenado[999], ...ordenado.slice(1000, 1999)],
          error: null,
        };
      }
      if (from === 2000) {
        return {
          data: ordenado.slice(1999, 3000),
          error: null,
        };
      }
      return { data: ordenado.slice(from, to + 1), error: null };
    }, 1000);

    expect(rangesChamados).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(resultado).toHaveLength(2350);
    expect(new Set(resultado.map((r) => r.id)).size).toBe(2350);
    // Verifica que registros com empresa_id null também vieram no conjunto
    expect(resultado.filter((r) => r.empresa_id === null)).toHaveLength(350);
  });

  it("propaga erro se qualquer lote da paginação falhar", async () => {
    await expect(
      fetchAllPaginado(async (from) => {
        if (from === 1000) {
          return { data: null, error: new Error("timeout na segunda página") };
        }
        return {
          data: Array.from({ length: 1000 }, (_, i) => ({ id: `r-${i}` })),
          error: null,
        };
      }, 1000),
    ).rejects.toThrow("timeout na segunda página");
  });

  it("gera filtro PostgREST contemplando empresa_id e órfãos (empresa_id IS NULL + codigo_empresa)", () => {
    expect(filtroRespostasEmpresasPostgrest([])).toBeNull();
    expect(
      filtroRespostasEmpresasPostgrest([{ id: "uuid-1", codigo: "MGH01" }]),
    ).toBe('empresa_id.eq.uuid-1,and(empresa_id.is.null,codigo_empresa.eq."MGH01")');
    expect(
      filtroRespostasEmpresasPostgrest([
        { id: "uuid-1", codigo: "EMP01" },
        { id: "uuid-2", codigo: "EMP02" },
      ]),
    ).toBe(
      'empresa_id.in.(uuid-1,uuid-2),and(empresa_id.is.null,codigo_empresa.in.("EMP01","EMP02"))',
    );
    expect(filtroRespostasEmpresasPostgrest([{ id: "uuid-1", codigo: "" }])).toBe(
      "empresa_id.eq.uuid-1",
    );
  });
});
