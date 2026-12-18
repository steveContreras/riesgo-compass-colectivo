export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      action_plan_updates: {
        Row: {
          changed_by: string
          changed_by_name: string | null
          created_at: string
          due_date: string
          id: string
          note: string | null
          plan_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          changed_by: string
          changed_by_name?: string | null
          created_at?: string
          due_date: string
          id?: string
          note?: string | null
          plan_id: string
          status: string
        }
        Update: {
          changed_by?: string
          changed_by_name?: string | null
          created_at?: string
          due_date?: string
          id?: string
          note?: string | null
          plan_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_plan_updates_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "action_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      action_plans: {
        Row: {
          completed_at: string | null
          control_id: string | null
          control_text: string | null
          created_at: string
          created_by: string
          description: string
          due_date: string
          id: string
          organization_id: string
          responsible_id: string
          responsible_name: string | null
          risk_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          control_id?: string | null
          control_text?: string | null
          created_at?: string
          created_by: string
          description: string
          due_date: string
          id?: string
          organization_id?: string
          responsible_id: string
          responsible_name?: string | null
          risk_id: string
          status?: string
        }
        Update: {
          completed_at?: string | null
          control_id?: string | null
          control_text?: string | null
          created_at?: string
          created_by?: string
          description?: string
          due_date?: string
          id?: string
          organization_id?: string
          responsible_id?: string
          responsible_name?: string | null
          risk_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_plans_control_id_fkey"
            columns: ["control_id"]
            isOneToOne: false
            referencedRelation: "controls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_plans_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_plans_risk_id_fkey"
            columns: ["risk_id"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          home_organization_id: string | null
          id: boolean
        }
        ComputedFields: never
        Insert: {
          home_organization_id?: string | null
          id?: boolean
        }
        Update: {
          home_organization_id?: string | null
          id?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "app_settings_home_organization_id_fkey"
            columns: ["home_organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      areas: {
        Row: {
          active: boolean
          created_at: string
          id: string
          management_unit_id: string | null
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          management_unit_id?: string | null
          name: string
          organization_id?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          management_unit_id?: string | null
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "areas_management_unit_id_fkey"
            columns: ["management_unit_id"]
            isOneToOne: false
            referencedRelation: "management_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "areas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_lines: {
        Row: {
          active: boolean
          description: string | null
          id: string
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          description?: string | null
          id?: string
          name: string
          organization_id?: string
        }
        Update: {
          active?: boolean
          description?: string | null
          id?: string
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_lines_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          active: boolean
          created_at: string
          id: string
          is_default: boolean
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          organization_id?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "companies_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      controls: {
        Row: {
          active: boolean
          annual_cost: number | null
          code: string | null
          created_at: string
          created_by: string | null
          d_ejecucion: number
          d_evidencia: number
          d_finalidad: number
          d_frecuencia: number
          d_mejora: number
          d_responsable: number
          description: string
          design: number
          e_diseno: boolean
          e_eventos: boolean
          e_evidencia: boolean
          effectiveness: number
          id: string
          management_unit_id: string | null
          mit_impact: number
          mit_probability: number
          name: string
          organization_id: string | null
          risk_id: string | null
          supervisor: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          annual_cost?: number | null
          code?: string | null
          created_at?: string
          created_by?: string | null
          d_ejecucion?: number
          d_evidencia?: number
          d_finalidad?: number
          d_frecuencia?: number
          d_mejora?: number
          d_responsable?: number
          description?: string
          design?: number
          e_diseno?: boolean
          e_eventos?: boolean
          e_evidencia?: boolean
          effectiveness?: number
          id?: string
          management_unit_id?: string | null
          mit_impact?: number
          mit_probability?: number
          name?: string
          organization_id?: string | null
          risk_id?: string | null
          supervisor?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          annual_cost?: number | null
          code?: string | null
          created_at?: string
          created_by?: string | null
          d_ejecucion?: number
          d_evidencia?: number
          d_finalidad?: number
          d_frecuencia?: number
          d_mejora?: number
          d_responsable?: number
          description?: string
          design?: number
          e_diseno?: boolean
          e_eventos?: boolean
          e_evidencia?: boolean
          effectiveness?: number
          id?: string
          management_unit_id?: string | null
          mit_impact?: number
          mit_probability?: number
          name?: string
          organization_id?: string | null
          risk_id?: string | null
          supervisor?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "controls_management_unit_id_fkey"
            columns: ["management_unit_id"]
            isOneToOne: false
            referencedRelation: "management_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "controls_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "controls_risk_id_fkey"
            columns: ["risk_id"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
        ]
      }
      event_types: {
        Row: {
          active: boolean
          code: string
          id: string
          level: number
          name: string
          organization_id: string
          parent_category_id: string | null
          parent_id: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          id?: string
          level: number
          name: string
          organization_id?: string
          parent_category_id?: string | null
          parent_id?: string | null
        }
        Update: {
          active?: boolean
          code?: string
          id?: string
          level?: number
          name?: string
          organization_id?: string
          parent_category_id?: string | null
          parent_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_types_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_types_parent_category_id_fkey"
            columns: ["parent_category_id"]
            isOneToOne: false
            referencedRelation: "risk_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_types_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "event_types"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          area_id: string | null
          assigned_at: string | null
          assigned_name: string | null
          assigned_to: string | null
          category_id: string | null
          created_at: string
          description: string
          event_type_id: string | null
          id: string
          loss_amount: number
          occurred_on: string
          organization_id: string
          reported_by: string
          review_note: string | null
          review_outcome: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          risk_id: string | null
        }
        ComputedFields: never
        Insert: {
          area_id?: string | null
          assigned_at?: string | null
          assigned_name?: string | null
          assigned_to?: string | null
          category_id?: string | null
          created_at?: string
          description: string
          event_type_id?: string | null
          id?: string
          loss_amount?: number
          occurred_on?: string
          organization_id?: string
          reported_by: string
          review_note?: string | null
          review_outcome?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          risk_id?: string | null
        }
        Update: {
          area_id?: string | null
          assigned_at?: string | null
          assigned_name?: string | null
          assigned_to?: string | null
          category_id?: string | null
          created_at?: string
          description?: string
          event_type_id?: string | null
          id?: string
          loss_amount?: number
          occurred_on?: string
          organization_id?: string
          reported_by?: string
          review_note?: string | null
          review_outcome?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          risk_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "events_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "risk_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_event_type_id_fkey"
            columns: ["event_type_id"]
            isOneToOne: false
            referencedRelation: "event_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_risk_id_fkey"
            columns: ["risk_id"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
        ]
      }
      impact_categories: {
        Row: {
          id: string
          name: NonNullable<Json>
          organization_id: string
          sort_order: number
          weight: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: NonNullable<Json>
          organization_id?: string
          sort_order?: number
          weight?: number
        }
        Update: {
          id?: string
          name?: NonNullable<Json>
          organization_id?: string
          sort_order?: number
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "impact_categories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      import_mappings: {
        Row: {
          id: string
          kind: string
          organization_id: string
          source: string
          source_key: string
          target_id: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          kind: string
          organization_id: string
          source: string
          source_key: string
          target_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: string
          kind?: string
          organization_id?: string
          source?: string
          source_key?: string
          target_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "import_mappings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      management_units: {
        Row: {
          active: boolean
          code: string | null
          company_id: string | null
          created_at: string
          id: string
          name: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          name: string
          organization_id?: string
        }
        Update: {
          active?: boolean
          code?: string | null
          company_id?: string | null
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "management_units_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "management_units_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      matrix_imports: {
        Row: {
          created_at: string
          created_by: string
          created_by_name: string | null
          file_name: string
          id: string
          organization_id: string
          summary: NonNullable<Json>
          undo: NonNullable<Json>
          undone_at: string | null
          undone_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          created_by_name?: string | null
          file_name: string
          id?: string
          organization_id: string
          summary?: NonNullable<Json>
          undo?: NonNullable<Json>
          undone_at?: string | null
          undone_by_name?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          created_by_name?: string | null
          file_name?: string
          id?: string
          organization_id?: string
          summary?: NonNullable<Json>
          undo?: NonNullable<Json>
          undone_at?: string | null
          undone_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "matrix_imports_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          event_id: string | null
          id: string
          kind: string
          message: string
          read: boolean
          risk_id: string | null
          taken_by_name: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id?: string | null
          id?: string
          kind: string
          message: string
          read?: boolean
          risk_id?: string | null
          taken_by_name?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          event_id?: string | null
          id?: string
          kind?: string
          message?: string
          read?: boolean
          risk_id?: string | null
          taken_by_name?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_risk_id_fkey"
            columns: ["risk_id"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_invitations: {
        Row: {
          accepted_at: string | null
          area_id: string | null
          created_at: string
          email: string
          id: string
          invited_by: string | null
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          area_id?: string | null
          created_at?: string
          email: string
          id?: string
          invited_by?: string | null
          organization_id: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          accepted_at?: string | null
          area_id?: string | null
          created_at?: string
          email?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "organization_invitations_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          area_id: string | null
          created_at: string
          id: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          area_id?: string | null
          created_at?: string
          id?: string
          organization_id: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          area_id?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          template: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          template?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          template?: string
        }
        Relationships: []
      }
      processes: {
        Row: {
          active: boolean
          area_id: string | null
          code: string | null
          created_at: string
          id: string
          management_unit_id: string | null
          name: string
          old_code: string | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          area_id?: string | null
          code?: string | null
          created_at?: string
          id?: string
          management_unit_id?: string | null
          name: string
          old_code?: string | null
          organization_id?: string
        }
        Update: {
          active?: boolean
          area_id?: string | null
          code?: string | null
          created_at?: string
          id?: string
          management_unit_id?: string | null
          name?: string
          old_code?: string | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "processes_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "processes_management_unit_id_fkey"
            columns: ["management_unit_id"]
            isOneToOne: false
            referencedRelation: "management_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "processes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          area_id: string | null
          created_at: string
          current_org_id: string | null
          email: string | null
          full_name: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          area_id?: string | null
          created_at?: string
          current_org_id?: string | null
          email?: string | null
          full_name?: string | null
          id: string
        }
        Update: {
          area_id?: string | null
          created_at?: string
          current_org_id?: string | null
          email?: string | null
          full_name?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_current_org_id_fkey"
            columns: ["current_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_categories: {
        Row: {
          id: string
          name: NonNullable<Json>
          organization_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          name: NonNullable<Json>
          organization_id?: string
          sort_order?: number
        }
        Update: {
          id?: string
          name?: NonNullable<Json>
          organization_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "risk_categories_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_changes: {
        Row: {
          changed_by: string
          changed_by_name: string | null
          created_at: string
          details: NonNullable<Json>
          id: string
          reason: string
          risk_id: string
          snapshot: Json | null
          summary: string
        }
        ComputedFields: never
        Insert: {
          changed_by: string
          changed_by_name?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          reason: string
          risk_id: string
          snapshot?: Json | null
          summary?: string
        }
        Update: {
          changed_by?: string
          changed_by_name?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          reason?: string
          risk_id?: string
          snapshot?: Json | null
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "risk_changes_risk_id_fkey"
            columns: ["risk_id"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_controls: {
        Row: {
          cdc_f_saved: number | null
          cdc_i_saved: number | null
          control_id: string
          created_at: string
          risk_id: string
        }
        ComputedFields: never
        Insert: {
          cdc_f_saved?: number | null
          cdc_i_saved?: number | null
          control_id: string
          created_at?: string
          risk_id: string
        }
        Update: {
          cdc_f_saved?: number | null
          cdc_i_saved?: number | null
          control_id?: string
          created_at?: string
          risk_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "risk_controls_control_id_fkey"
            columns: ["control_id"]
            isOneToOne: false
            referencedRelation: "controls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_controls_risk_id_fkey"
            columns: ["risk_id"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_factors: {
        Row: {
          active: boolean
          id: string
          name: string
          organization_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          id?: string
          name: string
          organization_id?: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          id?: string
          name?: string
          organization_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "risk_factors_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_processes: {
        Row: {
          process_id: string
          risk_id: string
        }
        ComputedFields: never
        Insert: {
          process_id: string
          risk_id: string
        }
        Update: {
          process_id?: string
          risk_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "risk_processes_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risk_processes_risk_id_fkey"
            columns: ["risk_id"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
        ]
      }
      risk_types: {
        Row: {
          active: boolean
          code_prefix: string | null
          id: string
          name: NonNullable<Json>
          organization_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code_prefix?: string | null
          id?: string
          name: NonNullable<Json>
          organization_id?: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          code_prefix?: string | null
          id?: string
          name?: NonNullable<Json>
          organization_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "risk_types_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      risks: {
        Row: {
          activity: string
          archive_reason: string | null
          archived_at: string | null
          area_id: string | null
          assigned_at: string | null
          assigned_name: string | null
          assigned_to: string | null
          business_line_id: string | null
          category_id: string | null
          cause: string
          change_reason: string | null
          code: number | null
          consequence: string
          created_at: string
          created_by: string
          event_type_id: string | null
          external_code: string | null
          factor_id: string | null
          id: string
          impacts: NonNullable<Json>
          import_source: Json | null
          management_unit_id: string | null
          merged_into: string | null
          needs_review: boolean
          organization_id: string
          probability: number
          process_id: string | null
          risk: string
          risk_type_id: string | null
          status: Database["public"]["Enums"]["risk_status"]
          treatment: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activity?: string
          archive_reason?: string | null
          archived_at?: string | null
          area_id?: string | null
          assigned_at?: string | null
          assigned_name?: string | null
          assigned_to?: string | null
          business_line_id?: string | null
          category_id?: string | null
          cause?: string
          change_reason?: string | null
          code?: number | null
          consequence?: string
          created_at?: string
          created_by: string
          event_type_id?: string | null
          external_code?: string | null
          factor_id?: string | null
          id?: string
          impacts?: NonNullable<Json>
          import_source?: Json | null
          management_unit_id?: string | null
          merged_into?: string | null
          needs_review?: boolean
          organization_id?: string
          probability?: number
          process_id?: string | null
          risk?: string
          risk_type_id?: string | null
          status?: Database["public"]["Enums"]["risk_status"]
          treatment?: string | null
          updated_at?: string
        }
        Update: {
          activity?: string
          archive_reason?: string | null
          archived_at?: string | null
          area_id?: string | null
          assigned_at?: string | null
          assigned_name?: string | null
          assigned_to?: string | null
          business_line_id?: string | null
          category_id?: string | null
          cause?: string
          change_reason?: string | null
          code?: number | null
          consequence?: string
          created_at?: string
          created_by?: string
          event_type_id?: string | null
          external_code?: string | null
          factor_id?: string | null
          id?: string
          impacts?: NonNullable<Json>
          import_source?: Json | null
          management_unit_id?: string | null
          merged_into?: string | null
          needs_review?: boolean
          organization_id?: string
          probability?: number
          process_id?: string | null
          risk?: string
          risk_type_id?: string | null
          status?: Database["public"]["Enums"]["risk_status"]
          treatment?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "risks_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_business_line_id_fkey"
            columns: ["business_line_id"]
            isOneToOne: false
            referencedRelation: "business_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "risk_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_event_type_id_fkey"
            columns: ["event_type_id"]
            isOneToOne: false
            referencedRelation: "event_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_factor_id_fkey"
            columns: ["factor_id"]
            isOneToOne: false
            referencedRelation: "risk_factors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_management_unit_id_fkey"
            columns: ["management_unit_id"]
            isOneToOne: false
            referencedRelation: "management_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_merged_into_fkey"
            columns: ["merged_into"]
            isOneToOne: false
            referencedRelation: "risks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "risks_risk_type_id_fkey"
            columns: ["risk_type_id"]
            isOneToOne: false
            referencedRelation: "risk_types"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_set_changes: {
        Row: {
          after: NonNullable<Json>
          before: Json | null
          changed_by: string | null
          changed_by_name: string | null
          company_id: string
          created_at: string
          id: string
          note: string | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          after: NonNullable<Json>
          before?: Json | null
          changed_by?: string | null
          changed_by_name?: string | null
          company_id: string
          created_at?: string
          id?: string
          note?: string | null
          organization_id: string
        }
        Update: {
          after?: NonNullable<Json>
          before?: Json | null
          changed_by?: string | null
          changed_by_name?: string | null
          company_id?: string
          created_at?: string
          id?: string
          note?: string | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scale_set_changes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_set_changes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      scale_sets: {
        Row: {
          company_id: string
          config: NonNullable<Json>
          id: string
          organization_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          config: NonNullable<Json>
          id?: string
          organization_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          company_id?: string
          config?: NonNullable<Json>
          id?: string
          organization_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scale_sets_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scale_sets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_member_by_email: {
        Args: {
          _area: string
          _email: string
          _role: Database["public"]["Enums"]["app_role"]
        }
        Returns: boolean
      }
      apply_invitations: {
        Args: { _email: string; _user: string }
        Returns: undefined
      }
      assign_item: {
        Args: { p_id: string; p_kind: string; p_user: string }
        Returns: undefined
      }
      assign_text: {
        Args: { _actor: string; _new: string; _old: string; _self: boolean }
        Returns: string
      }
      clean_text: { Args: { _t: string }; Returns: string }
      closest_name: {
        Args: { _names: string[]; _needle: string }
        Returns: string
      }
      control_label: { Args: { _key: string; _lvl?: number }; Returns: string }
      control_usage: {
        Args: Record<PropertyKey, never>
        Returns: {
          control_id: string
          risks: number
        }[]
      }
      create_action_plan: {
        Args: {
          p_control?: string
          p_description: string
          p_due?: string
          p_note?: string
          p_responsible?: string
          p_risk: string
        }
        Returns: string
      }
      create_company: {
        Args: { p_copy_from?: string; p_name: string }
        Returns: string
      }
      create_organization: {
        Args: { _name: string; _template?: string }
        Returns: string
      }
      current_org_id: { Args: Record<PropertyKey, never>; Returns: string }
      default_scale_config: { Args: Record<PropertyKey, never>; Returns: Json }
      event_type_level1: {
        Args: { _et: string; _org: string }
        Returns: string
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      home_org_id: { Args: Record<PropertyKey, never>; Returns: string }
      home_org_set: { Args: Record<PropertyKey, never>; Returns: boolean }
      import_business_lines: {
        Args: { p_dry_run?: boolean; p_rows: Json }
        Returns: Json
      }
      import_event_types: {
        Args: { p_dry_run?: boolean; p_rows: Json }
        Returns: Json
      }
      import_management_units: {
        Args: { p_dry_run?: boolean; p_rows: Json }
        Returns: Json
      }
      import_matrix: {
        Args: { p_data: Json; p_dry_run?: boolean }
        Returns: Json
      }
      import_procedures: {
        Args: { p_dry_run?: boolean; p_rows: Json }
        Returns: Json
      }
      is_org_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_org_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      item_taken: {
        Args: { _by: string; _id: string; _kind: string; _name: string }
        Returns: undefined
      }
      name_similarity: { Args: { _a: string; _b: string }; Returns: number }
      norm_name: { Args: { _t: string }; Returns: string }
      provision_user_orgs: { Args: { _user: string }; Returns: undefined }
      reset_demo_data: { Args: Record<PropertyKey, never>; Returns: undefined }
      review_event: {
        Args: {
          p_event: string
          p_event_type?: string
          p_note: string
          p_outcome: string
          p_risk?: string
        }
        Returns: undefined
      }
      risk_scale: { Args: { _org: string; _unit: string }; Returns: Json }
      save_control: {
        Args: { p_control?: string; p_fields?: Json; p_reason?: string }
        Returns: string
      }
      save_risk: {
        Args: {
          p_clear_review?: boolean
          p_controls?: Json
          p_fields?: Json
          p_reason?: string
          p_risk?: string
          p_status?: Database["public"]["Enums"]["risk_status"]
        }
        Returns: {
          code: number
          id: string
        }[]
      }
      save_scale_set: {
        Args: { p_company: string; p_config: Json; p_note?: string }
        Returns: undefined
      }
      scale_config_error: { Args: { c: Json }; Returns: string }
      seed_bank_reference: { Args: { _org: string }; Returns: undefined }
      seed_demo: {
        Args: { _org: string; _template: string; _user: string }
        Returns: undefined
      }
      seed_method: { Args: { _org: string }; Returns: undefined }
      seed_plan: {
        Args: {
          _control: string
          _desc: string
          _due: string
          _note: string
          _org: string
          _risk: string
          _status: string
          _user: string
        }
        Returns: undefined
      }
      seed_reference: { Args: { _org: string }; Returns: undefined }
      seed_risk: {
        Args: {
          _act: string
          _area: string
          _cat: string
          _cause: string
          _cons: string
          _controls: Json
          _imp: number[]
          _org: string
          _prob: number
          _proc: string
          _risk: string
          _status: Database["public"]["Enums"]["risk_status"]
          _user: string
        }
        Returns: string
      }
      seed_sample_catalogs: { Args: { _org: string }; Returns: undefined }
      seed_unit: { Args: { _name: string; _org: string }; Returns: string }
      set_home_organization: { Args: { p_org: string }; Returns: undefined }
      sync_risk_processes: {
        Args: { p_ids: Json; p_risk: string }
        Returns: Json
      }
      take_item: { Args: { p_id: string; p_kind: string }; Returns: undefined }
      undo_matrix_import: { Args: { p_import: string }; Returns: undefined }
      update_action_plan: {
        Args: {
          p_due?: string
          p_note: string
          p_plan: string
          p_status: string
        }
        Returns: undefined
      }
      use_calculated_coverage: {
        Args: { p_control?: string; p_reason: string; p_risk?: string }
        Returns: number
      }
      user_area_id: { Args: Record<PropertyKey, never>; Returns: string }
      user_org_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
    }
    Enums: {
      app_role: "admin" | "owner" | "analyst"
      risk_status: "borrador" | "enviado" | "validado"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "owner", "analyst"],
      risk_status: ["borrador", "enviado", "validado"],
    },
  },
} as const
