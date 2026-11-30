import React from 'react';
import { 
  Menu, 
  Plus, 
  Scissors, 
  Boxes, 
  Receipt 
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';

interface FactoryHeaderProps {
  onOpenMobileMenu: () => void;
  onOpenNewOrder: () => void;
  onOpenNewCutting: () => void;
  onOpenNewStitching: () => void;
}

export const FactoryHeader: React.FC<FactoryHeaderProps> = ({
  onOpenMobileMenu,
  onOpenNewOrder,
  onOpenNewCutting,
  onOpenNewStitching
}) => {
  const { activeModule, setActiveModule, settings } = useFactory();

  const getModuleTitle = () => {
    switch (activeModule) {
      case 'dashboard':
        return { en: 'Factory Dashboard', sub: 'Overview & Production Metrics' };
      case 'orders':
      case 'order_companies':
      case 'company_detail':
        return { en: 'Customer Orders', sub: 'Companies, Orders & Production' };
      case 'order_detail':
        return { en: 'Customer Orders', sub: 'Full Order Detail & History' };
      case 'cuttings':
        return { en: 'Cutting Management', sub: 'Factory Workers & Outside Contractors' };
      case 'stitching':
        return { en: 'Stitching Management', sub: 'Stitching Orders & Stitcher Ledger' };
      case 'stock':
        return { en: 'Ready Stock', sub: 'Finished Gloves Inventory (Auto Log)' };
      case 'sales':
        return { en: 'Sale Invoices & Billing', sub: 'Customer Invoices & Dispatch' };
      case 'purchase':
        return { en: 'Leather & Material Purchases', sub: 'Raw Hides & Supplies' };
      case 'khata':
        return { en: 'Ledger Book', sub: 'Receivables & Payables' };
      case 'staff':
        return { en: 'Factory Staff & Cutters', sub: 'Piece-rate Wages & Attendance' };
      case 'expense':
        return { en: 'Factory Expenses', sub: 'Operational Overheads' };
      case 'cashbook':
        return { en: 'Cashbook Register', sub: 'Daily Cash In & Out' };
      case 'reports':
        return { en: 'Reports & Analytics', sub: 'P&L, Production & Stock Valuation' };
      case 'settings':
        return { en: 'System Settings', sub: 'Factory Profile & Preferences' };
      default:
        return { en: 'Gloves Factory ERP', sub: 'Industrial System' };
    }
  };

  const title = getModuleTitle();

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Left: Mobile Toggle & Page Title */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 sm:p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 shrink-0"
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
            <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium truncate">
              Leather Gloves Manufacturing ERP System
            </p>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          {/* Quick assign work only when in stitching module */}
          {activeModule === 'stitching' && (
            <button
              onClick={onOpenNewStitching}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-sm transition active:scale-95"
              title="Give Stitching to a Stitcher"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>+ Give Stitching</span>
            </button>
          )}

          {/* Primary Quick New Order */}
          <button
            onClick={onOpenNewOrder}
            className="inline-flex items-center gap-1 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/25 transition active:scale-95 whitespace-nowrap"
            title="Create Customer Order"
          >
            <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="hidden xs:inline sm:inline">New Order</span>
            <span className="xs:hidden sm:hidden">Order</span>
          </button>
        </div>
      </div>
    </header>
  );
};
