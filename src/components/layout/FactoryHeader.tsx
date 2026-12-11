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
  Lock
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { resolveUserPermissions } from '../../utils/permissions';

interface FactoryHeaderProps {
  onOpenMobileMenu: () => void;
  onOpenNewOrder: () => void;
  onOpenNewCutting: () => void;
  onOpenNewStitching: () => void;
  onLockApp?: () => void;
}

export const FactoryHeader: React.FC<FactoryHeaderProps> = ({
  onOpenMobileMenu,
  onOpenNewOrder,
  onOpenNewStitching,
  onLockApp
}) => {
  const {
    activeModule,
    setActiveModule,
    currentUser,
    erpNotifications = [],
    markNotificationRead,
    markAllNotificationsRead,
    changeCurrentUserPassword,
    logoutUserAccount
  } = useFactory();

  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isChangePwdOpen, setIsChangePwdOpen] = useState(false);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [isSavingPwd, setIsSavingPwd] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setIsNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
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
        return { en: 'Factory Dashboard', sub: 'Overview & Production Metrics' };
      case 'orders':
      case 'order_companies':
      case 'company_detail':
        return { en: 'Customer Orders', sub: 'Customers, Orders & Production' };
      case 'po_orders':
        return { en: 'Purchase Orders (PO)', sub: 'Customer PO Intake & Conversion' };
      case 'order_detail':
        return { en: 'Customer Orders', sub: 'Full Order Detail & History' };
      case 'cuttings':
        return { en: 'Cutting Management', sub: 'Factory Workers & Outside Contractors' };
      case 'daily_activity':
        return { en: 'Daily Activity Report', sub: 'Daily Cutting, Export / Out & Closing Report' };
      case 'stitching':
        return { en: 'Stitching Management', sub: 'Stitching Orders & Stitcher Ledger' };
      case 'stock_management':
        return { en: 'Stock Management', sub: 'Cutting Stock, Deliveries & Returns' };
      case 'purchase':
        return { en: 'Leather & Material Purchases', sub: 'Raw Hides & Supplies' };
      case 'export_ledger':
        return { en: 'Export Ledger', sub: 'Export Buyers, Bills & Khata' };
      case 'local_ledger':
        return { en: 'Local Ledger', sub: 'Local Parties, Suppliers & Bills' };
      case 'khata':
        return { en: 'Ledger Book', sub: 'Receivables & Payables' };
      case 'staff':
        return { en: 'Factory Staff & Cutters', sub: 'Piece-rate Wages & Attendance' };
      case 'expense':
        return { en: 'Factory Expenses', sub: 'Operational Overheads' };
      case 'recycle_bin':
        return { en: 'Recycle Bin', sub: 'Restore or Permanently Delete Records' };
      case 'users':
        return { en: 'Admin Users & Approvals', sub: 'Approve, Reject & Block Users' };
      case 'settings':
        return { en: 'System Settings', sub: 'Factory Profile, Security & Access' };
      default:
        return { en: 'Glove Factory ERP', sub: 'Industrial System' };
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

  return (
    <>
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
          {/* Left: Mobile Toggle & Page Title */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={onOpenMobileMenu}
              className="lg:hidden p-1.5 sm:p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0 cursor-pointer"
              aria-label="Toggle Navigation"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm sm:text-lg font-black text-slate-900 tracking-tight truncate">
                  {title.en}
                </h2>
                <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100 hidden sm:inline-block shrink-0">
                  {title.sub}
                </span>
              </div>
              {activeModule !== 'settings' && activeModule !== 'users' && (
                <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">
                  Leather Gloves Manufacturing ERP System
                </p>
              )}
            </div>
          </div>

          {/* Right: Actions + Bell + User Profile */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <PWAInstallButton compact />
            {activeModule === 'stitching' && canEditStitching && (
              <button
                onClick={onOpenNewStitching}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-sm transition active:scale-95 cursor-pointer"
                title="Give Stitching to a Stitcher"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>+ Give Stitching</span>
              </button>
            )}

            {canEditOrders && (
              <button
                onClick={onOpenNewOrder}
                className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/25 transition active:scale-95 whitespace-nowrap cursor-pointer"
                title="Create Customer Order"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="hidden sm:inline">New Order</span>
                <span className="sm:hidden">Order</span>
              </button>
            )}

            {onLockApp && (
              <button
                type="button"
                onClick={onLockApp}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-xs transition active:scale-95 whitespace-nowrap cursor-pointer"
                title="Lock App"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Lock App</span>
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
                  className="relative p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center">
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  <UserCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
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
          </div>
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
    </>
  );
};
