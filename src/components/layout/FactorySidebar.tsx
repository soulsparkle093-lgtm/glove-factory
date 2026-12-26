import React from 'react';
import {
  LayoutDashboard,
  FileText,
  Scissors,
  ShoppingBag,
  BookOpen,
  Users,
  TrendingDown,
  Settings,
  X,
  ShieldCheck,
  PackageCheck,
  Shirt,
  Trash2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Menu,
  Shield,
  ClipboardList
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { FactoryModule } from '../../types/factory';
import { canAccessModule } from '../../utils/permissions';
import { isOrderClosedStatus } from '../../utils/factoryFormatters';

interface FactorySidebarProps {
  isOpen: boolean;
  onClose: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const FactorySidebar: React.FC<FactorySidebarProps> = ({
  isOpen,
  onClose,
  isCollapsed = false,
  onToggleCollapse
}) => {
  const {
    activeModule,
    setActiveModule,
    setSelectedOrderId,
    setSelectedCompanyName,
    orders,
    recycleBin,
    settings,
    currentUser
  } = useFactory();

  const activeOrdersCount = (orders || []).filter(o => !isOrderClosedStatus(o.status)).length;
  const canSeeOrdersFooter = canAccessModule(currentUser, 'orders', settings);

  const navItems: {
    id: FactoryModule;
    labelEn: string;
    description: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
    badgeColor?: string;
  }[] = [
    { id: 'dashboard', labelEn: 'Dashboard', description: 'Overview & Analytics', icon: LayoutDashboard },
    { id: 'orders', labelEn: 'Customer Orders', description: 'Customers, Orders & Production', icon: FileText, badge: activeOrdersCount > 0 ? activeOrdersCount : undefined, badgeColor: 'bg-blue-600' },
    { id: 'cuttings', labelEn: 'Cutting Management', description: 'Worker & Contractor Cutting', icon: Scissors },
    { id: 'daily_activity', labelEn: 'Daily Activity Report', description: 'Daily Cutting, Export & Closing Report', icon: CalendarDays },
    { id: 'stitching', labelEn: 'Stitching Management', description: 'Stitching Orders & Stitcher Ledger', icon: Shirt },
    { id: 'stock_management', labelEn: 'Stock Management', description: 'Cutting Stock & Deliveries', icon: PackageCheck },
    { id: 'purchase', labelEn: 'Leather Purchase', description: 'Raw Leather & Materials', icon: ShoppingBag },
    { id: 'material_po_orders', labelEn: 'PO Orders', description: 'Supplier Material Orders', icon: ClipboardList },
    { id: 'khata', labelEn: 'Ledger Book', description: 'Accounts & Statements', icon: BookOpen },
    { id: 'staff', labelEn: 'Factory Staff', description: 'Cutters, Wages & Attendance', icon: Users },
    { id: 'expense', labelEn: 'Factory Expenses', description: 'Daily Factory Overheads', icon: TrendingDown },
    { id: 'recycle_bin', labelEn: 'Recycle Bin', description: 'Restore Deleted Items', icon: Trash2, badge: (recycleBin || []).length > 0 ? (recycleBin || []).length : undefined, badgeColor: 'bg-rose-600' },
    { id: 'users', labelEn: 'Admin Users', description: 'Approvals & Permissions', icon: Shield },
    { id: 'settings', labelEn: 'System Settings', description: 'Factory Profile & Preferences', icon: Settings }
  ];

  const visibleNavItems = navItems.filter(item => canAccessModule(currentUser, item.id, settings));

  const handleNav = (mod: FactoryModule) => {
    if (mod === 'orders') {
      setSelectedOrderId(null);
      setSelectedCompanyName(null);
      window.dispatchEvent(new Event('factory:reset-orders-view'));
    }
    if (mod === 'khata') {
      window.dispatchEvent(new Event('factory:reset-khata-home'));
    }
    setActiveModule(mod);
    if (mod === 'stock_management') {
      window.history.pushState({}, '', '/stock-management');
    } else if (mod === 'daily_activity') {
      window.history.pushState({}, '', '/daily-activity');
    } else if (
      window.location.pathname === '/stock-management' ||
      window.location.pathname === '/daily-activity' ||
      window.location.pathname.startsWith('/settings') ||
      window.location.pathname.startsWith('/system-settings')
    ) {
      window.history.pushState({}, '', '/');
    }
    onClose();
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-35 md:hidden transition-opacity"
        />
      )}

      {/* Sidebar container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-40 md:z-20 bg-white border-r border-slate-200 flex flex-col transition-all duration-200 ease-in-out md:translate-x-0 print:hidden ${
          isCollapsed ? 'w-20' : 'w-72'
        } ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {/* Brand Header */}
        <div
          className={`h-16 sm:h-18 border-b border-slate-100 flex items-center bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 text-white shrink-0 ${
            isCollapsed ? 'justify-center px-2' : 'px-4 justify-between'
          }`}
        >
          <div className={`flex items-center gap-3 min-w-0 ${isCollapsed ? 'hidden' : ''}`}>
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center font-bold text-white shadow-inner backdrop-blur-xs shrink-0">
              <ShieldCheck className="w-5 h-5 text-blue-200" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-sm tracking-tight text-white leading-tight truncate">
                Glove Factory ERP
              </h1>
              <p className="text-[11px] font-medium text-blue-200 tracking-wide truncate">
                Auto Manufacturing System
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title={isCollapsed ? 'Expand Sidebar (>)' : 'Collapse Sidebar (<)'}
                aria-label={isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white transition cursor-pointer shrink-0"
              >
                <Menu className="w-4 h-4 shrink-0" />
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                )}
              </button>
            )}
            <button
              onClick={onClose}
              className="md:hidden p-1.5 rounded-lg text-blue-200 hover:bg-white/10"
              aria-label="Close Sidebar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Factory Quick Header Bar */}
        <div
          className={`px-4 py-2.5 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between gap-2 text-xs ${
            isCollapsed ? 'hidden' : ''
          }`}
        >
          <span className="font-bold text-blue-950 truncate">{settings.factoryName}</span>
          <span className="text-[10px] bg-blue-200/80 text-blue-900 px-2 py-0.5 rounded-full font-bold uppercase shrink-0">
            {currentUser?.role || 'Sialkot'}
          </span>
        </div>

        {/* Navigation items */}
        <nav className={`flex-1 overflow-y-auto py-3 space-y-1 ${isCollapsed ? 'px-2' : 'px-3'}`}>
          {visibleNavItems.map(item => {
            const Icon = item.icon;
            const isActive =
              activeModule === item.id ||
              (item.id === 'khata' &&
                (activeModule === 'export_ledger' || activeModule === 'local_ledger')) ||
              (item.id === 'orders' &&
                (activeModule === 'order_detail' ||
                  activeModule === 'po_orders' ||
                  activeModule === 'order_companies' ||
                  activeModule === 'company_detail'));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                title={item.labelEn}
                aria-label={item.labelEn}
                className={`relative w-full flex items-center rounded-xl font-medium text-xs sm:text-sm transition-all duration-150 cursor-pointer ${
                  isCollapsed
                    ? 'justify-center px-2 py-3'
                    : 'justify-between px-3.5 py-2.5'
                } ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25 font-bold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <div className={`flex items-center gap-3 min-w-0 ${isCollapsed ? 'gap-0' : 'truncate'}`}>
                  <Icon className={`shrink-0 ${isCollapsed ? 'w-5 h-5' : 'w-4 h-4'} ${isActive ? 'text-white' : 'text-slate-500'}`} />
                  <div className={`text-left truncate ${isCollapsed ? 'hidden' : ''}`}>
                    <span className="block leading-tight">{item.labelEn}</span>
                    <span className={`text-[10px] block ${isActive ? 'text-blue-100 font-normal' : 'text-slate-400'}`}>
                      {item.description}
                    </span>
                  </div>
                </div>

                {item.badge !== undefined && (
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                      isCollapsed ? 'absolute top-1 right-1 px-1.5 py-0 text-[9px]' : ''
                    } ${
                      isActive
                        ? 'bg-white text-blue-700'
                        : item.badgeColor ? `${item.badgeColor} text-white` : 'bg-slate-200 text-slate-800'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quick System Status Card at Footer */}
        <div className={`p-3 border-t border-slate-200 bg-slate-50/90 text-xs space-y-2 ${isCollapsed ? 'hidden' : ''}`}>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Auto System Status</span>
            <span className="text-emerald-700 font-bold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Real-time Active
            </span>
          </div>
          {canSeeOrdersFooter && (
            <div className="grid grid-cols-1 gap-2 text-center">
              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200">
                <span className="text-[10px] text-blue-800 font-semibold block">Active Orders</span>
                <span className="text-xs font-black text-blue-900">{activeOrdersCount} Orders</span>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
