import React, { useEffect, useRef, useState } from 'react';
import {
  Barcode,
  Bell,
  Boxes,
  Building2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FolderTree,
  LayoutGrid,
  LogOut,
  Package,
  PanelLeft,
  Plus,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  Truck,
  X
} from 'lucide-react';
import { apiRequest, getToken, setToken } from './lib/api';
import AuthScreen from './components/AuthScreen';
import OverviewView from './components/OverviewView';
import PosWorkspace from './components/PosWorkspace';
import TendersView from './components/TendersView';
import DocumentsRegistry from './components/DocumentsRegistry';
import ClientsView from './components/ClientsView';
import InventoryView from './components/InventoryView';
import SerialsAndRmaView from './components/SerialsAndRmaView';
import ProcurementView from './components/ProcurementView';
import FinanceAndTaxView from './components/FinanceAndTaxView';
import { ProductsView, SettingsView } from './components/ProductsAndSettings';
import DocumentPreviewModal from './components/DocumentPreviewModal';
import ErrorBoundary from './components/ErrorBoundary';

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [docSubFilter, setDocSubFilter] = useState('');
  const [inventorySubTab, setInventorySubTab] = useState('stock');
  const [docsExpanded, setDocsExpanded] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showTipCard, setShowTipCard] = useState(true);
  const [globalSearch, setGlobalSearch] = useState('');
  const [previewDocId, setPreviewDocId] = useState(null);
  const [editingDocument, setEditingDocument] = useState(null);
  const [preselectedTenderId, setPreselectedTenderId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const globalSearchRef = useRef(null);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiRequest('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (
        e.key === '/' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
      ) {
        if (activeTab !== 'pos') {
          e.preventDefault();
          globalSearchRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab]);

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA] text-neutral-500 text-xs">
        Loading S-Tender workspace...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const currencySymbol = user.currency_symbol || '৳';
  const initials = (user.full_name || 'U')
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const handleNavigate = (tab) => {
    if (tab === 'documents') {
      setDocSubFilter('');
    }
    if (tab === 'pos') {
      setEditingDocument(null);
      setPreselectedTenderId(null);
    }
    if (tab === 'inventory') {
      setInventorySubTab('stock');
    }
    if (tab !== 'documents') {
      setGlobalSearch('');
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const navigateDocuments = (filterType = '', keepSearch = false) => {
    setDocSubFilter(filterType);
    if (!keepSearch) setGlobalSearch('');
    setActiveTab('documents');
    setMobileMenuOpen(false);
  };

  const handleGlobalSearchSubmit = (e) => {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    navigateDocuments('', true);
  };

  const renderSidebarNav = () => (
    <div className="p-4 space-y-6">
      <div className="px-2">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="w-7 h-7 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-[12px] tracking-tight">
            S·T
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-neutral-900 tracking-tight">S-Tender</div>
            <div className="text-[10px] text-neutral-500 truncate font-medium">
              {user.organization_name}
            </div>
          </div>
        </div>
      </div>

      <nav className="space-y-1 text-[12.5px]">
        <button
          onClick={() => handleNavigate('overview')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'overview'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <LayoutGrid className="w-4 h-4" />
          <span className="font-medium">{activeTab === 'overview' ? '' : ''}Dashboard</span>
        </button>

        <button
          onClick={() => handleNavigate('pos')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'pos'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <ShoppingCart className="w-4 h-4" />
          POS Builder
        </button>

        <div>
          <button
            onClick={() => setDocsExpanded((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 transition"
          >
            <span className="flex items-center gap-3">
              <FileSpreadsheet className="w-4 h-4" />
              Documents
            </span>
            {docsExpanded ? (
              <ChevronDown className="w-4 h-4 text-neutral-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-neutral-400" />
            )}
          </button>
          {docsExpanded && (
            <div className="ml-8 mt-1 pl-2 border-l-2 border-neutral-200 space-y-0.5">
              {[
                { label: 'All Records', filter: '' },
                { label: 'Quotations', filter: 'QUOTATION' },
                { label: 'Tax Bills', filter: 'BILL' },
                { label: 'Challans', filter: 'CHALLAN' }
              ].map((sub) => {
                const active = activeTab === 'documents' && docSubFilter === sub.filter;
                return (
                  <button
                    key={sub.label}
                    onClick={() => navigateDocuments(sub.filter)}
                    className={`w-full text-left px-2 py-1.5 rounded-lg text-xs font-medium transition ${
                      active
                        ? 'bg-emerald-50 text-emerald-800 font-bold'
                        : 'text-neutral-500 hover:text-emerald-700 hover:bg-neutral-50'
                    }`}
                  >
                    {sub.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          onClick={() => handleNavigate('tenders')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'tenders'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <FolderTree className="w-4 h-4" />
          Tenders & Tree
        </button>

        <button
          onClick={() => handleNavigate('inventory')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'inventory'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Boxes className="w-4 h-4" />
          Inventory & ATP
        </button>

        <button
          onClick={() => handleNavigate('serials')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'serials'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Barcode className="w-4 h-4" />
          Serials & RMA
        </button>

        <button
          onClick={() => handleNavigate('procurement')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'procurement'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Truck className="w-4 h-4" />
          Procurement & GRN
        </button>

        <button
          onClick={() => handleNavigate('finance')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'finance'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Receipt className="w-4 h-4" />
          Finance & GST
        </button>

        <button
          onClick={() => handleNavigate('clients')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'clients'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Building2 className="w-4 h-4" />
          Client Master
        </button>

        <button
          onClick={() => handleNavigate('products')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'products'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Package className="w-4 h-4" />
          Catalog
        </button>

        <button
          onClick={() => handleNavigate('settings')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl transition ${
            activeTab === 'settings'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/60'
              : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Settings className="w-4 h-4" />
          Settings
        </button>
      </nav>
    </div>
  );

  return (
    <div className="h-screen overflow-hidden bg-[#FAFAFA] text-neutral-900 flex">
      {/* Far-Left Minimalist Icon Rail */}
      <aside className="w-[56px] bg-white border-r border-neutral-200 flex flex-col items-center py-4 justify-between shrink-0 overflow-y-auto">
        <div className="flex flex-col items-center gap-5">
          <button
            onClick={() => handleNavigate('overview')}
            title="S-Tender"
            className="w-9 h-9 rounded-xl bg-neutral-900 text-white flex items-center justify-center font-bold text-[11px] tracking-tighter shadow-sm"
          >
            S·T
          </button>

          <div className="flex flex-col items-center gap-2 pt-1">
            {[
              { id: 'overview', icon: LayoutGrid, title: 'Overview' },
              { id: 'pos', icon: ShoppingCart, title: 'POS Builder' },
              { id: 'tenders', icon: FolderTree, title: 'Tenders & Tree' },
              { id: 'documents', icon: FileSpreadsheet, title: 'Documents' },
              { id: 'inventory', icon: Boxes, title: 'Inventory & Reserves' },
              { id: 'serials', icon: Barcode, title: 'Serials & RMA' },
              { id: 'procurement', icon: Truck, title: 'Procurement & Landed Cost' },
              { id: 'finance', icon: Receipt, title: 'Finance, AP/AR & GST' },
              { id: 'clients', icon: Building2, title: 'Clients' },
              { id: 'products', icon: Package, title: 'Catalog' }
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigate(item.id)}
                  title={item.title}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200/50'
                      : 'text-neutral-400 hover:text-emerald-600 hover:bg-neutral-100'
                  }`}
                >
                  <Icon className="w-4.5 h-4.5" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 pt-4 pb-2">
          <button
            onClick={() => handleNavigate('settings')}
            title="Settings"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition ${
              activeTab === 'settings'
                ? 'bg-emerald-50 text-emerald-900'
                : 'text-neutral-400 hover:text-emerald-600'
            }`}
          >
            <Settings className="w-4.5 h-4.5" />
          </button>
          <button
            onClick={() => {
              setToken(null);
              setUser(null);
            }}
            title="Sign out"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-neutral-400 hover:text-rose-600 hover:bg-rose-50/50"
          >
            <LogOut className="w-4.5 h-4.5" />
          </button>
          <div
            title={user.full_name}
            className="w-8 h-8 rounded-full bg-neutral-900 text-white text-[11px] font-bold flex items-center justify-center mt-2 shadow-sm"
          >
            {initials}
          </div>
        </div>
      </aside>

      {/* Secondary Light Navigation Sidebar (Desktop) */}
      {sidebarOpen && (
        <aside className="hidden md:flex w-[232px] bg-white border-r border-neutral-200 flex-col justify-between shrink-0 overflow-y-auto">
          {renderSidebarNav()}

          {showTipCard && (
            <div className="p-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 relative overflow-hidden">
                <div className="absolute top-0 right-0 p-2 opacity-20">
                  <FileSpreadsheet className="w-10 h-10 text-emerald-400" />
                </div>
                <button
                  onClick={() => setShowTipCard(false)}
                  aria-label="Dismiss tip"
                  title="Dismiss"
                  className="absolute right-2 top-2 text-neutral-400 hover:text-emerald-700"
                >
                  <X className="w-3 h-3" />
                </button>
                <div className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider pr-4 mb-2">
                  Keyboard POS Ready
                </div>
                <p className="text-[11px] text-emerald-700 leading-relaxed">
                  Use <span className="font-mono text-emerald-900">/</span> to search SKUs,{' '}
                  <span className="font-mono text-emerald-900">Enter</span> to add lines, and{' '}
                  <span className="font-mono text-emerald-900">Ctrl+S</span> to save versions.
                </p>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-neutral-900/40 backdrop-blur-sm md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-[252px] max-w-[85vw] h-full bg-white border-r border-neutral-200 overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Utility Bar */}
        <header className="h-[56px] bg-white border-b border-neutral-200 px-4 sm:px-5 flex items-center justify-between gap-3 shrink-0 z-10">
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded-lg border border-neutral-200 text-neutral-500 hover:bg-neutral-100 hover:text-emerald-700"
              title="Open menu"
              aria-label="Open navigation menu"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            {!sidebarOpen && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="hidden md:inline-flex p-1.5 rounded-lg border border-neutral-200 text-neutral-500 hover:bg-neutral-100 hover:text-emerald-700"
                title="Expand sidebar"
                aria-label="Expand sidebar"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}
            <form onSubmit={handleGlobalSearchSubmit} className="relative flex-1">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={globalSearchRef}
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search tenders, documents, clients..."
                className="w-full pl-10 pr-9 py-1.5 text-sm rounded-xl border border-neutral-200 bg-[#FAFAFA] focus:bg-white focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 outline-none transition"
              />
              <kbd className="absolute right-3 top-1/2 -translate-y-1/2 px-2 py-0.5 text-[10px] font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 rounded font-bold">
                /
              </kbd>
            </form>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border border-neutral-200 bg-white text-xs font-bold text-neutral-700 shadow-sm">
              <span className="w-2 h-2 rounded-full bg-emerald-500" /> {currencySymbol} · {user.role}
            </span>
            <button
              onClick={() => handleNavigate('pos')}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm shadow-emerald-200/50 transition"
            >
              <Plus className="w-3.5 h-3.5" /> New
            </button>
            <button
              onClick={() => {
                setGlobalSearch('');
                setInventorySubTab('alerts');
                setActiveTab('inventory');
              }}
              title="Stock threshold alerts"
              aria-label="Stock threshold alerts"
              className="w-10 h-10 rounded-xl border border-neutral-200 flex items-center justify-center text-neutral-500 hover:text-emerald-700 hover:bg-neutral-50 transition"
            >
              <Bell className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main View Canvas */}
        <main className="flex-1 min-h-0 p-5 sm:p-6 overflow-y-auto">
          <ErrorBoundary resetKey={activeTab}>
            {activeTab === 'overview' && (
              <OverviewView
                user={user}
                currencySymbol={currencySymbol}
                refreshKey={refreshKey}
                onNavigate={handleNavigate}
                onOpenDoc={(id) => setPreviewDocId(id)}
              />
            )}

            {activeTab === 'pos' && (
              <PosWorkspace
                currencySymbol={currencySymbol}
                editingDocument={editingDocument}
                preselectedTenderId={preselectedTenderId}
                onClearEditing={() => {
                  setEditingDocument(null);
                  setPreselectedTenderId(null);
                  setRefreshKey((k) => k + 1);
                }}
                onOpenPreview={(id) => {
                  setPreviewDocId(id);
                  setRefreshKey((k) => k + 1);
                }}
              />
            )}

            {activeTab === 'tenders' && (
              <TendersView
                currencySymbol={currencySymbol}
                refreshKey={refreshKey}
                onOpenDoc={(id) => setPreviewDocId(id)}
                onCreateInPos={(tId) => {
                  setEditingDocument(null);
                  setPreselectedTenderId(tId);
                  setActiveTab('pos');
                }}
              />
            )}

            {activeTab === 'documents' && (
              <DocumentsRegistry
                currencySymbol={currencySymbol}
                initialDocType={docSubFilter}
                initialSearch={globalSearch}
                refreshKey={refreshKey}
                onOpenDoc={(id) => setPreviewDocId(id)}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryView
                currencySymbol={currencySymbol}
                initialSubTab={inventorySubTab}
              />
            )}
            {activeTab === 'serials' && <SerialsAndRmaView />}
            {activeTab === 'procurement' && <ProcurementView currencySymbol={currencySymbol} />}
            {activeTab === 'finance' && <FinanceAndTaxView currencySymbol={currencySymbol} />}
            {activeTab === 'clients' && <ClientsView currencySymbol={currencySymbol} />}
            {activeTab === 'products' && <ProductsView currencySymbol={currencySymbol} />}
            {activeTab === 'settings' && (
              <SettingsView
                onOrgUpdated={(org) =>
                  setUser((u) => ({
                    ...u,
                    organization_name: org.name,
                    currency_symbol: org.currency_symbol
                  }))
                }
              />
            )}
          </ErrorBoundary>
        </main>
      </div>

      {previewDocId && (
        <DocumentPreviewModal
          documentId={previewDocId}
          currencySymbol={currencySymbol}
          onClose={() => setPreviewDocId(null)}
          onUpdated={() => setRefreshKey((k) => k + 1)}
          onEditInPos={(doc) => {
            setPreviewDocId(null);
            setEditingDocument(doc);
            setActiveTab('pos');
          }}
        />
      )}
    </div>
  );
}
