-- S-Tender SaaS - Sprint 1 & Sprint 2 MySQL 8.4 Schema

CREATE TABLE IF NOT EXISTS organizations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  slug VARCHAR(80) NOT NULL UNIQUE,
  tagline VARCHAR(255) DEFAULT 'Automated Tender & Supply Operations',
  address TEXT,
  phone VARCHAR(60),
  email VARCHAR(160),
  website VARCHAR(160),
  tax_id VARCHAR(80),
  brand_color VARCHAR(20) NOT NULL DEFAULT '#0F172A',
  accent_color VARCHAR(20) NOT NULL DEFAULT '#2563EB',
  currency_code VARCHAR(10) NOT NULL DEFAULT 'BDT',
  currency_symbol VARCHAR(10) NOT NULL DEFAULT '৳',
  default_terms TEXT,
  footer_note VARCHAR(255) DEFAULT 'Thank you for your business.',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('ADMIN', 'MANAGER', 'SALES', 'WAREHOUSE', 'FINANCE', 'VIEWER') NOT NULL DEFAULT 'SALES',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  parent_client_id INT NULL,
  client_code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  client_type ENUM('ENTERPRISE', 'GOVERNMENT', 'SUBSIDIARY', 'SMB') NOT NULL DEFAULT 'ENTERPRISE',
  industry VARCHAR(100),
  tax_id VARCHAR(80),
  payment_terms VARCHAR(80) NOT NULL DEFAULT 'Net 30',
  credit_limit DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  billing_address TEXT,
  shipping_address TEXT,
  status ENUM('ACTIVE', 'ON_HOLD', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_client_code (organization_id, client_code),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_client_id) REFERENCES clients(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS client_contacts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  client_id INT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  designation VARCHAR(100),
  email VARCHAR(160),
  phone VARCHAR(60),
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  sku VARCHAR(64) NOT NULL,
  barcode VARCHAR(80),
  name VARCHAR(200) NOT NULL,
  category VARCHAR(100) NOT NULL DEFAULT 'General',
  description TEXT,
  unit VARCHAR(30) NOT NULL DEFAULT 'pcs',
  base_price DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  cost_price DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  wac_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  hsn_sac_code VARCHAR(20) NOT NULL DEFAULT '8517',
  tax_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  is_serialized TINYINT(1) NOT NULL DEFAULT 0,
  min_stock_threshold INT NOT NULL DEFAULT 5,
  max_stock_threshold INT NOT NULL DEFAULT 40,
  stock_on_hand INT NOT NULL DEFAULT 0,
  reserved_stock INT NOT NULL DEFAULT 0,
  defective_stock INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_sku (organization_id, sku),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tenders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  tender_code VARCHAR(50) NOT NULL,
  title VARCHAR(220) NOT NULL,
  client_id INT NOT NULL,
  status ENUM('OPEN', 'IN_PROGRESS', 'WON', 'LOST', 'FULFILLED', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
  reference_no VARCHAR(100),
  submission_deadline DATE NULL,
  notes TEXT,
  assigned_to INT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_tender_code (organization_id, tender_code),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS document_sequences (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  doc_type VARCHAR(30) NOT NULL,
  prefix VARCHAR(20) NOT NULL,
  year_num INT NOT NULL,
  last_number INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_seq (organization_id, doc_type, year_num),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  tender_id INT NOT NULL,
  source_document_id INT NULL,
  doc_type ENUM('QUOTATION', 'BILL', 'CHALLAN') NOT NULL,
  doc_number VARCHAR(60) NOT NULL,
  status ENUM('DRAFT', 'SENT', 'APPROVED', 'FINALIZED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
  current_version INT NOT NULL DEFAULT 1,
  subject VARCHAR(255),
  issue_date DATE NOT NULL,
  due_date DATE NULL,
  valid_until DATE NULL,
  dispatch_date DATE NULL,
  vehicle_no VARCHAR(80),
  driver_name VARCHAR(120),
  recipient_name VARCHAR(120),
  delivery_address TEXT,
  payment_terms VARCHAR(80),
  po_reference VARCHAR(100),
  payment_status ENUM('N/A', 'UNPAID', 'PARTIAL', 'PAID') NOT NULL DEFAULT 'N/A',
  hide_prices_on_print TINYINT(1) NOT NULL DEFAULT 0,
  discount_type ENUM('PERCENT', 'FLAT') NOT NULL DEFAULT 'PERCENT',
  discount_value DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  subtotal DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tax_total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  grand_total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  terms_conditions TEXT,
  created_by INT NULL,
  updated_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_doc_number (organization_id, doc_number),
  INDEX idx_doc_tender (tender_id),
  INDEX idx_doc_source (source_document_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE CASCADE,
  FOREIGN KEY (source_document_id) REFERENCES documents(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS document_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  document_id INT NOT NULL,
  line_order INT NOT NULL DEFAULT 1,
  product_id INT NULL,
  sku VARCHAR(64) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  description TEXT,
  unit VARCHAR(30) NOT NULL DEFAULT 'pcs',
  quantity DECIMAL(12,2) NOT NULL DEFAULT 1.00,
  unit_price DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  discount_type ENUM('PERCENT', 'FLAT') NOT NULL DEFAULT 'PERCENT',
  discount_value DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tax_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  line_subtotal DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  line_discount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  line_tax DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  line_total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  serial_numbers_json JSON NULL,
  notes VARCHAR(255),
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS document_versions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  document_id INT NOT NULL,
  version_number INT NOT NULL,
  status ENUM('DRAFT', 'SENT', 'APPROVED', 'FINALIZED', 'CANCELLED') NOT NULL,
  change_summary VARCHAR(255) NOT NULL,
  snapshot_json JSON NOT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_doc_version (document_id, version_number),
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  user_id INT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id INT NULL,
  action VARCHAR(80) NOT NULL,
  before_value JSON NULL,
  after_value JSON NULL,
  metadata JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_entity (organization_id, entity_type, entity_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Sprint 2: Inventory, Serials, Reservations, Reversals, RMA & Threshold Alerts

CREATE TABLE IF NOT EXISTS stock_reservations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  tender_id INT NOT NULL,
  document_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  reservation_type ENUM('SOFT_RESERVE', 'HARD_ALLOCATED') NOT NULL DEFAULT 'SOFT_RESERVE',
  status ENUM('ACTIVE', 'CONSUMED', 'RELEASED', 'EXPIRED') NOT NULL DEFAULT 'ACTIVE',
  expires_at DATE NULL,
  notes VARCHAR(255),
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_res_tender (tender_id),
  INDEX idx_res_doc (document_id),
  INDEX idx_res_prod_status (product_id, status),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_serials (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  product_id INT NOT NULL,
  serial_number VARCHAR(120) NOT NULL,
  barcode_value VARCHAR(120),
  status ENUM('RECEIVED', 'RESERVED', 'ALLOCATED', 'DISPATCHED', 'INSTALLED', 'RETURNED', 'DEFECTIVE', 'WRITTEN_OFF') NOT NULL DEFAULT 'RECEIVED',
  location_zone ENUM('MAIN_WAREHOUSE', 'TENDER_STAGING', 'CLIENT_SITE', 'DEFECTIVE_QUARANTINE', 'VENDOR_RMA') NOT NULL DEFAULT 'MAIN_WAREHOUSE',
  tender_id INT NULL,
  document_id INT NULL,
  batch_ref VARCHAR(80),
  notes VARCHAR(255),
  received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_serial (organization_id, serial_number),
  INDEX idx_serial_prod_status (product_id, status),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE SET NULL,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS serial_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  serial_id INT NOT NULL,
  organization_id INT NOT NULL,
  from_status VARCHAR(40),
  to_status VARCHAR(40) NOT NULL,
  from_zone VARCHAR(40),
  to_zone VARCHAR(40) NOT NULL,
  tender_id INT NULL,
  document_id INT NULL,
  notes VARCHAR(255),
  scanned_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (serial_id) REFERENCES product_serials(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (scanned_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_movements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  product_id INT NOT NULL,
  tender_id INT NULL,
  document_id INT NULL,
  movement_type ENUM('OPENING_STOCK', 'STOCK_IN', 'SOFT_RESERVE', 'RESERVE_RELEASE', 'HARD_DEDUCT', 'REVERSAL_RETURN', 'DEFECTIVE_ISOLATE', 'RMA_RECOVERY', 'RMA_WRITE_OFF') NOT NULL,
  quantity_delta DECIMAL(12,2) NOT NULL,
  unit_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  reference_code VARCHAR(80),
  reason VARCHAR(255),
  is_reversal TINYINT(1) NOT NULL DEFAULT 0,
  reversed_movement_id INT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_mov_org_prod (organization_id, product_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE SET NULL,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_reversals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  reversal_number VARCHAR(60) NOT NULL,
  tender_id INT NOT NULL,
  document_id INT NOT NULL,
  reversal_type ENUM('CANCELLATION', 'SALES_RETURN', 'REFUND') NOT NULL DEFAULT 'SALES_RETURN',
  reason VARCHAR(255) NOT NULL,
  financial_credit_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  items_json JSON NOT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_reversal_no (organization_id, reversal_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rma_cases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  rma_number VARCHAR(60) NOT NULL,
  product_id INT NOT NULL,
  serial_id INT NULL,
  serial_number VARCHAR(120),
  tender_id INT NULL,
  document_id INT NULL,
  quantity DECIMAL(12,2) NOT NULL DEFAULT 1.00,
  reason_code ENUM('DOA', 'TRANSIT_DAMAGE', 'FIELD_FAILURE', 'WARRANTY_CLAIM', 'OTHER') NOT NULL DEFAULT 'FIELD_FAILURE',
  resolution_type ENUM('PENDING', 'VENDOR_RETURN', 'REPAIR', 'WRITE_OFF') NOT NULL DEFAULT 'PENDING',
  status ENUM('QUARANTINED', 'IN_RMA', 'REPAIRED_RESTOCKED', 'RETURNED_TO_VENDOR', 'WRITTEN_OFF') NOT NULL DEFAULT 'QUARANTINED',
  vendor_name VARCHAR(160),
  evidence_url TEXT,
  evidence_note TEXT,
  created_by INT NULL,
  resolved_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP NULL,
  UNIQUE KEY uq_org_rma_no (organization_id, rma_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (serial_id) REFERENCES product_serials(id) ON DELETE SET NULL,
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE SET NULL,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_alerts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  product_id INT NOT NULL,
  alert_type ENUM('LOW_STOCK', 'OUT_OF_STOCK', 'RESERVE_DEFICIT') NOT NULL,
  severity ENUM('WARNING', 'CRITICAL') NOT NULL DEFAULT 'WARNING',
  current_atp DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  min_threshold INT NOT NULL DEFAULT 0,
  suggested_reorder_qty INT NOT NULL DEFAULT 0,
  status ENUM('ACTIVE', 'ACKNOWLEDGED', 'RESOLVED') NOT NULL DEFAULT 'ACTIVE',
  notification_channel ENUM('IN_APP', 'EMAIL', 'TELEGRAM') NOT NULL DEFAULT 'IN_APP',
  notification_payload JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMP NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Sprint 3: Procurement, Landed Cost & WAC, Vendor Ledger, AR & Tax Compliance

CREATE TABLE IF NOT EXISTS vendors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  vendor_code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  tax_id VARCHAR(80),
  email VARCHAR(160),
  phone VARCHAR(60),
  address TEXT,
  payment_terms VARCHAR(80) NOT NULL DEFAULT 'Net 30',
  opening_balance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tds_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_vendor_code (organization_id, vendor_code),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS procurement_lists (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  po_number VARCHAR(60) NOT NULL,
  tender_id INT NULL,
  vendor_id INT NULL,
  status ENUM('PENDING', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED') NOT NULL DEFAULT 'PENDING',
  expected_date DATE NULL,
  allocation_method ENUM('BY_VALUE', 'BY_QTY') NOT NULL DEFAULT 'BY_VALUE',
  freight_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  customs_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  insurance_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  handling_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  subtotal DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  landed_total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_po_number (organization_id, po_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE SET NULL,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS procurement_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  procurement_id INT NOT NULL,
  product_id INT NOT NULL,
  sku VARCHAR(64) NOT NULL,
  product_name VARCHAR(200) NOT NULL,
  requested_qty DECIMAL(12,2) NOT NULL DEFAULT 1.00,
  received_qty DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  unit_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  allocated_landed_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  landed_unit_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  line_total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  FOREIGN KEY (procurement_id) REFERENCES procurement_lists(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS goods_receipts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  grn_number VARCHAR(60) NOT NULL,
  procurement_id INT NOT NULL,
  vendor_id INT NULL,
  invoice_number VARCHAR(80),
  invoice_date DATE NULL,
  due_date DATE NULL,
  freight_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  customs_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  insurance_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  handling_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  total_goods_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  total_landed_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  items_json JSON NOT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_grn_no (organization_id, grn_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (procurement_id) REFERENCES procurement_lists(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vendor_ledger_entries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  vendor_id INT NOT NULL,
  entry_date DATE NOT NULL,
  due_date DATE NULL,
  entry_type ENUM('OPENING_BALANCE', 'PURCHASE_INVOICE', 'PAYMENT', 'ADVANCE', 'DEBIT_NOTE', 'CREDIT_NOTE', 'TDS_DEDUCTION') NOT NULL,
  reference_no VARCHAR(80),
  procurement_id INT NULL,
  debit_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  credit_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tds_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  notes VARCHAR(255),
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_vle_vendor (organization_id, vendor_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  FOREIGN KEY (procurement_id) REFERENCES procurement_lists(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ar_receipts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  organization_id INT NOT NULL,
  receipt_number VARCHAR(60) NOT NULL,
  client_id INT NOT NULL,
  payment_date DATE NOT NULL,
  payment_method ENUM('BANK_TRANSFER', 'CHEQUE_PDC', 'CASH', 'CARD', 'ONLINE') NOT NULL DEFAULT 'BANK_TRANSFER',
  amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tds_deducted DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  tcs_collected DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  pdc_cheque_no VARCHAR(60),
  pdc_bank_name VARCHAR(120),
  pdc_date DATE NULL,
  pdc_status ENUM('N/A', 'PENDING', 'CLEARED', 'BOUNCED') NOT NULL DEFAULT 'N/A',
  reference_no VARCHAR(80),
  notes VARCHAR(255),
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_receipt_no (organization_id, receipt_number),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS ar_receipt_allocations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  receipt_id INT NOT NULL,
  document_id INT NOT NULL,
  allocated_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (receipt_id) REFERENCES ar_receipts(id) ON DELETE CASCADE,
  FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
) ENGINE=InnoDB;
