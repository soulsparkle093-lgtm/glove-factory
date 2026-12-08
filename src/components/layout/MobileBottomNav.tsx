import React from 'react';
import { LayoutDashboard, FileText, Scissors, PackageCheck, BookOpen, Menu } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { FactoryModule } from '../../types/factory';
import { canAccessModule } from '../../utils/permissions';
import { isOrderClosedStatus } from '../../utils/factoryFormatters';

interface MobileBottomNavProps {
  onOpenMobileMenu: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ onOpenMobileMenu }) => {
  const { activeModule, setActiveModule, setSelectedOrderId, setSelectedCompanyName, orders, settings, currentUser } = useFactory();

  const activeOrdersCount = (orders || []).filter(o => !isOrderClosedStatus(o.status)).length;

  const items: {
    id: FactoryModule | 'menu';
    labelEn: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'dashboard', labelEn: 'Dashboard', icon: LayoutDashboard },
    { id: 'orders', labelEn: 'Orders', icon: FileText, badge: activeOrdersCount > 0 ? activeOrdersCount : undefined },
    { id: 'cuttings', labelEn: 'Cutting', icon: Scissors },
    { id: 'stock_management', labelEn: 'Stock', icon: PackageCheck },
    { id: 'khata', labelEn: 'Ledger', icon: BookOpen },
    { id: 'menu', labelEn: 'Menu', icon: Menu }
  ];

  const visibleItems = items.filter(item => {
    if (item.id === 'menu') return true;
    return canAccessModule(currentUser, item.id, settings);
  });

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 py-1 grid grid-flow-col auto-cols-fr items-center lg:hidden shadow-xl">
      {visibleItems.map(item => {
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
            onClick={() => {
              if (item.id === 'menu') {
                onOpenMobileMenu();
              } else {
                if (item.id === 'orders') {
                  setSelectedOrderId(null);
                  setSelectedCompanyName(null);
                  window.dispatchEvent(new Event('factory:reset-orders-view'));
                }
                if (item.id === 'khata') {
                  window.dispatchEvent(new Event('factory:reset-khata-home'));
                }
                setActiveModule(item.id);
              }
            }}
            className={`relative flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition min-w-0 ${
              isActive
                ? 'text-blue-600 font-bold'
                : 'text-slate-500 font-medium hover:text-slate-800'
            }`}
          >
            <div className="relative">
              <Icon className={`w-4 h-4 sm:w-5 sm:h-5 transition-transform ${isActive ? 'text-blue-600 scale-105' : 'text-slate-400'}`} />
              {item.badge !== undefined && (
                <span className="absolute -top-1.5 -right-2 bg-rose-500 text-white text-[9px] font-black min-w-[15px] h-[15px] px-0.5 rounded-full flex items-center justify-center ring-1 ring-white">
                  {item.badge > 9 ? '9+' : item.badge}
                </span>
              )}
            </div>
            <span className="text-[10px] mt-0.5 tracking-tight truncate max-w-full">{item.labelEn}</span>
          </button>
        );
      })}
    </div>
  );
};
