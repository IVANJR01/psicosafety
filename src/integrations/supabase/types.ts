export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      _psicosafety_backup_profiles_20261215: {
        Row: {
          created_at: string | null;
          email: string | null;
          id: string | null;
          name: string | null;
          updated_at: string | null;
          whatsapp: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          email?: string | null;
          id?: string | null;
          name?: string | null;
          updated_at?: string | null;
          whatsapp?: string | null;
        };
        Update: {
          created_at?: string | null;
          email?: string | null;
          id?: string | null;
          name?: string | null;
          updated_at?: string | null;
          whatsapp?: string | null;
        };
        Relationships: [];
      };
      _psicosafety_backup_user_roles_20261215: {
        Row: {
          created_at: string | null;
          id: string | null;
          role: Database["public"]["Enums"]["app_role"] | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          id?: string | null;
          role?: Database["public"]["Enums"]["app_role"] | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string | null;
          id?: string | null;
          role?: Database["public"]["Enums"]["app_role"] | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      aep_avaliacao_campo: {
        Row: {
          ajustes_p: NonNullable<Json>;
          atualizado_em: string;
          atualizado_por: string | null;
          campanha_id: string | null;
          empresa_id: string;
          exposicao: string;
          expostos: number | null;
          ges_chave: string;
          id: string;
          medidas: string;
          perigos: NonNullable<Json>;
          processo: string;
        };
        ComputedFields: never;
        Insert: {
          ajustes_p?: NonNullable<Json>;
          atualizado_em?: string;
          atualizado_por?: string | null;
          campanha_id?: string | null;
          empresa_id: string;
          exposicao?: string;
          expostos?: number | null;
          ges_chave: string;
          id?: string;
          medidas?: string;
          perigos?: NonNullable<Json>;
          processo?: string;
        };
        Update: {
          ajustes_p?: NonNullable<Json>;
          atualizado_em?: string;
          atualizado_por?: string | null;
          campanha_id?: string | null;
          empresa_id?: string;
          exposicao?: string;
          expostos?: number | null;
          ges_chave?: string;
          id?: string;
          medidas?: string;
          perigos?: NonNullable<Json>;
          processo?: string;
        };
        Relationships: [
          {
            foreignKeyName: "aep_avaliacao_campo_campanha_id_fkey";
            columns: ["campanha_id"];
            isOneToOne: false;
            referencedRelation: "campanhas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "aep_avaliacao_campo_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
        ];
      };
      aep_plano_acao: {
        Row: {
          acompanhamento: string;
          afericao: string;
          atualizado_em: string;
          atualizado_por: string | null;
          campanha_id: string | null;
          empresa_id: string;
          ges_chave: string;
          id: string;
          medidas: string;
          perigo: string;
          prazo: string;
          responsavel: string;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          acompanhamento?: string;
          afericao?: string;
          atualizado_em?: string;
          atualizado_por?: string | null;
          campanha_id?: string | null;
          empresa_id: string;
          ges_chave: string;
          id?: string;
          medidas?: string;
          perigo: string;
          prazo?: string;
          responsavel?: string;
          status?: string;
        };
        Update: {
          acompanhamento?: string;
          afericao?: string;
          atualizado_em?: string;
          atualizado_por?: string | null;
          campanha_id?: string | null;
          empresa_id?: string;
          ges_chave?: string;
          id?: string;
          medidas?: string;
          perigo?: string;
          prazo?: string;
          responsavel?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "aep_plano_acao_campanha_id_fkey";
            columns: ["campanha_id"];
            isOneToOne: false;
            referencedRelation: "campanhas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "aep_plano_acao_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
        ];
      };
      app_secrets: {
        Row: {
          created_at: string;
          key: string;
          value: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          key: string;
          value: string;
        };
        Update: {
          created_at?: string;
          key?: string;
          value?: string;
        };
        Relationships: [];
      };
      assinaturas: {
        Row: {
          cancel_at: string | null;
          cancel_at_period_end: boolean;
          canceled_at: string | null;
          created_at: string;
          current_period_end: string | null;
          current_period_start: string | null;
          ended_at: string | null;
          modo: string;
          plan_id: string | null;
          sincronizado_em: string;
          status: string;
          stripe_customer_id: string;
          stripe_price_id: string | null;
          stripe_subscription_id: string;
          ultima_fatura_id: string | null;
          ultimo_pagamento_em: string | null;
          ultimo_pagamento_status: string | null;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          cancel_at?: string | null;
          cancel_at_period_end?: boolean;
          canceled_at?: string | null;
          created_at?: string;
          current_period_end?: string | null;
          current_period_start?: string | null;
          ended_at?: string | null;
          modo: string;
          plan_id?: string | null;
          sincronizado_em?: string;
          status: string;
          stripe_customer_id: string;
          stripe_price_id?: string | null;
          stripe_subscription_id: string;
          ultima_fatura_id?: string | null;
          ultimo_pagamento_em?: string | null;
          ultimo_pagamento_status?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          cancel_at?: string | null;
          cancel_at_period_end?: boolean;
          canceled_at?: string | null;
          created_at?: string;
          current_period_end?: string | null;
          current_period_start?: string | null;
          ended_at?: string | null;
          modo?: string;
          plan_id?: string | null;
          sincronizado_em?: string;
          status?: string;
          stripe_customer_id?: string;
          stripe_price_id?: string | null;
          stripe_subscription_id?: string;
          ultima_fatura_id?: string | null;
          ultimo_pagamento_em?: string | null;
          ultimo_pagamento_status?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assinaturas_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "plans";
            referencedColumns: ["id"];
          },
        ];
      };
      avaliacoes_ocupacionais: {
        Row: {
          acoes_plano: NonNullable<Json>;
          agente: string;
          anexos: NonNullable<Json>;
          atividade: string | null;
          campanha_id: string | null;
          condicoes_reais: string | null;
          consequencia: string;
          controles_avaliados: NonNullable<Json>;
          controles_existentes: string;
          created_at: string;
          created_by: string | null;
          data_avaliacao: string;
          decisao_tecnica: string | null;
          dim_id: string | null;
          duracao_exposicao: string | null;
          eficacia_controles: string | null;
          empresa_id: string;
          evidencia_detalhe: string | null;
          evidencias: NonNullable<Json>;
          fonte_circunstancia: string | null;
          fonte_identificacao: string | null;
          frequencia_exposicao: string | null;
          ges: string;
          historico: NonNullable<Json>;
          id: string;
          justificativa: string;
          local_trabalho: string | null;
          medidas_recomendadas: NonNullable<Json>;
          observacoes: string | null;
          origem_perigo: string;
          perigo: string;
          prob: number;
          prob_residual: number | null;
          prob_sem_controles: number | null;
          responsavel_nome: string;
          setor_nome: string | null;
          sev: number;
          sev_residual: number | null;
          status_avaliacao: string;
          trabalhadores_expostos: number | null;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          acoes_plano?: NonNullable<Json>;
          agente: string;
          anexos?: NonNullable<Json>;
          atividade?: string | null;
          campanha_id?: string | null;
          condicoes_reais?: string | null;
          consequencia: string;
          controles_avaliados?: NonNullable<Json>;
          controles_existentes?: string;
          created_at?: string;
          created_by?: string | null;
          data_avaliacao: string;
          decisao_tecnica?: string | null;
          dim_id?: string | null;
          duracao_exposicao?: string | null;
          eficacia_controles?: string | null;
          empresa_id: string;
          evidencia_detalhe?: string | null;
          evidencias?: NonNullable<Json>;
          fonte_circunstancia?: string | null;
          fonte_identificacao?: string | null;
          frequencia_exposicao?: string | null;
          ges: string;
          historico?: NonNullable<Json>;
          id?: string;
          justificativa?: string;
          local_trabalho?: string | null;
          medidas_recomendadas?: NonNullable<Json>;
          observacoes?: string | null;
          origem_perigo?: string;
          perigo: string;
          prob: number;
          prob_residual?: number | null;
          prob_sem_controles?: number | null;
          responsavel_nome: string;
          setor_nome?: string | null;
          sev: number;
          sev_residual?: number | null;
          status_avaliacao?: string;
          trabalhadores_expostos?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          acoes_plano?: NonNullable<Json>;
          agente?: string;
          anexos?: NonNullable<Json>;
          atividade?: string | null;
          campanha_id?: string | null;
          condicoes_reais?: string | null;
          consequencia?: string;
          controles_avaliados?: NonNullable<Json>;
          controles_existentes?: string;
          created_at?: string;
          created_by?: string | null;
          data_avaliacao?: string;
          decisao_tecnica?: string | null;
          dim_id?: string | null;
          duracao_exposicao?: string | null;
          eficacia_controles?: string | null;
          empresa_id?: string;
          evidencia_detalhe?: string | null;
          evidencias?: NonNullable<Json>;
          fonte_circunstancia?: string | null;
          fonte_identificacao?: string | null;
          frequencia_exposicao?: string | null;
          ges?: string;
          historico?: NonNullable<Json>;
          id?: string;
          justificativa?: string;
          local_trabalho?: string | null;
          medidas_recomendadas?: NonNullable<Json>;
          observacoes?: string | null;
          origem_perigo?: string;
          perigo?: string;
          prob?: number;
          prob_residual?: number | null;
          prob_sem_controles?: number | null;
          responsavel_nome?: string;
          setor_nome?: string | null;
          sev?: number;
          sev_residual?: number | null;
          status_avaliacao?: string;
          trabalhadores_expostos?: number | null;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "avaliacoes_ocupacionais_campanha_id_fkey";
            columns: ["campanha_id"];
            isOneToOne: false;
            referencedRelation: "campanhas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "avaliacoes_ocupacionais_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
        ];
      };
      campaign_sectors: {
        Row: {
          campaign_id: string;
          created_at: string;
          empresa_id: string;
          id: string;
          setor_id: string;
        };
        ComputedFields: never;
        Insert: {
          campaign_id: string;
          created_at?: string;
          empresa_id: string;
          id?: string;
          setor_id: string;
        };
        Update: {
          campaign_id?: string;
          created_at?: string;
          empresa_id?: string;
          id?: string;
          setor_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "campaign_sectors_campaign_id_fkey";
            columns: ["campaign_id"];
            isOneToOne: false;
            referencedRelation: "campanhas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_sectors_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campaign_sectors_setor_id_fkey";
            columns: ["setor_id"];
            isOneToOne: false;
            referencedRelation: "empresa_setores";
            referencedColumns: ["id"];
          },
        ];
      };
      campanhas: {
        Row: {
          ativa: boolean;
          campaign_type: Database["public"]["Enums"]["campaign_type"];
          codigo: string;
          created_at: string;
          empresa_id: string;
          fim: string | null;
          id: string;
          inicio: string;
          nome: string;
          notes: string | null;
          parent_campaign_id: string | null;
          scope_mode: Database["public"]["Enums"]["campaign_scope_mode"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          ativa?: boolean;
          campaign_type?: Database["public"]["Enums"]["campaign_type"];
          codigo: string;
          created_at?: string;
          empresa_id: string;
          fim?: string | null;
          id?: string;
          inicio?: string;
          nome: string;
          notes?: string | null;
          parent_campaign_id?: string | null;
          scope_mode?: Database["public"]["Enums"]["campaign_scope_mode"];
          updated_at?: string;
        };
        Update: {
          ativa?: boolean;
          campaign_type?: Database["public"]["Enums"]["campaign_type"];
          codigo?: string;
          created_at?: string;
          empresa_id?: string;
          fim?: string | null;
          id?: string;
          inicio?: string;
          nome?: string;
          notes?: string | null;
          parent_campaign_id?: string | null;
          scope_mode?: Database["public"]["Enums"]["campaign_scope_mode"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "campanhas_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "campanhas_parent_campaign_id_fkey";
            columns: ["parent_campaign_id"];
            isOneToOne: false;
            referencedRelation: "campanhas";
            referencedColumns: ["id"];
          },
        ];
      };
      config_cobranca: {
        Row: {
          atualizado_em: string;
          id: boolean;
          limites_ativos: boolean;
          modo_vigente: string;
        };
        Insert: {
          atualizado_em?: string;
          id?: boolean;
          limites_ativos?: boolean;
          modo_vigente?: string;
        };
        Update: {
          atualizado_em?: string;
          id?: boolean;
          limites_ativos?: boolean;
          modo_vigente?: string;
        };
        Relationships: [];
      };
      control_measures: {
        Row: {
          campanha_id: string | null;
          control_type: string;
          created_at: string;
          created_by: string | null;
          description: string;
          dominio: string | null;
          due_date: string | null;
          effectiveness_status: string;
          empresa_id: string;
          evidence_description: string | null;
          evidence_url: string | null;
          funcao_id: string | null;
          id: string;
          implementation_date: string | null;
          notes: string | null;
          perigo: string | null;
          responsible_name: string | null;
          risk_level_pgr: string | null;
          setor_id: string | null;
          status: string;
          updated_at: string;
          validated: boolean;
          validated_at: string | null;
          validated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          campanha_id?: string | null;
          control_type: string;
          created_at?: string;
          created_by?: string | null;
          description: string;
          dominio?: string | null;
          due_date?: string | null;
          effectiveness_status?: string;
          empresa_id: string;
          evidence_description?: string | null;
          evidence_url?: string | null;
          funcao_id?: string | null;
          id?: string;
          implementation_date?: string | null;
          notes?: string | null;
          perigo?: string | null;
          responsible_name?: string | null;
          risk_level_pgr?: string | null;
          setor_id?: string | null;
          status?: string;
          updated_at?: string;
          validated?: boolean;
          validated_at?: string | null;
          validated_by?: string | null;
        };
        Update: {
          campanha_id?: string | null;
          control_type?: string;
          created_at?: string;
          created_by?: string | null;
          description?: string;
          dominio?: string | null;
          due_date?: string | null;
          effectiveness_status?: string;
          empresa_id?: string;
          evidence_description?: string | null;
          evidence_url?: string | null;
          funcao_id?: string | null;
          id?: string;
          implementation_date?: string | null;
          notes?: string | null;
          perigo?: string | null;
          responsible_name?: string | null;
          risk_level_pgr?: string | null;
          setor_id?: string | null;
          status?: string;
          updated_at?: string;
          validated?: boolean;
          validated_at?: string | null;
          validated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "control_measures_campanha_id_fkey";
            columns: ["campanha_id"];
            isOneToOne: false;
            referencedRelation: "campanhas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "control_measures_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "control_measures_funcao_id_fkey";
            columns: ["funcao_id"];
            isOneToOne: false;
            referencedRelation: "empresa_funcoes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "control_measures_setor_id_fkey";
            columns: ["setor_id"];
            isOneToOne: false;
            referencedRelation: "empresa_setores";
            referencedColumns: ["id"];
          },
        ];
      };
      denuncia_acessos: {
        Row: {
          acao: string;
          created_at: string;
          denuncia_id: string;
          id: string;
          ip: string | null;
          user_agent: string | null;
          user_email: string | null;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          acao?: string;
          created_at?: string;
          denuncia_id: string;
          id?: string;
          ip?: string | null;
          user_agent?: string | null;
          user_email?: string | null;
          user_id?: string | null;
        };
        Update: {
          acao?: string;
          created_at?: string;
          denuncia_id?: string;
          id?: string;
          ip?: string | null;
          user_agent?: string | null;
          user_email?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      denuncias: {
        Row: {
          anonima: boolean;
          categoria: string;
          codigo_empresa: string | null;
          consulta_token: string;
          contato_denunciante: string | null;
          created_at: string;
          descricao: string;
          empresa_id: string | null;
          id: string;
          nome_denunciante: string | null;
          parecer: string | null;
          protocolo: string;
          setor: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          anonima?: boolean;
          categoria: string;
          codigo_empresa?: string | null;
          consulta_token: string;
          contato_denunciante?: string | null;
          created_at?: string;
          descricao: string;
          empresa_id?: string | null;
          id?: string;
          nome_denunciante?: string | null;
          parecer?: string | null;
          protocolo: string;
          setor?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          anonima?: boolean;
          categoria?: string;
          codigo_empresa?: string | null;
          consulta_token?: string;
          contato_denunciante?: string | null;
          created_at?: string;
          descricao?: string;
          empresa_id?: string | null;
          id?: string;
          nome_denunciante?: string | null;
          parecer?: string | null;
          protocolo?: string;
          setor?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "denuncias_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
        ];
      };
      empresa_funcoes: {
        Row: {
          created_at: string;
          empresa_id: string;
          id: string;
          nome: string;
          setor_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          empresa_id: string;
          id?: string;
          nome: string;
          setor_id?: string | null;
        };
        Update: {
          created_at?: string;
          empresa_id?: string;
          id?: string;
          nome?: string;
          setor_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "empresa_funcoes_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "empresa_funcoes_setor_id_fkey";
            columns: ["setor_id"];
            isOneToOne: false;
            referencedRelation: "empresa_setores";
            referencedColumns: ["id"];
          },
        ];
      };
      empresa_recovery_observations: {
        Row: {
          cargos_exibidos: number;
          created_at: string;
          data_cadastro_exibida: string;
          empresa_id: string;
          id: string;
          observacao: string;
          origem: string;
          setores_exibidos: number;
        };
        ComputedFields: never;
        Insert: {
          cargos_exibidos: number;
          created_at?: string;
          data_cadastro_exibida: string;
          empresa_id: string;
          id?: string;
          observacao: string;
          origem: string;
          setores_exibidos: number;
        };
        Update: {
          cargos_exibidos?: number;
          created_at?: string;
          data_cadastro_exibida?: string;
          empresa_id?: string;
          id?: string;
          observacao?: string;
          origem?: string;
          setores_exibidos?: number;
        };
        Relationships: [
          {
            foreignKeyName: "empresa_recovery_observations_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: true;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
        ];
      };
      empresa_setores: {
        Row: {
          created_at: string;
          empresa_id: string;
          ges: string | null;
          id: string;
          merged_at: string | null;
          merged_by: string | null;
          merged_into_sector_id: string | null;
          nome: string;
          num_trabalhadores: number | null;
          status: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          empresa_id: string;
          ges?: string | null;
          id?: string;
          merged_at?: string | null;
          merged_by?: string | null;
          merged_into_sector_id?: string | null;
          nome: string;
          num_trabalhadores?: number | null;
          status?: string;
        };
        Update: {
          created_at?: string;
          empresa_id?: string;
          ges?: string | null;
          id?: string;
          merged_at?: string | null;
          merged_by?: string | null;
          merged_into_sector_id?: string | null;
          nome?: string;
          num_trabalhadores?: number | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "empresa_setores_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "empresa_setores_merged_into_sector_id_fkey";
            columns: ["merged_into_sector_id"];
            isOneToOne: false;
            referencedRelation: "empresa_setores";
            referencedColumns: ["id"];
          },
        ];
      };
      empresas: {
        Row: {
          archived_at: string | null;
          cidade: string | null;
          cnae: string | null;
          cnpj: string | null;
          codigo: string;
          created_at: string;
          email: string | null;
          endereco: string | null;
          estado: string | null;
          grau_risco: string | null;
          id: string;
          logo_url: string | null;
          nome: string;
          num_trabalhadores: number | null;
          owner_user_id: string | null;
          razao_social: string | null;
          resp_formacao: string | null;
          resp_registro: string | null;
          responsavel_cargo: string | null;
          responsavel_nome: string | null;
          telefone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          cidade?: string | null;
          cnae?: string | null;
          cnpj?: string | null;
          codigo: string;
          created_at?: string;
          email?: string | null;
          endereco?: string | null;
          estado?: string | null;
          grau_risco?: string | null;
          id?: string;
          logo_url?: string | null;
          nome: string;
          num_trabalhadores?: number | null;
          owner_user_id?: string | null;
          razao_social?: string | null;
          resp_formacao?: string | null;
          resp_registro?: string | null;
          responsavel_cargo?: string | null;
          responsavel_nome?: string | null;
          telefone?: string | null;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          cidade?: string | null;
          cnae?: string | null;
          cnpj?: string | null;
          codigo?: string;
          created_at?: string;
          email?: string | null;
          endereco?: string | null;
          estado?: string | null;
          grau_risco?: string | null;
          id?: string;
          logo_url?: string | null;
          nome?: string;
          num_trabalhadores?: number | null;
          owner_user_id?: string | null;
          razao_social?: string | null;
          resp_formacao?: string | null;
          resp_registro?: string | null;
          responsavel_cargo?: string | null;
          responsavel_nome?: string | null;
          telefone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      ges_efetivos: {
        Row: {
          created_at: string;
          empresa_id: string;
          ges: string;
          id: string;
          num_trabalhadores: number;
          observacao: string | null;
          setor_id: string | null;
          setor_nome: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          empresa_id: string;
          ges: string;
          id?: string;
          num_trabalhadores: number;
          observacao?: string | null;
          setor_id?: string | null;
          setor_nome: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          empresa_id?: string;
          ges?: string;
          id?: string;
          num_trabalhadores?: number;
          observacao?: string | null;
          setor_id?: string | null;
          setor_nome?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ges_efetivos_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ges_efetivos_setor_id_fkey";
            columns: ["setor_id"];
            isOneToOne: false;
            referencedRelation: "empresa_setores";
            referencedColumns: ["id"];
          },
        ];
      };
      payments: {
        Row: {
          amount: number;
          created_at: string;
          days: number;
          failure_reason: string | null;
          id: string;
          iptv_password: string | null;
          iptv_username: string | null;
          paid_at: string | null;
          pix_copy_paste: string | null;
          pix_qrcode: string | null;
          pixup_transaction_id: string | null;
          plan: string;
          project: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          days: number;
          failure_reason?: string | null;
          id?: string;
          iptv_password?: string | null;
          iptv_username?: string | null;
          paid_at?: string | null;
          pix_copy_paste?: string | null;
          pix_qrcode?: string | null;
          pixup_transaction_id?: string | null;
          plan: string;
          project?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          days?: number;
          failure_reason?: string | null;
          id?: string;
          iptv_password?: string | null;
          iptv_username?: string | null;
          paid_at?: string | null;
          pix_copy_paste?: string | null;
          pix_qrcode?: string | null;
          pixup_transaction_id?: string | null;
          plan?: string;
          project?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      plan_stripe_prices: {
        Row: {
          ativo: boolean;
          created_at: string;
          id: string;
          intervalo: string;
          intervalo_qtd: number;
          modo: string;
          moeda: string;
          plan_id: string;
          stripe_price_id: string;
          stripe_product_id: string;
          valor_centavos: number;
        };
        ComputedFields: never;
        Insert: {
          ativo?: boolean;
          created_at?: string;
          id?: string;
          intervalo?: string;
          intervalo_qtd?: number;
          modo: string;
          moeda?: string;
          plan_id: string;
          stripe_price_id: string;
          stripe_product_id: string;
          valor_centavos: number;
        };
        Update: {
          ativo?: boolean;
          created_at?: string;
          id?: string;
          intervalo?: string;
          intervalo_qtd?: number;
          modo?: string;
          moeda?: string;
          plan_id?: string;
          stripe_price_id?: string;
          stripe_product_id?: string;
          valor_centavos?: number;
        };
        Relationships: [
          {
            foreignKeyName: "plan_stripe_prices_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "plans";
            referencedColumns: ["id"];
          },
        ];
      };
      plano_acao_medidas: {
        Row: {
          created_at: string;
          empresa_id: string;
          state: NonNullable<Json>;
          updated_at: string;
          updated_by: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          empresa_id: string;
          state?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Update: {
          created_at?: string;
          empresa_id?: string;
          state?: NonNullable<Json>;
          updated_at?: string;
          updated_by?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "plano_acao_medidas_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: true;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
        ];
      };
      plans: {
        Row: {
          ativo: boolean;
          created_at: string;
          id: string;
          max_avaliacoes: number;
          max_empresas: number;
          nome: string;
          preco_mensal: number;
          stripe_price_id: string | null;
          tipo: Database["public"]["Enums"]["account_type"];
        };
        ComputedFields: never;
        Insert: {
          ativo?: boolean;
          created_at?: string;
          id?: string;
          max_avaliacoes?: number;
          max_empresas?: number;
          nome: string;
          preco_mensal?: number;
          stripe_price_id?: string | null;
          tipo: Database["public"]["Enums"]["account_type"];
        };
        Update: {
          ativo?: boolean;
          created_at?: string;
          id?: string;
          max_avaliacoes?: number;
          max_empresas?: number;
          nome?: string;
          preco_mensal?: number;
          stripe_price_id?: string | null;
          tipo?: Database["public"]["Enums"]["account_type"];
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          account_type: Database["public"]["Enums"]["account_type"];
          created_at: string;
          display_name: string | null;
          email: string;
          empresa_id: string | null;
          id: string;
          name: string;
          plan_id: string | null;
          status: Database["public"]["Enums"]["profile_status"];
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          updated_at: string;
          user_id: string;
          whatsapp: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_type?: Database["public"]["Enums"]["account_type"];
          created_at?: string;
          display_name?: string | null;
          email: string;
          empresa_id?: string | null;
          id?: string;
          name?: string;
          plan_id?: string | null;
          status?: Database["public"]["Enums"]["profile_status"];
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          updated_at?: string;
          user_id: string;
          whatsapp?: string | null;
        };
        Update: {
          account_type?: Database["public"]["Enums"]["account_type"];
          created_at?: string;
          display_name?: string | null;
          email?: string;
          empresa_id?: string | null;
          id?: string;
          name?: string;
          plan_id?: string | null;
          status?: Database["public"]["Enums"]["profile_status"];
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          updated_at?: string;
          user_id?: string;
          whatsapp?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "profiles_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "plans";
            referencedColumns: ["id"];
          },
        ];
      };
      questionario_dimensoes: {
        Row: {
          ativo: boolean;
          created_at: string;
          descricao: string;
          id: string;
          ordem: number;
          slug: string;
          titulo: string;
          updated_at: string;
          versao_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          ativo?: boolean;
          created_at?: string;
          descricao?: string;
          id?: string;
          ordem?: number;
          slug: string;
          titulo: string;
          updated_at?: string;
          versao_id?: string | null;
        };
        Update: {
          ativo?: boolean;
          created_at?: string;
          descricao?: string;
          id?: string;
          ordem?: number;
          slug?: string;
          titulo?: string;
          updated_at?: string;
          versao_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "questionario_dimensoes_versao_id_fkey";
            columns: ["versao_id"];
            isOneToOne: false;
            referencedRelation: "questionario_versoes";
            referencedColumns: ["id"];
          },
        ];
      };
      questionario_opcoes: {
        Row: {
          created_at: string;
          id: string;
          ordem: number;
          pergunta_id: string;
          rotulo: string;
          valor: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          ordem?: number;
          pergunta_id: string;
          rotulo: string;
          valor: number;
        };
        Update: {
          created_at?: string;
          id?: string;
          ordem?: number;
          pergunta_id?: string;
          rotulo?: string;
          valor?: number;
        };
        Relationships: [
          {
            foreignKeyName: "questionario_opcoes_pergunta_id_fkey";
            columns: ["pergunta_id"];
            isOneToOne: false;
            referencedRelation: "questionario_perguntas";
            referencedColumns: ["id"];
          },
        ];
      };
      questionario_perguntas: {
        Row: {
          ativo: boolean;
          codigo: string;
          created_at: string;
          dimensao_id: string;
          escala: string;
          id: string;
          ordem: number;
          reverse: boolean;
          texto: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          ativo?: boolean;
          codigo: string;
          created_at?: string;
          dimensao_id: string;
          escala?: string;
          id?: string;
          ordem?: number;
          reverse?: boolean;
          texto: string;
          updated_at?: string;
        };
        Update: {
          ativo?: boolean;
          codigo?: string;
          created_at?: string;
          dimensao_id?: string;
          escala?: string;
          id?: string;
          ordem?: number;
          reverse?: boolean;
          texto?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "questionario_perguntas_dimensao_id_fkey";
            columns: ["dimensao_id"];
            isOneToOne: false;
            referencedRelation: "questionario_dimensoes";
            referencedColumns: ["id"];
          },
        ];
      };
      questionario_versoes: {
        Row: {
          codigo: string;
          created_at: string;
          descricao: string | null;
          id: string;
          nome: string;
          vigente: boolean;
        };
        ComputedFields: never;
        Insert: {
          codigo: string;
          created_at?: string;
          descricao?: string | null;
          id?: string;
          nome: string;
          vigente?: boolean;
        };
        Update: {
          codigo?: string;
          created_at?: string;
          descricao?: string | null;
          id?: string;
          nome?: string;
          vigente?: boolean;
        };
        Relationships: [];
      };
      respostas: {
        Row: {
          answers: NonNullable<Json>;
          campanha_id: string | null;
          codigo_empresa: string;
          created_at: string;
          empresa_id: string;
          funcao: string | null;
          id: string;
          nome_empresa: string;
          setor: string | null;
          versao_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          answers: NonNullable<Json>;
          campanha_id?: string | null;
          codigo_empresa: string;
          created_at?: string;
          empresa_id: string;
          funcao?: string | null;
          id?: string;
          nome_empresa: string;
          setor?: string | null;
          versao_id?: string | null;
        };
        Update: {
          answers?: NonNullable<Json>;
          campanha_id?: string | null;
          codigo_empresa?: string;
          created_at?: string;
          empresa_id?: string;
          funcao?: string | null;
          id?: string;
          nome_empresa?: string;
          setor?: string | null;
          versao_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "respostas_campanha_id_fkey";
            columns: ["campanha_id"];
            isOneToOne: false;
            referencedRelation: "campanhas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "respostas_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "respostas_versao_id_fkey";
            columns: ["versao_id"];
            isOneToOne: false;
            referencedRelation: "questionario_versoes";
            referencedColumns: ["id"];
          },
        ];
      };
      respostas_ocultacao_audit: {
        Row: {
          acao: string;
          admin_user_id: string;
          em: string;
          id: string;
          motivo: string;
          resposta_id: string;
        };
        ComputedFields: never;
        Insert: {
          acao: string;
          admin_user_id: string;
          em?: string;
          id?: string;
          motivo: string;
          resposta_id: string;
        };
        Update: {
          acao?: string;
          admin_user_id?: string;
          em?: string;
          id?: string;
          motivo?: string;
          resposta_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "respostas_ocultacao_audit_resposta_id_fkey";
            columns: ["resposta_id"];
            isOneToOne: false;
            referencedRelation: "respostas";
            referencedColumns: ["id"];
          },
        ];
      };
      respostas_ocultas: {
        Row: {
          motivo: string;
          ocultada_em: string;
          ocultada_por: string;
          resposta_id: string;
        };
        ComputedFields: never;
        Insert: {
          motivo: string;
          ocultada_em?: string;
          ocultada_por: string;
          resposta_id: string;
        };
        Update: {
          motivo?: string;
          ocultada_em?: string;
          ocultada_por?: string;
          resposta_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "respostas_ocultas_resposta_id_fkey";
            columns: ["resposta_id"];
            isOneToOne: true;
            referencedRelation: "respostas";
            referencedColumns: ["id"];
          },
        ];
      };
      setor_merge_history: {
        Row: {
          actor_user_id: string | null;
          created_at: string;
          destino_ges: string | null;
          destino_nome: string;
          destino_setor_id: string;
          empresa_id: string;
          id: string;
          message: string;
          origem_ges: string | null;
          origem_nome: string;
          origem_setor_id: string;
          summary: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          actor_user_id?: string | null;
          created_at?: string;
          destino_ges?: string | null;
          destino_nome: string;
          destino_setor_id: string;
          empresa_id: string;
          id?: string;
          message: string;
          origem_ges?: string | null;
          origem_nome: string;
          origem_setor_id: string;
          summary?: NonNullable<Json>;
        };
        Update: {
          actor_user_id?: string | null;
          created_at?: string;
          destino_ges?: string | null;
          destino_nome?: string;
          destino_setor_id?: string;
          empresa_id?: string;
          id?: string;
          message?: string;
          origem_ges?: string | null;
          origem_nome?: string;
          origem_setor_id?: string;
          summary?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "setor_merge_history_destino_setor_id_fkey";
            columns: ["destino_setor_id"];
            isOneToOne: false;
            referencedRelation: "empresa_setores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "setor_merge_history_empresa_id_fkey";
            columns: ["empresa_id"];
            isOneToOne: false;
            referencedRelation: "empresas";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "setor_merge_history_origem_setor_id_fkey";
            columns: ["origem_setor_id"];
            isOneToOne: false;
            referencedRelation: "empresa_setores";
            referencedColumns: ["id"];
          },
        ];
      };
      stripe_clientes: {
        Row: {
          created_at: string;
          modo: string;
          stripe_customer_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          modo: string;
          stripe_customer_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          modo?: string;
          stripe_customer_id?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      stripe_events: {
        Row: {
          event_type: string;
          id: string;
          modo: string | null;
          motivo: string | null;
          objeto_id: string | null;
          processed_at: string;
          recebido_em: string;
          status: string;
          stripe_criado_em: string | null;
          tentativas: number;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          event_type: string;
          id: string;
          modo?: string | null;
          motivo?: string | null;
          objeto_id?: string | null;
          processed_at?: string;
          recebido_em?: string;
          status?: string;
          stripe_criado_em?: string | null;
          tentativas?: number;
          user_id?: string | null;
        };
        Update: {
          event_type?: string;
          id?: string;
          modo?: string | null;
          motivo?: string | null;
          objeto_id?: string | null;
          processed_at?: string;
          recebido_em?: string;
          status?: string;
          stripe_criado_em?: string | null;
          tentativas?: number;
          user_id?: string | null;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          created_at: string;
          dns: string;
          expires_at: string;
          id: string;
          password: string;
          project: string;
          status: string;
          updated_at: string;
          user_id: string;
          username: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          dns: string;
          expires_at: string;
          id?: string;
          password: string;
          project?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
          username: string;
        };
        Update: {
          created_at?: string;
          dns?: string;
          expires_at?: string;
          id?: string;
          password?: string;
          project?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
          username?: string;
        };
        Relationships: [];
      };
      test_leads: {
        Row: {
          created_at: string;
          device: string;
          email: string;
          expired_at: string | null;
          expires_at: string | null;
          id: string;
          name: string;
          password: string;
          project: string;
          username: string;
          whatsapp: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          device: string;
          email: string;
          expired_at?: string | null;
          expires_at?: string | null;
          id?: string;
          name: string;
          password: string;
          project?: string;
          username: string;
          whatsapp: string;
        };
        Update: {
          created_at?: string;
          device?: string;
          email?: string;
          expired_at?: string | null;
          expires_at?: string | null;
          id?: string;
          name?: string;
          password?: string;
          project?: string;
          username?: string;
          whatsapp?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      xpremium_access: {
        Row: {
          created_at: string;
          expires_at: string;
          granted_by: string | null;
          id: string;
          note: string | null;
          project: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at: string;
          granted_by?: string | null;
          id?: string;
          note?: string | null;
          project?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          granted_by?: string | null;
          id?: string;
          note?: string | null;
          project?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      _get_secret: { Args: { p_key: string }; Returns: string };
      admin_set_user_plan: {
        Args: { p_plan_id: string; p_user_id: string };
        Returns: undefined;
      };
      admin_set_user_status: {
        Args: {
          p_status: Database["public"]["Enums"]["profile_status"];
          p_user_id: string;
        };
        Returns: undefined;
      };
      arquivar_empresa: { Args: { p_codigo: string }; Returns: boolean };
      assinatura_paga_vigente: {
        Args: { _modo?: string; _user_id: string };
        Returns: boolean;
      };
      atualizar_funcao_resposta: {
        Args: { p_funcao: string; p_id: string };
        Returns: undefined;
      };
      atualizar_setor_resposta: {
        Args: { p_funcao?: string; p_id: string; p_setor: string };
        Returns: undefined;
      };
      consultar_denuncia_publica: {
        Args: { p_protocolo: string; p_token: string };
        Returns: {
          categoria: string;
          created_at: string;
          descricao: string;
          parecer: string;
          protocolo: string;
          setor: string;
          status: string;
          updated_at: string;
        }[];
      };
      current_account_type: {
        Args: Record<PropertyKey, never>;
        Returns: Database["public"]["Enums"]["account_type"];
      };
      current_profile_status: {
        Args: Record<PropertyKey, never>;
        Returns: Database["public"]["Enums"]["profile_status"];
      };
      current_user_empresa_id: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      current_user_plan: {
        Args: Record<PropertyKey, never>;
        Returns: {
          max_avaliacoes: number;
          max_empresas: number;
          nome: string;
          plan_id: string;
          preco_mensal: number;
          tipo: Database["public"]["Enums"]["account_type"];
        }[];
      };
      entitlement_da_conta: { Args: { _user_id: string }; Returns: Json };
      gerar_link_assinado: {
        Args: { p_codigo: string; p_validade_dias?: number };
        Returns: {
          exp: number;
          sig: string;
        }[];
      };
      get_empresa_publica: { Args: { p_codigo: string }; Returns: Json };
      has_active_xpremium_access: {
        Args: { _user_id: string };
        Returns: boolean;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      inserir_resposta_admin: {
        Args: {
          p_answers: Json;
          p_codigo: string;
          p_created_at?: string;
          p_funcao: string;
          p_setor: string;
        };
        Returns: string;
      };
      normalize_cargo_nome: { Args: { p: string }; Returns: string };
      ocultar_resposta_auditada: {
        Args: {
          p_admin_user_id: string;
          p_empresa_id: string;
          p_motivo: string;
          p_resposta_id: string;
        };
        Returns: Json;
      };
      preview_unificar_setores: {
        Args: { p_destino: string; p_origem: string };
        Returns: Json;
      };
      reexibir_resposta_auditada: {
        Args: {
          p_admin_user_id: string;
          p_motivo: string;
          p_resposta_id: string;
        };
        Returns: Json;
      };
      registrar_acesso_denuncia: {
        Args: {
          p_acao?: string;
          p_denuncia_id: string;
          p_ip?: string;
          p_user_agent?: string;
        };
        Returns: undefined;
      };
      submeter_denuncia_publica: {
        Args: {
          p_anonima?: boolean;
          p_categoria: string;
          p_codigo_empresa: string;
          p_contato?: string;
          p_descricao: string;
          p_nome?: string;
          p_setor?: string;
        };
        Returns: {
          consulta_token: string;
          protocolo: string;
        }[];
      };
      submeter_resposta_assinada: {
        Args: {
          p_answers: Json;
          p_codigo: string;
          p_exp: number;
          p_funcao: string;
          p_setor: string;
          p_sig: string;
        };
        Returns: string;
      };
      submeter_resposta_campanha: {
        Args: {
          p_answers: Json;
          p_codigo: string;
          p_funcao: string;
          p_setor: string;
        };
        Returns: string;
      };
      submeter_resposta_publica: {
        Args: {
          p_answers: Json;
          p_codigo: string;
          p_exp?: number;
          p_funcao: string;
          p_setor: string;
        };
        Returns: string;
      };
      unificar_setores: {
        Args: { p_destino: string; p_origem: string };
        Returns: Json;
      };
    };
    Enums: {
      account_type: "admin" | "consultor" | "empresa_direta";
      app_role:
        "admin" | "client" | "gestor" | "empresa" | "tecnico" | "visualizador" | "consultor";
      campaign_scope_mode: "all_sectors" | "selected_sectors";
      campaign_type: "general" | "sector_reassessment" | "complementary";
      profile_status: "pending" | "active" | "blocked";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      account_type: ["admin", "consultor", "empresa_direta"],
      app_role: ["admin", "client", "gestor", "empresa", "tecnico", "visualizador", "consultor"],
      campaign_scope_mode: ["all_sectors", "selected_sectors"],
      campaign_type: ["general", "sector_reassessment", "complementary"],
      profile_status: ["pending", "active", "blocked"],
    },
  },
} as const;
