// ============================================================
// Bill App — Database Types
// Hand-written types matching the Supabase schema
// ============================================================

import type {
  GstDocumentType,
  GstRegistrationType,
  GstSupplyType,
} from '@/lib/gst';

export type Business = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  currency: string;
  created_at: string;
};

export type BusinessMember = {
  id: string;
  user_id: string;
  business_id: string;
  role: 'owner' | 'staff';
  created_at: string;
};

export type Item = {
  id: string;
  business_id: string;
  name: string;
  unit: string;
  sale_price: number;
  purchase_price: number;
  opening_stock: number;
  current_stock: number;
  low_stock_threshold: number;
  hsn_code: string | null;
  created_at: string;
  updated_at: string;
};

export type InsertItem = Omit<Item, 'id' | 'business_id' | 'created_at' | 'updated_at'> & {
  id?: string;
  business_id?: string;
};

export type UpdateItem = Partial<InsertItem>;

export type TenantGstProfile = {
  id: string;
  tenant_id: string;
  legal_name: string;
  trade_name: string | null;
  gst_registered: boolean;
  gstin: string | null;
  upi_id?: string | null;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state_code: string;
  state_name: string;
  pincode: string | null;
  country: string;
  profile_version: number;
  effective_from: string;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
};

export type Party = {
  id: string;
  business_id: string;
  tenant_id?: string;
  name: string;
  billing_name: string | null;
  phone: string | null;
  address: string | null;
  gstin?: string | null;
  gst_registration_type?: GstRegistrationType;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state_code?: string | null;
  state_name?: string | null;
  pincode?: string | null;
  country?: string;
  type: 'customer' | 'supplier';
  balance: number;
  created_at: string;
  updated_at: string;
};

export type InsertParty = Omit<Party, 'id' | 'business_id' | 'created_at' | 'updated_at'> & {
  id?: string;
  business_id?: string;
};

export type UpdateParty = Partial<InsertParty>;

export type Invoice = {
  id: string;
  business_id: string;
  tenant_id?: string;
  invoice_number: number;
  invoice_date: string;
  party_id: string | null;
  party_name: string;
  payment_type: 'cash' | 'credit';
  payment_method: 'cash' | 'upi' | 'bank';
  subtotal: number;
  tax_amount: number;
  discount_amount: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  notes: string | null;
  document_type?: GstDocumentType;
  tax_calculation_version?: string | null;
  seller_legal_name?: string | null;
  seller_trade_name?: string | null;
  seller_gstin?: string | null;
  seller_address?: string | null;
  seller_state_code?: string | null;
  seller_state_name?: string | null;
  seller_profile_version?: number | null;
  buyer_name?: string | null;
  buyer_gstin?: string | null;
  buyer_registration_type?: GstRegistrationType | null;
  buyer_address?: string | null;
  buyer_state_code?: string | null;
  buyer_state_name?: string | null;
  place_of_supply_state_code?: string | null;
  place_of_supply_state_name?: string | null;
  supply_type?: GstSupplyType | null;
  taxable_amount?: number | null;
  cgst_amount?: number | null;
  sgst_amount?: number | null;
  igst_amount?: number | null;
  created_at: string;
  updated_at: string;
};

export type InsertInvoice = Omit<Invoice, 'id' | 'business_id' | 'invoice_number' | 'created_at' | 'updated_at'> & {
  id?: string;
  business_id?: string;
};

export type InvoiceItem = {
  id: string;
  business_id: string;
  tenant_id?: string;
  invoice_id: string;
  item_id: string | null;
  item_name: string;
  hsn_code?: string | null;
  quantity: number;
  unit: string;
  rate: number;
  tax_percent: number;
  tax_amount: number;
  discount_percent: number;
  discount_amount: number;
  taxable_value?: number | null;
  cgst_rate?: number | null;
  cgst_amount?: number | null;
  sgst_rate?: number | null;
  sgst_amount?: number | null;
  igst_rate?: number | null;
  igst_amount?: number | null;
  amount: number;
  created_at: string;
};

export type InsertInvoiceItem = Omit<InvoiceItem, 'id' | 'business_id' | 'created_at'> & {
  id?: string;
  business_id?: string;
};

export type StockAdjustment = {
  id: string;
  business_id: string;
  item_id: string;
  type: 'add' | 'reduce' | 'sale' | 'purchase' | 'opening';
  quantity: number;
  date: string;
  unit_cost: number | null;
  reference_id: string | null;
  notes: string | null;
  created_at: string;
};

export type InsertStockAdjustment = Omit<StockAdjustment, 'id' | 'business_id' | 'created_at'> & {
  id?: string;
  business_id?: string;
};

export type Expense = {
  id: string;
  business_id: string;
  date: string;
  category: string;
  amount: number;
  payment_status: 'paid' | 'unpaid';
  payment_mode: 'cash' | 'bank' | 'upi';
  notes: string | null;
  created_at: string;
};

export type InsertExpense = Omit<Expense, 'id' | 'business_id' | 'created_at'> & {
  id?: string;
  business_id?: string;
};

// Invoice with line items joined
export type InvoiceWithItems = Invoice & {
  invoice_items: InvoiceItem[];
};

// Dashboard summary types
export type DashboardStats = {
  totalSalesToday: number;
  totalReceivables: number;
  totalPayables: number;
  totalItems: number;
  totalStockValue: number;
  lowStockItems: Item[];
};
