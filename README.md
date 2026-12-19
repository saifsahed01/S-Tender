# S-Tender SaaS — CSE470 Project (Sprints 1–3)

Automated Tender Management System built with **Node.js (Express)**, **React + Tailwind CSS**, and **MySQL 8.4 / MariaDB 13.1**.

A SaaS platform for managing tenders, POS document creation (quotations, bills, challans), inventory with serial tracking, procurement with landed cost, and GST/tax compliance — with full document versioning, state-machine transitions, and PDF export.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Database Schema](#database-schema)
- [API Reference](#api-reference)
- [Running Locally](#running-locally)
- [Demo Credentials](#demo-credentials)
- [Sprints](#sprints)
- [Screenshots](#screenshots)

---

## Features

### Sprint 1 — Core POS & Document Engine
- **Keyboard-first POS ordering** (`/` or `Ctrl+K` to search SKU/barcode, `↑`/`↓` + `Enter` to add lines, `Ctrl+S` to save)
- **Project-specific unit pricing overrides**, line-level & document-level discounts (% or flat), taxes, inline serial assignment
- **Tri-document engine** — Quotation (`QT-YYYY-XXXX`), Bill (`BL-YYYY-XXXX`), Challan (`CH-YYYY-XXXX`) with type-specific fields and strict `Quotation → Bill → Challan` conversion rules
- **Document versioning & state machine** — immutable `document_versions` snapshots on every edit/state change (`DRAFT → SENT → APPROVED → FINALIZED → CANCELLED`), audit logs
- **PDF export & direct print** (PDFKit + QRCode) — branded templates, verification QR codes, `DRAFT`/`CANCELLED` watermarks, optional hidden prices, serial manifest pages
- **Client master & unified tender grouping** — hierarchical client accounts, multi-contact management, credit limits, relational document tree per Tender ID (`TND-YYYY-XXXX`)

### Sprint 2 — Inventory, Serials & Reservations
- **Serial number lifecycle** (`RECEIVED → RESERVED → ALLOCATED → DISPATCHED → INSTALLED → RETURNED → DEFECTIVE → WRITTEN_OFF`) with zone tracking
- **Soft-reserve on Quotation approval**, hard-deduct on Bill finalization
- **Immutable stock & financial reversal** — reversals create `stock_reversals` entries without deleting originals
- **RMA: quarantine & resolve** — defective stock isolation, repair, vendor return, or write-off
- **Threshold & alert engine** — ATP monitoring, auto-generates `LOW_STOCK` / `RESERVE_DEFICIT` / `OUT_OF_STOCK` alerts

### Sprint 3 — Procurement, Vendors & Tax Compliance
- **Procurement lists & purchase orders** — deficit detection, PO generation, GRN receipt, PO state transitions
- **Landed cost & WAC** — overhead allocation (freight, customs, insurance, handling), Weighted Average Cost recomputation
- **Vendor ledger & AR receipts** — ledger entries, receipts, PDC tracking
- **GST / tax compliance report** — sales, purchases, TDS/TCS summary for regulatory filing
- **Procurement CSV export**

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Backend | Node.js, Express |
| Database | MySQL 8.4 / MariaDB 13.1 |
| ORM/DB driver | mysql2 |
| Auth | JWT (jsonwebtoken) + bcryptjs |
| Frontend | React 18, Vite |
| Styling | Tailwind CSS |
| Icons | lucide-react |
| Charts | chart.js + react-chartjs-2 |
| PDF | pdfkit + qrcode |

---

## Project Structure

```
cse470/
├── .env                          # Environment variables (PORT, DB, JWT_SECRET, CLIENT_URL)
├── .env.example                  # Example environment config
├── package.json                  # Root package (concurrently, install scripts)
├── README.md                     # This file
├── start-mysql.ps1               # MariaDB startup script (Windows PowerShell)
├── client/                       # React + Vite frontend
│   ├── index.html
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── package.json
│   └── src/
│       ├── main.jsx
│       ├── App.jsx               # App shell, sidebar, auth gating
│       ├── index.css
│       ├── lib/api.js            # API client (fetch wrapper, auth token, formatMoney)
│       ├── components/
│       │   ├── AuthScreen.jsx    # Login / register
│       │   ├── Badge.jsx         # Status & document-type badges
│       │   ├── DocumentPreviewModal.jsx
│       │   ├── DocumentsRegistry.jsx
│       │   ├── ErrorBoundary.jsx
│       │   ├── FinanceAndTaxView.jsx
│       │   ├── InventoryView.jsx
│       │   ├── ClientsView.jsx
│       │   ├── OverviewView.jsx  # Dashboard with stats + doughnut charts
│       │   ├── PosWorkspace.jsx  # Keyboard POS ordering interface
│       │   ├── ProcurementView.jsx
│       │   ├── ProductsAndSettings.jsx
│       │   ├── SerialsAndRmaView.jsx
│       │   └── TendersView.jsx
│       └── ...
├── server/                       # Express API
│   ├── src/
│   │   ├── index.js              # Express app entry, route mounting
│   │   ├── app.js                # Route definitions + middleware
│   │   ├── config/db.js          # MySQL connection pool
│   │   ├── middleware/auth.js    # JWT auth + token signing
│   │   ├── middleware/errorHandler.js
│   │   ├── db/schema.sql         # Full MySQL schema (all sprints)
│   │   ├── db/migrate.js         # Migration runner
│   │   ├── db/seed.js            # Seed data
│   │   ├── db/seedSprint2.js     # Sprint 2 seed data
│   │   ├── db/seedSprint3.js     # Sprint 3 seed data
│   │   ├── routes/
│   │   │   ├── auth.js           # login / register / me
│   │   │   ├── clients.js        # Client master CRUD
│   │   │   ├── products.js       # Product catalog
│   │   │   ├── tenders.js        # Tender management
│   │   │   ├── documents.js      # Tri-document engine + transitions + PDF + QR
│   │   │   ├── inventory.js      # Stock, serials, reservations, alerts
│   │   │   ├── procurement.js    # POs, GRNs, landed cost
│   │   │   ├── finance.js        # GST report, vendor ledger, AR receipts
│   │   │   └── settings.js       # Organization settings
│   │   └── services/
│   │       ├── documentService.js    # create/update/convert/transition documents
│   │       ├── stateMachine.js       # document & serial state transitions
│   │       ├── sequenceService.js    # document numbering series
│   │       ├── inventoryService.js   # stock movements, reservations, reversals
│   │       ├── financeService.js     # tax reports, ledger
│   │       ├── procurementService.js # PO/GRN/WAC logic
│   │       ├── pdfService.js         # PDFKit document rendering
│   │       └── auditService.js       # audit logging
│   └── tests/                    # Jest/Node test suites per sprint
│       ├── api.test.js
│       ├── sprint1.test.js
│       ├── sprint2.test.js
│       └── sprint3.test.js
└── dist/                         # Production build output (client)
```

---

## Database Schema

Key entities (see `server/src/db/schema.sql` for full DDL):

- **organizations** — multi-tenant org workspace (name, slug, currency, brand/accent colors)
- **users** — role-based access (ADMIN, MANAGER, SALES, WAREHOUSE, FINANCE, VIEWER)
- **clients** — hierarchical accounts (parent/subsidiary), payment terms, credit limits
- **tenders** — unified tender grouping (`TND-YYYY-XXXX`), relational document tree
- **documents** — QUOTATION / BILL / CHALLAN with versioning (`current_version`) and state machine
- **document_items** — line items with serial numbers (JSON)
- **document_versions** — immutable snapshots per version
- **products** — catalog with SKU, WAC cost, stock thresholds, serialized flag
- **stock_reservations** — soft/hard reservations linked to tenders & documents
- **product_serials** — serial lifecycle + zone tracking
- **stock_movements** — immutable inventory ledger (HARD_DEDUCT, SOFT_RESERVE, REVERSAL_RETURN, etc.)
- **stock_reversals** & **rma_cases** — reversal & RMA workflow
- **stock_alerts** — threshold alerts (LOW_STOCK, OUT_OF_STOCK, RESERVE_DEFICIT)
- **vendors**, **procurement_lists**, **procurement_items**, **goods_receipts** — Sprint 3 procurement
- **vendor_ledger_entries**, **ar_receipts**, **ar_receipt_allocations** — finance & receivables
- **audit_logs** — full audit trail

---

## API Reference

Base path: `/api` (Express on port 4000)

### Authentication
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/login` | Login, returns JWT + user |
| POST | `/api/auth/register` | Register new organization + admin user |
| GET | `/api/auth/me` | Current authenticated user |

### Clients
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET/POST | `/api/clients` | List / create clients |
| GET/PUT/DELETE | `/api/clients/:id` | Client CRUD |

### Products
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET/POST | `/api/products` | List / create products |
| GET/PUT/DELETE | `/api/products/:id` | Product CRUD |

### Tenders
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET/POST | `/api/tenders` | List / create tenders |
| GET/PUT/DELETE | `/api/tenders/:id` | Tender CRUD |

### Documents (Tri-document engine)
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/documents` | List documents (filter by type/status/tender/search) |
| GET | `/api/documents/:id` | Get document by ID |
| POST | `/api/documents` | Create document (DRAFT) |
| PUT | `/api/documents/:id` | Update document (new version) |
| POST | `/api/documents/:id/revise` | Reopen as new revision |
| POST | `/api/documents/:id/transition` | State transition (DRAFT→SENT→APPROVED→FINALIZED→CANCELLED) |
| POST | `/api/documents/:id/convert` | Convert QUOTATION→BILL→CHALLAN |
| GET | `/api/documents/:id/pdf` | PDF export (QR code, branding, serial manifest) |
| GET | `/api/documents/:id/qr` | Verification QR code |

### Inventory
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/inventory/overview` | Stock overview + alerts |
| ... | `/api/inventory/*` | Serials, reservations, movements, reversals, RMA |

### Procurement
| Method | Endpoint | Description |
|--------|----------|-------------|
| ... | `/api/procurement/*` | PO lists, items, GRNs, landed cost, WAC, CSV export |

### Finance
| Method | Endpoint | Description |
|--------|----------|-------------|
| ... | `/api/finance/*` | GST report, vendor ledger, AR receipts |

### Settings
| Method | Endpoint | Description |
|--------|----------|-------------|
| ... | `/api/settings/*` | Organization settings (name, currency, branding) |

---

## Running Locally

### Prerequisites
- Node.js 18+
- MariaDB 13.1 or MySQL 8.4

### 1. Start the database
```powershell
# From the project root (cse470/)
powershell -ExecutionPolicy Bypass -File .\start-mysql.ps1
```

### 2. Install dependencies
```powershell
npm run install:all
```

### 3. Migrate & seed the database
```powershell
npm run db:migrate
npm run db:seed
```

### 4. Start both API (`:4000`) and Vite React UI (`:5173`)
```powershell
npm run dev
```

Then open `http://localhost:5173`.

---

## Demo Credentials

| Role | Email | Password |
|------|-------|----------|
| Admin | `admin@tenderflow.io` | `admin123` |
| Sales | `sales@tenderflow.io` | `sales123` |

---

## Sprints

- **Sprint 1** — Core POS & Document Engine (quotations, bills, challans, versioning, PDF)
- **Sprint 2** — Inventory, Serials & Reservations (stock movements, RMA, alerts)
- **Sprint 3** — Procurement, Vendors & Tax Compliance (POs, GRNs, landed cost, GST)

---

## Screenshots

- Login screen — `AuthScreen` with demo admin/sales quick access
- Dashboard — `OverviewView` with quoted pipeline, billed revenue, tenders, clients, tri-document doughnut chart
- POS Builder — `PosWorkspace` keyboard-first document builder
- Documents registry — `DocumentsRegistry` with type/sub-type filters
- Document preview modal — PDF preview + print + edit-in-POS

---

## License

MIT — CSE470 Project
