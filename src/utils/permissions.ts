import { FactorySettings } from '../data/initialFactoryData';
import { ErpStaffPermissions, ErpUserAccount, FactoryModule } from '../types/factory';

export type PermissionKey = keyof ErpStaffPermissions;

export interface PermissionGroupDefinition {
  id: string;
  title: string;
  subtitle: string;
  items: Array<{
    key: PermissionKey;
    label: string;
    description: string;
    adminOnly?: boolean;
  }>;
}

export const PERMISSION_GROUPS: PermissionGroupDefinition[] = [
  {
    id: 'main',
    title: 'GROUP 1 - MAIN',
    subtitle: 'Dashboard & Customer Orders access',
    items: [
      { key: 'canViewDashboard', label: 'View Dashboard', description: 'Open Factory Dashboard & metrics' },
      { key: 'canViewOrders', label: 'View Customer Orders', description: 'View customer orders, POs & company folders' },
      { key: 'canEditOrders', label: 'Edit / Close Orders', description: 'Create, edit, transfer stock & close orders' },
      { key: 'canDeleteOrders', label: 'Delete Orders', description: 'Move orders or order rows to Recycle Bin' }
    ]
  },
  {
    id: 'production',
    title: 'GROUP 2 - PRODUCTION',
    subtitle: 'Cutting & Stitching department access',
    items: [
      { key: 'canViewCutting', label: 'View Cutting Management', description: 'View cutters roster & cutting ledgers' },
      { key: 'canEditCutting', label: 'Add / Edit Cutting Entries', description: 'Issue/receive/return cutting & cutting cash entries' },
      { key: 'canViewStitching', label: 'View Stitching Management', description: 'View stitchers & stitching ledgers' },
      { key: 'canEditStitching', label: 'Add / Edit Stitching Entries', description: 'Give/receive/return stitching & cash entries' }
    ]
  },
  {
    id: 'delivery_bill',
    title: 'GROUP 3 - DELIVERY & BILL',
    subtitle: 'Dispatch, Gate Passes, Returns & Billing',
    items: [
      { key: 'canViewDelivery', label: 'View Delivery History', description: 'View outward deliveries, gate passes & stock movement' },
      { key: 'canAddDelivery', label: 'Add / Edit Delivery & Gate Pass', description: 'Dispatch pairs, edit gate passes & generate GP slips' },
      { key: 'canAddDeliveryReturn', label: 'Add Delivery Return', description: 'Record inward delivery returns from parties' },
      { key: 'canViewBills', label: 'View & Create Bills', description: 'View, print & create customer/local paper bills' }
    ]
  },
  {
    id: 'ledger_money',
    title: 'GROUP 4 - LEDGER & MONEY',
    subtitle: 'Export/Local Ledger, Expenses & Staff',
    items: [
      { key: 'canViewExportLedger', label: 'View Export Ledger', description: 'Open Export Ledger parties, bills & statements' },
      { key: 'canEditExportLedger', label: 'Add / Edit Export Ledger Entries', description: 'Create/edit export parties, bills & payments' },
      { key: 'canViewLocalLedger', label: 'View Local Ledger', description: 'Open Local Ledger parties, bills & statements' },
      { key: 'canEditLocalLedger', label: 'Add / Edit Local Ledger Entries', description: 'Create/edit local parties, bills & payments' },
      { key: 'canViewExpenses', label: 'View Factory Expenses & Purchases', description: 'Access Leather Purchase & Factory Expenses' },
      { key: 'canViewStaff', label: 'View Factory Staff & Wages', description: 'Open Factory Staff wages & attendance' }
    ]
  },
  {
    id: 'settings',
    title: 'GROUP 5 - SETTINGS',
    subtitle: 'Recycle Bin, User Management & System Config',
    items: [
      { key: 'canOpenSystemSettings', label: 'View System Settings', description: 'Admin Only system configuration & keys', adminOnly: true },
      { key: 'canManageUsers', label: 'Manage Staff & Permissions', description: 'Admin Only user approvals & role access', adminOnly: true },
      { key: 'canEmptyRecycleBin', label: 'Access Recycle Bin & Restore/Delete', description: 'View Recycle Bin and restore or empty items' }
    ]
  }
];

export const ALL_OFF_PERMISSIONS: ErpStaffPermissions = {
  canViewDashboard: false,
  canViewOrders: false,
  canEditOrders: false,
  canDeleteOrders: false,
  canViewCutting: false,
  canEditCutting: false,
  canViewStitching: false,
  canEditStitching: false,
  canViewDelivery: false,
  canAddDelivery: false,
  canAddDeliveryReturn: false,
  canViewBills: false,
  canViewExportLedger: false,
  canEditExportLedger: false,
  canViewLocalLedger: false,
  canEditLocalLedger: false,
  canViewExpenses: false,
  canViewStaff: false,
  canOpenSystemSettings: false,
  canManageUsers: false,
  canEmptyRecycleBin: false
};

export const ADMIN_ALL_PERMISSIONS: ErpStaffPermissions = {
  canViewDashboard: true,
  canViewOrders: true,
  canEditOrders: true,
  canDeleteOrders: true,
  canViewCutting: true,
  canEditCutting: true,
  canViewStitching: true,
  canEditStitching: true,
  canViewDelivery: true,
  canAddDelivery: true,
  canAddDeliveryReturn: true,
  canViewBills: true,
  canViewExportLedger: true,
  canEditExportLedger: true,
  canViewLocalLedger: true,
  canEditLocalLedger: true,
  canViewExpenses: true,
  canViewStaff: true,
  canOpenSystemSettings: true,
  canManageUsers: true,
  canEmptyRecycleBin: true
};

