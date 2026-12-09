/**
 * Gloves Factory ERP - Auto System
 * Integrated Leather Gloves Manufacturing ERP
 * React + Vite + Firebase Firestore + Tailwind CSS
 */
import React, { useEffect, useState } from 'react';
import { Download, Eye, EyeOff, Lock, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { FactoryProvider, useFactory } from './context/FactoryContext';
import { FactorySidebar } from './components/layout/FactorySidebar';
import { FactoryHeader } from './components/layout/FactoryHeader';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { ToastContainer } from './components/common/ToastContainer';
import { GlobalPdfViewerModal } from './components/common/GlobalPdfViewerModal';
import { BillUnlockModal } from './components/common/BillUnlockModal';
import { SplashScreen } from './components/common/SplashScreen';
import { AuthFlow } from './components/auth/AuthFlow';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import {
  canAccessModule,
  getFirstAllowedModule,
  resolveUserPermissions
} from './utils/permissions';

// Active Pages
import { DashboardPage } from './pages/DashboardPage';
import { OrdersPage } from './pages/OrdersPage';
import { POOrdersPage } from './pages/POOrdersPage';
import { CuttingsPage } from './pages/CuttingsPage';
import { DailyActivityReportPage } from './pages/DailyActivityReportPage';
import { StitchingPage } from './pages/StitchingPage';
import { StockManagementPage } from './pages/StockManagementPage';
import { PurchasePage } from './pages/PurchasePage';
import { KhataPage } from './pages/KhataPage';
import { StaffPage } from './pages/StaffPage';
import { ExpensePage } from './pages/ExpensePage';
import { RecycleBinPage } from './pages/RecycleBinPage';
import { SettingsPage } from './pages/SettingsPage';
import { AdminUsersPage } from './pages/AdminUsersPage';

// Modals
import { CreateOrderModal } from './components/orders/CreateOrderModal';
import { ReceiveCuttingModal } from './components/cuttings/ReceiveCuttingModal';
import { CreateSaleInvoiceModal } from './components/sales/CreateSaleInvoiceModal';
import { PrintInvoiceModal } from './components/sales/PrintInvoiceModal';

const AccessDeniedView: React.FC<{ title?: string; message?: string; backLabel?: string; onBack: () => void }> = ({
  title = 'Access Denied',
  message = 'You do not have permission to access this module. Contact Admin.',
  backLabel = 'Back to Allowed Section',
  onBack
}) => (
  <div className="max-w-lg mx-auto mt-10 rounded-2xl border-2 border-rose-200 bg-white p-8 text-center shadow-sm space-y-3">
    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200">
      <ShieldAlert className="h-7 w-7" />
    </div>
    <h2 className="text-xl font-black text-rose-700">{title}</h2>
    <p className="text-xs text-slate-600">{message}</p>
    <button
      type="button"
      onClick={onBack}
      className="mt-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
    >
      {backLabel}
    </button>
  </div>
);

const FactoryAppContent: React.FC = () => {
  const {
    activeModule,
    setActiveModule,
    selectedInvoiceId,
    setSelectedInvoiceId,
    isBillUnlockOpen,
    billUnlockScope,
    cancelBillUnlock,
    verifyBillUnlock,
    selectedCompanyName,
    invoices,
    settings,
    currentUser,
    canManageUsers,
    isAuthLoading,
    isRestoringCloudBackup,
    isBackupReminderOpen,
    dismissBackupReminder,
    downloadFullExcelBackup,
    showToast
  } = useFactory();

  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSplashDone(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, []);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [orderToEdit, setOrderToEdit] = useState<any>(null);
  const [orderModalInitialCustomer, setOrderModalInitialCustomer] = useState<string | undefined>(undefined);

  // Receive Cutting modal state
  const [isReceiveCuttingModalOpen, setIsReceiveCuttingModalOpen] = useState(false);
  const [receiveCuttingOrderId, setReceiveCuttingOrderId] = useState<string | null>(null);

  // Invoice modal state
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);

  // System Settings Admin Key Lock (always re-locks whenever leaving Settings)
  const [isSettingsUnlocked, setIsSettingsUnlocked] = useState(false);
  const [settingsKeyInput, setSettingsKeyInput] = useState('');
  const [showSettingsKey, setShowSettingsKey] = useState(false);
  const [settingsKeyError, setSettingsKeyError] = useState('');

  useEffect(() => {
    if (activeModule !== 'settings' && activeModule !== 'users') {
      setIsSettingsUnlocked(false);
      setSettingsKeyInput('');
      setShowSettingsKey(false);
      setSettingsKeyError('');
    }
  }, [activeModule]);

  // Redirect away from hidden legacy routes cleanly
  useEffect(() => {
    if (
      activeModule === 'sales' ||
      activeModule === 'stock' ||
      activeModule === 'cashbook' ||
      activeModule === 'reports'
    ) {
      setActiveModule(getFirstAllowedModule(currentUser, settings));
    }
  }, [activeModule, currentUser, settings, setActiveModule]);

  // Redirect newly logged-in non-admin staff away from disallowed initial 'dashboard' to their first allowed module
  useEffect(() => {
    if (!currentUser || currentUser.role === 'admin') return;
    if (activeModule === 'dashboard' && !canAccessModule(currentUser, 'dashboard', settings)) {
      const firstAllowed = getFirstAllowedModule(currentUser, settings);
      if (firstAllowed !== 'dashboard') {
        setActiveModule(firstAllowed);
      }
    }
  }, [currentUser, activeModule, settings, setActiveModule]);

  // Active print invoice
  const invoiceForPrint = invoices.find(i => i.id === selectedInvoiceId);
  const perms = resolveUserPermissions(currentUser);

  const handleOpenNewOrder = (initialCustomer?: string) => {
    if (!perms.canEditOrders) {
      showToast('You do not have permission to create or edit orders.', 'error');
      return;
    }
    setOrderToEdit(null);
    setOrderModalInitialCustomer(typeof initialCustomer === 'string' ? initialCustomer : undefined);
    setIsOrderModalOpen(true);
  };

  const handleEditOrder = (order: any) => {
    if (!perms.canEditOrders) {
      showToast('You do not have permission to edit orders.', 'error');
      return;
    }
    setOrderToEdit(order);
    setIsOrderModalOpen(true);
  };

  const handleOpenCutting = (_orderId?: string, _orderItemId?: string) => {
    // Issue Cutting removed; Receive Cutting active via ReceiveCuttingModal
  };

  const handleOpenReceiveCutting = (orderId?: string) => {
    if (!perms.canEditCutting) {
      showToast('You do not have permission to add or receive cutting entries.', 'error');
      return;
    }
    setReceiveCuttingOrderId(orderId || null);
    setIsReceiveCuttingModalOpen(true);
  };

  const handleOpenSaleInvoice = (orderId?: string) => {
    if (!perms.canViewBills) {
      showToast('You do not have permission to view or create bills.', 'error');
      return;
    }
    setInvoiceOrderId(orderId || null);
    setIsInvoiceModalOpen(true);
  };

  if (!splashDone || isAuthLoading) {
    return <SplashScreen />;
  }

  if (!currentUser) {
    return (
      <>
        <AuthFlow />
        <ToastContainer />
      </>
    );
  }

  const isManager = currentUser.role !== 'admin';
  const isOrdersRoute =
    activeModule === 'orders' ||
    activeModule === 'order_companies' ||
    activeModule === 'company_detail' ||
    activeModule === 'order_detail';
  const firstAllowedModule = getFirstAllowedModule(currentUser, settings);
  const isCurrentModuleAllowed = canAccessModule(currentUser, activeModule, settings);

  const handleUnlockSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const expected = (settings.settingsAdminKey || '1234').trim();
    if (settingsKeyInput.trim() === expected) {
      setIsSettingsUnlocked(true);
      setSettingsKeyInput('');
      setSettingsKeyError('');
    } else {
      setSettingsKeyError('Incorrect Key. Access Denied.');
    }
  };

  const addPartyTargetModule = 'khata' as const;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans text-slate-800 antialiased selection:bg-blue-100 selection:text-blue-900 overflow-x-hidden max-w-full">
      {/* Cloud Restore Overlay */}
      {isRestoringCloudBackup && (
        <div className="fixed inset-0 z-[200] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="rounded-2xl bg-white px-6 py-5 shadow-2xl border border-blue-200 flex items-center gap-3 text-sm font-black text-slate-900">
            <RefreshCw className="w-5 h-5 text-blue-600 animate-spin" />
            <span>Restoring Your Data...</span>
          </div>
        </div>
      )}

      {/* Sidebar Navigation */}
      <FactorySidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="lg:pl-72 flex flex-col flex-1 min-w-0 pb-16 lg:pb-0">
        <FactoryHeader
          onOpenMobileMenu={() => setIsSidebarOpen(true)}
          onOpenNewOrder={handleOpenNewOrder}
          onOpenNewCutting={() => handleOpenCutting()}
          onOpenNewStitching={() => window.dispatchEvent(new Event('factory:open-stitching-order'))}
        />

        <main className="flex-1 p-3 sm:p-6 lg:p-8 min-w-0">
          {activeModule === 'settings' && isManager ? (
            <AccessDeniedView
              title="Access Denied - Admin Only"
              message="Only the Factory Admin can open System Settings."
              onBack={() => {
                if (typeof window !== 'undefined') {
                  const lowerUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`.toLowerCase();
                  if (lowerUrl.includes('settings')) {
                    window.history.pushState({}, '', '/');
                  }
                }
                setActiveModule(firstAllowedModule);
              }}
            />
          ) : activeModule === 'users' && !canManageUsers ? (
            <AccessDeniedView
              title="Access Denied - Admin Only"
              message="Only the Admin can approve, reject, block users, or manage Keys."
              onBack={() => setActiveModule(firstAllowedModule)}
            />
          ) : !isCurrentModuleAllowed ? (
            <AccessDeniedView
              title="Access Denied"
              message="You do not have permission to access this module. Contact Admin."
              onBack={() => setActiveModule(firstAllowedModule)}
            />
          ) : (
            <>
              {activeModule === 'dashboard' && (
                <DashboardPage
                  onOpenNewOrder={handleOpenNewOrder}
                  onOpenNewCutting={() => handleOpenCutting()}
                  onOpenSaleModal={() => handleOpenSaleInvoice()}
                />
              )}

              {isOrdersRoute && (
                <OrdersPage
                  initialCompanyName={activeModule === 'company_detail' ? (selectedCompanyName || undefined) : undefined}
                  onOpenCreateOrder={handleOpenNewOrder}
                  onEditOrder={handleEditOrder}
                  onOpenCuttingForOrder={(orderId) => handleOpenReceiveCutting(orderId)}
                  onOpenInvoiceForOrder={(orderId) => handleOpenSaleInvoice(orderId)}
                />
              )}

              {activeModule === 'po_orders' && <POOrdersPage />}

              {activeModule === 'cuttings' && (
                <CuttingsPage
                  onOpenCreateCutting={() => handleOpenCutting()}
                />
              )}

              {activeModule === 'daily_activity' && <DailyActivityReportPage />}

              {activeModule === 'stitching' && <StitchingPage />}

              {activeModule === 'stock_management' && <StockManagementPage />}

              {activeModule === 'purchase' && <PurchasePage />}

              {activeModule === 'export_ledger' && <KhataPage initialMode="export" />}

              {activeModule === 'local_ledger' && <KhataPage initialMode="local" />}

              {activeModule === 'khata' && <KhataPage />}

              {activeModule === 'staff' && <StaffPage />}

              {activeModule === 'expense' && <ExpensePage />}

              {activeModule === 'recycle_bin' && <RecycleBinPage />}

              {activeModule === 'users' && <AdminUsersPage />}

              {activeModule === 'settings' && (
                !isSettingsUnlocked ? (
                  <div className="max-w-md mx-auto mt-10 rounded-2xl border-2 border-blue-200 bg-white p-6 shadow-md space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center shrink-0">
                        <Lock className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-black text-slate-900">Enter Admin Key To Open System Settings</h2>
                        <p className="text-xs text-slate-500">Protected system controls require the Admin Security Key.</p>
                      </div>
                    </div>
                    <form onSubmit={handleUnlockSettings} className="space-y-3">
                      <div className="relative">
                        <input
                          type={showSettingsKey ? 'text' : 'password'}
                          autoFocus
                          required
                          value={settingsKeyInput}
                          onChange={e => {
                            setSettingsKeyInput(e.target.value);
                            if (settingsKeyError) setSettingsKeyError('');
                          }}
                          placeholder="Enter Admin Key"
                          className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSettingsKey(prev => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          title={showSettingsKey ? 'Hide Key' : 'Show Key'}
                        >
                          {showSettingsKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {settingsKeyError && (
                        <p className="text-xs font-bold text-rose-700">{settingsKeyError}</p>
                      )}
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveModule('dashboard')}
                          className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-black text-white cursor-pointer"
                        >
                          Unlock Settings
                        </button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <SettingsPage />
                )
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <MobileBottomNav onOpenMobileMenu={() => setIsSidebarOpen(true)} />

      {/* Global Modals */}
      <CreateOrderModal
        isOpen={isOrderModalOpen}
        orderToEdit={orderToEdit}
        initialCustomerName={orderModalInitialCustomer}
        onClose={() => {
          setIsOrderModalOpen(false);
          setOrderToEdit(null);
          setOrderModalInitialCustomer(undefined);
        }}
        onOpenAddParty={() => {
          setIsOrderModalOpen(false);
          setOrderToEdit(null);
          setActiveModule(addPartyTargetModule);
        }}
      />

      <ReceiveCuttingModal
        isOpen={isReceiveCuttingModalOpen}
        onClose={() => {
          setIsReceiveCuttingModalOpen(false);
          setReceiveCuttingOrderId(null);
        }}
        preselectedOrderId={receiveCuttingOrderId}
      />

      <CreateSaleInvoiceModal
        isOpen={isInvoiceModalOpen}
        onClose={() => {
          setIsInvoiceModalOpen(false);
          setInvoiceOrderId(null);
        }}
        preselectedOrderId={invoiceOrderId}
      />

      {/* Printable Invoice Modal */}
      {invoiceForPrint && (
        <PrintInvoiceModal
          invoice={invoiceForPrint}
          onClose={() => setSelectedInvoiceId(null)}
        />
      )}

      {/* Admin / Manager Key Protection Modal for Opening Bills / Invoices */}
      <BillUnlockModal
        isOpen={isBillUnlockOpen}
        scope={billUnlockScope}
        onCancel={cancelBillUnlock}
        onUnlock={verifyBillUnlock}
      />

      {/* Daily 8:00 PM Excel Backup Reminder Popup for Admin */}
      {isBackupReminderOpen && currentUser.role === 'admin' && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 z-[140] w-[calc(100%-2rem)] max-w-sm rounded-2xl border-2 border-emerald-500 bg-white p-4 shadow-2xl space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  Aaj ka Backup Download kar lein?
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Daily 8:00 PM reminder — save your Excel backup (Orders, Cutting, Ledger, Stock, Users).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissBackupReminder}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Dismiss reminder"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={dismissBackupReminder}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
            >
              Later
            </button>
            <button
              type="button"
              onClick={downloadFullExcelBackup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-black text-white shadow-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Backup - Excel</span>
            </button>
          </div>
        </div>
      )}

      {/* Offline Status Indicator */}
      <OfflineIndicator />

      {/* Real-time Notifications */}
      <ToastContainer />

      {/* Global In-App PDF Viewer (View First, Download Only on Demand) */}
      <GlobalPdfViewerModal />
    </div>
  );
};

export default function App() {
  return (
    <FactoryProvider>
      <FactoryAppContent />
    </FactoryProvider>
  );
}
