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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      cash_movements: {
        Row: {
          amount: number
          created_at: string
          id: string
          kind: string
          reason: string
          session_id: string
          store_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          kind: string
          reason: string
          session_id: string
          store_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          kind?: string
          reason?: string
          session_id?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_movements_session_store_fkey"
            columns: ["session_id", "store_id"]
            isOneToOne: false
            referencedRelation: "cash_sessions"
            referencedColumns: ["id", "store_id"]
          },
        ]
      }
      cash_sessions: {
        Row: {
          cash_orders: number | null
          cash_sales: number | null
          closed_at: string | null
          counted_amount: number | null
          difference: number | null
          expected_amount: number | null
          id: string
          movements_in: number | null
          movements_out: number | null
          note: string | null
          opened_at: string
          opening_amount: number
          store_id: string
        }
        Insert: {
          cash_orders?: number | null
          cash_sales?: number | null
          closed_at?: string | null
          counted_amount?: number | null
          difference?: never
          expected_amount?: number | null
          id?: string
          movements_in?: number | null
          movements_out?: number | null
          note?: string | null
          opened_at?: string
          opening_amount: number
          store_id: string
        }
        Update: {
          cash_orders?: number | null
          cash_sales?: number | null
          closed_at?: string | null
          counted_amount?: number | null
          difference?: never
          expected_amount?: number | null
          id?: string
          movements_in?: number | null
          movements_out?: number | null
          note?: string | null
          opened_at?: string
          opening_amount?: number
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_sessions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string | null
          display_order: number | null
          id: string
          is_active: boolean | null
          name: string
          store_id: string
        }
        Insert: {
          created_at?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          name: string
          store_id: string
        }
        Update: {
          created_at?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean | null
          name?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_zones: {
        Row: {
          created_at: string
          display_order: number
          fee: number
          id: string
          name: string
          store_id: string
        }
        Insert: {
          created_at?: string
          display_order?: number
          fee?: number
          id?: string
          name: string
          store_id: string
        }
        Update: {
          created_at?: string
          display_order?: number
          fee?: number
          id?: string
          name?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_zones_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          id: string
          order_id: number
          product_id: string | null
          product_name: string
          quantity: number
          selected_options: Json | null
          subtotal: number
          unit_price: number
        }
        Insert: {
          id?: string
          order_id: number
          product_id?: string | null
          product_name: string
          quantity: number
          selected_options?: Json | null
          subtotal: number
          unit_price: number
        }
        Update: {
          id?: string
          order_id?: number
          product_id?: string | null
          product_name?: string
          quantity?: number
          selected_options?: Json | null
          subtotal?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          cash_amount: number | null
          client_request_id: string | null
          created_at: string | null
          customer_name: string
          customer_phone: string
          delivery_address: string | null
          delivery_fee: number | null
          delivery_type: string
          delivery_zone: string | null
          id: number
          notes: string | null
          origin: string
          paid_at: string | null
          payment_method: string
          status: string | null
          store_id: string
          subtotal: number
          table_number: string | null
          total: number
        }
        Insert: {
          cash_amount?: number | null
          created_at?: string | null
          customer_name: string
          customer_phone: string
          delivery_address?: string | null
          delivery_fee?: number | null
          delivery_type: string
          delivery_zone?: string | null
          client_request_id?: string | null
          id?: never
          notes?: string | null
          origin?: string
          paid_at?: string | null
          payment_method: string
          status?: string | null
          store_id: string
          subtotal: number
          table_number?: string | null
          total: number
        }
        Update: {
          cash_amount?: number | null
          created_at?: string | null
          customer_name?: string
          customer_phone?: string
          delivery_address?: string | null
          delivery_fee?: number | null
          delivery_type?: string
          delivery_zone?: string | null
          client_request_id?: string | null
          id?: never
          notes?: string | null
          origin?: string
          paid_at?: string | null
          payment_method?: string
          status?: string | null
          store_id?: string
          subtotal?: number
          table_number?: string | null
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "orders_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      product_option_groups: {
        Row: {
          created_at: string | null
          id: string
          is_required: boolean | null
          max_selectable: number | null
          name: string
          product_id: string
          store_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          is_required?: boolean | null
          max_selectable?: number | null
          name: string
          product_id: string
          store_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          is_required?: boolean | null
          max_selectable?: number | null
          name?: string
          product_id?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_option_groups_product_store_fkey"
            columns: ["product_id", "store_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "store_id"]
          },
          {
            foreignKeyName: "product_option_groups_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      product_option_items: {
        Row: {
          created_at: string | null
          group_id: string
          id: string
          is_available: boolean | null
          name: string
          price: number | null
        }
        Insert: {
          created_at?: string | null
          group_id: string
          id?: string
          is_available?: boolean | null
          name: string
          price?: number | null
        }
        Update: {
          created_at?: string | null
          group_id?: string
          id?: string
          is_available?: boolean | null
          name?: string
          price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "product_option_items_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "product_option_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          base_price: number
          category_id: string
          created_at: string | null
          description: string | null
          display_order: number | null
          id: string
          image_url: string | null
          is_active: boolean | null
          is_available: boolean | null
          name: string
          store_id: string
        }
        Insert: {
          base_price: number
          category_id: string
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          is_available?: boolean | null
          name: string
          store_id: string
        }
        Update: {
          base_price?: number
          category_id?: string
          created_at?: string | null
          description?: string | null
          display_order?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean | null
          is_available?: boolean | null
          name?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_category_store_fkey"
            columns: ["category_id", "store_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id", "store_id"]
          },
          {
            foreignKeyName: "products_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      store_subscriptions: {
        Row: {
          amount: number
          created_at: string
          id: string
          init_point: string | null
          mp_preapproval_id: string | null
          payer_email: string
          plan: string
          status: string
          store_id: string
          updated_at: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          init_point?: string | null
          mp_preapproval_id?: string | null
          payer_email: string
          plan: string
          status?: string
          store_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          init_point?: string | null
          mp_preapproval_id?: string | null
          payer_email?: string
          plan?: string
          status?: string
          store_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_subscriptions_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
        ]
      }
      stores: {
        Row: {
          banner_url: string | null
          closed_until: string | null
          created_at: string | null
          delivery_cost: number | null
          estimated_time: string | null
          hours_mode: string
          id: string
          is_active: boolean
          is_open: boolean | null
          opening_hours: Json
          logo_url: string | null
          min_order_amount: number | null
          name: string
          owner_id: string
          paid_until: string | null
          payment_alias: string | null
          phone_whatsapp: string
          plan: string
          slug: string
          theme_colors: Json | null
          updated_at: string | null
        }
        Insert: {
          banner_url?: string | null
          closed_until?: string | null
          created_at?: string | null
          delivery_cost?: number | null
          estimated_time?: string | null
          hours_mode?: string
          id?: string
          is_active?: boolean
          is_open?: boolean | null
          opening_hours?: Json
          logo_url?: string | null
          min_order_amount?: number | null
          name: string
          owner_id: string
          paid_until?: string | null
          payment_alias?: string | null
          phone_whatsapp: string
          plan?: string
          slug: string
          theme_colors?: Json | null
          updated_at?: string | null
        }
        Update: {
          banner_url?: string | null
          closed_until?: string | null
          created_at?: string | null
          delivery_cost?: number | null
          estimated_time?: string | null
          hours_mode?: string
          id?: string
          is_active?: boolean
          is_open?: boolean | null
          opening_hours?: Json
          logo_url?: string | null
          min_order_amount?: number | null
          name?: string
          owner_id?: string
          paid_until?: string | null
          payment_alias?: string | null
          phone_whatsapp?: string
          plan?: string
          slug?: string
          theme_colors?: Json | null
          updated_at?: string | null
        }
        Relationships: []
      }
      subscription_payments: {
        Row: {
          amount: number
          created_at: string
          mp_invoice_id: string
          mp_payment_id: string | null
          paid_until: string | null
          store_id: string
          subscription_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          mp_invoice_id: string
          mp_payment_id?: string | null
          paid_until?: string | null
          store_id: string
          subscription_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          mp_invoice_id?: string
          mp_payment_id?: string | null
          paid_until?: string | null
          store_id?: string
          subscription_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_payments_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "stores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_payments_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "store_subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_cash_movement: {
        Args: {
          p_amount: number
          p_kind: string
          p_reason: string
          p_session_id: string
          p_store_id: string
        }
        Returns: string
      }
      apply_subscription_payment: {
        Args: {
          p_amount: number
          p_invoice_id: string
          p_payment_id: string
          p_subscription_id: string
        }
        Returns: boolean
      }
      cash_session_summary: {
        Args: { p_session_id: string; p_store_id: string; p_until?: string }
        Returns: {
          cash_orders: number
          cash_sales: number
          movements_in: number
          movements_out: number
        }[]
      }
      close_cash_session: {
        Args: {
          p_counted: number
          p_note: string
          p_session_id: string
          p_store_id: string
        }
        Returns: Database["public"]["Tables"]["cash_sessions"]["Row"]
      }
      create_order: {
        Args: { p_items: Json; p_order: Json }
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
