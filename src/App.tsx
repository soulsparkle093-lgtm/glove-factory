/**
 * Gloves Factory ERP - Auto System
 * Integrated Leather Gloves Manufacturing ERP
 * React + Vite + Firebase Firestore + Tailwind CSS
 */
import React, { useEffect, useState } from 'react';
import { Download, Eye, EyeOff, Lock, RefreshCw, ShieldAlert, Unlock, X } from 'lucide-react';
import { FactoryProvider, useFactory } from './context/FactoryContext';
import { FactorySidebar } from './components/layout/FactorySidebar';
import { FactoryHeader } from './components/layout/FactoryHeader';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { ToastContainer } from './components/common/ToastContainer';
import { GlobalPdfViewerModal } from './components/common/GlobalPdfViewerModal';
import { BillUnlockModal } from './components/common/BillUnlockModal';
import { SplashScreen } from './components/common/SplashScreen';
import { AuthFlow } from './components/auth/AuthFlow';
import { AppLockSetupModal } from './components/auth/AppLockSetupModal';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import { useAppZoom } from './hooks/useAppZoom';
import {
  canAccessModule,
  getFirstAllowedModule,
  resolveUserPermissions
} from './utils/permissions';
import {
  AppLockMode,
  getUserAppLockState,
  isUserPendingAppLockSetup,
  toggleUserAppLockModeWithPassword,
  verifyUserAppPassword
} from './utils/appLock';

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

