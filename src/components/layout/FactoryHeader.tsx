import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  Plus,
  Scissors,
  Bell,
  UserCircle2,
  LogOut,
  KeyRound,
  X,
  CheckCheck,
  Shield,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  Minus,
  Maximize2,
  Minimize2,
  RotateCcw
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { resolveUserPermissions } from '../../utils/permissions';
import { ZoomLevel } from '../../hooks/useAppZoom';
import {
  getUserAppLockState,
  setUserAppLockPassword,
  verifyUserAppPassword
} from '../../utils/appLock';

interface FactoryHeaderProps {
  onOpenMobileMenu: () => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebarCollapse?: () => void;
  onOpenNewOrder: () => void;
  onOpenNewCutting: () => void;
  onOpenNewStitching: () => void;
  onLockApp?: () => void;
  userLockMode?: 'lock' | 'unlock';
  onOpenModCircle?: () => void;
  zoomPercent?: ZoomLevel;
  zoomLevels?: readonly ZoomLevel[];
  onSelectZoom?: (level: ZoomLevel) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onResetZoom?: () => void;
  canZoomIn?: boolean;
  canZoomOut?: boolean;
  isFullScreen?: boolean;
  onToggleFullScreen?: () => void;
  khataModeLabel?: string;
}

export const FactoryHeader: React.FC<FactoryHeaderProps> = ({
  onOpenMobileMenu,
  isSidebarCollapsed = false,
  onToggleSidebarCollapse,
  onOpenNewOrder,
  onOpenNewStitching,
  onLockApp,
  userLockMode = 'lock',
  onOpenModCircle,
  zoomPercent = 100,
  zoomLevels = [75, 90, 100, 110, 125, 150],
  onSelectZoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  canZoomIn = true,
  canZoomOut = true,
  isFullScreen = false,
  onToggleFullScreen,
  khataModeLabel
}) => {
  const {
    activeModule,
    setActiveModule,
    currentUser,
    erpNotifications = [],
    markNotificationRead,
    markAllNotificationsRead,
    changeCurrentUserPassword,
    logoutUserAccount,
    showToast
  } = useFactory();

  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isChangePwdOpen, setIsChangePwdOpen] = useState(false);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [isSavingPwd, setIsSavingPwd] = useState(false);

  // Per-User Change App Password Modal state
  const [isChangeAppPwdOpen, setIsChangeAppPwdOpen] = useState(false);
  const [oldAppPwd, setOldAppPwd] = useState('');
  const [newAppPwd, setNewAppPwd] = useState('');
  const [confirmAppPwd, setConfirmAppPwd] = useState('');
  const [showOldAppPwd, setShowOldAppPwd] = useState(false);
  const [showNewAppPwd, setShowNewAppPwd] = useState(false);
  const [showConfirmAppPwd, setShowConfirmAppPwd] = useState(false);
  const [appPwdError, setAppPwdError] = useState('');
  const [appPwdSuccess, setAppPwdSuccess] = useState('');
  const [isSavingAppPwd, setIsSavingAppPwd] = useState(false);

  const [isZoomMenuOpen, setIsZoomMenuOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const mobileZoomMenuRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    document.documentElement.style.setProperty('--erp-header-h', '0px');
  }, []);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setIsNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
      const inDesktopZoom = zoomMenuRef.current?.contains(e.target as Node);
      const inMobileZoom = mobileZoomMenuRef.current?.contains(e.target as Node);
      if (!inDesktopZoom && !inMobileZoom) {
        setIsZoomMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const visibleNotifs = React.useMemo(() => {
    if (!currentUser) return [];
    return erpNotifications
      .filter(n => {
        if (currentUser.role === 'admin') return n.recipientRole === 'admin';
        return n.recipientRole === 'user' && n.recipientEmail === currentUser.normalizedEmail;
      })
      .slice(0, 20);
  }, [erpNotifications, currentUser]);

  const unreadCount = visibleNotifs.filter(n => !n.isRead).length;
  const perms = resolveUserPermissions(currentUser);
  const canEditOrders = perms.canEditOrders;
  const canEditStitching = perms.canEditStitching;

  const getModuleTitle = () => {
    switch (activeModule) {
      case 'dashboard':
        return { en: 'Factory Dashboard', sub: 'Overview & Metrics', desc: 'Leather Gloves Manufacturing ERP System' };
      case 'orders':
      case 'order_companies':
      case 'company_detail':
        return { en: 'Customer Orders', sub: 'Orders & Production', desc: 'Customers, purchase orders, cutting & delivery tracking' };
      case 'po_orders':
        return { en: 'Purchase Orders (PO)', sub: 'PO Intake', desc: 'Customer PO intake, rates & conversion to orders' };
      case 'order_detail':
        return { en: 'Customer Orders', sub: 'Order Detail', desc: 'Full order progress, cutting, stitching & dispatch history' };
      case 'cuttings':
        return { en: 'Cutting Management', sub: 'Cutters & Makers', desc: 'In-house cutting men, outside makers & material units' };
      case 'daily_activity':
        return { en: 'Daily Activity Report', sub: 'Diary & Closing', desc: 'Daily cutting, export / out dispatch & closing register' };
      case 'stitching':
        return { en: 'Stitching Management', sub: 'Stitcher Ledger', desc: 'Stitching orders, issues, receives & piece-rate balances' };
      case 'stock_management':
        return { en: 'Stock Management', sub: 'Inventory & Stock', desc: 'Available glove stock, cutting sync, deliveries & returns' };
      case 'purchase':
        return { en: 'Leather & Material Purchases', sub: 'Raw Hides', desc: 'Raw leather hides, supplies & supplier payments' };
      case 'material_po_orders':
        return { en: 'PO Orders', sub: 'Supplier Purchases', desc: 'Material purchase orders, receiving, supplier ledger & stock' };
      case 'export_ledger':
        return { en: 'Export Ledger', sub: 'Export Buyers', desc: 'Export customers, invoices, bills & balances' };
      case 'local_ledger':
        return { en: 'Local Ledger', sub: 'Local Parties', desc: 'Local buyers, suppliers, receive bills & balances' };
      case 'khata': {
        const cleanLabel = (khataModeLabel || '').trim();
        if (/export/i.test(cleanLabel)) {
          return { en: 'Export Ledger', sub: 'Export Buyers', desc: 'Export customers, bills, statements & balances' };
        }
        if (/local/i.test(cleanLabel)) {
          return { en: 'Local Ledger', sub: 'Local Parties', desc: 'Local parties, supplier bills, receive bills & balances' };
        }
        if (/advance/i.test(cleanLabel)) {
          return { en: 'Advance Ledger', sub: 'Advances', desc: 'Advance payments, recoveries, bills & party balances' };
        }
        return { en: 'Ledger Book', sub: 'Receivables & Payables', desc: 'Local, Export & Advance customer/supplier accounts' };
      }
      case 'staff':
        return { en: 'Factory Staff & Cutters', sub: 'Wages & Staff', desc: 'Staff salaries, piece-rate wages & attendance' };
      case 'expense':
        return { en: 'Factory Expenses', sub: 'Overheads', desc: 'Daily factory expenses & overhead register' };
      case 'recycle_bin':
        return { en: 'Recycle Bin', sub: 'Deleted Records', desc: 'Restore deleted records or permanently remove with Private Key' };
      case 'users':
        return { en: 'Admin Users & Approvals', sub: 'Access Control', desc: 'Approve users and configure module & action permissions' };
      case 'settings':
        return { en: 'System Settings', sub: 'Configuration', desc: 'Factory profile, invoice prefixes, security & backup preferences' };
      default:
        return { en: 'Glove Factory ERP', sub: 'Industrial System', desc: 'Leather Gloves Manufacturing ERP System' };
    }
  };

  const title = getModuleTitle();

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPwd) return;
    setPwdError('');
    if (newPwd !== confirmPwd) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    setIsSavingPwd(true);
    try {
      await changeCurrentUserPassword(currPwd, newPwd);
      setCurrPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setIsChangePwdOpen(false);
    } catch (err: any) {
      setPwdError(err?.message || 'Could not update password.');
    } finally {
      setIsSavingPwd(false);
    }
  };

  useEffect(() => {
    if (!appPwdSuccess || !isChangeAppPwdOpen) return;
    const timer = window.setTimeout(() => {
      setIsChangeAppPwdOpen(false);
      setAppPwdSuccess('');
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [appPwdSuccess, isChangeAppPwdOpen]);

  const handleAppPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingAppPwd || !currentUser) return;
    setAppPwdError('');
    setAppPwdSuccess('');

    const oldVal = oldAppPwd.trim();
    const newVal = newAppPwd.trim();
    const confVal = confirmAppPwd.trim();

    setIsSavingAppPwd(true);
    try {
      if (!oldVal) {
        setAppPwdError('Current password is incorrect.');
        return;
      }
      const oldOk = await verifyUserAppPassword(currentUser, oldAppPwd);
      if (!oldOk) {
        setAppPwdError('Current password is incorrect.');
        return;
      }
      if (!newVal) {
        setAppPwdError('Please enter your new App Password.');
        return;
      }
      if (newVal !== confVal) {
        setAppPwdError('New passwords do not match.');
        return;
      }

      const currState = getUserAppLockState(currentUser);
      const nextMode = currState.hasPassword ? currState.lockMode : 'lock';
      await setUserAppLockPassword(currentUser.id, newVal, nextMode);
      setOldAppPwd('');
      setNewAppPwd('');
      setConfirmAppPwd('');
      setAppPwdSuccess('App Password updated successfully.');
      showToast('App Password updated successfully.', 'success');
    } finally {
      setIsSavingAppPwd(false);
    }
  };

  const renderZoomBar = (compactMobile: boolean) => (
    <div
      className={`items-center rounded-lg md:rounded-xl border border-blue-200 bg-blue-50/70 shadow-2xs shrink-0 ${
        compactMobile ? 'inline-flex p-0' : 'hidden md:inline-flex p-0.5'
      }`}
      role="group"
      aria-label="Screen Zoom Controls"
    >
      <button
        type="button"
        onClick={onZoomOut}
        disabled={!canZoomOut}
        title="Zoom Out (Ctrl + -)"
        aria-label="Zoom Out"
        className={`inline-flex items-center justify-center rounded-md md:rounded-lg text-blue-800 hover:bg-blue-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition ${
          compactMobile ? 'w-5 h-5' : 'w-7 h-7'
        }`}
      >
        <Minus className={compactMobile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} />
      </button>

      <div className="relative" ref={compactMobile ? mobileZoomMenuRef : zoomMenuRef}>
        <button
          type="button"
          onClick={() => setIsZoomMenuOpen(prev => !prev)}
          title="Select Zoom Level (75% - 150%)"
          className={`rounded-md md:rounded-lg font-mono font-black text-blue-900 hover:bg-blue-100 cursor-pointer transition text-center ${
            compactMobile ? 'px-1.5 h-5 text-[10px] min-w-[38px]' : 'px-2 h-7 text-xs min-w-[50px]'
          }`}
        >
          {zoomPercent}%
        </button>
        {isZoomMenuOpen && (
          <div className="absolute right-0 mt-1.5 w-32 rounded-xl border border-blue-200 bg-white shadow-xl py-1 z-50">
            {zoomLevels.map(lvl => (
              <button
                key={lvl}
                type="button"
                onClick={() => {
                  onSelectZoom?.(lvl);
                  setIsZoomMenuOpen(false);
                }}
                className={`w-full px-3 py-1.5 text-left text-xs font-mono font-bold flex items-center justify-between cursor-pointer ${
                  zoomPercent === lvl
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                }`}
              >
                <span>{lvl}%</span>
                {lvl === 100 && (
                  <span className={`text-[10px] font-sans font-bold ${zoomPercent === lvl ? 'text-blue-100' : 'text-blue-600'}`}>
                    Medium
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onZoomIn}
        disabled={!canZoomIn}
        title="Zoom In (Ctrl + +)"
        aria-label="Zoom In"
        className={`inline-flex items-center justify-center rounded-md md:rounded-lg text-blue-800 hover:bg-blue-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition ${
          compactMobile ? 'w-5 h-5' : 'w-7 h-7'
        }`}
      >
        <Plus className={compactMobile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} />
      </button>

      <span className={`w-px bg-blue-200 mx-0.5 ${compactMobile ? 'h-3' : 'h-4'}`} aria-hidden="true" />

      <button
        type="button"
        onClick={onToggleFullScreen}
        title={isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
        aria-label={isFullScreen ? 'Exit Full Screen' : 'Full Screen'}
        className={`inline-flex items-center justify-center rounded-md md:rounded-lg text-xs font-bold cursor-pointer transition ${
          compactMobile ? 'w-5 h-5' : 'w-7 h-7'
        } ${
          isFullScreen
            ? 'bg-blue-700 text-white hover:bg-blue-800'
            : 'text-blue-800 hover:bg-blue-100'
        }`}
      >
        {isFullScreen ? (
          <Minimize2 className={compactMobile ? 'w-2.5 h-2.5 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        ) : (
          <Maximize2 className={compactMobile ? 'w-2.5 h-2.5 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        )}
      </button>

      <button
        type="button"
        onClick={onResetZoom}
        disabled={zoomPercent === 100}
        title="Reset Zoom to 100% Medium (Ctrl + 0)"
        aria-label="Reset Zoom to 100%"
        className={`inline-flex items-center justify-center rounded-md md:rounded-lg text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition ${
          compactMobile ? 'w-5 h-5' : 'w-7 h-7'
        }`}
      >
        <RotateCcw className={compactMobile ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      </button>
    </div>
  );

  return (
    <>
      <header
        ref={headerRef}
        className="relative z-30 w-full bg-white border-b border-slate-200 print:hidden"
      >
        <div className="px-2 sm:px-5 lg:px-7 min-h-10 md:min-h-16 py-1 md:py-2 flex flex-nowrap md:flex-wrap items-center justify-between gap-1.5 sm:gap-3 min-w-0">
          {/* Left: Mobile Toggle & Page Title */}
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={onOpenMobileMenu}
              className="md:hidden p-1 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0 cursor-pointer"
              aria-label="Toggle Navigation"
            >
              <Menu className="w-4.5 h-4.5" />
            </button>
            {onToggleSidebarCollapse && (
              <button
                type="button"
                onClick={onToggleSidebarCollapse}
                title={isSidebarCollapsed ? 'Expand Menu (>)' : 'Collapse Menu (<)'}
                aria-label={isSidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
                className="hidden md:inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 shrink-0 cursor-pointer transition"
              >
                <Menu className="w-4 h-4 shrink-0" />
                {isSidebarCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                )}
              </button>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-[16px] sm:text-[18px] font-bold text-slate-900 tracking-tight truncate leading-tight">
                  {title.en}
                </h2>
                <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100 hidden xl:inline-block shrink-0">
                  {title.sub}
                </span>
              </div>
              <p className="hidden sm:block text-xs text-slate-500 font-medium truncate">
                {title.desc}
              </p>
            </div>
          </div>

          {/* Right: Desktop Zoom Bar + Compact Mobile Actions + Bell + User Profile + Lock */}
          <div className="flex flex-nowrap md:flex-wrap items-center justify-end gap-1 sm:gap-2 shrink-0 max-w-full">
            {renderZoomBar(false)}

            <PWAInstallButton compact />
            {activeModule === 'stitching' && canEditStitching && (
              <button
                onClick={onOpenNewStitching}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[14px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition active:scale-95 cursor-pointer"
                title="Give Stitching to a Stitcher"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>+ Give Stitching</span>
              </button>
            )}

            {canEditOrders && (
              <button
                onClick={onOpenNewOrder}
                className="inline-flex items-center gap-0.5 sm:gap-1 h-6 sm:h-auto px-1.5 sm:px-3.5 sm:py-2 rounded-lg sm:rounded-xl text-[10.5px] sm:text-[14px] font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs sm:shadow-md sm:shadow-blue-500/25 transition active:scale-95 whitespace-nowrap cursor-pointer"
                title="Create Customer Order"
              >
                <Plus className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
                <span className="hidden sm:inline">New Order</span>
                <span className="sm:hidden">Order</span>
              </button>
            )}

            {/* Notification Bell */}
            {currentUser && (
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsNotifOpen(prev => !prev);
                    setIsProfileOpen(false);
                  }}
                  className="relative inline-flex items-center justify-center w-6 h-6 sm:w-auto sm:h-auto sm:p-2 rounded-lg sm:rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[14px] sm:min-w-[16px] h-3.5 sm:h-4 px-0.5 sm:px-1 rounded-full bg-rose-600 text-white text-[8px] sm:text-[9px] font-black flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {isNotifOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden z-50">
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-black text-slate-900 uppercase">Notifications</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllNotificationsRead()}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>Mark all read</span>
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {visibleNotifs.length === 0 ? (
                        <div className="p-5 text-center text-xs text-slate-500">
                          No notifications yet.
                        </div>
                      ) : (
                        visibleNotifs.map(n => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              void markNotificationRead(n.id);
                              if (n.type === 'approval_request' && currentUser.role === 'admin') {
                                setActiveModule('users');
                                setIsNotifOpen(false);
                              }
                            }}
                            className={`w-full text-left px-4 py-3 text-xs space-y-0.5 hover:bg-slate-50 cursor-pointer ${
                              n.isRead ? 'bg-white' : 'bg-blue-50/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">{n.title}</span>
                              {!n.isRead && <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0" />}
                            </div>
                            <p className="text-[11px] text-slate-600">{n.message}</p>
                            <p className="text-[10px] text-slate-400">
                              {new Date(n.createdAt).toLocaleString()}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* User Profile Dropdown */}
            {currentUser && (
              <div className="relative" ref={profileRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(prev => !prev);
                    setIsNotifOpen(false);
                  }}
                  className="inline-flex items-center justify-center sm:gap-1.5 w-6 h-6 sm:w-auto sm:h-auto sm:px-2.5 sm:py-1.5 rounded-full sm:rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  <UserCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600 shrink-0" />
                  {activeModule !== 'settings' && (
                    <span className="hidden md:inline max-w-[110px] truncate">{currentUser.fullName}</span>
                  )}
                </button>

                {isProfileOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden z-50 text-xs">
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-0.5">
                      <div className="font-black text-slate-900 truncate">{currentUser.fullName}</div>
                      <div className="text-[11px] text-slate-500 truncate">{currentUser.email}</div>
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-black uppercase">
                          <Shield className="w-3 h-3" />
                          <span>{currentUser.role.replace(/_/g, ' ')}</span>
                        </span>
                      </div>
                    </div>
                    <div className="p-1.5 space-y-1">
                      {currentUser.role === 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            setActiveModule('users');
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-blue-50 font-bold text-blue-700 cursor-pointer"
                        >
                          <Shield className="w-3.5 h-3.5 text-blue-600" />
                          <span>Admin Users &amp; Approvals</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false);
                          setOldAppPwd('');
                          setNewAppPwd('');
                          setConfirmAppPwd('');
                          setShowOldAppPwd(false);
                          setShowNewAppPwd(false);
                          setShowConfirmAppPwd(false);
                          setAppPwdError('');
                          setAppPwdSuccess('');
                          setIsChangeAppPwdOpen(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-blue-50 font-bold text-blue-700 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                        <span>Change App Password</span>
                      </button>
                      {currentUser.passwordHash && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            setPwdError('');
                            setIsChangePwdOpen(true);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-slate-100 font-bold text-slate-700 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                          <span>Change Password</span>
                        </button>
                      )}
                      {onLockApp && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsProfileOpen(false);
                            onLockApp();
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-slate-100 font-bold text-slate-800 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5 text-slate-700" />
                          <span>Lock App</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false);
                          logoutUserAccount('You have been logged out safely.');
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-rose-50 font-bold text-rose-700 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Logout</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {onLockApp && (
              <button
                type="button"
                onClick={onLockApp}
                className="inline-flex items-center justify-center sm:gap-1.5 w-6 h-6 sm:w-auto sm:h-auto sm:px-3 sm:py-2 rounded-full sm:rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-xs transition active:scale-95 whitespace-nowrap cursor-pointer"
                title="Lock App"
              >
                <Lock className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="hidden sm:inline">Lock App</span>
              </button>
            )}

            {onOpenModCircle && (
              <button
                type="button"
                onClick={onOpenModCircle}
                title={userLockMode === 'lock' ? 'Lock Mode (Click to switch)' : 'Unlock Mode (Click to switch)'}
                aria-label={userLockMode === 'lock' ? 'Lock Mode' : 'Unlock Mode'}
                className={`w-6 h-6 sm:w-9 sm:h-9 rounded-full shrink-0 flex items-center justify-center shadow-xs transition active:scale-95 cursor-pointer border sm:border-2 ${
                  userLockMode === 'lock'
                    ? 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-amber-400'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-400'
                }`}
              >
                {userLockMode === 'lock' ? (
                  <Lock className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
                ) : (
                  <Unlock className="w-3 h-3 sm:w-4 sm:h-4 shrink-0" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Ultra-thin Mobile Zoom Strip (hidden on md+ laptop/desktop) */}
        <div className="md:hidden border-t border-slate-100 bg-slate-50/70 px-2 py-0.5 flex items-center justify-center">
          {renderZoomBar(true)}
        </div>
      </header>

      {/* Change Password Modal */}
      {isChangePwdOpen && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingPwd) setIsChangePwdOpen(false);
          }}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-black text-sm flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                <span>Change Account Password</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsChangePwdOpen(false)}
                className="p-1 rounded hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePasswordSubmit} className="p-5 space-y-3.5 text-xs">
              {pwdError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-rose-800 font-bold">
                  {pwdError}
                </div>
              )}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Current Password *</label>
                <input
                  type="password"
                  required
                  value={currPwd}
                  onChange={e => setCurrPwd(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">New Strong Password *</label>
                <input
                  type="password"
                  required
                  value={newPwd}
                  onChange={e => setNewPwd(e.target.value)}
                  placeholder="Min 8 chars, 1 upper, 1 number, 1 symbol"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Confirm New Password *</label>
                <input
                  type="password"
                  required
                  value={confirmPwd}
                  onChange={e => setConfirmPwd(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsChangePwdOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingPwd}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 font-black text-white cursor-pointer disabled:opacity-50"
                >
                  {isSavingPwd ? 'Saving...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Per-User Change App Password Modal */}
      {isChangeAppPwdOpen && currentUser && (
        <div
          onClick={e => {
            if (e.target === e.currentTarget && !isSavingAppPwd) setIsChangeAppPwdOpen(false);
          }}
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 bg-blue-600 text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-black text-sm flex items-center gap-2 truncate">
                  <KeyRound className="w-4 h-4 text-blue-100 shrink-0" />
                  <span>Change Your App Password</span>
                </h3>
                <p className="text-[11px] text-blue-100 truncate mt-0.5">
                  {currentUser.fullName} ({currentUser.email})
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingAppPwd}
                onClick={() => setIsChangeAppPwdOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-blue-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAppPasswordSubmit} className="p-5 space-y-3.5 text-xs">
              {appPwdError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2.5 text-rose-800 font-black">
                  {appPwdError}
                </div>
              )}
              {appPwdSuccess && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-emerald-800 font-black">
                  {appPwdSuccess}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Current App Password *
                </label>
                <div className="relative">
                  <input
                    type={showOldAppPwd ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="off"
                    value={oldAppPwd}
                    onChange={e => {
                      setOldAppPwd(e.target.value);
                      if (appPwdError) setAppPwdError('');
                    }}
                    placeholder="Enter current App Password"
                    className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOldAppPwd(p => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showOldAppPwd ? 'Hide password' : 'Show password'}
                  >
                    {showOldAppPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  New App Password *
                </label>
                <div className="relative">
                  <input
                    type={showNewAppPwd ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={newAppPwd}
                    onChange={e => {
                      setNewAppPwd(e.target.value);
                      if (appPwdError) setAppPwdError('');
                    }}
                    placeholder="Enter new App Password"
                    className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewAppPwd(p => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showNewAppPwd ? 'Hide password' : 'Show password'}
                  >
                    {showNewAppPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Confirm New App Password *
                </label>
                <div className="relative">
                  <input
                    type={showConfirmAppPwd ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmAppPwd}
                    onChange={e => {
                      setConfirmAppPwd(e.target.value);
                      if (appPwdError) setAppPwdError('');
                    }}
                    placeholder="Re-enter new App Password"
                    className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmAppPwd(p => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showConfirmAppPwd ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmAppPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingAppPwd}
                  onClick={() => setIsChangeAppPwdOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAppPwd}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 font-black text-white cursor-pointer disabled:opacity-50"
                >
                  {isSavingAppPwd ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
