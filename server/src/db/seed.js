import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { pool } from '../config/db.js';
import { runMigrations } from './migrate.js';
import { createDocument, transitionDocumentState, convertDocument, updateDocumentVersion } from '../services/documentService.js';
import { nextSequenceNumber } from '../services/sequenceService.js';
import { seedSprint2Data } from './seedSprint2.js';
import { seedSprint3Data } from './seedSprint3.js';

export async function seedDatabase() {
  await runMigrations();

  const [existingOrgs] = await pool.query(
    `SELECT id FROM organizations WHERE slug = 'apex-engineering'`
  );
  if (existingOrgs.length > 0) {
    console.log('ℹ️ Demo data already seeded (organization: apex-engineering).');
    return;
  }

  // 1. Organization (SaaS Tenant)
  const [orgRes] = await pool.query(
    `INSERT INTO organizations (
      name, slug, tagline, address, phone, email, website, tax_id,
      brand_color, accent_color, currency_code, currency_symbol, default_terms, footer_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'Apex Infrastructure & Tech Ltd.',
      'apex-engineering',
      'Enterprise IT, Networking & Power Tender Solutions',
      'Level 9, Innovation Tower, Mohakhali C/A, Dhaka 1212',
      '+880 1711-004700',
      'tenders@apexinfra.io',
      'https://apexinfra.io',
      'BIN-004829104-0102',
      '#0F172A',
      '#2563EB',
      'BDT',
      '৳',
      '1. Quotation validity is 14 days from issue date.\n2. Warranty covers OEM hardware defects as per serial manifest.\n3. Payment strictly per agreed Net terms.',
      'Apex Infrastructure & Tech Ltd. — S-Tender Verified Document'
    ]
  );
  const orgId = orgRes.insertId;

  // 2. Demo Users
  const adminHash = await bcrypt.hash('admin123', 10);
  const salesHash = await bcrypt.hash('sales123', 10);

  const [adminRes] = await pool.query(
    `INSERT INTO users (organization_id, full_name, email, password_hash, role)
     VALUES (?, ?, ?, ?, 'ADMIN')`,
    [orgId, 'Tanvir Rahman (Admin)', 'admin@tenderflow.io', adminHash]
  );
  const adminId = adminRes.insertId;

  await pool.query(
    `INSERT INTO users (organization_id, full_name, email, password_hash, role)
     VALUES (?, ?, ?, ?, 'SALES')`,
    [orgId, 'Nadia Karim (Sales Lead)', 'sales@tenderflow.io', salesHash]
  );

  // 3. Client Master (with parent-child hierarchy & multiple contacts)
  const [parentRes] = await pool.query(
    `INSERT INTO clients (
      organization_id, parent_client_id, client_code, name, client_type, industry,
      tax_id, payment_terms, credit_limit, billing_address, shipping_address, status, notes
    ) VALUES (?, NULL, 'CL-1001', 'Bangladesh National Grid Corp', 'GOVERNMENT', 'Energy & Utilities',
      'TIN-99201841', 'Net 30', 5000000.00,
      'Vidyut Bhaban, 1 Abdul Gani Rd, Dhaka 1000',
      'Central Substation Warehouse, Tongi, Gazipur', 'ACTIVE', 'Tier-1 national utility tender client')`,
    [orgId]
  );
  const gridCorpId = parentRes.insertId;

  const [subClientRes] = await pool.query(
    `INSERT INTO clients (
      organization_id, parent_client_id, client_code, name, client_type, industry,
      tax_id, payment_terms, credit_limit, billing_address, shipping_address, status, notes
    ) VALUES (?, ?, 'CL-1002', 'National Grid — Northern Regional Hub', 'SUBSIDIARY', 'Energy & Utilities',
      'TIN-99201842', 'Net 45', 2000000.00,
      'Vidyut Bhaban, 1 Abdul Gani Rd, Dhaka 1000',
      'Regional Depot, Bogura Industrial Zone', 'ACTIVE', 'Subsidiary division under BNGC')`,
    [orgId, gridCorpId]
  );
  const northernHubId = subClientRes.insertId;

  const [finClientRes] = await pool.query(
    `INSERT INTO clients (
      organization_id, parent_client_id, client_code, name, client_type, industry,
      tax_id, payment_terms, credit_limit, billing_address, shipping_address, status, notes
    ) VALUES (?, NULL, 'CL-1003', 'MetroBank PLC — IT Procurement', 'ENTERPRISE', 'Banking & Finance',
      'BIN-00837122-0201', '50% Advance / Net 15', 3500000.00,
      'MetroBank Head Office, Motijheel C/A, Dhaka 1000',
      'MetroBank Tier-III Data Center, Kaliakoir', 'ACTIVE', 'Requires full serial manifest on every Challan')`,
    [orgId]
  );
  const metroBankId = finClientRes.insertId;

  const [uniClientRes] = await pool.query(
    `INSERT INTO clients (
      organization_id, parent_client_id, client_code, name, client_type, industry,
      tax_id, payment_terms, credit_limit, billing_address, shipping_address, status, notes
    ) VALUES (?, NULL, 'CL-1004', 'BRACU Smart Campus Initiative', 'ENTERPRISE', 'Education',
      'TIN-77412900', 'Net 15', 1800000.00,
      'Kha 224 Bir Uttam Rafiqul Islam Ave, Merul Badda, Dhaka',
      'Campus Central Store, Gate 2, Merul Badda', 'ACTIVE', 'Academic lab modernization tender')`,
    [orgId]
  );
  const uniClientId = uniClientRes.insertId;

  await pool.query(
    `INSERT INTO client_contacts (client_id, full_name, designation, email, phone, is_primary) VALUES
     (?, 'Engr. Kamrul Hasan', 'Chief Procurement Officer', 'k.hasan@bngc.gov.bd', '+880 1712-558811', 1),
     (?, 'Farhana Yasmin', 'Accounts Payable Lead', 'ap@bngc.gov.bd', '+880 1819-442200', 0),
     (?, 'Tariqul Islam', 'Regional Store Manager', 't.islam@bngc.gov.bd', '+880 1755-990011', 1),
     (?, 'Saiful Chowdhury', 'VP Infrastructure', 'saiful.c@metrobank.com.bd', '+880 1911-334455', 1),
     (?, 'Dr. Mahbub Alam', 'Director of IT Systems', 'mahbub.it@smartcampus.edu.bd', '+880 1611-220099', 1)`,
    [gridCorpId, gridCorpId, northernHubId, metroBankId, uniClientId]
  );

  // 4. Product Catalog (10 realistic items across categories)
  const productsData = [
    ['NET-SW-48P', '8901001001', 'Cisco Catalyst 9200L 48-Port PoE+ Switch', 'Networking', '48-port Gigabit PoE+, 4x10G SFP+ uplinks, Network Advantage', 'pcs', 245000, 198000, 5, 1, 4, 18],
    ['NET-FW-200F', '8901001002', 'Fortinet FortiGate 200F Next-Gen Firewall', 'Networking', '27 Gbps Firewall throughput, 3-Year FortiCare bundle', 'pcs', 420000, 345000, 5, 1, 2, 7],
    ['NET-AP-6E', '8901001003', 'Aruba AP-635 Tri-Band Wi-Fi 6E Access Point', 'Networking', 'Indoor enterprise campus AP with ceiling mount kit', 'pcs', 68000, 52000, 5, 1, 10, 34],
    ['PWR-UPS-10K', '8901002001', 'APC Smart-UPS SRT 10kVA Online Rackmount', 'Power & Backup', 'Double-conversion online UPS with network management card', 'unit', 315000, 260000, 10, 1, 2, 5],
    ['SRV-DL-R750', '8901003001', 'Dell PowerEdge R750xs 2U Rack Server', 'Compute & Storage', 'Dual Xeon Silver, 128GB DDR4 ECC, 4x1.92TB NVMe', 'unit', 890000, 740000, 5, 1, 2, 4],
    ['CAB-CAT6A-305', '8901004001', 'CommScope Cat6A Shielded F/UTP Cable (305m Box)', 'Cabling & Passive', 'LSZH jacket, 10GBASE-T certified', 'box', 28500, 21000, 15, 0, 15, 62],
    ['CAB-FIBER-SM', '8901004002', 'Corning 12-Core Single-Mode Armored Fiber (per m)', 'Cabling & Passive', 'OS2 outdoor armored optical fiber cable', 'meter', 185, 130, 15, 0, 500, 2400],
    ['RCK-42U-PRO', '8901005001', 'Toten 42U 800x1000mm Server Rack Enclosure', 'Racks & Cooling', 'Perforated front/rear doors, dual PDU, 4 cooling fans', 'unit', 78000, 59000, 15, 1, 3, 9],
    ['SEC-NVR-64', '8901006001', 'Hikvision 64-Ch 4K Enterprise NVR (No HDD)', 'Surveillance', '8 SATA bays, RAID 0/1/5/6/10 support', 'pcs', 94000, 73000, 5, 1, 3, 11],
    ['SVC-INST-CORE', '8901009001', 'Rack Integration, Fiber Splicing & Commissioning', 'Services', 'On-site certified engineering deployment & OTDR testing', 'lot', 85000, 40000, 15, 0, 0, 999]
  ];

  const productIds = [];
  for (const p of productsData) {
    const [r] = await pool.query(
      `INSERT INTO products (
        organization_id, sku, barcode, name, category, description, unit,
        base_price, cost_price, tax_rate, is_serialized, min_stock_threshold, stock_on_hand
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [orgId, ...p]
    );
    productIds.push({ id: r.insertId, sku: p[0], name: p[2], unit: p[6], price: p[7], tax: p[9], is_serialized: Boolean(p[10]) });
  }

  // 5. Tenders + End-to-End Tri-Document Flows
  const conn = await pool.getConnection();
  let tnd1Code, tnd2Code, tnd3Code;
  let tnd1Id, tnd2Id, tnd3Id;
  try {
    tnd1Code = await nextSequenceNumber(conn, orgId, 'TENDER');
    tnd2Code = await nextSequenceNumber(conn, orgId, 'TENDER');
    tnd3Code = await nextSequenceNumber(conn, orgId, 'TENDER');
  } finally {
    conn.release();
  }

  const [t1] = await pool.query(
    `INSERT INTO tenders (organization_id, tender_code, title, client_id, status, reference_no, submission_deadline, notes, assigned_to, created_by)
     VALUES (?, ?, 'MetroBank Tier-III Data Center Core Network & UPS Upgrade', ?, 'OPEN', 'MB-RFP-2026-088', '2026-12-28', 'Full Quote -> Bill -> Challan demo project with serial manifests.', ?, ?)`,
    [orgId, tnd1Code, metroBankId, adminId, adminId]
  );
  tnd1Id = t1.insertId;

  const [t2] = await pool.query(
    `INSERT INTO tenders (organization_id, tender_code, title, client_id, status, reference_no, submission_deadline, notes, assigned_to, created_by)
     VALUES (?, ?, 'Northern Hub Substation Wi-Fi 6E & Fiber Telemetry Rollout', ?, 'OPEN', 'BNGC-NRH-2026-14', '2026-12-22', 'Active quotation awaiting final approval.', ?, ?)`,
    [orgId, tnd2Code, northernHubId, adminId, adminId]
  );
  tnd2Id = t2.insertId;

  const [t3] = await pool.query(
    `INSERT INTO tenders (organization_id, tender_code, title, client_id, status, reference_no, submission_deadline, notes, assigned_to, created_by)
     VALUES (?, ?, 'Smart Campus Lecture Hall Networking Phase II', ?, 'OPEN', 'BRACU-IT-2026-309', '2027-01-10', 'Draft quotation ready for POS editing.', ?, ?)`,
    [orgId, tnd3Code, uniClientId, adminId, adminId]
  );
  tnd3Id = t3.insertId;

  // Tender 1: Quote (v1 -> v2 -> Sent -> Approved) -> Bill (Sent -> Finalized) -> Challan (Approved)
  const q1 = await createDocument(orgId, adminId, {
    tender_id: tnd1Id,
    doc_type: 'QUOTATION',
    subject: 'Core Switch, Firewall & 10kVA UPS Supply Proposal',
    payment_terms: '50% Advance / Net 15',
    discount_type: 'PERCENT',
    discount_value: 2,
    notes: 'Includes OEM 3-Year Advance Hardware Replacement.',
    terms_conditions: 'Delivery within 7 business days of PO.',
    items: [
      {
        product_id: productIds[0].id,
        sku: productIds[0].sku,
        product_name: productIds[0].name,
        unit: 'pcs',
        quantity: 2,
        unit_price: 240000,
        discount_type: 'PERCENT',
        discount_value: 0,
        tax_rate: 5,
        serial_numbers: ['FOC2841X90A', 'FOC2841X90B']
      },
      {
        product_id: productIds[1].id,
        sku: productIds[1].sku,
        product_name: productIds[1].name,
        unit: 'pcs',
        quantity: 1,
        unit_price: 415000,
        discount_type: 'PERCENT',
        discount_value: 0,
        tax_rate: 5,
        serial_numbers: ['FG200FTK26009112']
      },
      {
        product_id: productIds[3].id,
        sku: productIds[3].sku,
        product_name: productIds[3].name,
        unit: 'unit',
        quantity: 2,
        unit_price: 310000,
        discount_type: 'PERCENT',
        discount_value: 0,
        tax_rate: 10,
        serial_numbers: ['AS2604100881', 'AS2604100882']
      }
    ]
  });

  // Save a v2 revision on q1 before sending & approving
  await updateDocumentVersion(orgId, adminId, q1.id, {
    change_summary: 'Added Rack Integration commissioning service & negotiated switch unit price',
    items: [
      ...q1.items.map((i) => ({
        product_id: i.product_id,
        sku: i.sku,
        product_name: i.product_name,
        unit: i.unit,
        quantity: i.quantity,
        unit_price: i.unit_price,
        discount_type: i.discount_type,
        discount_value: i.discount_value,
        tax_rate: i.tax_rate,
        serial_numbers: i.serial_numbers
      })),
      {
        product_id: productIds[9].id,
        sku: productIds[9].sku,
        product_name: productIds[9].name,
        unit: 'lot',
        quantity: 1,
        unit_price: 80000,
        discount_type: 'FLAT',
        discount_value: 5000,
        tax_rate: 15,
        serial_numbers: []
      }
    ]
  });

  await transitionDocumentState(orgId, adminId, q1.id, 'SENT', 'Submitted to MetroBank VP Infrastructure');
  await transitionDocumentState(orgId, adminId, q1.id, 'APPROVED', 'Client PO #MB-PO-77412 received');

  // Convert Approved Quotation -> Bill
  const b1 = await convertDocument(orgId, adminId, q1.id, 'BILL', {
    po_reference: 'MB-PO-77412',
    payment_status: 'PARTIAL',
    subject: 'Final Tax Invoice — MetroBank Core Network & UPS'
  });
  await transitionDocumentState(orgId, adminId, b1.id, 'SENT', 'Invoice emailed to MetroBank AP');
  await transitionDocumentState(orgId, adminId, b1.id, 'APPROVED', 'AP verified invoice');
  await transitionDocumentState(orgId, adminId, b1.id, 'FINALIZED', 'Posted to sales ledger');

  // Convert Finalized Bill -> Challan
  const c1 = await convertDocument(orgId, adminId, b1.id, 'CHALLAN', {
    vehicle_no: 'DHAKA-METRO-U-14-8821',
    driver_name: 'Md. Rafiqul Islam',
    recipient_name: 'Saiful Chowdhury (Data Center Ops)',
    delivery_address: 'MetroBank Tier-III Data Center, Kaliakoir',
    hide_prices_on_print: true
  });
  await transitionDocumentState(orgId, adminId, c1.id, 'SENT', 'Dispatched from central warehouse');

  // Tender 2: Sent Quotation
  const q2 = await createDocument(orgId, adminId, {
    tender_id: tnd2Id,
    doc_type: 'QUOTATION',
    subject: 'Wi-Fi 6E & Single-Mode Fiber Telemetry Package',
    items: [
      {
        product_id: productIds[2].id,
        sku: productIds[2].sku,
        product_name: productIds[2].name,
        unit: 'pcs',
        quantity: 6,
        unit_price: 66000,
        discount_type: 'PERCENT',
        discount_value: 5,
        tax_rate: 5,
        serial_numbers: ['AR635-001', 'AR635-002', 'AR635-003', 'AR635-004', 'AR635-005', 'AR635-006']
      },
      {
        product_id: productIds[6].id,
        sku: productIds[6].sku,
        product_name: productIds[6].name,
        unit: 'meter',
        quantity: 600,
        unit_price: 175,
        discount_type: 'PERCENT',
        discount_value: 0,
        tax_rate: 15,
        serial_numbers: []
      }
    ]
  });
  await transitionDocumentState(orgId, adminId, q2.id, 'SENT', 'Sent to Northern Hub procurement');

  // Tender 3: Draft Quotation
  await createDocument(orgId, adminId, {
    tender_id: tnd3Id,
    doc_type: 'QUOTATION',
    subject: 'Campus Lecture Hall Switching & Cabling Draft',
    items: [
      {
        product_id: productIds[0].id,
        sku: productIds[0].sku,
        product_name: productIds[0].name,
        unit: 'pcs',
        quantity: 4,
        unit_price: 245000,
        discount_type: 'PERCENT',
        discount_value: 3,
        tax_rate: 5,
        serial_numbers: []
      },
      {
        product_id: productIds[5].id,
        sku: productIds[5].sku,
        product_name: productIds[5].name,
        unit: 'box',
        quantity: 10,
        unit_price: 28000,
        discount_type: 'PERCENT',
        discount_value: 0,
        tax_rate: 15,
        serial_numbers: []
      }
    ]
  });

  console.log('✅ Seeded demo workspace, clients, catalog, tenders, and Tri-Document workflows.');
  await seedSprint2Data();
  await seedSprint3Data();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDatabase()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Seed failed:', err);
      process.exit(1);
    });
}