const getModuleBannerTitle = (activeModule: string): string => {
  switch (activeModule) {
    case 'orders':
    case 'order_companies':
    case 'company_detail':
    case 'order_detail':
      return 'CUSTOMER ORDERS';
    case 'po_orders':
      return 'PURCHASE ORDERS';
    case 'cuttings':
      return 'CUTTING MANAGEMENT';
    case 'daily_activity':
      return 'DAILY ACTIVITY REPORT';
    case 'stitching':
      return 'STITCHING MANAGEMENT';
    case 'stock_management':
      return 'STOCK MANAGEMENT';
    case 'purchase':
      return 'LEATHER & MATERIAL PURCHASES';
    case 'local_ledger':
      return 'LOCAL LEDGER';
    case 'export_ledger':
      return 'EXPORT LEDGER';
    case 'khata':
      return 'LEDGER BOOK';
    case 'staff':
      return 'FACTORY STAFF & CUTTERS';
    case 'expense':
      return 'FACTORY EXPENSES';
    case 'recycle_bin':
      return 'RECYCLE BIN';
    case 'users':
      return 'ADMIN USERS & APPROVALS';
    case 'settings':
      return 'SYSTEM SETTINGS';
    default:
      return String(activeModule || 'MODULE').replace(/_/g, ' ').toUpperCase();
  }
};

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
    verifyDashboardAdminKey,
    showToast
  } = useFactory();

  const [splashDone, setSplashDone] = useState(false);
  const {
    zoomPercent,
    zoomLevels,
    setZoomPercent,
    zoomIn,
    zoomOut,
    resetZoom,
    canZoomIn,
    canZoomOut,
    isFullScreen,
    isWorkspaceFullScreen,
    toggleFullScreen
  } = useAppZoom();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('erp_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const manualSidebarPrefRef = React.useRef<boolean>(isSidebarCollapsed);

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      manualSidebarPrefRef.current = next;
      try {
        localStorage.setItem('erp_sidebar_collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const [khataModeBannerLabel, setKhataModeBannerLabel] = useState<string>('');

  useEffect(() => {
    const onAutoShrink = (event: Event) => {
      const custom = event as CustomEvent<{ collapsed?: boolean }>;
      const shouldCollapse = Boolean(custom?.detail?.collapsed);
      if (shouldCollapse) {
        setIsSidebarCollapsed(true);
      } else {
        setIsSidebarCollapsed(manualSidebarPrefRef.current);
      }
    };
    window.addEventListener('factory:auto-shrink-sidebar', onAutoShrink);
    return () => window.removeEventListener('factory:auto-shrink-sidebar', onAutoShrink);
  }, []);

  useEffect(() => {
    const onKhataModeLabel = (event: Event) => {
      const custom = event as CustomEvent<{ label?: string }>;
      setKhataModeBannerLabel(String(custom?.detail?.label || ''));
    };
    window.addEventListener('factory:khata-mode-label', onKhataModeLabel);
    return () => window.removeEventListener('factory:khata-mode-label', onKhataModeLabel);
  }, []);

  useEffect(() => {
    if (activeModule !== 'khata') {
      setKhataModeBannerLabel('');
    }
  }, [activeModule]);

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

  // Per-User App Password Lock & MOD Mode
  const [isAppUnlocked, setIsAppUnlocked] = useState(false);
  const [pendingLockSetupUserId, setPendingLockSetupUserId] = useState<string | null>(null);
  const [userLockMode, setUserLockMode] = useState<AppLockMode>('lock');
  const [appPwdInput, setAppPwdInput] = useState('');
  const [showAppPwd, setShowAppPwd] = useState(false);
  const [appPwdError, setAppPwdError] = useState('');
  const [isUnlockingApp, setIsUnlockingApp] = useState(false);

  // Floating MOD Circle Button + Privacy Key Modal state
  const [isModModalOpen, setIsModModalOpen] = useState(false);
  const [isCreatingLockFromMod, setIsCreatingLockFromMod] = useState(false);
  const [modPwdInput, setModPwdInput] = useState('');
  const [showModPwd, setShowModPwd] = useState(false);
  const [modPwdError, setModPwdError] = useState('');
  const [isTogglingMod, setIsTogglingMod] = useState(false);

  // Dashboard Lock & System Settings Lock states (restored)
  const [isDashboardUnlocked, setIsDashboardUnlocked] = useState(false);
  const [dashPwdInput, setDashPwdInput] = useState('');
  const [showDashPwd, setShowDashPwd] = useState(false);
  const [dashPwdError, setDashPwdError] = useState('');
  const [isUnlockingDash, setIsUnlockingDash] = useState(false);

  const [isSettingsUnlocked, setIsSettingsUnlocked] = useState(false);
  const [settingsPwdInput, setSettingsPwdInput] = useState('');
  const [showSettingsPwd, setShowSettingsPwd] = useState(false);
  const [settingsPwdError, setSettingsPwdError] = useState('');

  useEffect(() => {
    setAppPwdInput('');
    setShowAppPwd(false);
    setAppPwdError('');
    setIsModModalOpen(false);
    setIsCreatingLockFromMod(false);
    setModPwdInput('');
    setModPwdError('');
    setIsDashboardUnlocked(false);
    setDashPwdInput('');
    setShowDashPwd(false);
    setDashPwdError('');
    setIsSettingsUnlocked(false);
    setSettingsPwdInput('');
    setShowSettingsPwd(false);
    setSettingsPwdError('');
    if (!currentUser) {
      setIsAppUnlocked(false);
      setPendingLockSetupUserId(null);
      return;
    }
    if (isUserPendingAppLockSetup(currentUser.id)) {
      setPendingLockSetupUserId(currentUser.id);
      setIsAppUnlocked(false);
      return;
    }
    setPendingLockSetupUserId(null);
    const lockState = getUserAppLockState(currentUser);
    setUserLockMode(lockState.lockMode);
    setIsAppUnlocked(lockState.lockMode === 'unlock');
  }, [currentUser?.id]);

  // Re-lock Dashboard and System Settings whenever leaving those pages, and reset header height var off-dashboard
  useEffect(() => {
    if (typeof window !== 'undefined' && activeModule !== 'dashboard') {
      document.documentElement.style.setProperty('--erp-header-h', '0px');
    }
    if (activeModule !== 'dashboard') {
      setIsDashboardUnlocked(false);
      setDashPwdInput('');
      setShowDashPwd(false);
      setDashPwdError('');
    }
    if (activeModule !== 'settings') {
      setIsSettingsUnlocked(false);
      setSettingsPwdInput('');
      setShowSettingsPwd(false);
      setSettingsPwdError('');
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

  const handleUnlockApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUnlockingApp) return;
    setIsUnlockingApp(true);
    setAppPwdError('');
    try {
      const ok = await verifyUserAppPassword(currentUser, appPwdInput);
      if (ok) {
        setIsAppUnlocked(true);
        setAppPwdInput('');
        setShowAppPwd(false);
        setAppPwdError('');
      } else {
        setAppPwdError('Wrong Password');
      }
    } finally {
      setIsUnlockingApp(false);
    }
  };

  const handleLockApp = () => {
    setIsAppUnlocked(false);
    setAppPwdInput('');
    setShowAppPwd(false);
    setAppPwdError('');
    setIsDashboardUnlocked(false);
    setDashPwdInput('');
    setDashPwdError('');
    setIsSettingsUnlocked(false);
    setSettingsPwdInput('');
    setSettingsPwdError('');
  };

  const handleUnlockDashboard = (e: React.FormEvent) => {
    e.preventDefault();
    if (isUnlockingDash) return;
    setIsUnlockingDash(true);
    setDashPwdError('');
    try {
      const adminDashOk = verifyDashboardAdminKey(dashPwdInput);
      if (adminDashOk) {
        setIsDashboardUnlocked(true);
        setDashPwdInput('');
        setShowDashPwd(false);
        setDashPwdError('');
      } else {
        setDashPwdError('Wrong Dashboard Key. Access Denied.');
      }
    } finally {
      setIsUnlockingDash(false);
    }
  };

  const handleUnlockSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const expected = (settings.settingsAdminKey || '1234').trim();
    const entered = settingsPwdInput.trim();
    if (entered && entered === expected) {
      setIsSettingsUnlocked(true);
      setSettingsPwdInput('');
      setShowSettingsPwd(false);
      setSettingsPwdError('');
    } else {
      setSettingsPwdError('Wrong Admin Key. Access Denied.');
    }
  };

  const handleOpenModCircle = () => {
    const latest = getUserAppLockState(currentUser);
    if (!latest.hasPassword) {
      setIsCreatingLockFromMod(true);
      return;
    }
    setModPwdInput('');
    setShowModPwd(false);
    setModPwdError('');
    setIsModModalOpen(true);
  };

  const handleConfirmModToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isTogglingMod) return;
    setIsTogglingMod(true);
    setModPwdError('');
    try {
      const res = await toggleUserAppLockModeWithPassword(currentUser, modPwdInput);
      if (!res.ok || !res.lockMode) {
        setModPwdError(res.message || 'Wrong Password');
        return;
      }
      setUserLockMode(res.lockMode);
      setIsModModalOpen(false);
      setModPwdInput('');
      setModPwdError('');
      showToast(res.lockMode === 'lock' ? '🔒 Lock Mode Active' : '🔓 Unlock Mode Active', 'success');
    } finally {
      setIsTogglingMod(false);
    }
  };

  if (pendingLockSetupUserId && currentUser && pendingLockSetupUserId === currentUser.id) {
    return (
      <div className="min-h-screen bg-slate-900">
        <AppLockSetupModal
          isOpen={true}
          userId={currentUser.id}
          userLabel={currentUser.username || currentUser.name || currentUser.email}
          onComplete={mode => {
            setPendingLockSetupUserId(null);
            setUserLockMode(mode);
            setIsAppUnlocked(true);
          }}
        />
        <ToastContainer />
      </div>
    );
  }

  if (!isAppUnlocked) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
          <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 px-6 py-5 text-white flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-blue-100" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-black tracking-tight">Gloves Factory ERP</h1>
              <p className="text-xs text-blue-100 mt-0.5 truncate">
                Enter Password To Open App ({currentUser.username || currentUser.name || currentUser.email})
              </p>
            </div>
          </div>

          <form onSubmit={handleUnlockApp} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                App Password *
              </label>
              <div className="relative">
                <input
                  type={showAppPwd ? 'text' : 'password'}
                  autoFocus
                  required
                  autoComplete="off"
                  value={appPwdInput}
                  onChange={e => {
                    setAppPwdInput(e.target.value);
                    if (appPwdError) setAppPwdError('');
                  }}
                  placeholder="Enter Password"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAppPwd(prev => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showAppPwd ? 'Hide Password' : 'Show Password'}
                >
                  {showAppPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {appPwdError && (
                <p className="mt-1.5 text-xs font-black text-rose-600">{appPwdError}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isUnlockingApp}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              <span>{isUnlockingApp ? 'Checking...' : 'Unlock App'}</span>
            </button>
          </form>
        </div>
        <ToastContainer />
      </div>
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

  const addPartyTargetModule = 'khata' as const;

  const isLedgerRoute =
    activeModule === 'khata' ||
    activeModule === 'local_ledger' ||
    activeModule === 'export_ledger';

  return (
    <div className="min-h-screen bg-white flex flex-col font-sans text-slate-800 antialiased selection:bg-blue-100 selection:text-blue-900 overflow-x-clip overscroll-x-none w-full max-w-full">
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
      {!isWorkspaceFullScreen && (
        <FactorySidebar
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={handleToggleSidebarCollapse}
        />
      )}

      {/* Main Content Area */}
      <div
        className={`${
          isWorkspaceFullScreen
            ? 'pl-0'
            : isSidebarCollapsed
              ? 'md:pl-20'
              : 'md:pl-72'
        } flex flex-col flex-1 min-w-0 w-full max-w-full pb-16 md:pb-0 transition-all duration-200`}
      >
        {activeModule === 'dashboard' && (
          <FactoryHeader
            onOpenMobileMenu={() => setIsSidebarOpen(true)}
            isSidebarCollapsed={isSidebarCollapsed}
            onToggleSidebarCollapse={handleToggleSidebarCollapse}
            onOpenNewOrder={handleOpenNewOrder}
            onOpenNewCutting={() => handleOpenCutting()}
            onOpenNewStitching={() => window.dispatchEvent(new Event('factory:open-stitching-order'))}
            onLockApp={handleLockApp}
            userLockMode={userLockMode}
            onOpenModCircle={handleOpenModCircle}
            zoomPercent={zoomPercent}
            zoomLevels={zoomLevels}
            onSelectZoom={setZoomPercent}
            onZoomIn={zoomIn}
            onZoomOut={zoomOut}
            onResetZoom={resetZoom}
            canZoomIn={canZoomIn}
            canZoomOut={canZoomOut}
            isFullScreen={isFullScreen}
            onToggleFullScreen={toggleFullScreen}
          />
        )}

        <main className={`flex-1 min-w-0 w-full max-w-full overflow-x-clip bg-white ${
          isLedgerRoute ? 'p-0 sm:p-3 lg:p-4' : 'p-2 sm:p-3 lg:p-4'
        }`}>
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
              {activeModule !== 'dashboard' && (
                <div
                  className={`print:hidden rounded-xl bg-gradient-to-r from-blue-50 via-blue-100/80 to-indigo-50 border border-blue-200 px-3 py-2 text-center shadow-2xs ${
                    isLedgerRoute ? 'mx-2 mt-2 mb-1.5 sm:mx-0 sm:mt-0 sm:mb-2.5' : 'mb-2.5 sm:mb-3'
                  }`}
                >
                  <h1 className="text-sm sm:text-base font-black tracking-wide text-blue-950 uppercase">
                    {activeModule === 'khata' && khataModeBannerLabel
                      ? khataModeBannerLabel
                      : getModuleBannerTitle(activeModule)}
                  </h1>
                </div>
              )}

              {activeModule === 'dashboard' && (
                !isDashboardUnlocked ? (
                  <div className="max-w-md mx-auto mt-6 sm:mt-10 rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
                    <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 px-6 py-5 text-white flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                        <Lock className="w-5 h-5 text-blue-100" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base sm:text-lg font-black tracking-tight">Dashboard Locked</h2>
                        <p className="text-xs text-blue-100 mt-0.5 truncate">
                          Enter Admin Dashboard Key to open Dashboard
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleUnlockDashboard} className="p-6 space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Dashboard Key *
                        </label>
                        <div className="relative">
                          <input
                            type={showDashPwd ? 'text' : 'password'}
                            autoFocus
                            required
                            autoComplete="off"
                            value={dashPwdInput}
                            onChange={e => {
                              setDashPwdInput(e.target.value);
                              if (dashPwdError) setDashPwdError('');
                            }}
                            placeholder="Enter Dashboard Key"
                            className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowDashPwd(prev => !prev)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label={showDashPwd ? 'Hide Password' : 'Show Password'}
                          >
                            {showDashPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        {dashPwdError && (
                          <p className="mt-1.5 text-xs font-black text-rose-600">{dashPwdError}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {canAccessModule(currentUser, 'orders', settings) && (
                          <button
                            type="button"
                            onClick={() => setActiveModule('orders')}
                            className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                          >
                            Open Orders
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={isUnlockingDash}
                          className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black shadow-sm cursor-pointer disabled:opacity-50"
                        >
                          <Unlock className="w-4 h-4" />
                          <span>{isUnlockingDash ? 'Checking...' : 'Unlock Dashboard'}</span>
                        </button>
                      </div>
                    </form>
                  </div>
                ) : (
                  <DashboardPage
                    onOpenNewOrder={handleOpenNewOrder}
                    onOpenNewCutting={() => handleOpenCutting()}
                    onOpenSaleModal={() => handleOpenSaleInvoice()}
                    onLockApp={handleLockApp}
                  />
                )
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
                  <div className="max-w-md mx-auto mt-6 sm:mt-10 rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
                    <div className="bg-slate-900 px-6 py-5 text-white flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                        <Lock className="w-5 h-5 text-amber-300" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base sm:text-lg font-black tracking-tight">System Settings Locked</h2>
                        <p className="text-xs text-slate-300 mt-0.5 truncate">
                          Enter System Settings Key to continue
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleUnlockSettings} className="p-6 space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          System Settings Key *
                        </label>
                        <div className="relative">
                          <input
                            type={showSettingsPwd ? 'text' : 'password'}
                            autoFocus
                            required
                            autoComplete="off"
                            value={settingsPwdInput}
                            onChange={e => {
                              setSettingsPwdInput(e.target.value);
                              if (settingsPwdError) setSettingsPwdError('');
                            }}
                            placeholder="Enter System Settings Key"
                            className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowSettingsPwd(prev => !prev)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label={showSettingsPwd ? 'Hide Key' : 'Show Key'}
                          >
                            {showSettingsPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                        {settingsPwdError && (
                          <p className="mt-1.5 text-xs font-black text-rose-600">{settingsPwdError}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveModule(firstAllowedModule)}
                          className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black shadow-sm cursor-pointer"
                        >
                          <Unlock className="w-4 h-4" />
                          <span>Unlock Settings</span>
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
                  Download Today&apos;s Backup?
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

      {/* Privacy Key Daalein Popup for Switching MOD */}
      {isModModalOpen && (
        <div
          className="fixed inset-0 z-[170] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={e => {
            if (e.target === e.currentTarget && !isTogglingMod) setIsModModalOpen(false);
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="bg-blue-600 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-blue-100" />
                <div>
                  <h3 className="font-black text-sm">Enter Privacy Key</h3>
                  <p className="text-[11px] text-blue-100">
                    Current: {userLockMode === 'lock' ? '🔒 Lock Mode' : '🔓 Unlock Mode'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-blue-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmModToggle} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  App Lock Password *
                </label>
                <div className="relative">
                  <input
                    type={showModPwd ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="off"
                    value={modPwdInput}
                    onChange={e => {
                      setModPwdInput(e.target.value);
                      if (modPwdError) setModPwdError('');
                    }}
                    placeholder="Enter your App Lock Password"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 font-mono text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowModPwd(p => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showModPwd ? 'Hide password' : 'Show password'}
                  >
                    {showModPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {modPwdError && (
                  <p className="mt-1.5 text-xs font-black text-rose-600">{modPwdError}</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isTogglingMod}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isTogglingMod ? 'Checking...' : 'Confirm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create App Lock from MOD button when user previously skipped */}
      <AppLockSetupModal
        isOpen={isCreatingLockFromMod}
        userId={currentUser.id}
        userLabel={currentUser.username || currentUser.name || currentUser.email}
        initialStep="create_password"
        onComplete={mode => {
          setIsCreatingLockFromMod(false);
          setUserLockMode(mode);
          showToast('🔒 App Lock Saved & Lock Mode Activated', 'success');
        }}
      />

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