export function resolveUserPermissions(user?: ErpUserAccount | null): ErpStaffPermissions {
  if (!user) return ADMIN_ALL_PERMISSIONS;
  if (user.role === 'admin') return ADMIN_ALL_PERMISSIONS;

  const raw = (user.permissions || {}) as Partial<ErpStaffPermissions>;
  const hasGranularKeys =
    typeof raw.canViewDashboard === 'boolean' ||
    typeof raw.canViewExportLedger === 'boolean' ||
    typeof raw.canViewLocalLedger === 'boolean' ||
    typeof raw.canViewCutting === 'boolean';

  if (hasGranularKeys) {
    return {
      canViewDashboard: Boolean(raw.canViewDashboard),
      canViewOrders: Boolean(raw.canViewOrders),
      canEditOrders: Boolean(raw.canEditOrders),
      canDeleteOrders: Boolean(raw.canDeleteOrders),
      canViewCutting: Boolean(raw.canViewCutting),
      canEditCutting: Boolean(raw.canEditCutting),
      canViewStitching: Boolean(raw.canViewStitching),
      canEditStitching: Boolean(raw.canEditStitching),
      canViewDelivery: Boolean(raw.canViewDelivery),
      canAddDelivery: Boolean(raw.canAddDelivery),
      canAddDeliveryReturn: Boolean(raw.canAddDeliveryReturn),
      canViewBills: Boolean(raw.canViewBills),
      canViewExportLedger: Boolean(raw.canViewExportLedger),
      canEditExportLedger: Boolean(raw.canEditExportLedger),
      canViewLocalLedger: Boolean(raw.canViewLocalLedger),
      canEditLocalLedger: Boolean(raw.canEditLocalLedger),
      canViewExpenses: Boolean(raw.canViewExpenses),
      canViewStaff: Boolean(raw.canViewStaff),
      canOpenSystemSettings: false,
      canManageUsers: false,
      canEmptyRecycleBin: Boolean(raw.canEmptyRecycleBin)
    };
  }

  // Backward-compatible mapping for pre-existing approved staff accounts that only stored legacy 6 flags
  const legacyOrders = Boolean(raw.canViewOrders);
  const legacyDelivery = Boolean(raw.canAddDelivery);
  const legacyBills = Boolean(raw.canViewBills);
  const legacyStaff = Boolean(raw.canViewStaff);

  return {
    canViewDashboard: legacyOrders || legacyDelivery || legacyBills || legacyStaff,
    canViewOrders: legacyOrders,
    canEditOrders: legacyOrders,
    canDeleteOrders: false,
    canViewCutting: legacyOrders,
    canEditCutting: legacyOrders,
    canViewStitching: legacyOrders,
    canEditStitching: legacyOrders,
    canViewDelivery: legacyDelivery || legacyOrders,
    canAddDelivery: legacyDelivery,
    canAddDeliveryReturn: legacyDelivery,
    canViewBills: legacyBills,
    canViewExportLedger: legacyBills,
    canEditExportLedger: legacyBills,
    canViewLocalLedger: legacyBills,
    canEditLocalLedger: legacyBills,
    canViewExpenses: legacyBills,
    canViewStaff: legacyStaff,
    canOpenSystemSettings: false,
    canManageUsers: false,
    canEmptyRecycleBin: Boolean(raw.canEmptyRecycleBin)
  };
}

export function canAccessModule(
  user: ErpUserAccount | null | undefined,
  mod: FactoryModule,
  settings?: Partial<FactorySettings>
): boolean {
  if (mod === 'stitching' && settings?.moduleVisibility?.stitching === false) return false;
  if (mod === 'cuttings' && settings?.moduleVisibility?.cutting === false) return false;

  if (!user || user.role === 'admin') return true;
  const p = resolveUserPermissions(user);

  switch (mod) {
    case 'dashboard':
      return Boolean(p.canViewDashboard);
    case 'orders':
    case 'order_detail':
    case 'po_orders':
    case 'order_companies':
    case 'company_detail':
      return Boolean(p.canViewOrders);
    case 'cuttings':
      return Boolean(p.canViewCutting);
    case 'daily_activity':
      return Boolean(p.canViewDashboard || p.canViewCutting || p.canViewDelivery || p.canViewExportLedger || p.canViewOrders);
    case 'stitching':
      return Boolean(p.canViewStitching);
    case 'stock_management':
      return Boolean(p.canViewDelivery || p.canViewCutting || p.canViewOrders);
    case 'purchase':
    case 'material_po_orders':
    case 'expense':
      return Boolean(p.canViewExpenses);
    case 'export_ledger':
      return Boolean(p.canViewExportLedger);
    case 'local_ledger':
      return Boolean(p.canViewLocalLedger);
    case 'khata':
      return Boolean(p.canViewExportLedger || p.canViewLocalLedger || p.canViewBills);
    case 'staff':
      return Boolean(p.canViewStaff);
    case 'recycle_bin':
      return Boolean(p.canEmptyRecycleBin);
    case 'settings':
      return false;
    case 'users':
      return Boolean(p.canManageUsers);
    default:
      return false;
  }
}

export function getFirstAllowedModule(
  user: ErpUserAccount | null | undefined,
  settings?: Partial<FactorySettings>
): FactoryModule {
  const candidates: FactoryModule[] = [
    'dashboard',
    'orders',
    'cuttings',
    'stitching',
    'stock_management',
    'khata',
    'purchase',
    'staff',
    'expense',
    'recycle_bin'
  ];
  for (const mod of candidates) {
    if (canAccessModule(user, mod, settings)) return mod;
  }
  return 'dashboard';
}
