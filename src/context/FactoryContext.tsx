import React, { createContext, useContext, useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import emailjs from '@emailjs/browser';
import { 
  Party, 
  Staff, 
  Product, 
  CustomerOrder, 
  Cutting, 
  StockLedgerEntry, 
  SaleInvoice, 
  PartyTransaction, 
  StaffLedgerEntry, 
  Purchase, 
  RawMaterialStock, 
  Expense, 
  CashbookEntry, 
  StaffAttendance, 
  FactoryModule,
  OrderItem,
  CuttingType,
  Cutter,
  CuttingTransaction,
  CuttingEntry,
  OrderDispatchHistory,
  CutterCategory,
  SizeMatrix,
  Stitcher,
  StitchingOrder,
  StitcherKhataTransaction,
  StitchingOrderStatus,
  StitchingHistoryEntry,
  ArticleStockItem,
  DeliveryHistoryEntry,
  FactoryStockItem,
  FactoryArticleMaster,
  StockInHistoryItem,
  StockOutHistoryItem,
  DistinctArticleStock,
  CompanyOrderStats,
  OrderCompany,
  ExtraCuttingTransfer,
  ExtraCuttingSale,
  ExportBill,
  ReceiveBill,
  BalanceTransfer,
  ArticleSizeStockSummary,
  SizeLedgerEntry,
  CutterDeleteOptions,
  RecycleBinItemType,
  RecycleBinItem,
  POStatus,
  PurchaseOrderSizeRow,
  PurchaseOrder,
  ErpUserRole,
  ErpApprovalStatus,
  ErpStaffPermissions,
  ErpUserAccount,
  ErpNotification,
  ErpCloudBackup,
  ErpCompany,
  SecurityKeyId,
  KeyChangeHistoryEntry,
  AdminSecuritySettings,
  CuttingStockTransfer,
  CustomPartyCategory,
  CustomCategoryColor,
  PartyType,
  ExportPartyCategory
} from '../types/factory';
import { ALL_OFF_PERMISSIONS, ADMIN_ALL_PERMISSIONS } from '../utils/permissions';
import { 
  defaultFactorySettings, 
  FactorySettings, 
  GLOVE_TEMPLATE_PRESETS
} from '../data/initialFactoryData';
import { formatStockInDateTime, safeStringCompare, toComparableString } from '../utils/factoryFormatters';
import {
  getDeliveredQty,
  getOrderDeliveryBreakdown,
  getOrderDerivedMetrics,
  verifyOrderSyncConsistency
} from '../utils/deliveryCalculations';
import {
  emailToDocKey,
  hashPasswordPBKDF2,
  normalizeEmail,
  sha256Hex,
  validateStrongPassword,
  verifyPasswordPBKDF2
} from '../utils/authCrypto';
import { 
  db, 
  auth,
  sendPasswordResetEmail,
  createUserWithEmailAndPassword,
  firebaseSignOut,
  isFirebaseOnline, 
  collection, 
  doc, 
  getDoc,
  getDocs, 
  query,
  where,
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot,
  writeBatch,
  serverTimestamp,
  runTransaction,
  increment,
  arrayUnion,
  deleteField
} from '../firebase';
import type { DocumentData, DocumentReference, QuerySnapshot } from 'firebase/firestore';

const LEGACY_STORAGE_KEYS = [
  'gferp_parties_v2',
  'gferp_staff_v2',
  'gferp_products_v2',
  'gferp_orders_v2',
  'gferp_cuttings_v2',
  'gferp_stock_ledger_v2',
  'gferp_invoices_v2',
  'gferp_party_txs_v2',
  'gferp_staff_ledger_v2',
  'gferp_purchases_v2',
  'gferp_raw_materials_v2',
  'gferp_expenses_v2',
  'gferp_cashbook_v2',
  'gferp_attendance_v2',
  'gferp_settings_v2',
  'gferp_cutters_v3',
  'gferp_cutting_txs_v3',
  'gferp_stitchers_v1',
  'gferp_stitching_orders_v1',
  'gferp_stitcher_khata_v1',
  'gferp_stitching_history_v1',
  'gferp_order_dispatch_history_v3',
  'gferp_order_companies_v1',
  'gferp_deleted_cutting_ids_v1',
  'gferp_stock_out_v1',
  'gferp_deleted_delivery_ids_v1',
  'gferp_deleted_order_ids_v1'
];

const DELETED_PRODUCTS_STORAGE_KEY = 'gferp_deleted_products_v1';
const RECYCLE_BIN_STORAGE_KEY = 'gferp_recycle_bin_v1';
const DEMO_SEEDED_STORAGE_KEY = 'demoSeeded';
const AUTH_SESSION_STORAGE_KEY = 'gferp_auth_session_v1';
const AUTH_GATE_STORAGE_KEY = 'gferp_auth_gate_v1';
const LAST_ACTIVE_AT_KEY = 'gferp_last_active_v1';
const REMEMBER_ME_SESSION_MS = 3650 * 24 * 60 * 60 * 1000; // Remember until Logout / storage cleared (Instagram-style)
const DEFAULT_SESSION_MS = 3650 * 24 * 60 * 60 * 1000;
const DEFAULT_MANAGER_KEY_SHA256 =
  '5d8d5f6cc2bf90e2c3d5f683b5f84284c2b03bef0eedb884ba14e15bebaccbbb';

export const COMPANY_A_ID = 'company-a';
export const COMPANY_A_KEY = 'HIGH-AIMS_8989';
export const DEFAULT_MANAGER_ACCESS_KEY = 'MGR-AIMS_2026';
export const COMPANY_A_NAME = 'Step Highaims';

const DETERMINISTIC_COMPANY_SCOPED_COLLECTIONS = new Set<string>([
  'stock_management',
  'article_stock',
  'deleted_products',
  'deleted_order_companies',
  'order_companies',
  'cutting_return_totals',
  'deleted_cutting_ids',
  'deleted_order_ids',
  'deleted_delivery_ids',
  'erp_cloud_backups'
]);

const GLOBAL_UNSCOPED_COLLECTIONS = new Set<string>([
  'erp_users',
  'erp_companies',
  'settings'
]);

interface PendingOtpChallenge {
  kind: 'signup_admin' | 'signup_manager' | 'reset_password';
  email: string;
  normalizedEmail: string;
  expiresAt: number;
  resendAvailableAt: number;
  payload?: any;
}

const readRecycleBinFromStorage = (): RecycleBinItem[] => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(RECYCLE_BIN_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeRecycleBinToStorage = (list: RecycleBinItem[]) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(RECYCLE_BIN_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore storage quota errors
  }
};

const toDeletedProductDocId = (norm: string): string => {
  const cleaned = norm.trim().toLowerCase();
  if (!cleaned) return '';
  return encodeURIComponent(cleaned).replace(/\./g, '%2E');
};

const readDeletedProductsFromStorage = (): DeletedProductItem[] => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(DELETED_PRODUCTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x: any) => x && typeof x.name === 'string' && x.name.trim().length > 0)
      .map((x: any) => ({
        id: String(x.id || toDeletedProductDocId(x.name)),
        name: String(x.name).trim().toLowerCase(),
        displayName: String(x.displayName || x.name),
        deletedAt: String(x.deletedAt || new Date().toISOString()),
        companyId: typeof x.companyId === 'string' && x.companyId.trim() ? x.companyId.trim() : COMPANY_A_ID
      }));
  } catch {
    return [];
  }
};

const writeDeletedProductsToStorage = (list: DeletedProductItem[]) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DELETED_PRODUCTS_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore storage quota errors
  }
};

// Recursively remove `undefined` values from plain objects/arrays before writing to Firestore,
// while leaving Firestore FieldValue sentinels (increment, arrayUnion, serverTimestamp) untouched.
const stripUndefined = <T,>(input: T): T => {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input
      .filter(item => item !== undefined)
      .map(item => stripUndefined(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const proto = Object.getPrototypeOf(input);
    const isPlainObject = proto === Object.prototype || proto === null;
    if (!isPlainObject) return input;
    const out: Record<string, unknown> = {};
    Object.entries(input as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    });
    return out as T;
  }
  return input;
};

const dedupeCuttersList = (rawList: Cutter[]): Cutter[] => {
  const map = new Map<string, Cutter>();
  (rawList || []).forEach(c => {
    if (!c || !c.id) return;
    if (['cutter-1', 'cutter-2', 'cutter-3', 'cutter-4', 'cutter-5', 'cutter-6', 'cutter-7'].includes(c.id)) return;
    const safeName = String(c.name || c.khataName || c.id || 'Cutting Master').trim() || 'Cutting Master';
    const normalized: Cutter = {
      ...c,
      id: String(c.id),
      name: safeName,
      khataName: String(c.khataName || `${safeName} Ledger`).trim(),
      cutterType: c.cutterType || 'cutting_man',
      isActive: c.isActive !== false,
      status: c.status || (c.isActive === false ? 'deactive' : 'active')
    };
    map.set(normalized.id, normalized);
  });
  return Array.from(map.values());
};

const normalizeStockDocumentId = (value: string): string =>
  value.trim().toLocaleLowerCase().replace(/[\\/]/g, '-');

const getDocCompanyId = (item?: { companyId?: string } | null): string =>
  item && typeof item.companyId === 'string' && item.companyId.trim() ? item.companyId.trim() : COMPANY_A_ID;

const isSameCompany = (item: { companyId?: string } | null | undefined, companyId: string): boolean =>
  getDocCompanyId(item) === companyId;

const toCompanyScopedDocId = (baseId: string, companyId: string): string =>
  companyId === COMPANY_A_ID || baseId.startsWith(`${companyId}__`) ? baseId : `${companyId}__${baseId}`;

const toStockArticleDocId = (articleName: string, companyId: string): string =>
  toCompanyScopedDocId(normalizeStockDocumentId(articleName), companyId);

const toStockManagementDocId = (articleName: string, size: string, companyId: string): string =>
  toCompanyScopedDocId(`${normalizeStockDocumentId(articleName)}__${normalizeStockDocumentId(size)}`, companyId);

const uniqueId = (prefix: string): string =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const dedupeById = <T extends { id: string }>(items: T[]): T[] => {
  const map = new Map<string, T>();
  (items || []).forEach(item => {
    if (item && item.id) map.set(item.id, item);
  });
  return Array.from(map.values());
};

const upsertById = <T extends { id: string }>(list: T[], item: T, prepend = true): T[] => {
  const filtered = (list || []).filter(x => x.id !== item.id);
  return prepend ? [item, ...filtered] : [...filtered, item];
};

const upsertManyById = <T extends { id: string }>(list: T[], items: T[], prepend = true): T[] => {
  const incomingIds = new Set(items.map(i => i.id));
  const filtered = (list || []).filter(x => !incomingIds.has(x.id));
  return prepend ? [...items, ...filtered] : [...filtered, ...items];
};

const computePartyBalanceFromLedger = (
  party: Pick<Party, 'id' | 'openingBalance'>,
  txs: PartyTransaction[]
): number => {
  const opening = Number(party.openingBalance) || 0;
  const deduped = dedupeById(txs).filter(t => t.partyId === party.id);
  return deduped.reduce((bal, tx) => {
    const amt = Number(tx.amount) || 0;
    return tx.type === 'debit' ? bal + amt : bal - amt;
  }, opening);
};

export interface DuplicateGroupPreview {
  key: string;
  collectionName: string;
  moduleLabel: string;
  summary: string;
  original: { id: string; date: string; createdAt?: string; details: string };
  duplicates: Array<{ id: string; date: string; createdAt?: string; details: string }>;
}

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface DeletedProductItem {
  id: string;
  name: string;
  displayName: string;
  deletedAt: string;
  companyId?: string;
}

interface ScopedStringBlockItem {
  id: string;
  value: string;
  companyId?: string;
}

interface FactoryContextType {
  activeModule: FactoryModule;
  setActiveModule: (m: FactoryModule) => void;
  selectedOrderId: string | null;
  setSelectedOrderId: (id: string | null) => void;
  selectedInvoiceId: string | null;
  setSelectedInvoiceId: (id: string | null) => void;
  selectedCompanyName: string | null;
  setSelectedCompanyName: (name: string | null) => void;
  selectedExportBillId: string | null;
  setSelectedExportBillId: (id: string | null) => void;
  isBillUnlockOpen: boolean;
  billUnlockScope: 'local' | 'export';
  requestBillUnlock: (onSuccess: () => void, scope?: 'local' | 'export') => void;
  cancelBillUnlock: () => void;
  verifyBillUnlock: (enteredCode: string) => Promise<boolean>;
  verifyLocalManagerKey: (enteredKey: string) => Promise<boolean>;
  isManagerKeyValue: (enteredKey: string) => Promise<boolean>;

  // Collections
  parties: Party[];
  staff: Staff[];
  products: Product[];
  orders: CustomerOrder[];
  cuttings: Cutting[];
  cutters: Cutter[];
  stitchers: Stitcher[];
  stitchingOrders: StitchingOrder[];
  stitcherKhataTransactions: StitcherKhataTransaction[];
  stitchingHistory: StitchingHistoryEntry[];
  cuttingTransactions: CuttingTransaction[];
  cuttingEntries: CuttingEntry[];
  orderDispatchHistory: OrderDispatchHistory[];
  stockLedger: StockLedgerEntry[];
  stockManagement: FactoryStockItem[];
  articleStock: ArticleStockItem[];
  deliveryHistory: DeliveryHistoryEntry[];
  articlesMaster: FactoryArticleMaster[];
  invoices: SaleInvoice[];
  partyTransactions: PartyTransaction[];
  staffLedger: StaffLedgerEntry[];
  purchases: Purchase[];
  rawMaterials: RawMaterialStock[];
  expenses: Expense[];
  cashbook: CashbookEntry[];
  attendance: StaffAttendance[];
  settings: FactorySettings;
  deletedProductsList: DeletedProductItem[];
  deletedCuttingIdsList: string[];
  deletedDeliveryIdsList: string[];
  extraCuttingTransfers: ExtraCuttingTransfer[];
  cuttingStockTransfers: CuttingStockTransfer[];
  customPartyCategories: CustomPartyCategory[];
  extraCuttingSales: ExtraCuttingSale[];
  balanceTransfers: BalanceTransfer[];
  recycleBin: RecycleBinItem[];
  exportBills: ExportBill[];
  receiveBills: ReceiveBill[];
  purchaseOrders: PurchaseOrder[];
  orderCompanies: OrderCompany[];

  // Notification Toast
  toasts: ToastMessage[];
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;

  // Recycle Bin
  archiveToRecycleBin: (item: Omit<RecycleBinItem, 'id' | 'deletedAt'>) => Promise<RecycleBinItem>;
  restoreFromRecycleBin: (id: string) => Promise<void>;
  deleteForeverFromRecycleBin: (id: string) => Promise<void>;
  emptyRecycleBin: () => Promise<void>;

  // Auth, Multi-Company, Staff Permissions, Notifications & Cloud Backup
  companies: ErpCompany[];
  activeCompanyId: string;
  activeCompany: ErpCompany | null;
  erpUsers: ErpUserAccount[];
  erpNotifications: ErpNotification[];
  currentUser: ErpUserAccount | null;
  authGateUser: ErpUserAccount | null;
  canDeleteRecords: boolean;
  canManageUsers: boolean;
  isAuthLoading: boolean;
  isRestoringCloudBackup: boolean;
  lastCloudBackupAt: string | null;
  requestAdminLoginOtp: (
    email: string,
    opts?: { requireExistingAdmin?: boolean }
  ) => Promise<{ email: string; expiresAt: number; resendAvailableAt: number; message: string }>;
  verifyAdminLoginOtp: (params: {
    email: string;
    code: string;
    rememberMe: boolean;
  }) => Promise<ErpUserAccount>;
  loginWithManagerKey: (params: {
    managerKey: string;
    rememberMe: boolean;
  }) => Promise<ErpUserAccount>;
  signupAdminWithOtpCheck: (params: {
    fullName: string;
    email: string;
    phone: string;
    factoryName: string;
    password: string;
  }) => Promise<{ email: string; expiresAt: number; resendAvailableAt: number; message: string }>;
  signupManagerWithOtpCheck: (params: {
    fullName: string;
    role: Exclude<ErpUserRole, 'admin'>;
    profession: string;
    phone: string;
    address: string;
    email: string;
    password: string;
  }) => Promise<{ email: string; expiresAt: number; resendAvailableAt: number; message: string }>;
  verifySignupOtpAndCreateAccount: (email: string, enteredOtp: string) => Promise<ErpUserAccount>;
  resendSignupOtp: (email: string) => Promise<{ expiresAt: number; resendAvailableAt: number; message: string }>;
  createAccountDirect: (params: {
    role?: 'admin' | 'manager' | 'staff';
    accountType?: 'admin' | 'manager' | 'staff' | 'manager_staff';
    username?: string;
    fullName?: string;
    name?: string;
    email: string;
    phone?: string;
    password: string;
    companyKey: string;
    customRole?: string;
    category?: 'Staff' | 'Manager' | 'Owner / Admin' | string;
    profession?: string;
    address?: string;
  }) => Promise<ErpUserAccount>;
  submitCompanyKeyForUser: (userId: string, companyKeyInput: string) => Promise<ErpUserAccount>;
  clearAuthGateUser: () => void;
  createErpCompany: (params: {
    name: string;
    companyKey: string;
    adminFullName?: string;
    adminEmail?: string;
    adminPhone?: string;
    adminPassword?: string;
  }) => Promise<ErpCompany>;
  loginUserAccount: (params: {
    identifier?: string;
    email?: string;
    username?: string;
    password: string;
    companyKey: string;
    expectedTab?: 'admin' | 'manager';
    rememberMe: boolean;
  }) => Promise<ErpUserAccount>;
  requestPasswordResetOtp: (email: string) => Promise<{ email: string; expiresAt: number; resendAvailableAt: number; message: string }>;
  verifyResetOtpAndChangePassword: (params: {
    email: string;
    enteredOtp: string;
    newPassword: string;
  }) => Promise<void>;
  requestForgotPasswordCode: (params: {
    email: string;
  }) => Promise<{
    email: string;
    message: string;
    resendAvailableAt: number;
  }>;
  verifyForgotPasswordOtp: (params: {
    email: string;
    code: string;
  }) => Promise<{ verified: boolean; resetToken: string }>;
  saveForgotPasswordNewPassword: (params: {
    email: string;
    resetToken: string;
    newPassword: string;
  }) => Promise<void>;
  changeCurrentUserPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logoutUserAccount: (reason?: string) => void;
  approveManagerUser: (userId: string, permissions?: Partial<ErpStaffPermissions>) => Promise<void>;
  rejectManagerUser: (userId: string) => Promise<void>;
  blockManagerUser: (userId: string, blocked: boolean) => Promise<void>;
  updateManagerPermissions: (userId: string, permissions: Partial<ErpStaffPermissions>) => Promise<void>;
  deleteErpUser: (userId: string) => Promise<void>;
  markNotificationRead: (notifId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  backupFactoryDataNow: (opts?: { silent?: boolean }) => Promise<ErpCloudBackup | null>;
  downloadFullExcelBackup: () => void;
  isBackupReminderOpen: boolean;
  dismissBackupReminder: () => void;
  keysHistory: KeyChangeHistoryEntry[];
  adminDeleteCodeConfigured: boolean;
  setAdminDeleteCode: (code: string) => Promise<void>;
  verifyAdminDeleteCode: (code: string) => Promise<boolean>;
  changeAdminDeleteCode: (oldCode: string, newCode: string) => Promise<void>;
  verifyExportLedgerKey: (enteredKey: string) => boolean;
  verifyDashboardAdminKey: (enteredKey: string) => boolean;
  revealSecurityKeyForAdmin: (keyId: SecurityKeyId) => Promise<string>;
  verifySecurityKey: (keyId: SecurityKeyId, oldKeyInput: string) => Promise<{ ok: boolean; error?: string }>;
  updateSecurityKey: (params: {
    keyId: SecurityKeyId;
    keyLabel: string;
    oldKey: string;
    newKey: string;
    confirmKey: string;
  }) => Promise<void>;

  // Cutting Module & Dual-Entry Batched Operations
  addCutter: (data: { name: string; khataName?: string; phone?: string; address?: string; perPairRate?: number; cutterType: CutterCategory }) => Promise<Cutter>;
  updateCutter: (id: string, updates: Pick<Cutter, 'name' | 'khataName' | 'phone' | 'perPairRate'>) => Promise<void>;
  setCutterActive: (id: string, isActive: boolean) => Promise<void>;
  deleteCutter: (id: string, deleteLedgerData?: boolean, reason?: string) => Promise<void>;
  deleteCutterWithOptions: (id: string, options: CutterDeleteOptions, reason?: string) => Promise<void>;
  saveCuttingTransaction: (data: {
    cutterId: string;
    cutterName: string;
    cutterType: CutterCategory;
    type: 'GIVE' | 'RECEIVE';
    date: string;
    qty: number;
    totalQty?: number;
    rate?: number;
    article: string;
    articleTitle?: string;
    orderId?: string;
    orderNo?: string;
    customerName?: string;
    size?: string;
    sizeName?: string;
    average?: string;
    remarks?: string;
    totalBalance?: number;
    customerOrder?: string;
    sizes?: SizeMatrix;
    billNo?: string;
    factoryName?: string;
    addToStock?: boolean;
    isExtraCutting?: boolean;
    extraCuttingQty?: number;
    isMismatch?: boolean;
    mismatchConfirmed?: boolean;
    orderArticlesAtTime?: string[];
    mismatchNote?: string;
    isDirectStock?: boolean;
    notes?: string;
  }) => Promise<CuttingTransaction>;
  deleteCuttingTransaction: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  updateCuttingEntry: (id: string, updates: Partial<CuttingEntry>) => Promise<void>;
  deleteCuttingEntry: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  updateCuttingReturn: (id: string, updates: Pick<CuttingEntry, 'date' | 'remarks' | 'pairs' | 'rate'>) => Promise<void>;
  deleteCuttingReturn: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  clearCuttingData: () => Promise<void>;
  returnCutting: (data: {
    originalEntryId: string;
    quantity: number;
    reason: 'Damaged' | 'Wrong Size' | 'Quality' | string;
    date: string;
    remarks?: string;
  }) => Promise<CuttingEntry>;
  createArticleMaster: (data: Omit<FactoryArticleMaster, 'id' | 'createdAt'>) => Promise<FactoryArticleMaster>;
  addStockReceipt: (data: {
    article: string;
    size: string;
    quantity: number;
    date: string;
    totalBalance?: number;
    source?: string;
  }) => Promise<void>;
  deliverFromStock: (data: {
    stockId?: string;
    orderId?: string;
    customerName: string;
    quantity: number;
    date: string;
    article?: string;
    size?: string;
    billNo?: string;
    gatePassNo?: string;
    deliveryGroupId?: string;
    rate?: number;
    amount?: number;
    vehicleNo?: string;
    driverName?: string;
    biltyNo?: string;
    status?: 'Delivered' | 'Partial Delivered' | 'Pending';
    notes?: string;
    isExtraDeliveryConfirmed?: boolean;
    extraDeliveredQty?: number;
  }) => Promise<void>;
  deliverBulkFromStock: (data: {
    orderId: string;
    customerName: string;
    date: string;
    gatePassNo: string;
    billNo?: string;
    vehicleNo?: string;
    driverName?: string;
    biltyNo?: string;
    isExtraDeliveryConfirmed?: boolean;
    totalExtraDeliveredQty?: number;
    items: Array<{
      article: string;
      size: string;
      quantity: number;
      extraDeliveredQty?: number;
    }>;
  }) => Promise<{ gatePassNo: string; totalPairs: number; deliveryGroupId: string }>;
  updateBulkDeliveryPass: (data: {
    ids: string[];
    orderId: string;
    customerName: string;
    date: string;
    gatePassNo: string;
    billNo?: string;
    vehicleNo?: string;
    driverName?: string;
    biltyNo?: string;
    items: Array<{
      id?: string;
      article: string;
      size: string;
      quantity: number;
    }>;
  }) => Promise<{ gatePassNo: string; totalPairs: number }>;
  addReturnInward: (data: {
    orderId: string;
    customerName: string;
    date: string;
    returnNo: string;
    returnReason: string;
    returnNote?: string;
    vehicleNo?: string;
    driverName?: string;
    items: Array<{
      article: string;
      size: string;
      quantity: number;
    }>;
  }) => Promise<{ returnNo: string; totalPairs: number }>;
  updateReturnInward: (data: {
    ids: string[];
    orderId: string;
    customerName: string;
    date: string;
    returnNo: string;
    returnReason: string;
    returnNote?: string;
    vehicleNo?: string;
    driverName?: string;
    items: Array<{
      id?: string;
      article: string;
      size: string;
      quantity: number;
    }>;
  }) => Promise<{ returnNo: string; totalPairs: number }>;
  deleteReturnInward: (ids: string[], opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  deleteBulkDeliveryPass: (deliveryIds: string[], orderId?: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  deleteFactoryStock: (id: string) => Promise<void>;
  updateStockDelivery: (id: string, updates: Partial<DeliveryHistoryEntry>) => Promise<void>;
  deleteStockDelivery: (id: string, fallbackMeta?: { article?: string; quantity?: number; orderId?: string }, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  clearAllStockOutData: (opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  deleteStockInEntry: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  updateArticleName: (oldName: string, newName: string) => Promise<void>;
  deleteWholeArticle: (articleName: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  restoreArticle: (articleName: string) => Promise<void>;
  resyncStockFromHistory: (articleNames?: string[], options?: { silent?: boolean }) => Promise<number>;
  getCuttingLedgerByCutter: (cutterId: string) => CuttingEntry[];
  getStockInHistory: (articleName: string) => StockInHistoryItem[];
  getStockOutHistory: (articleName: string) => StockOutHistoryItem[];
  getDistinctArticles: () => DistinctArticleStock[];
  getArticleSizeBreakdown: (articleName: string) => ArticleSizeStockSummary[];
  getSizeDetailHistory: (articleName: string, sizeName: string) => {
    totalIn: number;
    totalOut: number;
    balance: number;
    inEntries: SizeLedgerEntry[];
    outEntries: SizeLedgerEntry[];
  };

  // Customer Order Companies
  getCompanyStats: () => CompanyOrderStats[];
  updateCompanyAndSyncOrders: (oldName: string, updates: Partial<OrderCompany>) => Promise<void>;
  toggleCompanyComplete: (companyName: string, isCompleted: boolean) => Promise<void>;
  upsertOrderCompany: (company: Partial<OrderCompany> & { name: string }) => Promise<void>;
  deleteOrderCompany: (companyName: string, deleteOrders: boolean, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;

  // Stitching orders and stitcher khata
  addStitcher: (data: { name: string; phone?: string; city?: string; perPairRate?: number; stitcherType?: Stitcher['stitcherType']; isActive?: boolean }) => Promise<Stitcher>;
  updateStitcher: (id: string, updates: { name: string; phone?: string; city?: string; perPairRate?: number; stitcherType?: Stitcher['stitcherType']; isActive?: boolean }) => Promise<void>;
  deleteStitcher: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  createStitchingOrder: (data: Omit<StitchingOrder, 'id' | 'createdAt' | 'updatedAt'>) => Promise<StitchingOrder>;
  updateStitchingOrderStatus: (id: string, status: StitchingOrderStatus) => Promise<void>;
  receiveStitchingOrder: (data: {
    stitchingOrderId?: string;
    stitcherId?: string;
    orderId?: string;
    groupId?: string;
    article?: string;
    size?: string;
    date: string;
    receivedQuantity: number;
    lossQuantity?: number;
    rate?: number;
    remarks?: string;
  }) => Promise<StitchingHistoryEntry>;
  returnStitchingOrder: (data: {
    stitcherId: string;
    linkedReceiveId?: string;
    groupId?: string;
    date: string;
    quantity: number;
    rate?: number;
    article?: string;
    size?: string;
    returnReason?: string;
    remarks?: string;
  }) => Promise<StitchingHistoryEntry>;
  updateStitchingHistoryEntry: (id: string, updates: Pick<StitchingHistoryEntry, 'date' | 'quantity' | 'rate' | 'article' | 'remarks'> & { size?: string; returnReason?: string }) => Promise<void>;
  deleteStitchingHistoryEntry: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  bulkDeleteStitchingHistoryEntries: (ids: string[], opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<number>;
  addStitcherKhataPayment: (data: {
    stitcherId: string;
    stitchingOrderId?: string;
    type: 'ADVANCE' | 'PAYMENT_RETURN';
    date: string;
    amount: number;
    description: string;
  }) => Promise<StitcherKhataTransaction>;
  updateStitcherKhataPayment: (id: string, updates: Pick<StitcherKhataTransaction, 'type' | 'date' | 'amount' | 'description'>) => Promise<void>;
  deleteStitcherKhataPayment: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;

  // Actions & Auto Logic
  addParty: (data: Omit<Party, 'id' | 'createdAt' | 'updatedAt' | 'currentBalance'>) => Party;
  updateParty: (id: string, updates: Partial<Party>) => void;
  deleteParty: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;

  // Extra Cutting Transfers, Sales & Export Ledger
  transferExtraCutting: (params: {
    sourceOrderId: string;
    article: string;
    size: string;
    qty: number;
    date: string;
    targetMode: 'new' | 'existing';
    targetOrderId?: string;
    newCustomerName?: string;
    newOrderNo?: string;
  }) => Promise<ExtraCuttingTransfer>;
  deleteExtraCuttingTransfer: (transferId: string) => Promise<void>;
  sellFromExtraCutting: (params: {
    sourceOrderId: string;
    article: string;
    size: string;
    customerName: string;
    qty: number;
    price: number;
    date: string;
  }) => Promise<ExtraCuttingSale>;
  transferOrderBalance: (params: {
    sourceOrderId: string;
    article: string;
    targetArticle?: string;
    sourceSize: string;
    targetSize: string;
    qty: number;
    date: string;
    targetMode: 'new' | 'existing';
    targetOrderId?: string;
    newCustomerName?: string;
    newOrderNo?: string;
    notes?: string;
  }) => Promise<BalanceTransfer>;
  deleteBalanceTransfer: (transferId: string) => Promise<void>;
  addExportBill: (params: {
    partyId: string;
    companyName: string;
    billNo: string;
    date: string;
    orderId?: string;
    orderNo?: string;
    entryMode?: 'automatic' | 'manual';
    entryType: 'give' | 'take';
    ledgerScope?: 'export' | 'local';
    isPaperBill?: boolean;
    items?: Array<{
      id: string;
      article: string;
      size: string;
      unit?: string;
      rowType?: 'plus' | 'minus';
      qty: number;
      rate: number;
      grossTotal?: number;
      discount?: number;
      amount: number;
    }>;
    totalPairs: number;
    totalPlusAmount?: number;
    totalMinusAmount?: number;
    subTotal?: number;
    othersAmount?: number;
    specialDiscount?: number;
    advanceAmount?: number;
    advanceNote?: string;
    expenseAmount?: number;
    expenseNote?: string;
    cashExpenseAmount?: number;
    cashExpenseNote?: string;
    preBalanceSnapshot?: number;
    finalTotalAmount?: number;
    paidAmount?: number;
    advanceRows?: Array<{ id: string; description: string; amount: number }>;
    advanceBalanceBefore?: number;
    advanceBalanceAfter?: number;
    billAmount: number;
    description?: string;
    markPaid?: boolean;
    linkedDeliveryIds?: string[];
  }) => Promise<ExportBill>;
  updateExportBill: (
    billId: string,
    updates: {
      partyId?: string;
      companyName?: string;
      billNo: string;
      date: string;
      orderId?: string;
      orderNo?: string;
      entryMode?: 'automatic' | 'manual';
      entryType?: 'give' | 'take';
      ledgerScope?: 'export' | 'local';
      isPaperBill?: boolean;
      items?: Array<{
        id: string;
        article: string;
        size: string;
        unit?: string;
        rowType?: 'plus' | 'minus';
        qty: number;
        rate: number;
        grossTotal?: number;
        discount?: number;
        amount: number;
      }>;
      totalPairs: number;
      totalPlusAmount?: number;
      totalMinusAmount?: number;
      subTotal?: number;
      othersAmount?: number;
      specialDiscount?: number;
      advanceAmount?: number;
      advanceNote?: string;
      expenseAmount?: number;
      expenseNote?: string;
      cashExpenseAmount?: number;
      cashExpenseNote?: string;
      preBalanceSnapshot?: number;
      finalTotalAmount?: number;
      paidAmount?: number;
      advanceRows?: Array<{ id: string; description: string; amount: number }>;
      advanceBalanceBefore?: number;
      advanceBalanceAfter?: number;
      billAmount: number;
      description?: string;
      markPaid?: boolean;
    }
  ) => Promise<ExportBill>;
  updateLocalBillSummaryAdjustments: (
    billId: string,
    adjustments: {
      othersAmount?: number;
      specialDiscount?: number;
      advanceAmount?: number;
      advanceNote?: string;
      expenseAmount?: number;
      expenseNote?: string;
      cashExpenseAmount?: number;
      cashExpenseNote?: string;
    }
  ) => Promise<ExportBill>;
  deleteExportBill: (billId: string) => Promise<void>;
  addReceiveBill: (params: {
    partyId: string;
    partyName: string;
    cutterId?: string;
    billNo: string;
    date: string;
    receiveDate?: string;
    ledgerScope: 'export' | 'local';
    orderId?: string;
    orderNo?: string;
    entryMode?: 'automatic' | 'manual';
    items?: Array<{ id: string; article: string; size: string; qty: number; rate: number; amount: number }>;
    totalPairs?: number;
    qty?: number;
    rate?: number;
    amount: number;
    markPaid?: boolean;
    itemCategory?: string;
    description?: string;
    paymentMethod?: string;
    bankName?: string;
    receiptNo?: string;
    linkedCuttingIds?: string[];
  }) => Promise<ReceiveBill>;
  updateReceiveBill: (
    receiveBillId: string,
    params: {
      partyId: string;
      partyName: string;
      cutterId?: string;
      billNo: string;
      date: string;
      receiveDate?: string;
      ledgerScope: 'export' | 'local';
      orderId?: string;
      orderNo?: string;
      entryMode?: 'automatic' | 'manual';
      items?: Array<{ id: string; article: string; size: string; qty: number; rate: number; amount: number }>;
      totalPairs?: number;
      qty?: number;
      rate?: number;
      amount: number;
      markPaid?: boolean;
      itemCategory?: string;
      description?: string;
      paymentMethod?: string;
      bankName?: string;
      receiptNo?: string;
      linkedCuttingIds?: string[];
    }
  ) => Promise<ReceiveBill>;
  updateReceiveBillSummaryAdjustments: (
    receiveBillId: string,
    adjustments: {
      othersAmount?: number;
      specialDiscount?: number;
      advanceAmount?: number;
      advanceNote?: string;
      expenseAmount?: number;
      expenseNote?: string;
      cashExpenseAmount?: number;
      cashExpenseNote?: string;
    }
  ) => Promise<ReceiveBill>;
  deleteReceiveBill: (receiveBillId: string) => Promise<void>;
  toggleDispatchExportBill: (billId: string, isDispatched: boolean) => Promise<void>;
  addExportPayment: (params: {
    partyId: string;
    companyName: string;
    amount: number;
    date: string;
    billId?: string;
    billNo?: string;
    description?: string;
    ledgerScope?: 'export' | 'local';
  }) => Promise<void>;
  addExportDirectDebit: (params: {
    partyId: string;
    companyName: string;
    amount: number;
    date: string;
    billNo?: string;
    description?: string;
    ledgerScope?: 'export' | 'local';
  }) => Promise<void>;
  addLocalLedgerEntry: (params: {
    partyId: string;
    partyName: string;
    entryKind: 'you_gave' | 'you_got';
    billNo: string;
    amount: number;
    date: string;
    description: string;
  }) => Promise<PartyTransaction>;
  cancelExportBill: (billId: string, reason?: string) => Promise<ExportBill>;
  moveExportBillToOrder: (params: {
    billId: string;
    targetPartyId?: string;
    targetCustomerName: string;
    targetOrderId: string;
    targetOrderNo: string;
    reason?: string;
  }) => Promise<ExportBill>;
  updateExportTransaction: (
    txId: string,
    updates: { amount: number; date: string; description: string; billNo?: string }
  ) => Promise<void>;
  deleteExportTransaction: (txId: string) => Promise<void>;
  scanDuplicateRecords: () => DuplicateGroupPreview[];
  cleanupDuplicateRecords: (groups: DuplicateGroupPreview[]) => Promise<{ removedCount: number }>;

  addStaff: (data: Omit<Staff, 'id' | 'createdAt' | 'currentBalance'>) => Staff;
  updateStaff: (id: string, updates: Partial<Staff>) => void;
  deleteStaff: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  payStaffWage: (staffId: string, amount: number, paymentMode: 'cash' | 'bank', note?: string) => void;

  addProduct: (data: Omit<Product, 'id' | 'createdAt' | 'currentStock'>) => Product;
  updateProduct: (id: string, updates: Partial<Product>) => void;
  deleteProduct: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  loadFactoryPresets: () => void;

  // 1. MAIN: Customer Orders
  createCustomerOrder: (orderData: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    orderDate: string;
    deliveryDate: string;
    orderNo?: string;
    poId?: string;
    poNo?: string;
    cuttingArticleSizes?: Array<{ article: string; size: string }>;
    items: Array<{
      id?: string;
      productId?: string;
      article?: string;
      title: string;
      gloveType?: string;
      color?: string;
      leatherType?: string;
      sizes: { small: number; medium: number; large: number; xl: number; xxl: number };
      customSizes?: Array<{ id?: string; size: string; quantity: number; rate?: number; amount?: number }>;
      totalPairs: number;
      qty?: number;
      rate?: number;
      manualUnitRate?: number | null;
      amount?: number;
    }>;
    totalAmount?: number;
    notes?: string;
    status?: CustomerOrder['status'];
    ledgerScope?: 'export' | 'local';
    createdBy?: string;
  }) => Promise<CustomerOrder>;
  updateCustomerOrder: (
    orderId: string,
    orderData: {
      customerName: string;
      customerPhone?: string;
      orderDate: string;
      deliveryDate: string;
      orderNo?: string;
      ledgerScope?: 'export' | 'local';
      items: Array<{
        id?: string;
        title: string;
        color?: string;
        size?: string;
        sizes?: { small: number; medium: number; large: number; xl: number; xxl: number };
        customSizes?: Array<{ id?: string; size: string; quantity: number; rate?: number; amount?: number }>;
        totalPairs: number;
        rate?: number;
      }>;
      notes?: string;
      status?: CustomerOrder['status'];
    }
  ) => Promise<void>;
  updateOrderStatus: (orderId: string, status: CustomerOrder['status']) => void;
  updateOrderItemManualRate: (
    orderId: string,
    itemKey: { id?: string; index: number },
    manualUnitRate: number | null
  ) => Promise<void>;
  updateOrderSizeRow: (
    orderId: string,
    itemKey: { id?: string; index: number },
    sizeMatch: { sizeIndex?: number; oldSizeName: string },
    updates: { newSizeName: string; newOrderedQty: number }
  ) => Promise<void>;
  deleteOrderSizeRow: (
    orderId: string,
    itemKey: { id?: string; index: number },
    sizeMatch: { sizeIndex?: number; sizeName: string },
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ) => Promise<void>;
  updateCustomerOrderNo: (orderId: string, newOrderNo: string) => Promise<void>;
  closeCustomerOrder: (orderId: string) => Promise<void>;
  forceCloseCustomerOrder: (orderId: string, reason: string, closedRemainingPairs?: number) => Promise<void>;
  reopenCustomerOrder: (orderId: string) => Promise<void>;
  transferCuttingStockToOrder: (params: {
    sourceOrderId: string;
    sourceArticle: string;
    sourceSize: string;
    qty: number;
    targetMode: 'existing' | 'new';
    targetOrderId?: string;
    targetArticle?: string;
    newCustomerName?: string;
    newOrderNo?: string;
    notes?: string;
    date?: string;
  }) => Promise<CuttingStockTransfer>;
  createCustomPartyCategory: (params: {
    name: string;
    color: CustomCategoryColor;
    ledgerScope: 'local' | 'export' | 'both';
  }) => Promise<CustomPartyCategory>;
  renameCustomPartyCategory: (id: string, name: string, color?: CustomCategoryColor) => Promise<void>;
  deleteCustomPartyCategory: (id: string) => Promise<void>;
  renameLedgerCategory: (params: {
    scope: 'local' | 'export';
    categoryKey: string;
    name: string;
    color?: CustomCategoryColor;
  }) => Promise<void>;
  deleteLedgerCategory: (params: {
    scope: 'local' | 'export';
    categoryKey: string;
    moveToKey?: string;
  }) => Promise<void>;
  mergeDuplicateParties: (primaryId: string, duplicateIds: string[]) => Promise<void>;
  transferOrderParty: (params: {
    orderId: string;
    targetPartyId: string;
    targetPartyName: string;
    date?: string;
  }) => Promise<void>;
  deleteCustomerOrder: (orderId: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;

  // Customer PO Orders
  createPurchaseOrder: (data: {
    poNo: string;
    companyName: string;
    customerId?: string;
    ledgerScope?: 'export' | 'local';
    poDate: string;
    deliveryDate: string;
    article: string;
    sizes: PurchaseOrderSizeRow[];
    status: POStatus;
    remarks?: string;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentType?: string;
  }) => Promise<PurchaseOrder>;
  updatePurchaseOrder: (
    poId: string,
    updates: {
      poNo: string;
      companyName: string;
      customerId?: string;
      ledgerScope?: 'export' | 'local';
      poDate: string;
      deliveryDate: string;
      article: string;
      sizes: PurchaseOrderSizeRow[];
      status: POStatus;
      remarks?: string;
      attachmentUrl?: string;
      attachmentName?: string;
      attachmentType?: string;
    }
  ) => Promise<void>;
  deletePurchaseOrder: (poId: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  convertPOToCustomerOrder: (poId: string) => Promise<CustomerOrder>;

  // 2. CRITICAL AUTO LOGIC: Cuttings (Cutting Man vs Cutter Maker)
  createCutting: (data: {
    orderId: string;
    orderItemId: string;
    cuttingType: CuttingType;
    personId: string;
    qty: number;
    rate: number;
    date: string;
    notes?: string;
  }) => Cutting;
  receiveCutting: (cuttingId: string) => void; // AUTO: creates stock_ledger in, stockReceivedQty += qty, updates order status
  deleteCutting: (cuttingId: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;

  // 3. Critical sales invoice logic: automatic stock deduction and customer ledger updates
  createSaleInvoice: (invoiceData: {
    orderId: string;
    customerId: string;
    customerName: string;
    date: string;
    items: Array<{
      productId: string;
      gloveType: string;
      size: string;
      color: string;
      qty: number;
      rate: number;
    }>;
    discount: number;
    paidAmount: number;
    paymentMode: 'cash' | 'bank' | 'credit';
    notes?: string;
  }) => SaleInvoice;
  deleteSaleInvoice: (invoiceId: string) => Promise<void>;

  // 4. Raw Material Purchase (Leather Buying)
  createPurchase: (data: {
    supplierId: string;
    supplierName: string;
    leatherScope?: 'export' | 'local';
    date: string;
    material: string;
    qty: number;
    unit: string;
    rate: number;
    paid: number;
    paymentMode: 'cash' | 'bank' | 'credit';
    notes?: string;
  }) => Purchase;
  updatePurchase: (id: string, data: {
    supplierId: string;
    supplierName: string;
    leatherScope?: 'export' | 'local';
    date: string;
    material: string;
    qty: number;
    unit: string;
    rate: number;
    paid: number;
    paymentMode: 'cash' | 'bank' | 'credit';
    notes?: string;
  }) => void;
  deletePurchase: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;

  // 5. Expenses & Cashbook
  addExpense: (data: Omit<Expense, 'id' | 'createdAt'>) => Expense;
  updateExpense: (id: string, updates: Partial<Omit<Expense, 'id' | 'createdAt'>>) => void;
  deleteExpense: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;
  addCashbookEntry: (data: Omit<CashbookEntry, 'id' | 'createdAt'>) => CashbookEntry;
  updateCashbookEntry: (id: string, updates: Partial<Omit<CashbookEntry, 'id' | 'createdAt'>>) => void;
  deleteCashbookEntry: (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }) => Promise<void>;

  // 6. Staff Attendance
  markAttendance: (record: Omit<StaffAttendance, 'id'>) => void;

  // Settings
  updateSettings: (newSettings: Partial<FactorySettings>) => void;
  clearAllFactoryData: () => Promise<void>;
}

const FactoryContext = createContext<FactoryContextType | undefined>(undefined);

const rawDoc = doc;
const rawCollection = collection;
const rawGetDocs = getDocs;
const rawSetDoc = setDoc;
const rawAddDoc = addDoc;
const rawWriteBatch = writeBatch;

export const FactoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const resolveModuleFromUrl = (): FactoryModule | null => {
    if (typeof window === 'undefined') return null;
    const path = (window.location.pathname || '').toLowerCase();
    const hash = (window.location.hash || '').toLowerCase();
    const params = new URLSearchParams(window.location.search || '');
    const modParam = (params.get('module') || params.get('page') || '').toLowerCase();
    if (
      path.startsWith('/settings') ||
      path.startsWith('/system-settings') ||
      hash.startsWith('#/settings') ||
      hash.startsWith('#/system-settings') ||
      modParam === 'settings' ||
      modParam === 'system-settings'
    ) {
      return 'settings';
    }
    if (path.startsWith('/stitching')) return 'stitching';
    if (path.startsWith('/stock-management')) return 'stock_management';
    return null;
  };

  const [activeModule, setActiveModule] = useState<FactoryModule>(() => resolveModuleFromUrl() || 'dashboard');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [selectedCompanyName, setSelectedCompanyName] = useState<string | null>(null);
  const [selectedExportBillId, setSelectedExportBillId] = useState<string | null>(null);

  const [companies, setCompanies] = useState<ErpCompany[]>([
    {
      id: COMPANY_A_ID,
      name: COMPANY_A_NAME,
      companyKey: COMPANY_A_KEY,
      adminAccessKey: COMPANY_A_KEY,
      managerAccessKey: DEFAULT_MANAGER_ACCESS_KEY,
      createdAt: '2026-01-01T00:00:00.000Z'
    }
  ]);
  const [rawErpUsers, setRawErpUsers] = useState<ErpUserAccount[]>([]);
  const [rawErpNotifications, setRawErpNotifications] = useState<ErpNotification[]>([]);
  const [currentUser, setCurrentUser] = useState<ErpUserAccount | null>(null);
  const [authGateUser, setAuthGateUser] = useState<ErpUserAccount | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [isRestoringCloudBackup, setIsRestoringCloudBackup] = useState<boolean>(false);
  const [lastCloudBackupAt, setLastCloudBackupAt] = useState<string | null>(null);
  const [isBackupReminderOpen, setIsBackupReminderOpen] = useState<boolean>(false);
  const [keysHistory, setKeysHistory] = useState<KeyChangeHistoryEntry[]>([]);
  const pendingOtpMapRef = useRef<Map<string, PendingOtpChallenge>>(new Map());

  useEffect(() => {
    const syncModuleOnNavigation = () => {
      const target = resolveModuleFromUrl();
      if (target) {
        setActiveModule(target);
      }
    };
    window.addEventListener('popstate', syncModuleOnNavigation);
    window.addEventListener('hashchange', syncModuleOnNavigation);
    return () => {
      window.removeEventListener('popstate', syncModuleOnNavigation);
      window.removeEventListener('hashchange', syncModuleOnNavigation);
    };
  }, []);

  const activeCompanyId = useMemo(
    () => getDocCompanyId(currentUser || authGateUser),
    [currentUser?.companyId, authGateUser?.companyId]
  );
  const activeCompanyIdRef = useRef<string>(activeCompanyId);
  activeCompanyIdRef.current = activeCompanyId;

  const activeCompany = useMemo(
    () => companies.find(c => c.id === activeCompanyId) || null,
    [companies, activeCompanyId]
  );

  const canDeleteRecords = !currentUser || currentUser.role !== 'staff';
  const canManageUsers = Boolean(currentUser && currentUser.role === 'admin');

  const assertCanDelete = () => {
    if (currentUser && currentUser.role === 'staff') {
      throw new Error('Staff cannot delete records. Only Admin or Manager can delete.');
    }
  };

  // Company-scoped Firestore wrappers inside FactoryProvider so every business read/write
  // stays strictly isolated to activeCompanyId while leaving existing Company A records intact.
  const scopeDocSegments = (segments: string[]): string[] => {
    if (segments.length === 2) {
      const [colName, docId] = segments;
      const cid = activeCompanyIdRef.current;
      if (DETERMINISTIC_COMPANY_SCOPED_COLLECTIONS.has(colName) && docId && !docId.startsWith(`${cid}__`)) {
        return [colName, toCompanyScopedDocId(docId, cid)];
      }
      if (colName === 'settings' && docId === 'factory') {
        return [colName, toCompanyScopedDocId('factory', cid)];
      }
    }
    return segments;
  };

  const doc = (first: any, ...segments: string[]): DocumentReference<DocumentData, DocumentData> => {
    if (segments.length === 0) return rawDoc(first);
    return rawDoc(first, ...(scopeDocSegments(segments) as [string, ...string[]]));
  };

  const stampCompanyPayload = (ref: any, data: any) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
    const colId = ref?.parent?.id || '';
    if (GLOBAL_UNSCOPED_COLLECTIONS.has(colId)) return data;
    const cid = activeCompanyIdRef.current;
    if (data.companyId) return data;
    return { ...data, companyId: cid };
  };

  const setDoc = (ref: any, data: any, options?: any) => {
    const payload = stampCompanyPayload(ref, data);
    return options !== undefined ? rawSetDoc(ref, payload, options) : rawSetDoc(ref, payload);
  };

  const addDoc = (colRef: any, data: any) => {
    const colId = colRef?.id || '';
    const payload =
      !GLOBAL_UNSCOPED_COLLECTIONS.has(colId) && data && typeof data === 'object' && !data.companyId
        ? { ...data, companyId: activeCompanyIdRef.current }
        : data;
    return rawAddDoc(colRef, payload);
  };

  const writeBatch = (firestoreDb: any) => {
    const batch = rawWriteBatch(firestoreDb);
    const origSet = batch.set.bind(batch);
    batch.set = ((ref: any, data: any, options?: any) => {
      const payload = stampCompanyPayload(ref, data);
      return options !== undefined ? origSet(ref, payload, options) : origSet(ref, payload);
    }) as any;
    return batch;
  };

  const getDocs = async (q: any): Promise<QuerySnapshot<DocumentData, DocumentData>> => {
    const snap = (await rawGetDocs(q)) as QuerySnapshot<DocumentData, DocumentData>;
    const pathStr = typeof q?.path === 'string' ? q.path : '';
    const isTopLevelCollection = q?.type === 'collection' && pathStr && !pathStr.includes('/');
    if (!isTopLevelCollection || GLOBAL_UNSCOPED_COLLECTIONS.has(pathStr)) {
      return snap;
    }
    const cid = activeCompanyIdRef.current;
    const filteredDocs = snap.docs.filter(d => isSameCompany(d.data() as { companyId?: string }, cid));
    return {
      ...snap,
      docs: filteredDocs,
      empty: filteredDocs.length === 0,
      size: filteredDocs.length,
      forEach: (cb: (docItem: any) => void) => filteredDocs.forEach(cb)
    } as QuerySnapshot<DocumentData, DocumentData>;
  };

  const [rawParties, setRawParties] = useState<Party[]>([]);
  const [rawStaff, setRawStaff] = useState<Staff[]>([]);
  const [rawProducts, setRawProducts] = useState<Product[]>([]);
  const [rawOrders, setRawOrders] = useState<CustomerOrder[]>([]);
  const [rawCuttings, setRawCuttings] = useState<Cutting[]>([]);
  const [rawCutters, setRawCutters] = useState<Cutter[]>([]);
  const [rawCuttingTransactions, setRawCuttingTransactions] = useState<CuttingTransaction[]>([]);
  const [rawCuttingEntries, setRawCuttingEntries] = useState<CuttingEntry[]>([]);
  const [rawStitchers, setRawStitchers] = useState<Stitcher[]>([]);
  const [rawStitchingOrders, setRawStitchingOrders] = useState<StitchingOrder[]>([]);
  const [rawStitcherKhataTransactions, setRawStitcherKhataTransactions] = useState<StitcherKhataTransaction[]>([]);
  const [rawStitchingHistory, setRawStitchingHistory] = useState<StitchingHistoryEntry[]>([]);
  const [rawOrderDispatchHistory, setRawOrderDispatchHistory] = useState<OrderDispatchHistory[]>([]);
  const [rawStockLedger, setRawStockLedger] = useState<StockLedgerEntry[]>([]);
  const [rawStockManagement, setRawStockManagement] = useState<FactoryStockItem[]>([]);
  const [rawArticleStock, setRawArticleStock] = useState<ArticleStockItem[]>([]);
  const [rawDeliveryHistory, setRawDeliveryHistory] = useState<DeliveryHistoryEntry[]>([]);
  const [rawArticlesMaster, setRawArticlesMaster] = useState<FactoryArticleMaster[]>([]);
  const [rawArticleCatalog, setRawArticleCatalog] = useState<FactoryArticleMaster[]>([]);
  const [rawLegacyArticleMaster, setRawLegacyArticleMaster] = useState<FactoryArticleMaster[]>([]);
  const [rawInvoices, setRawInvoices] = useState<SaleInvoice[]>([]);
  const [rawPartyTransactions, setRawPartyTransactions] = useState<PartyTransaction[]>([]);
  const [rawStaffLedger, setRawStaffLedger] = useState<StaffLedgerEntry[]>([]);
  const [rawPurchases, setRawPurchases] = useState<Purchase[]>([]);
  const [rawRawMaterials, setRawRawMaterials] = useState<RawMaterialStock[]>([]);
  const [rawExpenses, setRawExpenses] = useState<Expense[]>([]);
  const [rawCashbook, setRawCashbook] = useState<CashbookEntry[]>([]);
  const [rawAttendance, setRawAttendance] = useState<StaffAttendance[]>([]);
  const [settings, setSettings] = useState<FactorySettings>(defaultFactorySettings);
  const [rawDeletedProducts, setRawDeletedProducts] = useState<DeletedProductItem[]>(() => readDeletedProductsFromStorage());
  const [rawDeletedCuttingIds, setRawDeletedCuttingIds] = useState<ScopedStringBlockItem[]>([]);
  const [rawDeletedOrderIds, setRawDeletedOrderIds] = useState<ScopedStringBlockItem[]>([]);
  const [rawDeletedDeliveryIds, setRawDeletedDeliveryIds] = useState<ScopedStringBlockItem[]>([]);
  const [rawDeletedCompanies, setRawDeletedCompanies] = useState<ScopedStringBlockItem[]>([]);
  const [rawExtraCuttingTransfers, setRawExtraCuttingTransfers] = useState<ExtraCuttingTransfer[]>([]);
  const [rawCuttingStockTransfers, setRawCuttingStockTransfers] = useState<CuttingStockTransfer[]>([]);
  const [rawCustomPartyCategories, setRawCustomPartyCategories] = useState<CustomPartyCategory[]>([]);
  const [rawExtraCuttingSales, setRawExtraCuttingSales] = useState<ExtraCuttingSale[]>([]);
  const [rawBalanceTransfers, setRawBalanceTransfers] = useState<BalanceTransfer[]>([]);
  const [rawRecycleBin, setRawRecycleBin] = useState<RecycleBinItem[]>(() => readRecycleBinFromStorage());
  const [rawExportBills, setRawExportBills] = useState<ExportBill[]>([]);
  const [rawReceiveBills, setRawReceiveBills] = useState<ReceiveBill[]>([]);
  const [rawPurchaseOrders, setRawPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [rawOrderCompanies, setRawOrderCompanies] = useState<OrderCompany[]>([]);
  const [billUnlockCallback, setBillUnlockCallback] = useState<(() => void) | null>(null);
  const [billUnlockScope, setBillUnlockScope] = useState<'local' | 'export'>('export');

  useEffect(() => {
    writeDeletedProductsToStorage(rawDeletedProducts);
  }, [rawDeletedProducts]);

  useEffect(() => {
    writeRecycleBinToStorage(rawRecycleBin);
  }, [rawRecycleBin]);

  const setScopedList = <T extends { companyId?: string }>(
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    currentScoped: T[],
    updater: React.SetStateAction<T[]>
  ) => {
    const cid = activeCompanyIdRef.current;
    setter(prevRaw => {
      const prevScoped = (prevRaw || []).filter(item => isSameCompany(item, cid));
      const nextScopedRaw =
        typeof updater === 'function'
          ? (updater as (prev: T[]) => T[])(prevScoped.length > 0 || prevRaw.length === 0 ? prevScoped : currentScoped)
          : updater;
      const stampedNext = (nextScopedRaw || []).map(item =>
        item && typeof item === 'object' ? { ...item, companyId: item.companyId || cid } : item
      );
      const otherCompanies = (prevRaw || []).filter(item => !isSameCompany(item, cid));
      return [...stampedNext, ...otherCompanies];
    });
  };

  const deletedProductsList = useMemo(
    () => rawDeletedProducts.filter(x => isSameCompany(x, activeCompanyId)),
    [rawDeletedProducts, activeCompanyId]
  );
  const deletedCuttingIdsList = useMemo(
    () => Array.from(new Set(rawDeletedCuttingIds.filter(x => isSameCompany(x, activeCompanyId)).map(x => x.value))),
    [rawDeletedCuttingIds, activeCompanyId]
  );
  const deletedOrderIdsList = useMemo(
    () => Array.from(new Set(rawDeletedOrderIds.filter(x => isSameCompany(x, activeCompanyId)).map(x => x.value))),
    [rawDeletedOrderIds, activeCompanyId]
  );
  const deletedDeliveryIdsList = useMemo(
    () => Array.from(new Set(rawDeletedDeliveryIds.filter(x => isSameCompany(x, activeCompanyId)).map(x => x.value))),
    [rawDeletedDeliveryIds, activeCompanyId]
  );
  const deletedCompanyNorms = useMemo(
    () => Array.from(new Set(rawDeletedCompanies.filter(x => isSameCompany(x, activeCompanyId)).map(x => x.value))),
    [rawDeletedCompanies, activeCompanyId]
  );

  const deletedProductNames = useMemo(() => {
    const s = new Set<string>();
    deletedProductsList.forEach(item => {
      if (item.name) s.add(item.name.trim().toLowerCase());
    });
    return s;
  }, [deletedProductsList]);
  const deletedProductNamesRef = useRef<Set<string>>(deletedProductNames);
  deletedProductNamesRef.current = deletedProductNames;

  const deletedCuttingIdSet = useMemo(() => new Set(deletedCuttingIdsList), [deletedCuttingIdsList]);
  const deletedCuttingIdsRef = useRef<Set<string>>(deletedCuttingIdSet);
  deletedCuttingIdsRef.current = deletedCuttingIdSet;

  const deletedOrderIdSet = useMemo(() => new Set(deletedOrderIdsList), [deletedOrderIdsList]);
  const deletedOrderIdsRef = useRef<Set<string>>(deletedOrderIdSet);
  deletedOrderIdsRef.current = deletedOrderIdSet;

  const deletedDeliveryIdSet = useMemo(() => new Set(deletedDeliveryIdsList), [deletedDeliveryIdsList]);
  const deletedDeliveryIdsRef = useRef<Set<string>>(deletedDeliveryIdSet);
  deletedDeliveryIdsRef.current = deletedDeliveryIdSet;

  const deletedCompanyNormSet = useMemo(() => new Set(deletedCompanyNorms), [deletedCompanyNorms]);
  const deletedCompanyNormsRef = useRef<Set<string>>(deletedCompanyNormSet);
  deletedCompanyNormsRef.current = deletedCompanyNormSet;

  const setDeletedProductsList = (updater: React.SetStateAction<DeletedProductItem[]>) =>
    setScopedList(setRawDeletedProducts, deletedProductsList, updater);

  const setScopedStringBlockList = (
    setter: React.Dispatch<React.SetStateAction<ScopedStringBlockItem[]>>,
    currentList: string[],
    updater: React.SetStateAction<string[]>
  ) => {
    const cid = activeCompanyIdRef.current;
    setter(prevRaw => {
      const prevScoped = prevRaw.filter(x => isSameCompany(x, cid)).map(x => x.value);
      const nextValues =
        typeof updater === 'function'
          ? updater(prevScoped.length > 0 || prevRaw.length === 0 ? prevScoped : currentList)
          : updater;
      const nextItems: ScopedStringBlockItem[] = Array.from(new Set(nextValues.filter(Boolean))).map(v => ({
        id: toCompanyScopedDocId(v, cid),
        value: v,
        companyId: cid
      }));
      return [...nextItems, ...prevRaw.filter(x => !isSameCompany(x, cid))];
    });
  };

  const setDeletedCuttingIdsList = (u: React.SetStateAction<string[]>) =>
    setScopedStringBlockList(setRawDeletedCuttingIds, deletedCuttingIdsList, u);
  const setDeletedOrderIdsList = (u: React.SetStateAction<string[]>) =>
    setScopedStringBlockList(setRawDeletedOrderIds, deletedOrderIdsList, u);
  const setDeletedDeliveryIdsList = (u: React.SetStateAction<string[]>) =>
    setScopedStringBlockList(setRawDeletedDeliveryIds, deletedDeliveryIdsList, u);
  const setDeletedCompanyNorms = (u: React.SetStateAction<string[]>) =>
    setScopedStringBlockList(setRawDeletedCompanies, deletedCompanyNorms, u);

  const parties = useMemo(() => rawParties.filter(x => isSameCompany(x, activeCompanyId)), [rawParties, activeCompanyId]);
  const staff = useMemo(() => rawStaff.filter(x => isSameCompany(x, activeCompanyId)), [rawStaff, activeCompanyId]);
  const products = useMemo(
    () =>
      rawProducts.filter(
        p => isSameCompany(p, activeCompanyId) && !deletedProductNames.has((p.gloveName || '').trim().toLowerCase())
      ),
    [rawProducts, activeCompanyId, deletedProductNames]
  );
  const orders = useMemo(
    () => rawOrders.filter(o => isSameCompany(o, activeCompanyId) && !deletedOrderIdSet.has(o.id)),
    [rawOrders, activeCompanyId, deletedOrderIdSet]
  );
  const cuttings = useMemo(
    () =>
      rawCuttings.filter(
        c => isSameCompany(c, activeCompanyId) && !deletedCuttingIdSet.has(c.id) && !deletedOrderIdSet.has(c.orderId)
      ),
    [rawCuttings, activeCompanyId, deletedCuttingIdSet, deletedOrderIdSet]
  );
  const cutters = useMemo(() => rawCutters.filter(x => isSameCompany(x, activeCompanyId)), [rawCutters, activeCompanyId]);
  const cuttingTransactions = useMemo(
    () =>
      rawCuttingTransactions.filter(
        t => isSameCompany(t, activeCompanyId) && !deletedCuttingIdSet.has(t.id) && !deletedOrderIdSet.has(t.orderId || '')
      ),
    [rawCuttingTransactions, activeCompanyId, deletedCuttingIdSet, deletedOrderIdSet]
  );
  const cuttingEntries = useMemo(
    () =>
      rawCuttingEntries.filter(
        e => isSameCompany(e, activeCompanyId) && !deletedCuttingIdSet.has(e.id) && !deletedOrderIdSet.has(e.orderId || '')
      ),
    [rawCuttingEntries, activeCompanyId, deletedCuttingIdSet, deletedOrderIdSet]
  );
  const stitchers = useMemo(() => rawStitchers.filter(x => isSameCompany(x, activeCompanyId)), [rawStitchers, activeCompanyId]);
  const stitchingOrders = useMemo(
    () => rawStitchingOrders.filter(x => isSameCompany(x, activeCompanyId)),
    [rawStitchingOrders, activeCompanyId]
  );
  const stitcherKhataTransactions = useMemo(
    () => rawStitcherKhataTransactions.filter(x => isSameCompany(x, activeCompanyId)),
    [rawStitcherKhataTransactions, activeCompanyId]
  );
  const stitchingHistory = useMemo(
    () => rawStitchingHistory.filter(x => isSameCompany(x, activeCompanyId)),
    [rawStitchingHistory, activeCompanyId]
  );
  const orderDispatchHistory = useMemo(
    () =>
      rawOrderDispatchHistory.filter(
        h =>
          isSameCompany(h, activeCompanyId) &&
          !deletedCuttingIdSet.has(h.id) &&
          !deletedCuttingIdSet.has((h as any).cuttingId || '') &&
          !deletedOrderIdSet.has(h.orderId) &&
          !deletedDeliveryIdSet.has(h.id)
      ),
    [rawOrderDispatchHistory, activeCompanyId, deletedCuttingIdSet, deletedOrderIdSet, deletedDeliveryIdSet]
  );
  const stockLedger = useMemo(
    () =>
      rawStockLedger.filter(
        l =>
          isSameCompany(l, activeCompanyId) &&
          !deletedCuttingIdSet.has(l.id) &&
          !deletedCuttingIdSet.has(l.id.replace(/^stk-/, '')) &&
          (!l.referenceId || (!deletedCuttingIdSet.has(l.referenceId) && !deletedDeliveryIdSet.has(l.referenceId))) &&
          (!l.orderId || !deletedOrderIdSet.has(l.orderId)) &&
          !deletedProductNames.has((l.productName || '').trim().toLowerCase())
      ),
    [rawStockLedger, activeCompanyId, deletedCuttingIdSet, deletedDeliveryIdSet, deletedOrderIdSet, deletedProductNames]
  );
  const stockManagement = useMemo(
    () =>
      rawStockManagement
        .filter(
          s =>
            isSameCompany(s, activeCompanyId) &&
            !deletedProductNames.has((s.article || s.articleName || '').trim().toLowerCase())
        )
        .map(s => ({
          ...s,
          receiveIds: Array.isArray(s.receiveIds) ? s.receiveIds.filter(rId => !deletedCuttingIdSet.has(rId)) : [],
          deliveryIds: Array.isArray(s.deliveryIds) ? s.deliveryIds.filter(dId => !deletedDeliveryIdSet.has(dId)) : []
        })),
    [rawStockManagement, activeCompanyId, deletedProductNames, deletedCuttingIdSet, deletedDeliveryIdSet]
  );
  const articleStock = useMemo(
    () =>
      rawArticleStock
        .filter(
          a => isSameCompany(a, activeCompanyId) && !deletedProductNames.has((a.articleName || '').trim().toLowerCase())
        )
        .map(a => ({
          ...a,
          cuttingHistory: (Array.isArray(a.cuttingHistory) ? a.cuttingHistory : []).filter(
            (h: any) => !deletedCuttingIdSet.has(h?.receiveId || '') && !deletedOrderIdSet.has(h?.orderId || '')
          ),
          deliveryHistory: (Array.isArray(a.deliveryHistory) ? a.deliveryHistory : []).filter(
            (h: any) => !deletedDeliveryIdSet.has(h?.deliveryId || '') && !deletedOrderIdSet.has(h?.orderId || '')
          )
        })),
    [rawArticleStock, activeCompanyId, deletedProductNames, deletedCuttingIdSet, deletedOrderIdSet, deletedDeliveryIdSet]
  );
  const deliveryHistory = useMemo(
    () =>
      rawDeliveryHistory.filter(
        d =>
          isSameCompany(d, activeCompanyId) &&
          !deletedDeliveryIdSet.has(d.id) &&
          (!d.orderId || !deletedOrderIdSet.has(d.orderId)) &&
          (!d.customerOrderId || !deletedOrderIdSet.has(d.customerOrderId))
      ),
    [rawDeliveryHistory, activeCompanyId, deletedDeliveryIdSet, deletedOrderIdSet]
  );
  const articlesMaster = useMemo(
    () =>
      rawArticlesMaster.filter(
        a => isSameCompany(a, activeCompanyId) && !deletedProductNames.has(a.articleName.trim().toLowerCase())
      ),
    [rawArticlesMaster, activeCompanyId, deletedProductNames]
  );
  const articleCatalog = useMemo(
    () =>
      rawArticleCatalog.filter(
        a => isSameCompany(a, activeCompanyId) && !deletedProductNames.has(a.articleName.trim().toLowerCase())
      ),
    [rawArticleCatalog, activeCompanyId, deletedProductNames]
  );
  const legacyArticleMaster = useMemo(
    () =>
      rawLegacyArticleMaster.filter(
        a => isSameCompany(a, activeCompanyId) && !deletedProductNames.has(a.articleName.trim().toLowerCase())
      ),
    [rawLegacyArticleMaster, activeCompanyId, deletedProductNames]
  );
  const invoices = useMemo(
    () => rawInvoices.filter(inv => isSameCompany(inv, activeCompanyId) && !deletedOrderIdSet.has(inv.orderId || '')),
    [rawInvoices, activeCompanyId, deletedOrderIdSet]
  );
  const partyTransactions = useMemo(
    () => rawPartyTransactions.filter(x => isSameCompany(x, activeCompanyId)),
    [rawPartyTransactions, activeCompanyId]
  );
  const staffLedger = useMemo(
    () => rawStaffLedger.filter(x => isSameCompany(x, activeCompanyId)),
    [rawStaffLedger, activeCompanyId]
  );
  const purchases = useMemo(
    () => rawPurchases.filter(x => isSameCompany(x, activeCompanyId)),
    [rawPurchases, activeCompanyId]
  );
  const rawMaterials = useMemo(
    () => rawRawMaterials.filter(x => isSameCompany(x, activeCompanyId)),
    [rawRawMaterials, activeCompanyId]
  );
  const expenses = useMemo(
    () => rawExpenses.filter(x => isSameCompany(x, activeCompanyId)),
    [rawExpenses, activeCompanyId]
  );
  const cashbook = useMemo(
    () => rawCashbook.filter(x => isSameCompany(x, activeCompanyId)),
    [rawCashbook, activeCompanyId]
  );
  const attendance = useMemo(
    () => rawAttendance.filter(x => isSameCompany(x, activeCompanyId)),
    [rawAttendance, activeCompanyId]
  );
  const orderCompanies = useMemo(
    () => rawOrderCompanies.filter(x => isSameCompany(x, activeCompanyId)),
    [rawOrderCompanies, activeCompanyId]
  );
  const extraCuttingTransfers = useMemo(
    () => rawExtraCuttingTransfers.filter(x => isSameCompany(x, activeCompanyId)),
    [rawExtraCuttingTransfers, activeCompanyId]
  );
  const cuttingStockTransfers = useMemo(
    () => rawCuttingStockTransfers.filter(x => isSameCompany(x, activeCompanyId)),
    [rawCuttingStockTransfers, activeCompanyId]
  );
  const customPartyCategories = useMemo(
    () => rawCustomPartyCategories.filter(x => isSameCompany(x, activeCompanyId)),
    [rawCustomPartyCategories, activeCompanyId]
  );
  const extraCuttingSales = useMemo(
    () => rawExtraCuttingSales.filter(x => isSameCompany(x, activeCompanyId)),
    [rawExtraCuttingSales, activeCompanyId]
  );
  const balanceTransfers = useMemo(
    () => rawBalanceTransfers.filter(x => isSameCompany(x, activeCompanyId)),
    [rawBalanceTransfers, activeCompanyId]
  );
  const recycleBin = useMemo(
    () => rawRecycleBin.filter(x => isSameCompany(x, activeCompanyId)),
    [rawRecycleBin, activeCompanyId]
  );
  const exportBills = useMemo(
    () => rawExportBills.filter(x => isSameCompany(x, activeCompanyId)),
    [rawExportBills, activeCompanyId]
  );
  const receiveBills = useMemo(
    () => rawReceiveBills.filter(x => isSameCompany(x, activeCompanyId)),
    [rawReceiveBills, activeCompanyId]
  );
  const purchaseOrders = useMemo(
    () => rawPurchaseOrders.filter(x => isSameCompany(x, activeCompanyId)),
    [rawPurchaseOrders, activeCompanyId]
  );
  const erpUsers = useMemo(
    () => rawErpUsers.filter(u => u.status !== 'needs_company_key' && isSameCompany(u, activeCompanyId)),
    [rawErpUsers, activeCompanyId]
  );
  const erpNotifications = useMemo(
    () => rawErpNotifications.filter(n => isSameCompany(n, activeCompanyId)),
    [rawErpNotifications, activeCompanyId]
  );

  const setParties = (u: React.SetStateAction<Party[]>) => setScopedList(setRawParties, parties, u);
  const setStaff = (u: React.SetStateAction<Staff[]>) => setScopedList(setRawStaff, staff, u);
  const setProducts = (u: React.SetStateAction<Product[]>) => setScopedList(setRawProducts, products, u);
  const setOrders = (u: React.SetStateAction<CustomerOrder[]>) => setScopedList(setRawOrders, orders, u);
  const setCuttings = (u: React.SetStateAction<Cutting[]>) => setScopedList(setRawCuttings, cuttings, u);
  const setCutters = (u: React.SetStateAction<Cutter[]>) => setScopedList(setRawCutters, cutters, u);
  const setCuttingTransactions = (u: React.SetStateAction<CuttingTransaction[]>) =>
    setScopedList(setRawCuttingTransactions, cuttingTransactions, u);
  const setCuttingEntries = (u: React.SetStateAction<CuttingEntry[]>) =>
    setScopedList(setRawCuttingEntries, cuttingEntries, u);
  const setStitchers = (u: React.SetStateAction<Stitcher[]>) => setScopedList(setRawStitchers, stitchers, u);
  const setStitchingOrders = (u: React.SetStateAction<StitchingOrder[]>) =>
    setScopedList(setRawStitchingOrders, stitchingOrders, u);
  const setStitcherKhataTransactions = (u: React.SetStateAction<StitcherKhataTransaction[]>) =>
    setScopedList(setRawStitcherKhataTransactions, stitcherKhataTransactions, u);
  const setStitchingHistory = (u: React.SetStateAction<StitchingHistoryEntry[]>) =>
    setScopedList(setRawStitchingHistory, stitchingHistory, u);
  const setOrderDispatchHistory = (u: React.SetStateAction<OrderDispatchHistory[]>) =>
    setScopedList(setRawOrderDispatchHistory, orderDispatchHistory, u);
  const setStockLedger = (u: React.SetStateAction<StockLedgerEntry[]>) =>
    setScopedList(setRawStockLedger, stockLedger, u);
  const setStockManagement = (u: React.SetStateAction<FactoryStockItem[]>) =>
    setScopedList(setRawStockManagement, stockManagement, u);
  const setArticleStock = (u: React.SetStateAction<ArticleStockItem[]>) =>
    setScopedList(setRawArticleStock, articleStock, u);
  const setDeliveryHistory = (u: React.SetStateAction<DeliveryHistoryEntry[]>) =>
    setScopedList(setRawDeliveryHistory, deliveryHistory, u);
  const setArticlesMaster = (u: React.SetStateAction<FactoryArticleMaster[]>) =>
    setScopedList(setRawArticlesMaster, articlesMaster, u);
  const setArticleCatalog = (u: React.SetStateAction<FactoryArticleMaster[]>) =>
    setScopedList(setRawArticleCatalog, articleCatalog, u);
  const setLegacyArticleMaster = (u: React.SetStateAction<FactoryArticleMaster[]>) =>
    setScopedList(setRawLegacyArticleMaster, legacyArticleMaster, u);
  const setInvoices = (u: React.SetStateAction<SaleInvoice[]>) => setScopedList(setRawInvoices, invoices, u);
  const setPartyTransactions = (u: React.SetStateAction<PartyTransaction[]>) =>
    setScopedList(setRawPartyTransactions, partyTransactions, u);
  const setStaffLedger = (u: React.SetStateAction<StaffLedgerEntry[]>) =>
    setScopedList(setRawStaffLedger, staffLedger, u);
  const setPurchases = (u: React.SetStateAction<Purchase[]>) => setScopedList(setRawPurchases, purchases, u);
  const setRawMaterials = (u: React.SetStateAction<RawMaterialStock[]>) =>
    setScopedList(setRawRawMaterials, rawMaterials, u);
  const setExpenses = (u: React.SetStateAction<Expense[]>) => setScopedList(setRawExpenses, expenses, u);
  const setCashbook = (u: React.SetStateAction<CashbookEntry[]>) => setScopedList(setRawCashbook, cashbook, u);
  const setAttendance = (u: React.SetStateAction<StaffAttendance[]>) =>
    setScopedList(setRawAttendance, attendance, u);
  const setOrderCompanies = (u: React.SetStateAction<OrderCompany[]>) =>
    setScopedList(setRawOrderCompanies, orderCompanies, u);
  const setExtraCuttingTransfers = (u: React.SetStateAction<ExtraCuttingTransfer[]>) =>
    setScopedList(setRawExtraCuttingTransfers, extraCuttingTransfers, u);
  const setCuttingStockTransfers = (u: React.SetStateAction<CuttingStockTransfer[]>) =>
    setScopedList(setRawCuttingStockTransfers, cuttingStockTransfers, u);
  const setCustomPartyCategories = (u: React.SetStateAction<CustomPartyCategory[]>) =>
    setScopedList(setRawCustomPartyCategories, customPartyCategories, u);
  const setExtraCuttingSales = (u: React.SetStateAction<ExtraCuttingSale[]>) =>
    setScopedList(setRawExtraCuttingSales, extraCuttingSales, u);
  const setBalanceTransfers = (u: React.SetStateAction<BalanceTransfer[]>) =>
    setScopedList(setRawBalanceTransfers, balanceTransfers, u);
  const setRecycleBin = (u: React.SetStateAction<RecycleBinItem[]>) => setScopedList(setRawRecycleBin, recycleBin, u);
  const setExportBills = (u: React.SetStateAction<ExportBill[]>) => setScopedList(setRawExportBills, exportBills, u);
  const setReceiveBills = (u: React.SetStateAction<ReceiveBill[]>) =>
    setScopedList(setRawReceiveBills, receiveBills, u);
  const setPurchaseOrders = (u: React.SetStateAction<PurchaseOrder[]>) =>
    setScopedList(setRawPurchaseOrders, purchaseOrders, u);
  const setErpUsers = (updater: React.SetStateAction<ErpUserAccount[]>) =>
    setRawErpUsers(prevRaw => (typeof updater === 'function' ? updater(prevRaw) : updater));
  const setErpNotifications = (u: React.SetStateAction<ErpNotification[]>) =>
    setScopedList(setRawErpNotifications, erpNotifications, u);

  const isManagerKeyValue = async (enteredKey: string): Promise<boolean> => {
    const trimmed = (enteredKey || '').trim();
    if (!trimmed) return false;
    const overrideMgrKey = (settings.localManagerKey || '').trim();
    if (overrideMgrKey) {
      return trimmed === overrideMgrKey;
    }
    try {
      const resp = await fetch('/api/ledger/is-manager-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: trimmed })
      });
      if (resp.ok) {
        const data = await resp.json();
        return Boolean(data?.isManagerKey);
      }
    } catch {
      // fallback to SHA-256 hash comparison if API route is offline
    }
    const candidateHash = await sha256Hex(trimmed);
    return candidateHash === DEFAULT_MANAGER_KEY_SHA256;
  };

  const resolveEffectiveExportLedgerKey = (s: Partial<FactorySettings>): string => {
    if (s.exportLedgerKeyCustomized) {
      return (s.exportLedgerKey || '12345').trim();
    }
    const raw = (s.exportLedgerKey || '').trim();
    if (!raw || raw === '1234') return '12345';
    return raw;
  };

  const verifyExportLedgerKey = (enteredKey: string): boolean => {
    const trimmed = (enteredKey || '').trim();
    if (!trimmed) return false;
    return trimmed === resolveEffectiveExportLedgerKey(settings);
  };

  const verifyDashboardAdminKey = (enteredKey: string): boolean => {
    const trimmed = (enteredKey || '').trim();
    if (!trimmed) return false;
    const dashExpected = (settings.dashboardAdminKey || settings.settingsAdminKey || '1234').trim();
    const admAccess = (settings.adminAccessKey || activeCompany?.adminAccessKey || '').trim();
    return trimmed === dashExpected || (Boolean(admAccess) && trimmed === admAccess);
  };

  const verifyLocalManagerKey = async (enteredKey: string): Promise<boolean> => {
    const trimmed = (enteredKey || '').trim();
    if (!trimmed) return false;
    const adminKeys = [
      resolveEffectiveExportLedgerKey(settings),
      (settings.settingsAdminKey || '1234').trim()
    ].filter(Boolean);
    const overrideMgrKey = (settings.localManagerKey || '').trim();
    if (overrideMgrKey) {
      if (adminKeys.includes(trimmed) && trimmed !== overrideMgrKey) return false;
      return trimmed === overrideMgrKey;
    }

    try {
      const resp = await fetch('/api/ledger/verify-local-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: trimmed, adminKeys })
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.valid) return true;
      if (resp.status === 400 || resp.status === 401) return false;
    } catch {
      // fallback to SHA-256 hash comparison if API route is offline
    }
    const candidateHash = await sha256Hex(trimmed);
    const matchesManager = candidateHash === DEFAULT_MANAGER_KEY_SHA256;
    if (!matchesManager) return false;
    if (adminKeys.includes(trimmed) && candidateHash !== DEFAULT_MANAGER_KEY_SHA256) return false;
    return true;
  };

  const isBillUnlockOpen = Boolean(billUnlockCallback);
  const requestBillUnlock = (onSuccess: () => void, scope: 'local' | 'export' = 'export') => {
    if (scope === 'local') {
      onSuccess();
      return;
    }
    setBillUnlockScope(scope);
    setBillUnlockCallback(() => onSuccess);
  };
  const cancelBillUnlock = () => {
    setBillUnlockCallback(null);
  };
  const verifyBillUnlock = async (enteredCode: string): Promise<boolean> => {
    const trimmed = (enteredCode || '').trim();
    if (!trimmed) return false;
    let ok = false;
    if (billUnlockScope === 'local') {
      ok = await verifyLocalManagerKey(trimmed);
    } else {
      const expectedAdminKey = resolveEffectiveExportLedgerKey(settings);
      const isMgr = await isManagerKeyValue(trimmed);
      ok = !isMgr && trimmed === expectedAdminKey;
    }
    if (ok) {
      const cb = billUnlockCallback;
      setBillUnlockCallback(null);
      cb?.();
      return true;
    }
    return false;
  };
  // Clear legacy browser localStorage caches once on startup and ensure permanent demoSeeded flag is recorded
  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        LEGACY_STORAGE_KEYS.forEach(key => window.localStorage.removeItem(key));
        if (!window.localStorage.getItem(DEMO_SEEDED_STORAGE_KEY)) {
          window.localStorage.setItem(DEMO_SEEDED_STORAGE_KEY, 'true');
        }
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  const snapshotReadyRef = useRef({
    deletedProducts: false,
    deletedCuttingIds: false,
    recycleBin: false,
    cuttingEntries: false,
    cuttingTxs: false,
    stockManagement: false,
    articleStock: false,
    orders: false,
    extraTransfers: false
  });
  const [snapshotsReadyTick, setSnapshotsReadyTick] = useState(0);
  const backfilledCuttingIdsRef = useRef<Set<string>>(new Set());
  const isBackfillingCuttingStockRef = useRef(false);
  const isCleaningOrphanExtraRef = useRef(false);
  const cleanedCompaniesRef = useRef<Set<string>>(new Set());

  const getCuttingSignature = (item: {
    cutterId?: string;
    date?: string;
    article?: string;
    articleTitle?: string;
    size?: string;
    sizeName?: string;
    pairs?: number;
    quantity?: number;
    totalQty?: number;
    qty?: number;
    type?: string;
    orderId?: string;
    orderNo?: string;
    customerName?: string;
  }): string => {
    const artKey = (item.articleTitle || item.article || '').trim().toLowerCase();
    const sizeKey = (item.sizeName || item.size || '').trim().toLowerCase();
    const cutterKey = (item.cutterId || '').trim();
    const dateKey = (item.date || '').slice(0, 10);
    const pairsKey = Math.abs(Number(item.pairs ?? item.totalQty ?? item.quantity ?? item.qty ?? 0));
    const typeKey = item.type || 'RECEIVE';
    const orderKey = (item.orderId || item.orderNo || (item.customerName || '').toLowerCase().trim());
    return `${cutterKey}__${dateKey}__${artKey}__${sizeKey}__${pairsKey}__${typeKey}__${orderKey}`;
  };

  const unmarkDeletedArticle = async (articleName: string): Promise<void> => {
    const norm = (articleName || '').trim().toLowerCase();
    if (!norm) return;
    const nextSet = new Set(deletedProductNamesRef.current);
    nextSet.delete(norm);
    deletedProductNamesRef.current = nextSet;
    const cid = activeCompanyIdRef.current;
    setDeletedProductsList(prev => prev.filter(d => (d.name || '').trim().toLowerCase() !== norm));
    if (db) {
      const safeId = toDeletedProductDocId(norm);
      await deleteDoc(doc(db, 'deleted_products', safeId)).catch(() => {});
      if (cid === COMPANY_A_ID && !norm.includes('/') && safeId !== norm) {
        await deleteDoc(doc(db, 'deleted_products', norm)).catch(() => {});
      }
    }
  };

  const markCuttingIdsDeleted = async (ids: Iterable<string>): Promise<void> => {
    const idList = Array.from(new Set(Array.from(ids).map(i => (i || '').trim()).filter(Boolean)));
    if (idList.length === 0) return;

    const mergedSet = new Set<string>([...deletedCuttingIdsRef.current, ...idList]);
    const mergedArr = Array.from(mergedSet);
    deletedCuttingIdsRef.current = mergedSet;
    setDeletedCuttingIdsList(mergedArr);

    if (db) {
      const now = new Date().toISOString();
      await Promise.allSettled(
        idList.map(delId => setDoc(doc(db!, 'deleted_cutting_ids', delId), { id: delId, deletedAt: now }, { merge: true }))
      );
    }
  };

  const markOrdersDeleted = async (ids: Iterable<string>): Promise<void> => {
    const idList = Array.from(new Set(Array.from(ids).map(i => (i || '').trim()).filter(Boolean)));
    if (idList.length === 0) return;

    const mergedSet = new Set<string>([...deletedOrderIdsRef.current, ...idList]);
    const mergedArr = Array.from(mergedSet);
    deletedOrderIdsRef.current = mergedSet;
    setDeletedOrderIdsList(mergedArr);

    if (db) {
      const now = new Date().toISOString();
      await Promise.allSettled(
        idList.map(delId => setDoc(doc(db!, 'deleted_order_ids', delId), { id: delId, deletedAt: now }, { merge: true }))
      );
    }
  };

  const markDeliveriesDeleted = async (ids: Iterable<string>): Promise<void> => {
    const idList = Array.from(new Set(Array.from(ids).map(i => (i || '').trim()).filter(Boolean)));
    if (idList.length === 0) return;

    const mergedSet = new Set<string>([...deletedDeliveryIdsRef.current, ...idList]);
    const mergedArr = Array.from(mergedSet);
    deletedDeliveryIdsRef.current = mergedSet;
    setDeletedDeliveryIdsList(mergedArr);

    if (db) {
      const now = new Date().toISOString();
      await Promise.allSettled(
        idList.map(delId => setDoc(doc(db!, 'deleted_delivery_ids', delId), { id: delId, deletedAt: now }, { merge: true }))
      );
    }
  };

  const unmarkCuttingIdsDeleted = async (ids: Iterable<string>): Promise<void> => {
    const idSet = new Set(Array.from(ids).map(i => (i || '').trim()).filter(Boolean));
    if (idSet.size === 0) return;
    const nextSet = new Set(Array.from(deletedCuttingIdsRef.current).filter(id => !idSet.has(id)));
    deletedCuttingIdsRef.current = nextSet;
    setDeletedCuttingIdsList(Array.from(nextSet));
    if (db) {
      await Promise.allSettled(
        Array.from(idSet).map(id => deleteDoc(doc(db!, 'deleted_cutting_ids', id)))
      );
    }
  };

  const unmarkOrdersDeleted = async (ids: Iterable<string>): Promise<void> => {
    const idSet = new Set(Array.from(ids).map(i => (i || '').trim()).filter(Boolean));
    if (idSet.size === 0) return;
    const nextSet = new Set(Array.from(deletedOrderIdsRef.current).filter(id => !idSet.has(id)));
    deletedOrderIdsRef.current = nextSet;
    setDeletedOrderIdsList(Array.from(nextSet));
    if (db) {
      await Promise.allSettled(
        Array.from(idSet).map(id => deleteDoc(doc(db!, 'deleted_order_ids', id)))
      );
    }
  };

  const unmarkDeliveriesDeleted = async (ids: Iterable<string>): Promise<void> => {
    const idSet = new Set(Array.from(ids).map(i => (i || '').trim()).filter(Boolean));
    if (idSet.size === 0) return;
    const nextSet = new Set(Array.from(deletedDeliveryIdsRef.current).filter(id => !idSet.has(id)));
    deletedDeliveryIdsRef.current = nextSet;
    setDeletedDeliveryIdsList(Array.from(nextSet));
    if (db) {
      await Promise.allSettled(
        Array.from(idSet).map(id => deleteDoc(doc(db!, 'deleted_delivery_ids', id)))
      );
    }
  };

  const archiveToRecycleBin = async (
    item: Omit<RecycleBinItem, 'id' | 'deletedAt'>
  ): Promise<RecycleBinItem> => {
    const id = `rb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record: RecycleBinItem = stripUndefined({
      ...item,
      companyId: activeCompanyIdRef.current,
      id,
      deletedAt: new Date().toISOString()
    });
    setRecycleBin(prev => [record, ...prev.filter(r => r.id !== id)]);
    if (db) {
      try {
        await setDoc(doc(db, 'recycle_bin', id), stripUndefined(record));
      } catch (err) {
        console.error('Error saving recycle bin snapshot:', err);
      }
    }
    return record;
  };

  const deleteForeverFromRecycleBin = async (id: string): Promise<void> => {
    assertCanDelete();
    setRecycleBin(prev => prev.filter(r => r.id !== id));
    if (db) {
      await deleteDoc(doc(db, 'recycle_bin', id)).catch(err => {
        console.error('Error deleting recycle bin item forever:', err);
      });
    }
    showToast('Permanently deleted from Recycle Bin.', 'info');
  };

  const emptyRecycleBin = async (): Promise<void> => {
    assertCanDelete();
    if (currentUser && currentUser.role !== 'admin') {
      throw new Error('Access Denied - Admin Only');
    }
    const itemsToDelete = [...recycleBin];
    setRecycleBin([]);
    if (db && itemsToDelete.length > 0) {
      for (let i = 0; i < itemsToDelete.length; i += 450) {
        const batch = writeBatch(db);
        itemsToDelete.slice(i, i + 450).forEach(item => {
          batch.delete(doc(db!, 'recycle_bin', item.id));
        });
        await batch.commit();
      }
    }
    showToast('Recycle Bin Emptied Successfully - All Items Deleted Permanently.', 'success');
  };

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 5);
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4500);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Helper to sync to Firestore if online
  const syncFirestoreDoc = async (colName: string, id: string, data: any) => {
    if (!isFirebaseOnline || !db) return;
    try {
      await setDoc(doc(db, colName, id), stripUndefined(data), { merge: true });
    } catch (e) {
      console.warn(`Firestore sync note (${colName}):`, e);
    }
  };

  // Real-time Firestore snapshot listeners for live multi-device sync (raw collections partitioned in memory by activeCompanyId)
  useEffect(() => {
    if (!isFirebaseOnline || !db) return;

    const unsubs: (() => void)[] = [];
    try {
      // 0. erp_companies: ensure primary workspace exists and sync separate Admin & Manager Access Keys
      unsubs.push(onSnapshot(rawCollection(db, 'erp_companies'), snap => {
        const docsList = snap.docs.map(d => {
          const data = d.data();
          const cleanName =
            typeof data?.name === 'string' && data.name.trim() === 'Company A (Step Highaims)'
              ? COMPANY_A_NAME
              : data?.name;
          const resolvedAdminKey = (data?.adminAccessKey || data?.companyKey || (d.id === COMPANY_A_ID ? COMPANY_A_KEY : '')).trim();
          const resolvedMgrKey = (data?.managerAccessKey || (d.id === COMPANY_A_ID ? DEFAULT_MANAGER_ACCESS_KEY : '')).trim();
          return {
            ...data,
            id: d.id,
            ...(cleanName !== undefined ? { name: cleanName } : {}),
            ...(resolvedAdminKey ? { companyKey: resolvedAdminKey, adminAccessKey: resolvedAdminKey } : {}),
            ...(resolvedMgrKey ? { managerAccessKey: resolvedMgrKey } : {})
          } as ErpCompany;
        });
        const existingCompAIndex = docsList.findIndex(c => c.id === COMPANY_A_ID);
        if (existingCompAIndex === -1 && db) {
          const compA: ErpCompany = {
            id: COMPANY_A_ID,
            name: COMPANY_A_NAME,
            companyKey: COMPANY_A_KEY,
            adminAccessKey: COMPANY_A_KEY,
            managerAccessKey: DEFAULT_MANAGER_ACCESS_KEY,
            createdAt: '2026-01-01T00:00:00.000Z'
          };
          void rawSetDoc(rawDoc(db, 'erp_companies', COMPANY_A_ID), compA, { merge: true }).catch(() => {});
          docsList.unshift(compA);
        } else if (existingCompAIndex !== -1 && db) {
          const compEntry = docsList[existingCompAIndex];
          const patch: Record<string, string> = {};
          if (!compEntry.companyKey || !compEntry.adminAccessKey) {
            const adminKeyVal = (compEntry.adminAccessKey || compEntry.companyKey || COMPANY_A_KEY).trim();
            compEntry.companyKey = adminKeyVal;
            compEntry.adminAccessKey = adminKeyVal;
            patch.companyKey = adminKeyVal;
            patch.adminAccessKey = adminKeyVal;
          }
          if (!compEntry.managerAccessKey) {
            compEntry.managerAccessKey = DEFAULT_MANAGER_ACCESS_KEY;
            patch.managerAccessKey = DEFAULT_MANAGER_ACCESS_KEY;
          }
          if (Object.keys(patch).length > 0) {
            void rawSetDoc(rawDoc(db, 'erp_companies', COMPANY_A_ID), patch, { merge: true }).catch(() => {});
          }
        }
        docsList.sort((a, b) => safeStringCompare(a.createdAt, b.createdAt));
        setCompanies(dedupeById(docsList));
      }, err => console.error('Firestore onSnapshot error (erp_companies):', err)));

      // 1. customer_orders: Live sync across Mobile & Laptop
      unsubs.push(onSnapshot(rawCollection(db, 'customer_orders'), snap => {
        let list = snap.docs
          .filter(d => !d.data()?.isDeleted)
          .map(d => {
          const data = d.data();
          const items = (data.items || []).map((itm: any, idx: number) => {
            const sizes = itm.sizes || {
              small: 0,
              medium: 0,
              large: itm.qty || 0,
              xl: 0,
              xxl: 0
            };

            const customSizes = Array.isArray(itm.customSizes) && itm.customSizes.length > 0
              ? itm.customSizes.map((cs: any) => {
                  const csQty = Number(cs.quantity) || 0;
                  const csRate = cs.rate !== undefined && cs.rate !== null ? Number(cs.rate) : undefined;
                  const csAmt = cs.amount !== undefined && cs.amount !== null
                    ? Number(cs.amount)
                    : (csRate !== undefined ? csQty * csRate : undefined);
                  return {
                    id: cs.id || `cs-${Math.random().toString(36).slice(2, 6)}`,
                    size: String(cs.size || 'Standard').trim(),
                    quantity: csQty,
                    ...(csRate !== undefined ? { rate: csRate } : {}),
                    ...(csAmt !== undefined ? { amount: csAmt } : {})
                  };
                })
              : (Array.isArray(itm.customSizesList) && itm.customSizesList.length > 0
                  ? itm.customSizesList.map((cs: any) => {
                      const csQty = Number(cs.quantity) || 0;
                      const csRate = cs.rate !== undefined && cs.rate !== null ? Number(cs.rate) : undefined;
                      const csAmt = cs.amount !== undefined && cs.amount !== null
                        ? Number(cs.amount)
                        : (csRate !== undefined ? csQty * csRate : undefined);
                      return {
                        id: cs.id || `cs-${Math.random().toString(36).slice(2, 6)}`,
                        size: String(cs.size || 'Standard').trim(),
                        quantity: csQty,
                        ...(csRate !== undefined ? { rate: csRate } : {}),
                        ...(csAmt !== undefined ? { amount: csAmt } : {})
                      };
                    })
                  : undefined);

            const customPairsSum = customSizes ? customSizes.reduce((sum: number, cs: any) => sum + cs.quantity, 0) : 0;
            const totalPairs = customPairsSum > 0 ? customPairsSum : (Number(itm.totalPairs) || Number(itm.qty) || (
              (Number(sizes.small) || 0) + 
              (Number(sizes.medium) || 0) + 
              (Number(sizes.large) || 0) + 
              (Number(sizes.xl) || 0) + 
              (Number(sizes.xxl) || 0)
            ));
            const originalQty = Number(itm.originalQty) || totalPairs;
            const customAmountSum = customSizes
              ? customSizes.reduce((sum: number, cs: any) => sum + (Number(cs.amount) || (Number(cs.rate) > 0 ? cs.quantity * Number(cs.rate) : 0)), 0)
              : 0;
            const itemRate = Number(itm.rate) || (customAmountSum > 0 && totalPairs > 0 ? customAmountSum / totalPairs : 0);
            const itemAmount = Number(itm.amount) || (customAmountSum > 0 ? customAmountSum : totalPairs * itemRate);
            return {
              ...itm,
              id: itm.id || `item-${idx + 1}`,
              title: itm.title || itm.gloveType || itm.article || 'Custom Glove',
              gloveType: itm.gloveType || itm.title || itm.article || 'Custom Glove',
              article: itm.article || itm.title || itm.gloveType || 'Custom Glove',
              color: itm.color || '',
              size: itm.size || (customSizes?.[0]?.size || ''),
              customSizes,
              sizes: {
                small: Number(sizes.small) || 0,
                medium: Number(sizes.medium) || 0,
                large: Number(sizes.large) || 0,
                xl: Number(sizes.xl) || 0,
                xxl: Number(sizes.xxl) || 0
              },
              totalPairs,
              originalQty, // IMMUTABLE: Never subtracted
              qty: totalPairs,
              rate: itemRate,
              manualUnitRate: itm.manualUnitRate !== undefined ? itm.manualUnitRate : null,
              amount: itemAmount,
              cuttingGivenQty: Number(itm.cuttingGivenQty) || 0,
              stockReceivedQty: Number(itm.stockReceivedQty) || 0,
              billedQty: Number(itm.billedQty) || 0,
              pendingQty: itm.pendingQty ?? Math.max(0, totalPairs - (Number(itm.billedQty) || 0))
            };
          });

          const totalPairs = Number(data.totalPairs) || Number(data.totalQty) || items.reduce((s: number, i: any) => s + i.totalPairs, 0);
          const originalTotalPairs = Number(data.originalTotalPairs) || items.reduce((s: number, i: any) => s + (i.originalQty || i.totalPairs), 0) || totalPairs;
          const computedOrderAmount = Number(data.totalAmount) || items.reduce((s: number, i: any) => s + (Number(i.amount) || 0), 0);

          return {
            ...data,
            id: d.id,
            companyId: getDocCompanyId(data),
            orderNo: data.orderNo || `ORD-${d.id.slice(-4).toUpperCase()}`,
            poId: data.poId || undefined,
            poNo: data.poNo || undefined,
            customerName: data.customerName || 'Walk-in Customer',
            orderDate: data.orderDate || '',
            deliveryDate: data.deliveryDate || '',
            items,
            totalPairs,
            originalTotalPairs,
            totalQty: totalPairs,
            totalAmount: computedOrderAmount,
            status: data.status || 'Pending',
            createdAt: toComparableString(data.createdAt) || new Date().toISOString(),
            createdBy: data.createdBy || 'Factory Admin',
            notes: data.notes || ''
          } as CustomerOrder;
        });

        list = dedupeById(list);
        list.sort((a, b) => safeStringCompare(b.createdAt, a.createdAt));
        setRawOrders(list);
        if (!snapshotReadyRef.current.orders) {
          snapshotReadyRef.current.orders = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => {
        console.error('Firestore onSnapshot error (customer_orders):', err);
      }));

      // 2. parties
      unsubs.push(onSnapshot(rawCollection(db, 'parties'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as Party)));
        setRawParties(list);
      }, err => console.error('Firestore onSnapshot error (parties):', err)));

      // 2b. party_transactions
      unsubs.push(onSnapshot(rawCollection(db, 'party_transactions'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as PartyTransaction)));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawPartyTransactions(list);
      }, err => console.error('Firestore onSnapshot error (party_transactions):', err)));

      // 2c. staff, staff_ledger, attendance
      unsubs.push(onSnapshot(rawCollection(db, 'staff'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as Staff));
        setRawStaff(list);
      }, err => console.error('Firestore onSnapshot error (staff):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'staff_ledger'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as StaffLedgerEntry));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawStaffLedger(list);
      }, err => console.error('Firestore onSnapshot error (staff_ledger):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'attendance'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as StaffAttendance));
        setRawAttendance(list);
      }, err => console.error('Firestore onSnapshot error (attendance):', err)));

      // 3. products
      unsubs.push(onSnapshot(rawCollection(db, 'products'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as Product));
        setRawProducts(list);
      }, err => console.error('Firestore onSnapshot error (products):', err)));

      // 3b. deleted_products blocklist
      unsubs.push(onSnapshot(rawCollection(db, 'deleted_products'), snap => {
        const mergedMap = new Map<string, DeletedProductItem>();
        snap.docs.forEach(d => {
          const data = d.data();
          const cid = getDocCompanyId(data);
          let decodedId = d.id;
          try {
            decodedId = decodeURIComponent(d.id);
          } catch {
            decodedId = d.id;
          }
          const strippedId = cid !== COMPANY_A_ID && decodedId.startsWith(`${cid}__`)
            ? decodedId.slice(cid.length + 2)
            : decodedId;
          const name = String(data.name || strippedId).trim().toLowerCase();
          if (!name) return;
          mergedMap.set(`${cid}::${name}`, {
            id: d.id,
            name,
            displayName: String(data.displayName || data.name || strippedId),
            deletedAt: String(data.deletedAt || new Date().toISOString()),
            companyId: cid
          });
        });
        const merged = Array.from(mergedMap.values());
        setRawDeletedProducts(merged);
        if (!snapshotReadyRef.current.deletedProducts) {
          snapshotReadyRef.current.deletedProducts = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (deleted_products):', err)));

      // 3c. deleted_cutting_ids blocklist
      unsubs.push(onSnapshot(rawCollection(db, 'deleted_cutting_ids'), snap => {
        const items: ScopedStringBlockItem[] = snap.docs.map(d => {
          const data = d.data();
          const cid = getDocCompanyId(data);
          const baseVal = String(data?.id || (cid !== COMPANY_A_ID && d.id.startsWith(`${cid}__`) ? d.id.slice(cid.length + 2) : d.id));
          return { id: d.id, value: baseVal, companyId: cid };
        });
        setRawDeletedCuttingIds(items);
        if (!snapshotReadyRef.current.deletedCuttingIds) {
          snapshotReadyRef.current.deletedCuttingIds = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (deleted_cutting_ids):', err)));

      // 3d. deleted_order_ids & deleted_delivery_ids blocklists
      unsubs.push(onSnapshot(rawCollection(db, 'deleted_order_ids'), snap => {
        const items: ScopedStringBlockItem[] = snap.docs.map(d => {
          const data = d.data();
          const cid = getDocCompanyId(data);
          const baseVal = String(data?.id || (cid !== COMPANY_A_ID && d.id.startsWith(`${cid}__`) ? d.id.slice(cid.length + 2) : d.id));
          return { id: d.id, value: baseVal, companyId: cid };
        });
        setRawDeletedOrderIds(items);
      }, err => console.error('Firestore onSnapshot error (deleted_order_ids):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'deleted_delivery_ids'), snap => {
        const items: ScopedStringBlockItem[] = snap.docs.map(d => {
          const data = d.data();
          const cid = getDocCompanyId(data);
          const baseVal = String(data?.id || (cid !== COMPANY_A_ID && d.id.startsWith(`${cid}__`) ? d.id.slice(cid.length + 2) : d.id));
          return { id: d.id, value: baseVal, companyId: cid };
        });
        setRawDeletedDeliveryIds(items);
      }, err => console.error('Firestore onSnapshot error (deleted_delivery_ids):', err)));

      // 4. cuttings
      unsubs.push(onSnapshot(rawCollection(db, 'cuttings'), snap => {
        const list = snap.docs
          .filter(d => !d.data()?.isDeleted)
          .map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as Cutting));
        setRawCuttings(list);
      }, err => console.error('Firestore onSnapshot error (cuttings):', err)));

      // 5. cutters
      unsubs.push(onSnapshot(rawCollection(db, 'cutters'), snap => {
        const list = snap.docs.map(d => {
          const data = d.data();
          const safeName = String(data.name || data.khataName || d.id || 'Cutting Master').trim() || 'Cutting Master';
          return {
            ...data,
            id: d.id,
            companyId: getDocCompanyId(data),
            name: safeName,
            khataName: String(data.khataName || `${safeName} Ledger`).trim(),
            cutterType: data.cutterType || 'cutting_man',
            isActive: data.isActive !== false,
            status: data.status || (data.isActive === false ? 'deactive' : 'active')
          } as Cutter;
        });
        setRawCutters(dedupeCuttersList(list));
      }, err => console.error('Firestore onSnapshot error (cutters):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'stitchers'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()), isActive: d.data().isActive !== false } as Stitcher));
        setRawStitchers(list);
      }, err => console.error('Firestore onSnapshot error (stitchers):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'stitching_orders'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as StitchingOrder));
        list.sort((a, b) => safeStringCompare(b.issueDate || b.createdAt, a.issueDate || a.createdAt));
        setRawStitchingOrders(list);
      }, err => console.error('Firestore onSnapshot error (stitching_orders):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'stitching_history'), snap => {
        const list = snap.docs.flatMap(d => {
          const data = d.data();
          if (data.type !== 'ISSUE' && data.type !== 'RECEIVE' && data.type !== 'RETURN' && data.type !== 'STATUS') return [];
          return [{ ...data, id: d.id, companyId: getDocCompanyId(data) } as StitchingHistoryEntry];
        });
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawStitchingHistory(list);
      }, err => console.error('Firestore onSnapshot error (stitching_history):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'stitcher_khata_transactions'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as StitcherKhataTransaction));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawStitcherKhataTransactions(list);
      }, err => console.error('Firestore onSnapshot error (stitcher_khata_transactions):', err)));

      // 6. cutting_transactions
      unsubs.push(onSnapshot(rawCollection(db, 'cutting_transactions'), snap => {
        const list = dedupeById(
          snap.docs
            .filter(d => !d.data()?.isDeleted)
            .map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as CuttingTransaction))
        );
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawCuttingTransactions(list);
        if (!snapshotReadyRef.current.cuttingTxs) {
          snapshotReadyRef.current.cuttingTxs = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (cutting_transactions):', err)));

      // 7. cuttingEntries: editable notebook ledger - Single Source of Truth
      unsubs.push(onSnapshot(rawCollection(db, 'cuttingEntries'), snap => {
        const pickNum = (...vals: unknown[]): number | undefined => {
          for (const v of vals) {
            if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) {
              return Number(v);
            }
          }
          return undefined;
        };
        const rawList: CuttingEntry[] = [];
        snap.docs.forEach(d => {
          const data = d.data();
          if (data.isDeleted) return;
          const rawPairs = pickNum(data.pairs, data.totalQty, data.quantity, data.qty) ?? 0;
          if (data.type !== 'RETURN' && rawPairs < 0) return;
          if (data.type === 'RETURN' && Math.abs(rawPairs) < 0) return;
          const pairs = data.type === 'RETURN' ? -Math.abs(rawPairs) : Math.abs(rawPairs);
          const rate = pickNum(data.rate, data.boxRate) ?? 0;
          const rawTotal = pickNum(data.totalBalance, data.lotTotal) ?? (Math.abs(pairs) * rate);
          const totalBalance = data.type === 'RETURN' ? -Math.abs(rawTotal) : Math.abs(rawTotal);

          const orderId = data.orderId || '';
          const orderNo = data.orderNo || '';
          const customerName = data.customerName || data.customerOrder || '';

          rawList.push({
            ...data,
            id: d.id,
            companyId: getDocCompanyId(data),
            customerName: customerName || 'Direct',
            orderId,
            orderNo,
            article: data.article || data.articleTitle || '',
            size: data.size || data.sizeName || '',
            pairs,
            quantity: pairs,
            totalQty: pairs,
            rate,
            boxRate: rate,
            lotTotal: totalBalance,
            totalBalance,
            average: data.average || '',
            runningBalance: Number(data.runningBalance) || 0,
            isExtraCutting: Boolean(data.isExtraCutting),
            extraCuttingQty: data.extraCuttingQty !== undefined ? Number(data.extraCuttingQty) : (data.isExtraCutting ? -Math.abs(pairs) : 0),
            createdAt: toComparableString(data.createdAt) || new Date().toISOString()
          } as CuttingEntry);
        });

        // Deduplicate per company for identical entries
        const seenSignatures = new Set<string>();
        const dedupedList: CuttingEntry[] = [];
        rawList.forEach(entry => {
          const signature = `${getDocCompanyId(entry)}::${getCuttingSignature(entry)}`;
          if (seenSignatures.has(signature)) return;
          seenSignatures.add(signature);
          dedupedList.push(entry);
        });

        dedupedList.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawCuttingEntries(dedupedList);
        if (!snapshotReadyRef.current.cuttingEntries) {
          snapshotReadyRef.current.cuttingEntries = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (cuttingEntries):', err)));

      // 8. order_dispatch_history
      unsubs.push(onSnapshot(rawCollection(db, 'order_dispatch_history'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as OrderDispatchHistory));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawOrderDispatchHistory(list);
      }, err => console.error('Firestore onSnapshot error (order_dispatch_history):', err)));

      // 9. stock_ledger
      unsubs.push(onSnapshot(rawCollection(db, 'stock_ledger'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as StockLedgerEntry));
        setRawStockLedger(list);
      }, err => console.error('Firestore onSnapshot error (stock_ledger):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'stock_management'), snap => {
        const list = snap.docs.map(d => {
          const data = d.data();
          return {
            ...data,
            id: d.id,
            companyId: getDocCompanyId(data),
            article: String(data.article || data.articleName || ''),
            articleName: String(data.articleName || data.article || ''),
            size: String(data.size || ''),
            qty: Number(data.qty) || Number(data.totalCuttingReceived) || 0,
            totalStock: Number(data.totalStock) || Number(data.totalCuttingReceived) || 0,
            totalCuttingReceived: Number(data.totalCuttingReceived) || 0,
            totalDelivered: Number(data.totalDelivered) || 0,
            balance: Number(data.balance) || 0,
            rate: Number(data.rate) || 0,
            receiveIds: Array.isArray(data.receiveIds) ? data.receiveIds : [],
            deliveryIds: Array.isArray(data.deliveryIds) ? data.deliveryIds : []
          } as FactoryStockItem;
        });
        list.sort((a, b) => a.article.localeCompare(b.article) || a.size.localeCompare(b.size));
        setRawStockManagement(list);
        if (!snapshotReadyRef.current.stockManagement) {
          snapshotReadyRef.current.stockManagement = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (stock_management):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'article_stock'), snap => {
        const list = snap.docs.map(d => {
          const data = d.data();
          return {
            ...data,
            id: d.id,
            companyId: getDocCompanyId(data),
            articleName: String(data.articleName || ''),
            totalReceived: Number(data.totalReceived) || 0,
            totalAvailable: Number(data.totalAvailable) || 0,
            totalDelivered: Number(data.totalDelivered) || 0,
            cuttingHistory: Array.isArray(data.cuttingHistory) ? data.cuttingHistory : [],
            deliveryHistory: Array.isArray(data.deliveryHistory) ? data.deliveryHistory : []
          } as ArticleStockItem;
        });
        list.sort((a, b) => a.articleName.localeCompare(b.articleName));
        setRawArticleStock(list);
        if (!snapshotReadyRef.current.articleStock) {
          snapshotReadyRef.current.articleStock = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (article_stock):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'stock_delivery_history'), snap => {
        const rawList = snap.docs
          .map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as DeliveryHistoryEntry))
          .filter(d => !d.article || !d.article.includes(','));
        rawList.sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.createdAt, a.createdAt));
        const seenDel = new Set<string>();
        const list = dedupeById(rawList).filter(d => {
          const gp = (d.gatePassNo || '').trim().toLowerCase();
          if (!gp) return true;
          const sig = `${getDocCompanyId(d)}|${gp}|${(d.orderId || d.customerOrderId || d.customerName || '').trim().toLowerCase()}|${(d.article || '').trim().toLowerCase()}|${(d.size || '').trim().toLowerCase()}|${(d.date || d.deliveryDate || '').slice(0, 10)}`;
          if (seenDel.has(sig)) return false;
          seenDel.add(sig);
          return true;
        });
        setRawDeliveryHistory(list);
      }, err => console.error('Firestore onSnapshot error (stock_delivery_history):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'articles_master'), snap => {
        const list = snap.docs.flatMap(d => {
          const data = d.data();
          const articleName = String(data.articleName || data.name || data.title || '').trim();
          const status = String(data.status || '').toLocaleLowerCase();
          if (!articleName || data.isActive === false || (status && status !== 'active')) return [];
          return [{
            id: d.id,
            companyId: getDocCompanyId(data),
            articleName,
            articleCode: String(data.articleCode || data.articleNumber || data.articleNo || data.code || data.sku || ''),
            sizes: Array.isArray(data.sizes) ? data.sizes : [],
            createdAt: String(data.createdAt || '')
          } satisfies FactoryArticleMaster];
        });
        list.sort((a, b) => a.articleName.localeCompare(b.articleName));
        setRawArticlesMaster(list);
      }, err => console.error('Firestore onSnapshot error (articles_master):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'articles'), snap => {
        const list = snap.docs.flatMap(d => {
          const data = d.data();
          const articleName = String(data.articleName || data.name || data.title || '').trim();
          const status = String(data.status || '').toLocaleLowerCase();
          if (!articleName || data.isActive === false || (status && status !== 'active')) return [];
          return [{
            id: d.id,
            companyId: getDocCompanyId(data),
            articleName,
            articleCode: String(data.articleCode || data.articleNumber || data.articleNo || data.code || data.sku || ''),
            sizes: Array.isArray(data.sizes) ? data.sizes : [],
            createdAt: String(data.createdAt || '')
          } satisfies FactoryArticleMaster];
        });
        setRawArticleCatalog(list);
      }, err => console.error('Firestore onSnapshot error (articles):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'article_master'), snap => {
        const list = snap.docs.flatMap(d => {
          const data = d.data();
          const articleName = String(data.articleName || data.article_name || data.name || data.title || '').trim();
          const status = String(data.status || '').toLocaleLowerCase();
          if (!articleName || data.isActive === false || (status && status !== 'active')) return [];
          return [{
            id: d.id,
            companyId: getDocCompanyId(data),
            articleName,
            articleCode: String(data.articleCode || data.articleNumber || data.articleNo || data.code || data.sku || ''),
            sizes: Array.isArray(data.sizes) ? data.sizes : [],
            createdAt: String(data.createdAt || '')
          } satisfies FactoryArticleMaster];
        });
        setRawLegacyArticleMaster(list);
      }, err => console.error('Firestore onSnapshot error (article_master):', err)));

      // 10. sales_invoices
      unsubs.push(onSnapshot(rawCollection(db, 'sales_invoices'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as SaleInvoice));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawInvoices(list);
      }, err => console.error('Firestore onSnapshot error (sales_invoices):', err)));

      // 11. order_companies & deleted_order_companies
      unsubs.push(onSnapshot(rawCollection(db, 'order_companies'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as OrderCompany));
        setRawOrderCompanies(list);
      }, err => console.error('Firestore onSnapshot error (order_companies):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'deleted_order_companies'), snap => {
        const items: ScopedStringBlockItem[] = snap.docs.flatMap(d => {
          const data = d.data();
          const norm = String(data?.normalizedName || '').trim().toLowerCase();
          if (!norm) return [];
          return [{ id: d.id, value: norm, companyId: getDocCompanyId(data) }];
        });
        setRawDeletedCompanies(items);
      }, err => console.error('Firestore onSnapshot error (deleted_order_companies):', err)));

      // 12. purchases, raw_materials, expenses, cashbook
      unsubs.push(onSnapshot(rawCollection(db, 'purchases'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as Purchase));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawPurchases(list);
      }, err => console.error('Firestore onSnapshot error (purchases):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'raw_materials'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as RawMaterialStock));
        setRawRawMaterials(list);
      }, err => console.error('Firestore onSnapshot error (raw_materials):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'expenses'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as Expense));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawExpenses(list);
      }, err => console.error('Firestore onSnapshot error (expenses):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'cashbook'), snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as CashbookEntry));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawCashbook(list);
      }, err => console.error('Firestore onSnapshot error (cashbook):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'extra_cutting_transfers'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as ExtraCuttingTransfer)));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawExtraCuttingTransfers(list);
        if (!snapshotReadyRef.current.extraTransfers) {
          snapshotReadyRef.current.extraTransfers = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (extra_cutting_transfers):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'extra_cutting_sales'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as ExtraCuttingSale)));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawExtraCuttingSales(list);
      }, err => console.error('Firestore onSnapshot error (extra_cutting_sales):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'balance_transfers'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as BalanceTransfer)));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawBalanceTransfers(list);
      }, err => console.error('Firestore onSnapshot error (balance_transfers):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'cutting_stock_transfers'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as CuttingStockTransfer)));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawCuttingStockTransfers(list);
      }, err => console.error('Firestore onSnapshot error (cutting_stock_transfers):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'custom_party_categories'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as CustomPartyCategory)));
        list.sort((a, b) => a.name.localeCompare(b.name));
        setRawCustomPartyCategories(list);
      }, err => console.error('Firestore onSnapshot error (custom_party_categories):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'recycle_bin'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as RecycleBinItem)));
        list.sort((a, b) => safeStringCompare(b.deletedAt, a.deletedAt));
        setRawRecycleBin(list);
        if (!snapshotReadyRef.current.recycleBin) {
          snapshotReadyRef.current.recycleBin = true;
          setSnapshotsReadyTick(t => t + 1);
        }
      }, err => console.error('Firestore onSnapshot error (recycle_bin):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'export_bills'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as ExportBill)));
        list.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
        setRawExportBills(list);
      }, err => console.error('Firestore onSnapshot error (export_bills):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'receive_bills'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as ReceiveBill)));
        list.sort((a, b) => safeStringCompare(b.receiveDate || b.date || b.createdAt, a.receiveDate || a.date || a.createdAt));
        setRawReceiveBills(list);
      }, err => console.error('Firestore onSnapshot error (receive_bills):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'purchase_orders'), snap => {
        const list = dedupeById(
          snap.docs
            .filter(d => !d.data()?.isDeleted)
            .map(d => {
              const data = d.data();
              const sizes: PurchaseOrderSizeRow[] = Array.isArray(data.sizes)
                ? data.sizes.map((s: any, idx: number) => {
                    const qty = Number(s.quantity) || 0;
                    const rate = Number(s.rate) || 0;
                    return {
                      id: s.id || `posz-${idx + 1}`,
                      size: String(s.size || 'Standard').trim(),
                      quantity: qty,
                      rate,
                      amount: Number(s.amount) || qty * rate
                    };
                  })
                : [];
              const totalPairs = Number(data.totalPairs) || sizes.reduce((acc, s) => acc + s.quantity, 0);
              const totalAmount = Number(data.totalAmount) || sizes.reduce((acc, s) => acc + s.amount, 0);
              return {
                ...data,
                id: d.id,
                companyId: getDocCompanyId(data),
                poNo: data.poNo || `PO-${d.id.slice(-3).toUpperCase()}`,
                companyName: data.companyName || '',
                poDate: data.poDate || '',
                deliveryDate: data.deliveryDate || '',
                article: data.article || '',
                sizes,
                totalPairs,
                totalAmount,
                status: (data.status || 'Pending') as POStatus,
                createdAt: toComparableString(data.createdAt) || new Date().toISOString()
              } as PurchaseOrder;
            })
        );
        list.sort((a, b) => safeStringCompare(b.createdAt || b.poDate, a.createdAt || a.poDate));
        setRawPurchaseOrders(list);
      }, err => console.error('Firestore onSnapshot error (purchase_orders):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'erp_users'), snap => {
        const list = dedupeById(
          snap.docs.map(d => {
            const data = d.data();
            const resolvedName = String(data.name || data.fullName || '').trim();
            const resolvedCategory =
              data.category ||
              (data.role === 'admin'
                ? 'Owner / Admin'
                : data.role === 'manager'
                  ? 'Manager'
                  : 'Staff');
            const rawStatus = data.status as ErpApprovalStatus | undefined;
            const isStuckAdmin =
              data.role === 'admin' &&
              (rawStatus === 'pending' || rawStatus === 'needs_company_key' || !rawStatus);
            const resolvedStatus: ErpApprovalStatus = isStuckAdmin
              ? 'approved'
              : (rawStatus || 'approved');
            const resolvedCompanyId =
              data.companyId ||
              (resolvedStatus === 'needs_company_key' ? undefined : COMPANY_A_ID);

            if (isStuckAdmin && db) {
              void rawSetDoc(
                rawDoc(db, 'erp_users', d.id),
                {
                  status: 'approved',
                  companyId: resolvedCompanyId,
                  updatedAt: new Date().toISOString()
                },
                { merge: true }
              ).catch(() => {});
            }

            return {
              ...data,
              id: d.id,
              name: resolvedName,
              fullName: String(data.fullName || data.name || '').trim(),
              category: resolvedCategory,
              status: resolvedStatus,
              companyId: resolvedCompanyId
            } as ErpUserAccount;
          })
        );
        list.sort((a, b) => safeStringCompare(b.createdAt, a.createdAt));
        setRawErpUsers(list);
      }, err => console.error('Firestore onSnapshot error (erp_users):', err)));

      unsubs.push(onSnapshot(rawCollection(db, 'erp_notifications'), snap => {
        const list = dedupeById(snap.docs.map(d => ({ ...d.data(), id: d.id, companyId: getDocCompanyId(d.data()) } as ErpNotification)));
        list.sort((a, b) => safeStringCompare(b.createdAt, a.createdAt));
        setRawErpNotifications(list);
      }, err => console.error('Firestore onSnapshot error (erp_notifications):', err)));
    } catch (e) {
      console.warn('Firestore onSnapshot setup notice:', e);
    }

    return () => {
      unsubs.forEach(unsub => unsub());
    };
  }, []);

  // Per-company Factory Settings listener
  useEffect(() => {
    if (!isFirebaseOnline || !db) return;
    const settingsDocId = toCompanyScopedDocId('factory', activeCompanyId);
    const unsub = onSnapshot(rawDoc(db, 'settings', settingsDocId), snap => {
      if (snap.exists()) {
        const data = snap.data() as Partial<FactorySettings>;
        const normalizedDeleteKey =
          !data.deleteKey || data.deleteKey === 'JUNAID34' ? 'junnaid34' : data.deleteKey;
        const cleanFactoryName =
          data.factoryName && data.factoryName.trim() === 'Company A (Step Highaims)'
            ? COMPANY_A_NAME
            : data.factoryName;
        setSettings({
          ...defaultFactorySettings,
          ...data,
          ...(cleanFactoryName !== undefined ? { factoryName: cleanFactoryName } : {}),
          deleteKey: normalizedDeleteKey
        } as FactorySettings);
      } else {
        setSettings({
          ...defaultFactorySettings,
          factoryName: defaultFactorySettings.factoryName
        });
      }
    }, err => console.error('Firestore onSnapshot error (settings):', err));
    return () => unsub();
  }, [activeCompanyId]);

  // Admin-Only Security Settings listener (`admin_settings` collection scoped by activeCompanyId)
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'admin') {
      setKeysHistory([]);
      return;
    }
    if (!isFirebaseOnline || !db) return;

    const adminSettingsDocId = toCompanyScopedDocId('security', activeCompanyId);
    const unsub = onSnapshot(
      rawDoc(db, 'admin_settings', adminSettingsDocId),
      snap => {
        if (snap.exists()) {
          const data = snap.data() as Partial<AdminSecuritySettings>;
          const historyList = Array.isArray(data.keysHistory) ? data.keysHistory : [];
          const hasExportKeyChange = historyList.some(h => h.keyId === 'exportLedgerKey');
          setKeysHistory(historyList);
          setSettings(prev => {
            const nextDeleteKey = data.deleteKey
              ? data.deleteKey === 'JUNAID34'
                ? 'junnaid34'
                : data.deleteKey
              : prev.deleteKey;
            const resolvedExportCustomized = Boolean(
              prev.exportLedgerKeyCustomized ||
                hasExportKeyChange ||
                (data.exportLedgerKey && data.exportLedgerKey !== '1234')
            );
            return {
              ...prev,
              ...(nextDeleteKey ? { deleteKey: nextDeleteKey } : {}),
              ...(data.exportLedgerKey ? { exportLedgerKey: data.exportLedgerKey } : {}),
              ...(resolvedExportCustomized ? { exportLedgerKeyCustomized: true } : {}),
              ...(data.settingsAdminKey ? { settingsAdminKey: data.settingsAdminKey } : {}),
              ...(data.dashboardAdminKey ? { dashboardAdminKey: data.dashboardAdminKey } : {}),
              ...(data.deletePin ? { deletePin: data.deletePin } : {}),
              ...(data.localManagerKey ? { localManagerKey: data.localManagerKey } : {}),
              ...(data.adminAccessKey || data.companyKey
                ? { adminAccessKey: (data.adminAccessKey || data.companyKey || '').trim() }
                : {}),
              ...(data.managerAccessKey ? { managerAccessKey: data.managerAccessKey.trim() } : {}),
              ...(data.adminDeleteCodeHash ? { adminDeleteCodeHash: data.adminDeleteCodeHash } : {})
            };
          });
        } else {
          setKeysHistory([]);
          void (async () => {
            try {
              const [compSnap, settingsSnap] = await Promise.all([
                getDoc(rawDoc(db!, 'erp_companies', activeCompanyId)).catch(() => null),
                getDoc(rawDoc(db!, 'settings', toCompanyScopedDocId('factory', activeCompanyId))).catch(() => null)
              ]);
              const compData = compSnap && compSnap.exists() ? (compSnap.data() as Partial<ErpCompany>) : {};
              const setData = settingsSnap && settingsSnap.exists() ? (settingsSnap.data() as Partial<FactorySettings>) : {};
              const resolvedDeleteKey =
                !setData.deleteKey || setData.deleteKey === 'JUNAID34' ? 'junnaid34' : setData.deleteKey;
              const resolvedAdminAccessKey = (
                compData.adminAccessKey ||
                compData.companyKey ||
                setData.adminAccessKey ||
                (activeCompanyId === COMPANY_A_ID ? COMPANY_A_KEY : '')
              ).trim();
              const resolvedManagerAccessKey = (
                compData.managerAccessKey ||
                setData.managerAccessKey ||
                DEFAULT_MANAGER_ACCESS_KEY
              ).trim();
              const now = new Date().toISOString();
              const initDoc: AdminSecuritySettings = stripUndefined({
                id: adminSettingsDocId,
                companyId: activeCompanyId,
                companyKey: resolvedAdminAccessKey,
                adminAccessKey: resolvedAdminAccessKey,
                managerAccessKey: resolvedManagerAccessKey,
                deleteKey: resolvedDeleteKey,
                exportLedgerKey: resolveEffectiveExportLedgerKey(setData),
                settingsAdminKey: (setData.settingsAdminKey || defaultFactorySettings.settingsAdminKey || '1234').trim(),
                deletePin: (setData.deletePin || defaultFactorySettings.deletePin || '1234').trim(),
                ...(setData.localManagerKey ? { localManagerKey: setData.localManagerKey } : {}),
                keysHistory: [],
                updatedAt: now,
                updatedBy: currentUser.fullName || currentUser.name || 'Admin'
              });
              await rawSetDoc(rawDoc(db!, 'admin_settings', adminSettingsDocId), initDoc, { merge: true });
            } catch (initErr) {
              console.warn('Note initializing admin_settings:', initErr);
            }
          })();
        }
      },
      err => console.error('Firestore onSnapshot error (admin_settings):', err)
    );
    return () => unsub();
  }, [activeCompanyId, currentUser?.id, currentUser?.role]);

  // Idempotent one-time backfill: ensure any existing Cutting RECEIVE entry that shows in
  // Order Detail / Cutting History but is missing in Stock Management is synced cleanly once.
  useEffect(() => {
    if (!isFirebaseOnline || !db || !currentUser) return;
    const ready = snapshotReadyRef.current;
    if (
      !ready.deletedProducts ||
      !ready.deletedCuttingIds ||
      !ready.recycleBin ||
      !ready.cuttingEntries ||
      !ready.cuttingTxs ||
      !ready.stockManagement ||
      !ready.articleStock
    ) return;
    if (isBackfillingCuttingStockRef.current) return;

    const recycleDeletedIds = new Set<string>();
    const recycleDeletedSigs = new Set<string>();
    (recycleBin || []).forEach(rb => {
      if (rb.itemType === 'cutting_entry' || rb.itemType === 'cutting_return' || rb.itemType === 'stock_in' || rb.itemType === 'cutter') {
        if (rb.originalData?.id) recycleDeletedIds.add(String(rb.originalData.id));
        if (rb.originalData && rb.itemType !== 'cutter') {
          recycleDeletedSigs.add(getCuttingSignature(rb.originalData));
        }
        (rb.relatedRecords?.cuttingEntries || []).forEach((ce: any) => {
          if (ce?.id) recycleDeletedIds.add(String(ce.id));
        });
        (rb.relatedRecords?.cuttingTransactions || []).forEach((ct: any) => {
          if (ct?.id) recycleDeletedIds.add(String(ct.id));
        });
      }
    });

    const activeCuttingEntryIds = new Set(
      cuttingEntries
        .filter(e => !e.isDeleted && !deletedCuttingIdsRef.current.has(e.id) && !recycleDeletedIds.has(e.id))
        .map(e => e.id)
    );

    const candidatesMap = new Map<string, {
      id: string;
      date: string;
      article: string;
      size: string;
      qty: number;
      cutterName: string;
      customerName: string;
      orderId: string;
      orderNo: string;
    }>();

    cuttingEntries.forEach(e => {
      if (
        e.isDeleted ||
        e.isExtraTransferCredit ||
        e.hideInStock ||
        deletedCuttingIdsRef.current.has(e.id) ||
        recycleDeletedIds.has(e.id) ||
        recycleDeletedSigs.has(getCuttingSignature(e)) ||
        deletedOrderIdsRef.current.has(e.orderId || '')
      ) return;
      if (e.type !== 'RECEIVE') return;
      const qty = Math.abs(Number(e.pairs ?? e.totalQty ?? 0));
      const article = (e.articleTitle || e.article || '').trim();
      if (!article || qty <= 0) return;
      if (deletedProductNamesRef.current.has(article.toLowerCase())) return;
      const linkedOrder = e.orderId ? orders.find(o => o.id === e.orderId) : undefined;
      candidatesMap.set(e.id, {
        id: e.id,
        date: e.date,
        article,
        size: (e.sizeName || e.size || 'Standard').trim() || 'Standard',
        qty,
        cutterName: e.cutterName || 'Cutting Master',
        customerName: e.customerName?.trim() || linkedOrder?.customerName || 'Stock - No Order',
        orderId: e.orderId || '',
        orderNo: e.orderNo?.trim() || linkedOrder?.orderNo || ''
      });
    });

    cuttingTransactions.forEach(tx => {
      if (
        tx.isDeleted ||
        tx.isExtraTransferCredit ||
        tx.hideInStock ||
        deletedCuttingIdsRef.current.has(tx.id) ||
        recycleDeletedIds.has(tx.id) ||
        recycleDeletedSigs.has(getCuttingSignature(tx)) ||
        deletedOrderIdsRef.current.has(tx.orderId || '') ||
        candidatesMap.has(tx.id)
      ) return;
      // Never resurrect a modern entry that was already deleted from cuttingEntries
      if (!activeCuttingEntryIds.has(tx.id) && (tx.id.startsWith('CUT-') || tx.id.startsWith('trf-cut-') || tx.id.startsWith('cut-'))) return;
      if (tx.type !== 'RECEIVE') return;
      const qty = Math.abs(Number(tx.qty ?? tx.totalQty ?? 0));
      const article = (tx.articleTitle || tx.article || '').trim();
      if (!article || qty <= 0) return;
      if (deletedProductNamesRef.current.has(article.toLowerCase())) return;
      const linkedOrder = tx.orderId ? orders.find(o => o.id === tx.orderId) : undefined;
      candidatesMap.set(tx.id, {
        id: tx.id,
        date: tx.date,
        article,
        size: (tx.sizeName || tx.size || 'Standard').trim() || 'Standard',
        qty,
        cutterName: tx.cutterName || 'Cutting Master',
        customerName: tx.customerName?.trim() || linkedOrder?.customerName || 'Stock - No Order',
        orderId: tx.orderId || '',
        orderNo: tx.orderNo?.trim() || linkedOrder?.orderNo || ''
      });
    });

    const knownStockMgmtIds = new Set<string>();
    stockManagement.forEach(s => {
      (s.receiveIds || []).forEach(rId => { if (rId) knownStockMgmtIds.add(rId); });
    });

    const knownArticleHistoryIds = new Set<string>();
    articleStock.forEach(a => {
      (a.cuttingHistory || []).forEach(h => { if (h.receiveId) knownArticleHistoryIds.add(h.receiveId); });
    });

    const backfillCid = activeCompanyIdRef.current;
    const toBackfill = Array.from(candidatesMap.values()).filter(c =>
      !backfilledCuttingIdsRef.current.has(`${backfillCid}::${c.id}`) &&
      (!knownStockMgmtIds.has(c.id) || !knownArticleHistoryIds.has(c.id))
    );

    if (toBackfill.length === 0) return;

    isBackfillingCuttingStockRef.current = true;
    (async () => {
      try {
        const now = new Date().toISOString();
        for (const item of toBackfill) {
          backfilledCuttingIdsRef.current.add(`${backfillCid}::${item.id}`);
          if (deletedCuttingIdsRef.current.has(item.id) || recycleDeletedIds.has(item.id)) continue;

          const articleId = toStockArticleDocId(item.article, backfillCid);
          const stockItemId = toStockManagementDocId(item.article, item.size, backfillCid);
          const stockRef = doc(db!, 'stock_management', stockItemId);
          const articleRef = doc(db!, 'article_stock', articleId);
          const stkLedgerId = `stk-${item.id}`;
          const stkLedgerRef = doc(db!, 'stock_ledger', stkLedgerId);

          const [stockSnap, articleSnap, stkLedgerSnap] = await Promise.all([
            getDoc(stockRef),
            getDoc(articleRef),
            getDoc(stkLedgerRef)
          ]);

          const existingReceiveIds: string[] = stockSnap.exists() && Array.isArray(stockSnap.data().receiveIds)
            ? stockSnap.data().receiveIds
            : [];
          const existingCuttingHistory: any[] = articleSnap.exists() && Array.isArray(articleSnap.data().cuttingHistory)
            ? articleSnap.data().cuttingHistory
            : [];

          const batch = writeBatch(db!);
          let hasWrites = false;

          if (!existingReceiveIds.includes(item.id)) {
            hasWrites = true;
            batch.set(stockRef, {
              article: item.article,
              articleName: item.article,
              size: item.size,
              qty: increment(item.qty),
              totalStock: increment(item.qty),
              totalCuttingReceived: increment(item.qty),
              balance: increment(item.qty),
              rate: stockSnap.exists() ? (Number(stockSnap.data().rate) || 0) : 0,
              receiveIds: arrayUnion(item.id),
              updatedAt: now
            }, { merge: true });
          }

          if (!existingCuttingHistory.some((h: any) => h?.receiveId === item.id)) {
            hasWrites = true;
            batch.set(articleRef, {
              articleName: item.article,
              totalReceived: increment(item.qty),
              totalAvailable: increment(item.qty),
              cuttingHistory: arrayUnion({
                date: item.date,
                pairs: item.qty,
                receiveId: item.id,
                source: item.cutterName,
                cutterName: item.cutterName,
                customerName: item.customerName || 'Stock - No Order',
                orderNo: item.orderNo || '',
                orderId: item.orderId || '',
                size: item.size
              })
            }, { merge: true });
          }

          if (!stkLedgerSnap.exists()) {
            hasWrites = true;
            batch.set(stkLedgerRef, {
              id: stkLedgerId,
              productId: 'prod-' + item.article.toLowerCase().replace(/\s+/g, '-'),
              productName: item.article,
              orderId: item.orderId || '',
              orderNo: item.orderNo || '',
              type: 'in',
              qty: item.qty,
              date: item.date,
              referenceId: item.id,
              notes: `Cutting received from ${item.cutterName}`,
              createdAt: now
            });
          }

          if (hasWrites) {
            await batch.commit();
          }
        }
      } catch (err) {
        console.warn('Cutting-to-Stock backfill notice:', err);
      } finally {
        isBackfillingCuttingStockRef.current = false;
      }
    })();
  }, [snapshotsReadyTick, activeCompanyId, currentUser?.id, cuttingEntries, cuttingTransactions, stockManagement, articleStock, orders, recycleBin]);

  // Idempotent startup cleanup: purge orphaned cutting docs, stale cached totals, and any
  // leftover extra cutting / order / stock / khata data where Cutting Entries were deleted.
  useEffect(() => {
    if (!isFirebaseOnline || !db || !currentUser) return;
    const ready = snapshotReadyRef.current;
    if (
      !ready.orders ||
      !ready.cuttingEntries ||
      !ready.cuttingTxs ||
      !ready.stockManagement ||
      !ready.articleStock ||
      !ready.extraTransfers ||
      !ready.deletedCuttingIds ||
      !ready.recycleBin
    ) return;
    const cleanupCid = activeCompanyIdRef.current;
    if (isCleaningOrphanExtraRef.current || cleanedCompaniesRef.current.has(cleanupCid)) return;

    cleanedCompaniesRef.current.add(cleanupCid);
    isCleaningOrphanExtraRef.current = true;

    (async () => {
      try {
        const now = new Date().toISOString();
        const norm = (s?: string) => (s || '').trim().toLowerCase();
        const normSz = (s?: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '').trim() || 'standard';

        const [
          entriesSnap,
          txSnap,
          cutSnap,
          dispatchSnap,
          ledgerSnap,
          stockMgmtSnap,
          articleStockSnap,
          extraTrfSnap,
          extraSaleSnap,
          ptxSnap,
          slSnap,
          ordersSnap,
          nasimSnap,
          partiesSnap,
          staffSnap,
          cuttersSnap
        ] = await Promise.all([
          getDocs(collection(db!, 'cuttingEntries')),
          getDocs(collection(db!, 'cutting_transactions')),
          getDocs(collection(db!, 'cuttings')),
          getDocs(collection(db!, 'order_dispatch_history')),
          getDocs(collection(db!, 'stock_ledger')),
          getDocs(collection(db!, 'stock_management')),
          getDocs(collection(db!, 'article_stock')),
          getDocs(collection(db!, 'extra_cutting_transfers')),
          getDocs(collection(db!, 'extra_cutting_sales')),
          getDocs(collection(db!, 'party_transactions')),
          getDocs(collection(db!, 'staff_ledger')),
          getDocs(collection(db!, 'customer_orders')),
          getDocs(collection(db!, 'nasim_ledger_payments')),
          getDocs(collection(db!, 'parties')),
          getDocs(collection(db!, 'staff')),
          getDocs(collection(db!, 'cutters'))
        ]);

        const deletedIds = new Set<string>(deletedCuttingIdsRef.current);
        const deletedSigs = new Set<string>();
        (recycleBin || []).forEach(rb => {
          if (rb.itemType === 'cutting_entry' || rb.itemType === 'cutting_return' || rb.itemType === 'stock_in' || rb.itemType === 'cutter') {
            if (rb.originalData?.id) deletedIds.add(String(rb.originalData.id));
            if (rb.originalData && rb.itemType !== 'cutter') {
              deletedSigs.add(getCuttingSignature(rb.originalData));
            }
            (rb.relatedRecords?.cuttingEntries || []).forEach((ce: any) => { if (ce?.id) deletedIds.add(String(ce.id)); });
            (rb.relatedRecords?.cuttingTransactions || []).forEach((ct: any) => { if (ct?.id) deletedIds.add(String(ct.id)); });
          }
        });

        const activeCuttingMap = new Map<string, any>();
        const activeOrderCuttingCounts = new Map<string, number>();
        entriesSnap.docs.forEach(d => {
          const data = d.data();
          const sig = getCuttingSignature(data);
          if (data.isDeleted || deletedIds.has(d.id) || deletedSigs.has(sig) || deletedOrderIdsRef.current.has(String(data.orderId || ''))) {
            deletedIds.add(d.id);
            return;
          }
          activeCuttingMap.set(d.id, { ...data, id: d.id });
          const ordId = String(data.orderId || '').trim();
          if (ordId && !data.isDirectStock && !data.hideInOrder) {
            activeOrderCuttingCounts.set(ordId, (activeOrderCuttingCounts.get(ordId) || 0) + 1);
          }
        });

        const orphanCuttingIds = new Set<string>(deletedIds);
        const isOrphanCuttingDoc = (docId: string, data: any): boolean => {
          if (orphanCuttingIds.has(docId) || data.isDeleted) return true;
          const sig = getCuttingSignature(data);
          if (deletedSigs.has(sig)) return true;
          if (!activeCuttingMap.has(docId)) {
            const ordId = String(data.orderId || '').trim();
            const activeCountForOrder = ordId ? (activeOrderCuttingCounts.get(ordId) || 0) : -1;
            if (
              docId.startsWith('CUT-') ||
              docId.startsWith('trf-cut-') ||
              docId.startsWith('cut-') ||
              activeCountForOrder === 0
            ) {
              return true;
            }
          }
          return false;
        };

        const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

        // 1. Purge orphaned cuttingEntries, cutting_transactions, cuttings
        entriesSnap.docs.forEach(d => {
          if (deletedIds.has(d.id) || d.data()?.isDeleted || deletedSigs.has(getCuttingSignature(d.data()))) {
            orphanCuttingIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'cuttingEntries', d.id)));
          }
        });
        txSnap.docs.forEach(d => {
          if (isOrphanCuttingDoc(d.id, d.data())) {
            orphanCuttingIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'cutting_transactions', d.id)));
          }
        });
        cutSnap.docs.forEach(d => {
          const data = d.data();
          if (isOrphanCuttingDoc(d.id, { ...data, article: data.gloveType, pairs: data.qty, type: data.status === 'Received' ? 'RECEIVE' : 'GIVE' })) {
            orphanCuttingIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'cuttings', d.id)));
          }
        });

        // 2. Purge orphaned order_dispatch_history, stock_ledger, party_transactions, staff_ledger, nasim_ledger_payments
        dispatchSnap.docs.forEach(d => {
          const data = d.data();
          const cutId = String(data.cuttingId || '');
          const actType = String(data.actionType || '');
          const isCuttingAction = actType === 'cutting_given' || actType === 'stock_received' || Boolean(cutId);
          if (
            orphanCuttingIds.has(d.id) ||
            (cutId && orphanCuttingIds.has(cutId)) ||
            (isCuttingAction && !activeCuttingMap.has(cutId || d.id))
          ) {
            ops.push(b => b.delete(doc(db!, 'order_dispatch_history', d.id)));
          }
        });

        const nonCuttingLedgerIdsToDelete = new Set<string>();
        ledgerSnap.docs.forEach(d => {
          const data = d.data();
          const refId = String(data.referenceId || '');
          const strippedId = d.id.replace(/^stk-/, '');
          const isCuttingLedger = d.id.startsWith('stk-') || refId.startsWith('CUT-') || refId.startsWith('trf-cut-') || refId.startsWith('cut-');
          if (
            orphanCuttingIds.has(d.id) ||
            orphanCuttingIds.has(strippedId) ||
            (refId && orphanCuttingIds.has(refId)) ||
            (isCuttingLedger && !activeCuttingMap.has(refId || strippedId))
          ) {
            nonCuttingLedgerIdsToDelete.add(d.id);
            ops.push(b => b.delete(doc(db!, 'stock_ledger', d.id)));
          }
        });

        const deletedPtxIds = new Set<string>();
        const touchedPartyIds = new Set<string>();
        ptxSnap.docs.forEach(d => {
          const data = d.data();
          const refId = String(data.referenceId || '');
          if (data.referenceType === 'cutting' && (orphanCuttingIds.has(refId) || !activeCuttingMap.has(refId))) {
            deletedPtxIds.add(d.id);
            if (data.partyId) touchedPartyIds.add(String(data.partyId));
            ops.push(b => b.delete(doc(db!, 'party_transactions', d.id)));
          }
        });

        const deletedSlIds = new Set<string>();
        const touchedStaffIds = new Set<string>();
        slSnap.docs.forEach(d => {
          const data = d.data();
          const cutId = String(data.cuttingId || '');
          if (cutId && (orphanCuttingIds.has(cutId) || !activeCuttingMap.has(cutId))) {
            deletedSlIds.add(d.id);
            if (data.staffId) touchedStaffIds.add(String(data.staffId));
            ops.push(b => b.delete(doc(db!, 'staff_ledger', d.id)));
          }
        });

        nasimSnap.docs.forEach(d => {
          const data = d.data();
          const lotId = String(data.lotId || '');
          if (lotId && orphanCuttingIds.has(lotId)) {
            ops.push(b => b.delete(doc(db!, 'nasim_ledger_payments', d.id)));
          }
        });

        // 3. Recompute live cutting per order, clean orphan extra transfers/sales, and sync customer_orders items
        const activeEntriesList = Array.from(activeCuttingMap.values());
        const liveNetByOrderArtSz = new Map<string, number>();
        const liveNetByOrder = new Map<string, number>();

        activeEntriesList.forEach(e => {
          if (e.isDirectStock || e.hideInOrder) return;
          const ordId = String(e.orderId || '').trim();
          const q = Math.abs(Number(e.pairs ?? e.totalQty ?? 0));
          const signedQ = e.type === 'RECEIVE' ? q : e.type === 'RETURN' ? -q : 0;
          if (!ordId || signedQ === 0) return;
          liveNetByOrder.set(ordId, (liveNetByOrder.get(ordId) || 0) + signedQ);
          const k = `${ordId}__${norm(e.articleTitle || e.article)}__${normSz(e.sizeName || e.size)}`;
          liveNetByOrderArtSz.set(k, (liveNetByOrderArtSz.get(k) || 0) + signedQ);
        });

        const orderDocMap = new Map<string, any>();
        ordersSnap.docs.forEach(d => orderDocMap.set(d.id, d.data()));

        const getOrderedForArtSz = (ordData: any, art: string, sz: string): number => {
          let tot = 0;
          (Array.isArray(ordData?.items) ? ordData.items : []).forEach((itm: any) => {
            if (norm(itm.title || itm.gloveType || itm.article) !== norm(art)) return;
            if (Array.isArray(itm.customSizes) && itm.customSizes.length > 0) {
              itm.customSizes.forEach((cs: any) => {
                if (normSz(cs.size) === normSz(sz)) tot += Number(cs.quantity) || 0;
              });
            } else {
              tot += Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
            }
          });
          return tot;
        };

        const deletedExtraTrfIds = new Set<string>();
        extraTrfSnap.docs.forEach(d => {
          const data = d.data();
          const srcOrdId = String(data.sourceOrderId || '');
          const srcOrd = orderDocMap.get(srcOrdId);
          const liveTot = liveNetByOrder.get(srcOrdId) || 0;
          const liveArtSz = liveNetByOrderArtSz.get(`${srcOrdId}__${norm(data.article)}__${normSz(data.size)}`) || 0;
          const orderedArtSz = srcOrd ? getOrderedForArtSz(srcOrd, data.article, data.size) : 0;
          if (!srcOrd || liveTot <= 0 || liveArtSz <= orderedArtSz) {
            deletedExtraTrfIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'extra_cutting_transfers', d.id)));
            if (data.creditedCuttingEntryId) {
              const cid = String(data.creditedCuttingEntryId);
              orphanCuttingIds.add(cid);
              activeCuttingMap.delete(cid);
              ops.push(b => b.delete(doc(db!, 'cuttingEntries', cid)));
              ops.push(b => b.delete(doc(db!, 'cutting_transactions', cid)));
              ops.push(b => b.delete(doc(db!, 'cuttings', cid)));
              ops.push(b => b.delete(doc(db!, 'stock_ledger', `stk-${cid}`)));
              ops.push(b => b.delete(doc(db!, 'order_dispatch_history', cid)));
            }
          }
        });

        const deletedExtraSaleIds = new Set<string>();
        extraSaleSnap.docs.forEach(d => {
          const data = d.data();
          const srcOrdId = String(data.sourceOrderId || '');
          const srcOrd = orderDocMap.get(srcOrdId);
          const liveTot = liveNetByOrder.get(srcOrdId) || 0;
          const liveArtSz = liveNetByOrderArtSz.get(`${srcOrdId}__${norm(data.article)}__${normSz(data.size)}`) || 0;
          const orderedArtSz = srcOrd ? getOrderedForArtSz(srcOrd, data.article, data.size) : 0;
          if (!srcOrd || liveTot <= 0 || liveArtSz <= orderedArtSz) {
            deletedExtraSaleIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'extra_cutting_sales', d.id)));
          }
        });

        // 4. Clean order_history subcollections & recompute customer_orders.items[].cuttingGivenQty / stockReceivedQty
        const updatedOrdersList: Array<{ id: string; items: OrderItem[]; status: CustomerOrder['status'] }> = [];
        for (const oDoc of ordersSnap.docs) {
          const oData = oDoc.data();
          if (deletedOrderIdsRef.current.has(oDoc.id)) continue;
          const subHistSnap = await getDocs(collection(db!, 'customer_orders', oDoc.id, 'order_history'));
          subHistSnap.docs.forEach(sub => {
            const sData = sub.data();
            const cutId = String(sData.cuttingId || '');
            const actType = String(sData.actionType || '');
            const isCuttingAction = actType === 'cutting_given' || actType === 'stock_received' || Boolean(cutId);
            if (
              orphanCuttingIds.has(sub.id) ||
              (cutId && orphanCuttingIds.has(cutId)) ||
              (isCuttingAction && !activeCuttingMap.has(cutId || sub.id))
            ) {
              ops.push(b => b.delete(doc(db!, 'customer_orders', oDoc.id, 'order_history', sub.id)));
            }
          });

          const ordNoNorm = norm(oData.orderNo);
          const ordCustNorm = norm(oData.customerName);
          const ordEntries = activeEntriesList.filter(e =>
            !e.isDirectStock && !e.hideInOrder && !orphanCuttingIds.has(e.id) &&
            (e.orderId === oDoc.id || (!e.orderId && ordNoNorm && norm(e.orderNo) === ordNoNorm && (!e.customerName || norm(e.customerName) === ordCustNorm)))
          );
          const remoteItems: OrderItem[] = Array.isArray(oData.items) ? oData.items : [];
          let itemsChanged = false;
          const recomputedItems = remoteItems.map(itm => {
            const itmArt = norm(itm.title || itm.gloveType || itm.article || '');
            const liveGiven = ordEntries
              .filter(r => r.type === 'GIVE' && norm(r.articleTitle || r.article || '') === itmArt)
              .reduce((s, r) => s + Math.abs(Number(r.pairs ?? r.totalQty) || 0), 0);
            const liveRec = Math.max(
              0,
              ordEntries
                .filter(r => (r.type === 'RECEIVE' || r.type === 'RETURN') && norm(r.articleTitle || r.article || '') === itmArt)
                .reduce((s, r) => {
                  const q = Math.abs(Number(r.pairs ?? r.totalQty) || 0);
                  return r.type === 'RETURN' ? s - q : s + q;
                }, 0)
            );
            if (Number(itm.cuttingGivenQty || 0) !== liveGiven || Number(itm.stockReceivedQty || 0) !== liveRec) {
              itemsChanged = true;
              return { ...itm, cuttingGivenQty: liveGiven, stockReceivedQty: liveRec };
            }
            return itm;
          });
          const totG = recomputedItems.reduce((s, i) => s + (Number(i.cuttingGivenQty) || 0), 0);
          const totR = recomputedItems.reduce((s, i) => s + (Number(i.stockReceivedQty) || 0), 0);
          const totD = Number(oData.totalDelivered) || 0;
          const curStatus = String(oData.status || 'Pending') as CustomerOrder['status'];
          const nextStatus: CustomerOrder['status'] =
            totG === 0 && totR === 0 && totD === 0 && ['Cutting-Given', 'In-Production', 'Stock-Ready', 'Completed'].includes(curStatus)
              ? 'Pending'
              : curStatus;
          if (itemsChanged || nextStatus !== curStatus) {
            updatedOrdersList.push({ id: oDoc.id, items: recomputedItems, status: nextStatus });
            ops.push(b => b.update(doc(db!, 'customer_orders', oDoc.id), {
              items: recomputedItems,
              status: nextStatus,
              updatedAt: now
            }));
          }
        }

        // 5. Recompute live parties & staff balances if any orphan ledger rows were purged
        if (deletedPtxIds.size > 0) {
          const remainingPtxs = ptxSnap.docs
            .filter(d => !deletedPtxIds.has(d.id))
            .map(d => ({ ...d.data(), id: d.id } as PartyTransaction));
          partiesSnap.docs.forEach(pDoc => {
            if (!touchedPartyIds.has(pDoc.id)) return;
            const pObj = { ...pDoc.data(), id: pDoc.id } as Party;
            const liveBal = computePartyBalanceFromLedger(pObj, remainingPtxs);
            if (Number(pObj.currentBalance) !== liveBal) {
              ops.push(b => b.update(doc(db!, 'parties', pDoc.id), { currentBalance: liveBal, updatedAt: now }));
            }
          });
        }
        if (deletedSlIds.size > 0) {
          const remainingSl = slSnap.docs.filter(d => !deletedSlIds.has(d.id)).map(d => d.data());
          staffSnap.docs.forEach(sDoc => {
            if (!touchedStaffIds.has(sDoc.id)) return;
            const liveBal = Math.max(0, remainingSl
              .filter(sl => sl.staffId === sDoc.id)
              .reduce((sum, sl) => sum + (sl.type === 'credit' ? (Number(sl.amount) || 0) : -(Number(sl.amount) || 0)), 0));
            if (Number(sDoc.data().currentBalance) !== liveBal) {
              ops.push(b => b.update(doc(db!, 'staff', sDoc.id), { currentBalance: liveBal, updatedAt: now }));
            }
          });
        }

        // 6. Clean stale cutting-backed entries from article_stock.cuttingHistory & recompute stock_management
        let stockNeedsResync = false;
        articleStockSnap.docs.forEach(aDoc => {
          const aData = aDoc.data();
          const hist: any[] = Array.isArray(aData.cuttingHistory) ? aData.cuttingHistory : [];
          const cleanHist = hist.filter(h => {
            const rid = String(h?.receiveId || '');
            if (rid && orphanCuttingIds.has(rid)) return false;
            const isCuttingBacked = rid.startsWith('CUT-') || rid.startsWith('trf-cut-') || rid.startsWith('cut-') || Boolean(h?.orderId || h?.orderNo || h?.returnReferenceId);
            if (isCuttingBacked && (!rid || !activeCuttingMap.has(rid))) return false;
            return true;
          });
          if (cleanHist.length !== hist.length) {
            stockNeedsResync = true;
            ops.push(b => b.update(doc(db!, 'article_stock', aDoc.id), { cuttingHistory: cleanHist, lastUpdated: now }));
          }
        });
        stockMgmtSnap.docs.forEach(sDoc => {
          const sData = sDoc.data();
          const rIds: string[] = Array.isArray(sData.receiveIds) ? sData.receiveIds : [];
          const hasStaleId = rIds.some(rid => orphanCuttingIds.has(rid) || ((rid.startsWith('CUT-') || rid.startsWith('trf-cut-') || rid.startsWith('cut-')) && !activeCuttingMap.has(rid)));
          if (hasStaleId) stockNeedsResync = true;
        });

        // 7. Recompute cutters totals from live remaining active cutting entries
        cuttersSnap.docs.forEach(cDoc => {
          const cEntries = activeEntriesList.filter(e => e.cutterId === cDoc.id);
          const liveGiven = cEntries.filter(e => e.type === 'GIVE').reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty) || 0), 0);
          const liveRec = cEntries.filter(e => e.type === 'RECEIVE' || e.type === 'RETURN').reduce((s, e) => {
            const q = Math.abs(Number(e.pairs ?? e.totalQty) || 0);
            return e.type === 'RETURN' ? s - q : s + q;
          }, 0);
          const livePending = Math.max(0, liveGiven - liveRec);
          const d = cDoc.data();
          if (Number(d.totalGiven || 0) !== liveGiven || Number(d.totalReceived || 0) !== liveRec || Number(d.pendingBalance || 0) !== livePending) {
            ops.push(b => b.update(doc(db!, 'cutters', cDoc.id), {
              totalGiven: liveGiven,
              totalReceived: liveRec,
              pendingBalance: livePending,
              updatedAt: now
            }));
          }
        });

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db!);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }

        if (orphanCuttingIds.size > 0) {
          await markCuttingIdsDeleted(orphanCuttingIds);
          setCuttingEntries(prev => prev.filter(e => !orphanCuttingIds.has(e.id)));
          setCuttingTransactions(prev => prev.filter(t => !orphanCuttingIds.has(t.id)));
          setCuttings(prev => prev.filter(c => !orphanCuttingIds.has(c.id)));
          setOrderDispatchHistory(prev => prev.filter(h => !orphanCuttingIds.has(h.id) && !orphanCuttingIds.has((h as any).cuttingId || '')));
        }
        if (nonCuttingLedgerIdsToDelete.size > 0) {
          setStockLedger(prev => prev.filter(l => !nonCuttingLedgerIdsToDelete.has(l.id)));
        }
        if (deletedExtraTrfIds.size > 0) {
          setExtraCuttingTransfers(prev => prev.filter(t => !deletedExtraTrfIds.has(t.id)));
        }
        if (deletedExtraSaleIds.size > 0) {
          setExtraCuttingSales(prev => prev.filter(s => !deletedExtraSaleIds.has(s.id)));
        }
        if (deletedPtxIds.size > 0) {
          setPartyTransactions(prev => prev.filter(pt => !deletedPtxIds.has(pt.id)));
        }
        if (deletedSlIds.size > 0) {
          setStaffLedger(prev => prev.filter(sl => !deletedSlIds.has(sl.id)));
        }
        if (updatedOrdersList.length > 0) {
          const updMap = new Map(updatedOrdersList.map(u => [u.id, u]));
          setOrders(prev => prev.map(o => {
            const u = updMap.get(o.id);
            return u ? { ...o, items: u.items, status: u.status, updatedAt: now } : o;
          }));
        }
        if (stockNeedsResync || orphanCuttingIds.size > 0 || ops.length > 0) {
          await resyncStockFromHistory(undefined, { silent: true });
        }
      } catch (err) {
        console.warn('Orphan extra cutting cleanup notice:', err);
      } finally {
        isCleaningOrphanExtraRef.current = false;
      }
    })();
  }, [snapshotsReadyTick, activeCompanyId, currentUser?.id, orders, cuttingEntries, cuttingTransactions, extraCuttingTransfers, extraCuttingSales, recycleBin]);

  // --- Recalculate Product Stock from Stock Ledger (sum(in) - sum(out)) ---
  const recalculateStockForProduct = (prodId: string, currentLedger: StockLedgerEntry[]): number => {
    const entries = currentLedger.filter(e => e.productId === prodId);
    let stock = 0;
    entries.forEach(e => {
      if (e.type === 'in' || e.type === 'purchase' || e.type === 'cutting_received') {
        stock += e.qty;
      } else if (e.type === 'out' || e.type === 'sale') {
        stock -= e.qty;
      }
    });
    return Math.max(0, stock);
  };

  // --- Parties CRUD ---
  const addParty = (data: Omit<Party, 'id' | 'createdAt' | 'updatedAt' | 'currentBalance'>): Party => {
    const now = new Date().toISOString();
    const id = uniqueId('party');
    const newParty: Party = {
      ...data,
      id,
      currentBalance: data.openingBalance || 0,
      createdAt: now,
      updatedAt: now
    };
    const next = [newParty, ...parties];
    setParties(next);
    void syncFirestoreDoc('parties', id, newParty);
    showToast(`Party "${data.name}" added successfully`);
    return newParty;
  };

  const updateParty = (id: string, updates: Partial<Party>) => {
    const now = new Date().toISOString();
    const shouldClearCustomCat = 'customCategory' in updates && updates.customCategory === undefined;
    const next = parties.map(p => {
      if (p.id !== id) return p;
      const merged: Party = { ...p, ...updates, updatedAt: now };
      if (shouldClearCustomCat) {
        delete merged.customCategory;
      }
      return merged;
    });
    setParties(next);
    const updatedDoc = next.find(p => p.id === id);
    if (updatedDoc) {
      if (shouldClearCustomCat && db) {
        void setDoc(
          doc(db, 'parties', id),
          { ...stripUndefined(updatedDoc), customCategory: deleteField() },
          { merge: true }
        ).catch(err => console.warn('Firestore sync note (parties):', err));
      } else {
        void syncFirestoreDoc('parties', id, updatedDoc);
      }
    }
    showToast('Party details updated');
  };

  const deleteParty = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    let targetParty = parties.find(p => p.id === id);
    if (!targetParty && db) {
      try {
        const snap = await getDoc(doc(db, 'parties', id));
        if (snap.exists()) {
          targetParty = { ...snap.data(), id: snap.id } as Party;
        }
      } catch {
        // ignore lookup fallback error
      }
    }
    const targetNameNorm = (targetParty?.name || '').trim().toLowerCase();

    try {
      const matchingOrders = orders.filter(
        o => o.customerId === id || (targetNameNorm && (o.customerName || '').trim().toLowerCase() === targetNameNorm)
      );

      if (!opts?.skipRecycleBin && targetParty) {
        const matchingPtx = partyTransactions.filter(
          t => t.partyId === id || (targetNameNorm && (t.partyName || '').trim().toLowerCase() === targetNameNorm)
        );
        const matchingInvs = invoices.filter(
          inv => inv.customerId === id || (targetNameNorm && (inv.customerName || '').trim().toLowerCase() === targetNameNorm)
        );
        const matchingPurs = purchases.filter(
          pur => pur.supplierId === id || (targetNameNorm && (pur.supplierName || '').trim().toLowerCase() === targetNameNorm)
        );
        const matchingComps = orderCompanies.filter(
          c => targetNameNorm && (c.normalizedName || c.name || '').trim().toLowerCase() === targetNameNorm
        );
        await archiveToRecycleBin({
          whatWasDeleted: `Party: ${targetParty.name} (${targetParty.type})`,
          module: 'Ledger Book (Khata)',
          itemType: 'party',
          deletedBy: 'Admin',
          reason: opts?.reason,
          originalData: targetParty,
          relatedRecords: {
            orders: matchingOrders,
            partyTransactions: matchingPtx,
            invoices: matchingInvs,
            purchases: matchingPurs,
            orderCompanies: matchingComps
          }
        });
      }

      // 1. Cascade delete all Customer Orders belonging to this party first
      for (const ord of matchingOrders) {
        await deleteCustomerOrder(ord.id, { skipRecycleBin: true });
      }

      const deletedPtxIds = new Set<string>();
      const deletedInvIds = new Set<string>();
      const deletedPurIds = new Set<string>();
      const deletedCompIds = new Set<string>();
      const deletedCbIds = new Set<string>();

      if (db) {
        const [ptxSnap, invSnap, purSnap, compSnap, cbSnap, ordSnap] = await Promise.all([
          getDocs(collection(db, 'party_transactions')),
          getDocs(collection(db, 'sales_invoices')),
          getDocs(collection(db, 'purchases')),
          getDocs(collection(db, 'order_companies')),
          getDocs(collection(db, 'cashbook')),
          getDocs(collection(db, 'customer_orders'))
        ]);

        // Catch any extra Firestore orders matching this party not in local state
        for (const oDoc of ordSnap.docs) {
          const data = oDoc.data();
          const nameNorm = String(data.customerName || '').trim().toLowerCase();
          if (data.customerId === id || (targetNameNorm && nameNorm === targetNameNorm)) {
            if (!deletedOrderIdsRef.current.has(oDoc.id)) {
              await deleteCustomerOrder(oDoc.id, { skipRecycleBin: true });
            }
          }
        }

        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        ops.push(b => b.delete(doc(db!, 'parties', id)));

        ptxSnap.docs.forEach(d => {
          const data = d.data();
          const pNameNorm = String(data.partyName || '').trim().toLowerCase();
          if (data.partyId === id || (targetNameNorm && pNameNorm === targetNameNorm)) {
            deletedPtxIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'party_transactions', d.id)));
          }
        });

        invSnap.docs.forEach(d => {
          const data = d.data();
          const cNameNorm = String(data.customerName || '').trim().toLowerCase();
          if (data.customerId === id || (targetNameNorm && cNameNorm === targetNameNorm)) {
            deletedInvIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'sales_invoices', d.id)));
          }
        });

        purSnap.docs.forEach(d => {
          const data = d.data();
          const sNameNorm = String(data.supplierName || '').trim().toLowerCase();
          if (data.supplierId === id || (targetNameNorm && sNameNorm === targetNameNorm)) {
            deletedPurIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'purchases', d.id)));
          }
        });

        compSnap.docs.forEach(d => {
          const data = d.data();
          const compNorm = String(data.normalizedName || data.name || '').trim().toLowerCase();
          if ((targetNameNorm && compNorm === targetNameNorm) || (targetNameNorm && d.id === `comp-${targetNameNorm}`)) {
            deletedCompIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'order_companies', d.id)));
          }
        });

        cbSnap.docs.forEach(d => {
          const refId = String(d.data()?.referenceId || '');
          if (refId && (deletedInvIds.has(refId) || deletedPurIds.has(refId) || deletedPtxIds.has(refId))) {
            deletedCbIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'cashbook', d.id)));
          }
        });

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      }

      setParties(prev => prev.filter(p => p.id !== id));
      setPartyTransactions(prev => prev.filter(t => !deletedPtxIds.has(t.id) && t.partyId !== id));
      setInvoices(prev => prev.filter(inv => !deletedInvIds.has(inv.id) && inv.customerId !== id));
      setPurchases(prev => prev.filter(pur => !deletedPurIds.has(pur.id) && pur.supplierId !== id));
      setOrderCompanies(prev => prev.filter(c => !deletedCompIds.has(c.id) && (!targetNameNorm || (c.normalizedName || c.name || '').trim().toLowerCase() !== targetNameNorm)));
      setCashbook(prev => prev.filter(cb => !deletedCbIds.has(cb.id) && !deletedInvIds.has(cb.referenceId || '') && !deletedPurIds.has(cb.referenceId || '')));
      showToast('Party and linked records moved to Recycle Bin', 'info');
    } catch (err) {
      console.error('Error deleting party from Firestore:', err);
      showToast('Failed to delete party permanently. Please check your connection.', 'error');
      throw err;
    }
  };

  // --- Staff CRUD ---
  const addStaff = (data: Omit<Staff, 'id' | 'createdAt' | 'currentBalance'>): Staff => {
    const id = uniqueId('staff');
    const newStaff: Staff = {
      ...data,
      id,
      currentBalance: 0,
      createdAt: new Date().toISOString()
    };
    const next = [newStaff, ...staff];
    setStaff(next);
    void syncFirestoreDoc('staff', id, newStaff);
    showToast(`Staff member "${data.name}" registered successfully`);
    return newStaff;
  };

  const updateStaff = (id: string, updates: Partial<Staff>) => {
    const next = staff.map(s => s.id === id ? { ...s, ...updates, updatedAt: new Date().toISOString() } : s);
    setStaff(next);
    const updated = next.find(s => s.id === id);
    if (updated) void syncFirestoreDoc('staff', id, updated);
    showToast('Staff details updated');
  };

  const deleteStaff = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    try {
      const targetStaff = staff.find(s => s.id === id);
      if (!opts?.skipRecycleBin && targetStaff) {
        await archiveToRecycleBin({
          whatWasDeleted: `Staff: ${targetStaff.name} (${targetStaff.role})`,
          module: 'Factory Staff',
          itemType: 'staff',
          deletedBy: 'Admin',
          reason: opts?.reason,
          originalData: targetStaff,
          relatedRecords: {
            staffLedger: staffLedger.filter(sl => sl.staffId === id),
            attendance: attendance.filter(a => a.staffId === id)
          }
        });
      }
      if (db) {
        const [slSnap, attSnap] = await Promise.all([
          getDocs(collection(db, 'staff_ledger')),
          getDocs(collection(db, 'attendance'))
        ]);
        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        ops.push(b => b.delete(doc(db!, 'staff', id)));
        slSnap.docs.forEach(d => {
          if (d.data()?.staffId === id) ops.push(b => b.delete(doc(db!, 'staff_ledger', d.id)));
        });
        attSnap.docs.forEach(d => {
          if (d.data()?.staffId === id) ops.push(b => b.delete(doc(db!, 'attendance', d.id)));
        });
        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      }
      setStaff(prev => prev.filter(s => s.id !== id));
      setStaffLedger(prev => prev.filter(sl => sl.staffId !== id));
      setAttendance(prev => prev.filter(a => a.staffId !== id));
      showToast('Staff member moved to Recycle Bin', 'info');
    } catch (err) {
      console.error('Error deleting staff from Firestore:', err);
      showToast('Failed to delete staff member. Please check your connection.', 'error');
      throw err;
    }
  };

  const payStaffWage = (staffId: string, amount: number, paymentMode: 'cash' | 'bank', note?: string) => {
    const st = staff.find(s => s.id === staffId);
    if (!st || amount <= 0) return;

    const now = new Date().toISOString();
    const updatedWorker = { ...st, currentBalance: Math.max(0, st.currentBalance - amount), updatedAt: now };
    setStaff(prev => prev.map(s => s.id === staffId ? updatedWorker : s));
    void syncFirestoreDoc('staff', staffId, updatedWorker);

    const ledgerId = uniqueId('sl');
    const ledgerEntry: StaffLedgerEntry = {
      id: ledgerId,
      staffId,
      staffName: st.name,
      type: 'debit',
      amount,
      date: now.split('T')[0],
      description: note || `Wage payment to ${st.name}`,
      createdAt: now
    };
    setStaffLedger(prev => [ledgerEntry, ...prev]);
    void syncFirestoreDoc('staff_ledger', ledgerId, ledgerEntry);

    const cbId = uniqueId('cb');
    const cbEntry: CashbookEntry = {
      id: cbId,
      type: 'out',
      amount,
      date: now.split('T')[0],
      category: 'Staff Wages',
      paymentMode,
      description: `Wages paid to ${st.name} (${st.role})`,
      referenceId: ledgerId,
      createdAt: now
    };
    setCashbook(prev => [cbEntry, ...prev]);
    void syncFirestoreDoc('cashbook', cbId, cbEntry);

    showToast(`Paid ${settings.currency} ${amount} to ${st.name}`);
  };

  // --- Products (Gloves Types) CRUD ---
  const addProduct = (data: Omit<Product, 'id' | 'createdAt' | 'currentStock'>): Product => {
    const id = uniqueId('prod');
    const newProduct: Product = {
      ...data,
      id,
      currentStock: 0, // Starts at 0 until cutting received / stock ledger
      createdAt: new Date().toISOString()
    };
    setProducts(prev => [newProduct, ...prev]);
    void syncFirestoreDoc('products', id, newProduct);
    showToast(`Glove item "${data.gloveName}" created successfully`);
    return newProduct;
  };

  const updateProduct = (id: string, updates: Partial<Product>) => {
    const next = products.map(p => p.id === id ? { ...p, ...updates, updatedAt: new Date().toISOString() } : p);
    setProducts(next);
    const updated = next.find(p => p.id === id);
    if (updated) void syncFirestoreDoc('products', id, updated);
    showToast('Product updated successfully');
  };

  const deleteProduct = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const targetProduct = products.find(p => p.id === id);
    const prodName = targetProduct?.gloveName || '';
    const norm = prodName.trim().toLowerCase();

    if (!opts?.skipRecycleBin && targetProduct) {
      await archiveToRecycleBin({
        whatWasDeleted: `Product: ${targetProduct.gloveName}`,
        module: 'Finished Goods Stock',
        itemType: 'product',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: targetProduct
      });
    }

    if (norm) {
      const cid = activeCompanyIdRef.current;
      const safeDocId = toDeletedProductDocId(norm);
      const blockItem: DeletedProductItem = {
        id: toCompanyScopedDocId(safeDocId, cid),
        name: norm,
        displayName: targetProduct?.gloveName || prodName,
        companyId: cid,
        deletedAt: new Date().toISOString()
      };
      const nextSet = new Set(deletedProductNamesRef.current);
      nextSet.add(norm);
      deletedProductNamesRef.current = nextSet;
      setDeletedProductsList(prev => (prev.some(d => d.name === norm) ? prev : [blockItem, ...prev]));
      if (db) {
        try {
          await setDoc(doc(db, 'deleted_products', safeDocId), blockItem);
        } catch (err) {
          console.error('Error adding to deleted_products in Firestore:', err);
        }
      }
    }

    if (db) {
      try {
        await deleteDoc(doc(db, 'products', id));
      } catch (err) {
        console.error('Error deleting product doc from Firestore:', err);
      }
      if (norm) {
        try {
          const snapProds = await getDocs(collection(db, 'products'));
          await Promise.all(
            snapProds.docs
              .filter(d => String(d.data().gloveName || '').trim().toLowerCase() === norm)
              .map(d => deleteDoc(doc(db!, 'products', d.id)))
          );
        } catch (e) { /* ignore */ }
      }
    }

    setProducts(prev => prev.filter(p => p.id !== id && (p.gloveName || '').trim().toLowerCase() !== norm));
    showToast('Product moved to Recycle Bin', 'info');
  };

  const loadFactoryPresets = () => {
    if (typeof window !== 'undefined' && window.localStorage) {
      const alreadySeeded = window.localStorage.getItem(DEMO_SEEDED_STORAGE_KEY) === 'true';
      if (alreadySeeded && products.length === 0 && deletedProductsList.length > 0) {
        showToast('Demo data seeding skipped because articles were previously deleted.', 'info');
        return;
      }
      window.localStorage.setItem(DEMO_SEEDED_STORAGE_KEY, 'true');
    }
    const now = new Date().toISOString();
    const created: Product[] = GLOVE_TEMPLATE_PRESETS
      .filter(item => !deletedProductNamesRef.current.has(item.gloveName.trim().toLowerCase()))
      .map((item, index) => ({
        ...item,
        id: `prod-preset-${index + 1}-${Date.now()}`,
        currentStock: 0,
        createdAt: now
      }));
    created.forEach(prod => void syncFirestoreDoc('products', prod.id, prod));
    setProducts(prev => [...created, ...prev]);
    showToast('Factory standard glove templates loaded');
  };

  // --- 1. Customer Orders (MAIN MODULE - Cloud Firestore Connected) ---
  const createCustomerOrder = async (orderData: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    orderDate: string;
    deliveryDate: string;
    orderNo?: string;
    poId?: string;
    poNo?: string;
    cuttingArticleSizes?: Array<{ article: string; size: string }>;
    items: Array<{
      id?: string;
      productId?: string;
      article?: string;
      title: string;
      gloveType?: string;
      color?: string;
      leatherType?: string;
      sizes: { small: number; medium: number; large: number; xl: number; xxl: number };
      customSizes?: Array<{ id?: string; size: string; quantity: number; rate?: number; amount?: number }>;
      totalPairs: number;
      qty?: number;
      rate?: number;
      manualUnitRate?: number | null;
      amount?: number;
    }>;
    totalAmount?: number;
    notes?: string;
    status?: CustomerOrder['status'];
    ledgerScope?: 'export' | 'local';
    createdBy?: string;
  }): Promise<CustomerOrder> => {
    const now = new Date().toISOString();
    const id = 'ord-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
    const targetCompanyNorm = orderData.customerName.trim().toLowerCase();
    const companyOrders = orders.filter(
      o => (o.customerName || '').trim().toLowerCase() === targetCompanyNorm
    );
    let maxCompanyNum = 0;
    companyOrders.forEach(o => {
      const match = String(o.orderNo || '').match(/(\d+)\s*$/);
      if (match) {
        const parsed = parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > maxCompanyNum) {
          maxCompanyNum = parsed;
        }
      }
    });
    const nextCompanyNum = Math.max(companyOrders.length, maxCompanyNum) + 1;
    const customOrderNo = orderData.orderNo ? orderData.orderNo.trim() : '';
    const orderNo = customOrderNo || `Order ${nextCompanyNum}`;

    const orderItems: OrderItem[] = orderData.items.map((item, idx) => {
      const title = (item.title || item.gloveType || item.article || '').trim() || 'Custom Glove';
      const sizes = {
        small: Number(item.sizes?.small) || 0,
        medium: Number(item.sizes?.medium) || 0,
        large: Number(item.sizes?.large) || 0,
        xl: Number(item.sizes?.xl) || 0,
        xxl: Number(item.sizes?.xxl) || 0
      };
      const pairsSum = sizes.small + sizes.medium + sizes.large + sizes.xl + sizes.xxl;
      const customSizes = Array.isArray(item.customSizes)
        ? item.customSizes.map((c, cIdx) => {
            const cQty = Number(c.quantity) || 0;
            const cRate = c.rate !== undefined && c.rate !== null ? Number(c.rate) : item.rate;
            const cAmt = c.amount !== undefined && c.amount !== null
              ? Number(c.amount)
              : (cRate !== undefined ? cQty * Number(cRate) : undefined);
            return {
              id: c.id || uniqueId(`cs-${cIdx + 1}`),
              size: String(c.size || 'Standard').trim(),
              quantity: cQty,
              ...(cRate !== undefined ? { rate: Number(cRate) } : {}),
              ...(cAmt !== undefined ? { amount: Number(cAmt) } : {})
            };
          })
        : undefined;
      const customPairsSum = customSizes ? customSizes.reduce((s, c) => s + (Number(c.quantity) || 0), 0) : 0;
      const totalPairs = pairsSum > 0 ? pairsSum : (customPairsSum > 0 ? customPairsSum : (Number(item.totalPairs) || Number(item.qty) || 0));
      const customAmountSum = customSizes
        ? customSizes.reduce((s, c) => s + (Number(c.amount) || (Number(c.rate) > 0 ? c.quantity * Number(c.rate) : 0)), 0)
        : 0;
      const computedRate = item.rate !== undefined
        ? Number(item.rate)
        : (customAmountSum > 0 && totalPairs > 0 ? customAmountSum / totalPairs : undefined);
      const computedAmount = item.amount !== undefined
        ? Number(item.amount)
        : (customAmountSum > 0 ? customAmountSum : (computedRate !== undefined ? computedRate * totalPairs : undefined));

      return {
        id: item.id || uniqueId(`item-${idx + 1}`),
        productId: item.productId || uniqueId(`prod-${idx}`),
        article: item.article || title,
        title,
        gloveType: title,
        color: (item.color || '').trim(),
        leatherType: item.leatherType || '',
        sizes,
        customSizes,
        totalPairs,
        originalQty: totalPairs, // IMMUTABLE: Never subtracted
        qty: totalPairs,
        rate: computedRate,
        manualUnitRate: item.manualUnitRate !== undefined ? item.manualUnitRate : (computedRate !== undefined && computedRate > 0 ? computedRate : null),
        amount: computedAmount,
        cuttingGivenQty: 0,
        stockReceivedQty: 0,
        billedQty: 0,
        pendingQty: totalPairs
      };
    });

    const totalPairs = orderItems.reduce((sum, i) => sum + i.totalPairs, 0);
    const totalAmount = orderData.totalAmount !== undefined
      ? Number(orderData.totalAmount)
      : orderItems.reduce((sum, i) => sum + (Number(i.amount) || 0), 0);
    const matchedCustomerParty =
      (orderData.customerId ? parties.find(p => p.id === orderData.customerId) : undefined) ||
      parties.find(p => (p.name || '').trim().toLowerCase() === targetCompanyNorm);
    const resolvedOrderScope: 'export' | 'local' =
      orderData.ledgerScope ||
      (matchedCustomerParty?.ledgerScope === 'local' ? 'local' : 'export');

    const newOrder: CustomerOrder = {
      id,
      orderNo,
      poId: orderData.poId || undefined,
      poNo: orderData.poNo || undefined,
      customerId: orderData.customerId || matchedCustomerParty?.id || '',
      customerName: orderData.customerName.trim(),
      customerPhone: orderData.customerPhone || '',
      ledgerScope: resolvedOrderScope,
      orderDate: orderData.orderDate,
      deliveryDate: orderData.deliveryDate,
      totalPairs,
      originalTotalPairs: totalPairs, // IMMUTABLE
      totalQty: totalPairs,
      totalAmount,
      status: orderData.status || 'Pending',
      items: orderItems,
      cuttingArticleSizes: orderData.cuttingArticleSizes,
      notes: orderData.notes || '',
      createdAt: now,
      createdBy: orderData.createdBy || 'Factory Admin',
      updatedAt: now
    };

    // Save permanently to Firestore collection "customer_orders"
    const companyNorm = orderData.customerName.trim().toLowerCase();
    if (db) {
      try {
        await setDoc(doc(db, 'customer_orders', id), stripUndefined(newOrder));
        if (companyNorm && deletedCompanyNormsRef.current.has(companyNorm)) {
          await deleteDoc(doc(db, 'deleted_order_companies', encodeURIComponent(companyNorm))).catch(() => {});
        }
      } catch (e) {
        console.error('Error writing customer order to Firestore:', e);
      }
    }

    // Local optimistic update
    setOrders(prev => [newOrder, ...prev.filter(o => o.id !== id)]);
    if (companyNorm) {
      setDeletedCompanyNorms(prev => prev.filter(n => n !== companyNorm));
    }

    showToast('Order Saved Successfully');
    return newOrder;
  };

  const updateCustomerOrder = async (
    orderId: string,
    orderData: {
      customerName: string;
      customerPhone?: string;
      orderDate: string;
      deliveryDate: string;
      orderNo?: string;
      ledgerScope?: 'export' | 'local';
      items: Array<{
        id?: string;
        title: string;
        color?: string;
        size?: string;
        sizes?: { small: number; medium: number; large: number; xl: number; xxl: number };
        customSizes?: Array<{ id?: string; size: string; quantity: number; rate?: number; amount?: number }>;
        totalPairs: number;
        rate?: number;
      }>;
      notes?: string;
      status?: CustomerOrder['status'];
    }
  ): Promise<void> => {
    const existing = orders.find(o => o.id === orderId);
    const now = new Date().toISOString();

    const updatedItems: OrderItem[] = orderData.items.map((item, idx) => {
      const title = (item.title || '').trim() || 'Custom Glove';
      const sizes = {
        small: Number(item.sizes?.small) || 0,
        medium: Number(item.sizes?.medium) || 0,
        large: Number(item.sizes?.large) || 0,
        xl: Number(item.sizes?.xl) || 0,
        xxl: Number(item.sizes?.xxl) || 0
      };
      const pairsSum = sizes.small + sizes.medium + sizes.large + sizes.xl + sizes.xxl;

      const oldItem = existing?.items.find(i => i.id === item.id || i.title === title);

      // Preserve custom sizes (and any per-size rates) if provided or fall back to existing
      const customSizes = item.customSizes && item.customSizes.length > 0
        ? item.customSizes.map(cs => {
            const oldCs = oldItem?.customSizes?.find(ocs => (ocs.id && cs.id && ocs.id === cs.id) || ocs.size === cs.size);
            const qty = Number(cs.quantity) || 0;
            const csRate = cs.rate !== undefined ? cs.rate : oldCs?.rate;
            const csAmt = cs.amount !== undefined ? cs.amount : (csRate !== undefined ? qty * Number(csRate) : undefined);
            return {
              id: cs.id,
              size: cs.size || 'Standard',
              quantity: qty,
              ...(csRate !== undefined ? { rate: Number(csRate) } : {}),
              ...(csAmt !== undefined ? { amount: Number(csAmt) } : {})
            };
          })
        : (oldItem?.customSizes && oldItem.customSizes.length > 0 ? oldItem.customSizes : undefined);

      const customPairsSum = customSizes ? customSizes.reduce((sum, cs) => sum + cs.quantity, 0) : 0;
      const totalPairs = customPairsSum > 0 ? customPairsSum : (pairsSum > 0 ? pairsSum : (Number(item.totalPairs) || 0));

      const originalQty = totalPairs;
      const cuttingGiven = oldItem?.cuttingGivenQty || 0;
      const stockReceived = oldItem?.stockReceivedQty || 0;
      const billed = oldItem?.billedQty || 0;

      const primarySize = (customSizes && customSizes[0]?.size)
        || item.size
        || oldItem?.size
        || '';

      const customAmtSum = customSizes
        ? customSizes.reduce((s, cs) => s + (Number(cs.amount) || (Number(cs.rate) > 0 ? cs.quantity * Number(cs.rate) : 0)), 0)
        : 0;
      const effRate = item.rate ?? oldItem?.rate ?? (customAmtSum > 0 && totalPairs > 0 ? customAmtSum / totalPairs : undefined);
      const effAmount = customAmtSum > 0 ? customAmtSum : (effRate !== undefined ? effRate * totalPairs : undefined);

      return {
        id: item.id || oldItem?.id || uniqueId(`item-${idx + 1}`),
        productId: oldItem?.productId || uniqueId(`prod-${idx}`),
        title,
        gloveType: title,
        article: title,
        color: (item.color || '').trim(),
        sizes,
        size: primarySize,
        customSizes,
        totalPairs,
        originalQty,
        qty: totalPairs,
        rate: effRate,
        manualUnitRate: oldItem?.manualUnitRate ?? null,
        amount: effAmount,
        cuttingGivenQty: cuttingGiven,
        stockReceivedQty: stockReceived,
        billedQty: billed,
        pendingQty: Math.max(0, totalPairs - billed)
      };
    });

    const totalPairs = updatedItems.reduce((sum, i) => sum + i.totalPairs, 0);
    const originalTotalPairs = totalPairs;
    const totalAmount = updatedItems.reduce((sum, i) => sum + (Number(i.amount) || 0), 0);

    const updates: any = {
      customerName: orderData.customerName.trim(),
      customerPhone: orderData.customerPhone || '',
      orderDate: orderData.orderDate,
      deliveryDate: orderData.deliveryDate,
      items: updatedItems,
      totalPairs,
      originalTotalPairs,
      totalQty: totalPairs,
      totalAmount,
      notes: orderData.notes || '',
      updatedAt: now
    };
    if (orderData.ledgerScope) {
      updates.ledgerScope = orderData.ledgerScope;
    }
    if (orderData.orderNo && orderData.orderNo.trim()) {
      updates.orderNo = orderData.orderNo.trim();
    }
    if (orderData.status) {
      updates.status = orderData.status;
    }

    if (db) {
      try {
        await updateDoc(doc(db, 'customer_orders', orderId), stripUndefined(updates));
      } catch (e) {
        console.error('Error updating customer order in Firestore:', e);
      }
    }

    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, ...updates } : o));

    const sizeLabels = updatedItems.flatMap(i => (i.customSizes || []).map(cs => cs.size).filter(Boolean));
    const sizeText = sizeLabels.length > 0 ? sizeLabels.join(', ') : (updatedItems[0]?.size || '');
    showToast(sizeText ? `Order Updated - Size ${sizeText} Saved` : 'Order Updated Successfully');
  };

  const updateOrderStatus = (orderId: string, status: CustomerOrder['status']) => {
    const now = new Date().toISOString();
    const next = orders.map(o => o.id === orderId ? { ...o, status, updatedAt: now } : o);
    setOrders(next);
    const updated = next.find(o => o.id === orderId);
    if (updated) void syncFirestoreDoc('customer_orders', orderId, updated);
    if (status === 'Completed' || status === 'Closed') {
      const linkedPos = purchaseOrders.filter(po => po.convertedOrderId === orderId && po.status !== 'Cancelled' && po.status !== 'Completed');
      linkedPos.forEach(po => {
        const nextPo = { ...po, status: 'Completed' as POStatus, updatedAt: now };
        setPurchaseOrders(prev => prev.map(x => (x.id === po.id ? nextPo : x)));
        void syncFirestoreDoc('purchase_orders', po.id, { status: 'Completed', updatedAt: now });
      });
    }
  };

  const updateOrderItemManualRate = async (
    orderId: string,
    itemKey: { id?: string; index: number },
    manualUnitRate: number | null
  ): Promise<void> => {
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) return;
    const now = new Date().toISOString();
    const updatedItems = (targetOrder.items || []).map((itm, idx) => {
      const matches = itemKey.id ? itm.id === itemKey.id : idx === itemKey.index;
      if (!matches) return itm;
      return {
        ...itm,
        manualUnitRate: manualUnitRate !== null && Number.isFinite(manualUnitRate) ? manualUnitRate : null
      };
    });

    if (db) {
      await updateDoc(
        doc(db, 'customer_orders', orderId),
        stripUndefined({ items: updatedItems, updatedAt: now })
      );
    }

    setOrders(prev =>
      prev.map(o => (o.id === orderId ? { ...o, items: updatedItems, updatedAt: now } : o))
    );
  };

  const extractOrderItemSizesNormalized = (itm: OrderItem): Array<{ id: string; size: string; quantity: number }> => {
    if (Array.isArray(itm.customSizes) && itm.customSizes.length > 0) {
      return itm.customSizes
        .filter(cs => Number(cs.quantity) > 0 || (cs.size && cs.size.trim().length > 0))
        .map(cs => ({
          id: cs.id || uniqueId('sz'),
          size: String(cs.size || 'Standard').trim(),
          quantity: Number(cs.quantity) || 0
        }));
    }
    const origQty = Number(itm.originalQty) || Number(itm.totalPairs) || Number(itm.qty) || 0;
    if (itm.size && itm.size.trim().length > 0) {
      const cleanSz =
        itm.size === '10000' || itm.size === '10,000' || itm.size === String(origQty)
          ? '10'
          : itm.size.trim();
      return [{ id: uniqueId('sz'), size: cleanSz, quantity: origQty }];
    }
    const sz = Object.entries(itm.sizes || {}).filter(([, q]) => Number(q) > 0);
    if (sz.length > 0) {
      return sz.map(([k, q]) => ({
        id: uniqueId('sz'),
        size: k.toUpperCase(),
        quantity: Number(q) || 0
      }));
    }
    return origQty > 0 ? [{ id: uniqueId('sz'), size: 'Standard', quantity: origQty }] : [];
  };

  const buildLegacySizesMatrix = (customSizes: Array<{ size: string; quantity: number }>): SizeMatrix => {
    const matrix: SizeMatrix = { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 };
    customSizes.forEach(cs => {
      const norm = cs.size.trim().toLowerCase();
      if (norm === 'small' || norm === 's') matrix.small += cs.quantity;
      else if (norm === 'medium' || norm === 'm') matrix.medium += cs.quantity;
      else if (norm === 'large' || norm === 'l') matrix.large += cs.quantity;
      else if (norm === 'xl' || norm === 'extra large') matrix.xl += cs.quantity;
      else if (norm === '2xl' || norm === 'xxl') matrix.xxl += cs.quantity;
    });
    return matrix;
  };

  const updateOrderSizeRow = async (
    orderId: string,
    itemKey: { id?: string; index: number },
    sizeMatch: { sizeIndex?: number; oldSizeName: string },
    updates: { newSizeName: string; newOrderedQty: number }
  ): Promise<void> => {
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) throw new Error('Order not found.');
    const cleanNewSize = updates.newSizeName.trim();
    const cleanQty = Math.max(0, Math.round(Number(updates.newOrderedQty) || 0));
    if (!cleanNewSize) throw new Error('Size name is required.');
    if (cleanQty <= 0) throw new Error('Ordered quantity must be greater than 0.');

    const now = new Date().toISOString();
    const oldSizeNorm = sizeMatch.oldSizeName.trim().toLowerCase();

    const updatedItems: OrderItem[] = (targetOrder.items || []).map((itm, idx) => {
      const matchesItem = itemKey.id ? itm.id === itemKey.id : idx === itemKey.index;
      if (!matchesItem) return itm;

      const list = extractOrderItemSizesNormalized(itm);
      let updatedFlag = false;
      const nextList = list.map((cs, sIdx) => {
        const matchesSize =
          (sizeMatch.sizeIndex !== undefined && sIdx === sizeMatch.sizeIndex && cs.size.trim().toLowerCase() === oldSizeNorm) ||
          (!updatedFlag && cs.size.trim().toLowerCase() === oldSizeNorm);
        if (matchesSize && !updatedFlag) {
          updatedFlag = true;
          return { ...cs, size: cleanNewSize, quantity: cleanQty };
        }
        return cs;
      });
      if (!updatedFlag) {
        if (sizeMatch.sizeIndex !== undefined && nextList[sizeMatch.sizeIndex]) {
          nextList[sizeMatch.sizeIndex] = { ...nextList[sizeMatch.sizeIndex], size: cleanNewSize, quantity: cleanQty };
        } else {
          nextList.push({ id: `sz-${Date.now()}`, size: cleanNewSize, quantity: cleanQty });
        }
      }

      const itemTotal = nextList.reduce((sum, cs) => sum + (Number(cs.quantity) || 0), 0);
      const billed = itm.billedQty || 0;
      return {
        ...itm,
        customSizes: nextList,
        sizes: buildLegacySizesMatrix(nextList),
        size: nextList[0]?.size || cleanNewSize,
        totalPairs: itemTotal,
        originalQty: itemTotal,
        qty: itemTotal,
        pendingQty: Math.max(0, itemTotal - billed),
        amount: itm.rate !== undefined ? Number(itm.rate) * itemTotal : itm.amount
      };
    });

    const grandTotal = updatedItems.reduce((sum, i) => sum + (Number(i.totalPairs) || 0), 0);
    const orderUpdates = {
      items: updatedItems,
      totalPairs: grandTotal,
      originalTotalPairs: grandTotal,
      totalQty: grandTotal,
      updatedAt: now
    };

    if (db) {
      await updateDoc(doc(db, 'customer_orders', orderId), stripUndefined(orderUpdates));
    }

    setOrders(prev => prev.map(o => (o.id === orderId ? { ...o, ...orderUpdates } : o)));
    showToast(`Size ${cleanNewSize} updated (${cleanQty.toLocaleString()} pairs).`);
  };

  const deleteOrderSizeRow = async (
    orderId: string,
    itemKey: { id?: string; index: number },
    sizeMatch: { sizeIndex?: number; sizeName: string },
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ): Promise<void> => {
    assertCanDelete();
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) throw new Error('Order not found.');
    const now = new Date().toISOString();
    const targetNorm = sizeMatch.sizeName.trim().toLowerCase();

    if (!opts?.skipRecycleBin) {
      await archiveToRecycleBin({
        whatWasDeleted: `Order Size Row: ${targetOrder.orderNo} (${targetOrder.customerName}) - Size ${sizeMatch.sizeName}`,
        module: 'Customer Orders',
        itemType: 'order_size_row',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: targetOrder
      });
    }

    const updatedItems: OrderItem[] = [];
    (targetOrder.items || []).forEach((itm, idx) => {
      const matchesItem = itemKey.id ? itm.id === itemKey.id : idx === itemKey.index;
      if (!matchesItem) {
        updatedItems.push(itm);
        return;
      }

      const list = extractOrderItemSizesNormalized(itm);
      let removed = false;
      const nextList = list.filter((cs, sIdx) => {
        if (removed) return true;
        const matches =
          (sizeMatch.sizeIndex !== undefined && sIdx === sizeMatch.sizeIndex && cs.size.trim().toLowerCase() === targetNorm) ||
          cs.size.trim().toLowerCase() === targetNorm;
        if (matches) {
          removed = true;
          return false;
        }
        return true;
      });

      if (nextList.length === 0) {
        return; // Remove article row cleanly when all sizes are deleted
      }

      const itemTotal = nextList.reduce((sum, cs) => sum + (Number(cs.quantity) || 0), 0);
      const billed = itm.billedQty || 0;
      updatedItems.push({
        ...itm,
        customSizes: nextList,
        sizes: buildLegacySizesMatrix(nextList),
        size: nextList[0]?.size || '',
        totalPairs: itemTotal,
        originalQty: itemTotal,
        qty: itemTotal,
        pendingQty: Math.max(0, itemTotal - billed),
        amount: itm.rate !== undefined ? Number(itm.rate) * itemTotal : itm.amount
      });
    });

    const grandTotal = updatedItems.reduce((sum, i) => sum + (Number(i.totalPairs) || 0), 0);
    const orderUpdates = {
      items: updatedItems,
      totalPairs: grandTotal,
      originalTotalPairs: grandTotal,
      totalQty: grandTotal,
      updatedAt: now
    };

    if (db) {
      await updateDoc(doc(db, 'customer_orders', orderId), stripUndefined(orderUpdates));
    }

    setOrders(prev => prev.map(o => (o.id === orderId ? { ...o, ...orderUpdates } : o)));
    showToast(`Size ${sizeMatch.sizeName} moved to Recycle Bin.`);
  };

  const transferExtraCutting = async (params: {
    sourceOrderId: string;
    article: string;
    size: string;
    qty: number;
    date: string;
    targetMode: 'new' | 'existing';
    targetOrderId?: string;
    newCustomerName?: string;
    newOrderNo?: string;
  }): Promise<ExtraCuttingTransfer> => {
    const sourceOrder = orders.find(o => o.id === params.sourceOrderId);
    if (!sourceOrder) throw new Error('Source order not found.');
    const qty = Math.round(Number(params.qty) || 0);
    if (qty <= 0) throw new Error('Transfer quantity must be greater than 0.');

    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '');
    const targetArtNorm = normArt(params.article);
    const targetSizeNorm = normSz(params.size);

    let orderedForSize = 0;
    (sourceOrder.items || []).forEach(itm => {
      const itmArt = normArt(itm.title || itm.gloveType || itm.article || '');
      if (itmArt !== targetArtNorm) return;
      const list = extractOrderItemSizesNormalized(itm);
      list.forEach(cs => {
        if (normSz(cs.size) === targetSizeNorm) {
          orderedForSize += Number(cs.quantity) || 0;
        }
      });
    });

    let cutReceivedForSize = 0;
    cuttingEntries.forEach(e => {
      if (e.isDeleted || e.hideInOrder) return;
      const matchesOrd = e.orderId === sourceOrder.id || (!e.orderId && e.orderNo === sourceOrder.orderNo);
      if (!matchesOrd) return;
      if (normArt(e.articleTitle || e.article || '') !== targetArtNorm) return;
      if (normSz(e.sizeName || e.size || 'Standard') !== targetSizeNorm) return;
      const q = Math.abs(Number(e.pairs ?? e.totalQty ?? e.quantity ?? 0));
      if (e.type === 'RECEIVE') cutReceivedForSize += q;
      else if (e.type === 'RETURN') cutReceivedForSize -= q;
    });

    const alreadyTransferred = extraCuttingTransfers
      .filter(
        t =>
          t.sourceOrderId === sourceOrder.id &&
          normArt(t.article) === targetArtNorm &&
          normSz(t.size) === targetSizeNorm
      )
      .reduce((s, t) => s + (Number(t.qty) || 0), 0);

    const alreadySold = extraCuttingSales
      .filter(
        s =>
          s.sourceOrderId === sourceOrder.id &&
          normArt(s.article) === targetArtNorm &&
          normSz(s.size) === targetSizeNorm
      )
      .reduce((s, rec) => s + (Number(rec.qty) || 0), 0);

    const availableExtra = Math.max(0, Math.max(0, cutReceivedForSize - orderedForSize) - alreadyTransferred - alreadySold);
    if (qty > availableExtra) {
      throw new Error('Cannot transfer more than available Extra quantity.');
    }

    const now = new Date().toISOString();
    const transferDate = params.date || now.slice(0, 10);
    const cleanArticle = params.article.trim();
    const cleanSize = params.size.trim() || 'Standard';

    let targetOrder: CustomerOrder;
    let targetIsNewOrder = false;

    if (params.targetMode === 'new') {
      const custName = (params.newCustomerName || '').trim();
      const newOrderName = (params.newOrderNo || '').trim();
      if (!custName) throw new Error('New Customer Name is required.');
      if (!newOrderName) throw new Error('New Order Name is required.');
      targetIsNewOrder = true;
      // CRITICAL: Ordered Qty starts at 0 as Zero Order - Editable so user can add ordered qty later
      targetOrder = await createCustomerOrder({
        customerName: custName,
        orderDate: transferDate,
        deliveryDate: transferDate,
        orderNo: newOrderName,
        status: 'Zero Order - Editable',
        cuttingArticleSizes: [{ article: cleanArticle, size: cleanSize }],
        items: [],
        notes: `From Extra Cutting Transfer - ${cleanArticle} - ${qty} Pairs (from ${sourceOrder.orderNo})`
      });
    } else {
      const existing = orders.find(o => o.id === params.targetOrderId);
      if (!existing) throw new Error('Target order not found.');
      // CRITICAL: Existing order Ordered Qty (items / totalPairs / originalTotalPairs) stays 100% untouched!
      const hasInItems = (existing.items || []).some(itm => {
        if (normArt(itm.title || itm.gloveType || itm.article || '') !== targetArtNorm) return false;
        const list = extractOrderItemSizesNormalized(itm);
        return list.some(cs => normSz(cs.size) === targetSizeNorm);
      });
      const existingCas = Array.isArray(existing.cuttingArticleSizes) ? existing.cuttingArticleSizes : [];
      const hasInCas = existingCas.some(
        c => normArt(c.article) === targetArtNorm && normSz(c.size) === targetSizeNorm
      );
      if (!hasInItems && !hasInCas) {
        const nextCas = [...existingCas, { article: cleanArticle, size: cleanSize }];
        if (db) {
          await updateDoc(doc(db, 'customer_orders', existing.id), stripUndefined({
            cuttingArticleSizes: nextCas,
            updatedAt: now
          }));
        }
        targetOrder = { ...existing, cuttingArticleSizes: nextCas, updatedAt: now };
        setOrders(prev => prev.map(o => (o.id === existing.id ? targetOrder : o)));
      } else {
        targetOrder = existing;
      }
    }

    // Calculate source order current net cutting received (before and after this transfer)
    let rawSourceTotalCutting = 0;
    cuttingEntries.forEach(e => {
      if (e.isDeleted || e.hideInOrder) return;
      const matchesOrd = e.orderId === sourceOrder.id || (!e.orderId && e.orderNo === sourceOrder.orderNo);
      if (!matchesOrd) return;
      const q = Math.abs(Number(e.pairs ?? e.totalQty ?? e.quantity ?? 0));
      if (e.type === 'RECEIVE') rawSourceTotalCutting += q;
      else if (e.type === 'RETURN') rawSourceTotalCutting -= q;
    });
    const prevSourceTransferred = extraCuttingTransfers
      .filter(t => t.sourceOrderId === sourceOrder.id)
      .reduce((s, t) => s + (Number(t.qty) || 0), 0);
    const oldSourceTotal = Math.max(0, rawSourceTotalCutting - prevSourceTransferred);
    const newSourceTotal = Math.max(0, oldSourceTotal - qty);

    const transferId = `xtra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const creditEntryId = `cut-xtra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const creditLabel = `From Extra Cutting Transfer - ${cleanArticle} - ${qty} Pairs (Order ${sourceOrder.orderNo})`;

    const creditedCuttingEntry: CuttingEntry = {
      id: creditEntryId,
      cutterId: 'extra-cutting-transfer',
      cutterName: creditLabel,
      type: 'RECEIVE',
      date: transferDate,
      customerName: targetOrder.customerName,
      article: cleanArticle,
      articleTitle: cleanArticle,
      size: cleanSize,
      sizeName: cleanSize,
      average: '',
      remarks: creditLabel,
      pairs: qty,
      quantity: qty,
      totalQty: qty,
      rate: 0,
      boxRate: 0,
      lotTotal: 0,
      totalBalance: 0,
      customerOrder: targetOrder.orderNo,
      orderId: targetOrder.id,
      orderNo: targetOrder.orderNo,
      runningBalance: 0,
      billNo: `XTRA-${sourceOrder.orderNo}`,
      isExtraCutting: false,
      extraCuttingQty: 0,
      isExtraTransferCredit: true,
      extraTransferId: transferId,
      transferredFromOrderNo: sourceOrder.orderNo,
      createdAt: now
    };

    const logMessage = `${qty} Pairs ${cleanArticle} Transferred from Order ${sourceOrder.orderNo} to Order ${targetOrder.orderNo} - Cutting ${oldSourceTotal.toLocaleString()} -> ${newSourceTotal.toLocaleString()}`;
    const transferRecord: ExtraCuttingTransfer = {
      id: transferId,
      sourceOrderId: sourceOrder.id,
      sourceOrderNo: sourceOrder.orderNo,
      sourceCustomerName: sourceOrder.customerName,
      targetOrderId: targetOrder.id,
      targetOrderNo: targetOrder.orderNo,
      targetCustomerName: targetOrder.customerName,
      targetIsNewOrder,
      article: cleanArticle,
      size: cleanSize,
      qty,
      date: transferDate,
      creditedCuttingEntryId: creditEntryId,
      logMessage,
      createdAt: now
    };

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'cuttingEntries', creditEntryId), stripUndefined(creditedCuttingEntry));
      batch.set(doc(db, 'extra_cutting_transfers', transferId), stripUndefined(transferRecord));
      await batch.commit();
    }

    setCuttingEntries(prev => [creditedCuttingEntry, ...prev.filter(e => e.id !== creditEntryId)]);
    setExtraCuttingTransfers(prev => [transferRecord, ...prev.filter(t => t.id !== transferId)]);
    const remainingAfter = Math.max(0, availableExtra - qty);
    if (remainingAfter > 0) {
      showToast(`Transferred ${qty} Pairs to ${targetOrder.orderNo}. Remaining Extra: ${remainingAfter} Pairs`);
    } else {
      showToast(`Transferred ${qty} Pairs ${cleanArticle} (Size ${cleanSize}) to ${targetOrder.orderNo}`);
    }
    return transferRecord;
  };

  const deleteExtraCuttingTransfer = async (transferId: string): Promise<void> => {
    assertCanDelete();
    const rec = extraCuttingTransfers.find(t => t.id === transferId);
    if (!rec) throw new Error('Transfer record not found.');
    const creditEntryIds = new Set<string>();
    if (rec.creditedCuttingEntryId) creditEntryIds.add(rec.creditedCuttingEntryId);
    cuttingEntries.forEach(e => {
      if (e.extraTransferId === transferId) creditEntryIds.add(e.id);
    });
    cuttingTransactions.forEach(tx => {
      if (tx.extraTransferId === transferId) creditEntryIds.add(tx.id);
    });
    cuttings.forEach(c => {
      if ((c as any).extraTransferId === transferId) creditEntryIds.add(c.id);
    });

    if (creditEntryIds.size > 0) {
      await markCuttingIdsDeleted(creditEntryIds);
    }

    const now = new Date().toISOString();
    const targetOrderId = (rec.targetOrderId || '').trim();
    let updatedTargetOrder: CustomerOrder | null = null;

    if (targetOrderId) {
      const targetOrder = orders.find(o => o.id === targetOrderId);
      if (targetOrder) {
        const normArt = (s: string) => (s || '').trim().toLowerCase();
        const remainingEntries = cuttingEntries.filter(
          e => !e.isDeleted && !e.isDirectStock && !e.hideInOrder && !creditEntryIds.has(e.id) &&
            !deletedCuttingIdsRef.current.has(e.id) &&
            (e.orderId === targetOrderId || (!e.orderId && targetOrder.orderNo && e.orderNo === targetOrder.orderNo))
        );
        const updatedItems = (targetOrder.items || []).map(itm => {
          const itmArt = normArt(itm.title || itm.gloveType || itm.article || '');
          const givenSum = remainingEntries
            .filter(r => r.type === 'GIVE' && normArt(r.articleTitle || r.article || '') === itmArt)
            .reduce((s, r) => s + Math.abs(Number(r.pairs ?? r.totalQty) || 0), 0);
          const recSum = Math.max(
            0,
            remainingEntries
              .filter(r => (r.type === 'RECEIVE' || r.type === 'RETURN') && normArt(r.articleTitle || r.article || '') === itmArt)
              .reduce((s, r) => {
                const q = Math.abs(Number(r.pairs ?? r.totalQty) || 0);
                return r.type === 'RETURN' ? s - q : s + q;
              }, 0)
          );
          return { ...itm, cuttingGivenQty: givenSum, stockReceivedQty: recSum };
        });
        const totalGivenAll = updatedItems.reduce((s, it) => s + (Number(it.cuttingGivenQty) || 0), 0);
        const totalRecAll = updatedItems.reduce((s, it) => s + (Number(it.stockReceivedQty) || 0), 0);
        const totalDelAll = Number(targetOrder.totalDelivered) || 0;
        const nextStatus =
          totalGivenAll === 0 && totalRecAll === 0 && totalDelAll === 0 &&
          ['Cutting-Given', 'In-Production', 'Stock-Ready', 'Completed'].includes(targetOrder.status)
            ? 'Pending'
            : targetOrder.status;
        updatedTargetOrder = { ...targetOrder, items: updatedItems, status: nextStatus, updatedAt: now };
      }
    }

    if (db) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'extra_cutting_transfers', transferId));
      creditEntryIds.forEach(cid => {
        batch.delete(doc(db!, 'cuttingEntries', cid));
        batch.delete(doc(db!, 'cutting_transactions', cid));
        batch.delete(doc(db!, 'cuttings', cid));
        batch.delete(doc(db!, 'stock_ledger', `stk-${cid}`));
        batch.delete(doc(db!, 'order_dispatch_history', cid));
        if (targetOrderId) {
          batch.delete(doc(db!, 'customer_orders', targetOrderId, 'order_history', cid));
        }
      });
      if (updatedTargetOrder) {
        batch.update(doc(db, 'customer_orders', updatedTargetOrder.id), {
          items: updatedTargetOrder.items,
          status: updatedTargetOrder.status,
          updatedAt: now
        });
      }
      await batch.commit();
    }

    setExtraCuttingTransfers(prev => prev.filter(t => t.id !== transferId));
    if (creditEntryIds.size > 0) {
      setCuttingEntries(prev => prev.filter(e => !creditEntryIds.has(e.id)));
      setCuttingTransactions(prev => prev.filter(t => !creditEntryIds.has(t.id)));
      setCuttings(prev => prev.filter(c => !creditEntryIds.has(c.id)));
      setOrderDispatchHistory(prev => prev.filter(h => !creditEntryIds.has(h.id) && !creditEntryIds.has((h as any).cuttingId || '')));
      setStockLedger(prev => prev.filter(l => !creditEntryIds.has(l.id.replace(/^stk-/, '')) && !creditEntryIds.has(l.referenceId || '')));
    }
    if (updatedTargetOrder) {
      setOrders(prev => prev.map(o => o.id === updatedTargetOrder!.id ? updatedTargetOrder! : o));
    }
    showToast(`Transfer reversed: ${rec.qty} Pairs ${rec.article} restored to ${rec.sourceOrderNo}`);
  };

  const sellFromExtraCutting = async (params: {
    sourceOrderId: string;
    article: string;
    size: string;
    customerName: string;
    qty: number;
    price: number;
    date: string;
  }): Promise<ExtraCuttingSale> => {
    const sourceOrder = orders.find(o => o.id === params.sourceOrderId);
    if (!sourceOrder) throw new Error('Source order not found.');
    const qty = Math.round(Number(params.qty) || 0);
    const price = Number(params.price) || 0;
    const customerName = (params.customerName || '').trim();
    if (qty <= 0) throw new Error('Sale quantity must be greater than 0.');
    if (!customerName) throw new Error('Customer name is required.');

    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '');
    const targetArtNorm = normArt(params.article);
    const targetSizeNorm = normSz(params.size);

    let orderedForSize = 0;
    (sourceOrder.items || []).forEach(itm => {
      if (normArt(itm.title || itm.gloveType || itm.article || '') !== targetArtNorm) return;
      extractOrderItemSizesNormalized(itm).forEach(cs => {
        if (normSz(cs.size) === targetSizeNorm) orderedForSize += Number(cs.quantity) || 0;
      });
    });

    let cutReceivedForSize = 0;
    cuttingEntries.forEach(e => {
      if (e.isDeleted || e.hideInOrder) return;
      const matchesOrd = e.orderId === sourceOrder.id || (!e.orderId && e.orderNo === sourceOrder.orderNo);
      if (!matchesOrd) return;
      if (normArt(e.articleTitle || e.article || '') !== targetArtNorm) return;
      if (normSz(e.sizeName || e.size || 'Standard') !== targetSizeNorm) return;
      const q = Math.abs(Number(e.pairs ?? e.totalQty ?? e.quantity ?? 0));
      if (e.type === 'RECEIVE') cutReceivedForSize += q;
      else if (e.type === 'RETURN') cutReceivedForSize -= q;
    });

    const alreadyTransferred = extraCuttingTransfers
      .filter(t => t.sourceOrderId === sourceOrder.id && normArt(t.article) === targetArtNorm && normSz(t.size) === targetSizeNorm)
      .reduce((s, t) => s + (Number(t.qty) || 0), 0);

    const alreadySold = extraCuttingSales
      .filter(s => s.sourceOrderId === sourceOrder.id && normArt(s.article) === targetArtNorm && normSz(s.size) === targetSizeNorm)
      .reduce((s, r) => s + (Number(r.qty) || 0), 0);

    const availableExtra = Math.max(0, Math.max(0, cutReceivedForSize - orderedForSize) - alreadyTransferred - alreadySold);
    if (qty > availableExtra) {
      throw new Error('Cannot sell more than available Extra quantity.');
    }

    const now = new Date().toISOString();
    const saleDate = params.date || now.slice(0, 10);
    const cleanArticle = params.article.trim();
    const cleanSize = params.size.trim() || 'Standard';
    const saleId = `xsale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const deliveryId = `del-xsale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const stockItemId = toStockManagementDocId(cleanArticle, cleanSize, activeCompanyIdRef.current);
    const articleId = toStockArticleDocId(cleanArticle, activeCompanyIdRef.current);

    const saleRecord: ExtraCuttingSale = {
      id: saleId,
      sourceOrderId: sourceOrder.id,
      sourceOrderNo: sourceOrder.orderNo,
      article: cleanArticle,
      size: cleanSize,
      customerName,
      qty,
      price,
      totalAmount: qty * price,
      date: saleDate,
      deliveryId,
      createdAt: now
    };

    const deliveryDoc: DeliveryHistoryEntry = {
      id: deliveryId,
      orderId: '',
      customerOrderId: '',
      orderNo: '',
      linkedStockId: stockItemId,
      stockId: stockItemId,
      date: saleDate,
      deliveryDate: saleDate,
      customerName,
      partyName: customerName,
      article: cleanArticle,
      size: cleanSize,
      quantity: qty,
      rate: price,
      amount: qty * price,
      isExtraSale: true,
      notes: `Sold from Extra Cutting Stock (${sourceOrder.orderNo})`,
      createdAt: now
    };

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'extra_cutting_sales', saleId), stripUndefined(saleRecord));
      batch.set(doc(db, 'stock_delivery_history', deliveryId), stripUndefined(deliveryDoc));
      batch.set(doc(db, 'stock_management', stockItemId), {
        id: stockItemId,
        article: cleanArticle,
        articleName: cleanArticle,
        size: cleanSize,
        totalStock: increment(0),
        totalDelivered: increment(qty),
        balance: increment(-qty),
        deliveryIds: arrayUnion(deliveryId),
        updatedAt: now
      }, { merge: true });
      batch.set(doc(db, 'article_stock', articleId), {
        id: articleId,
        articleName: cleanArticle,
        totalDelivered: increment(qty),
        totalAvailable: increment(-qty),
        deliveryHistory: arrayUnion({
          date: saleDate,
          orderNo: `Extra (${sourceOrder.orderNo})`,
          customerName,
          pairs: qty,
          remainingAfter: 0,
          deliveryId
        }),
        lastUpdated: now
      }, { merge: true });
      await batch.commit();
    }

    setExtraCuttingSales(prev => [saleRecord, ...prev.filter(s => s.id !== saleId)]);
    setDeliveryHistory(prev => [deliveryDoc, ...prev.filter(d => d.id !== deliveryId)]);
    setStockManagement(prev => {
      const idx = prev.findIndex(s => s.id === stockItemId);
      if (idx >= 0) {
        return prev.map((s, i) =>
          i === idx
            ? {
                ...s,
                totalDelivered: (s.totalDelivered || 0) + qty,
                balance: (s.balance || 0) - qty,
                deliveryIds: [...(s.deliveryIds || []), deliveryId]
              }
            : s
        );
      }
      return prev;
    });

    const remainingAfter = Math.max(0, availableExtra - qty);
    if (remainingAfter > 0) {
      showToast(`Sold ${qty} Extra Pairs to ${customerName}. Remaining Extra Stock: ${remainingAfter} Pairs`);
    } else {
      showToast(`Sold ${qty} Extra Pairs (${cleanArticle} Size ${cleanSize}) to ${customerName}`);
    }
    return saleRecord;
  };

  const transferOrderBalance = async (params: {
    sourceOrderId: string;
    article: string;
    targetArticle?: string;
    sourceSize: string;
    targetSize: string;
    qty: number;
    date: string;
    targetMode: 'new' | 'existing';
    targetOrderId?: string;
    newCustomerName?: string;
    newOrderNo?: string;
    notes?: string;
  }): Promise<BalanceTransfer> => {
    const sourceOrder = orders.find(o => o.id === params.sourceOrderId);
    if (!sourceOrder) throw new Error('Source order not found.');
    const qty = Math.round(Number(params.qty) || 0);
    if (qty <= 0) throw new Error('Transfer quantity must be greater than 0.');

    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '');
    const srcArtNorm = normArt(params.article);
    const srcSzNorm = normSz(params.sourceSize);

    let orderedForSize = 0;
    (sourceOrder.items || []).forEach(itm => {
      if (normArt(itm.title || itm.gloveType || itm.article || '') !== srcArtNorm) return;
      extractOrderItemSizesNormalized(itm).forEach(cs => {
        if (normSz(cs.size) === srcSzNorm) orderedForSize += Number(cs.quantity) || 0;
      });
    });

    const deliveredForSize = deliveryHistory
      .filter(d => {
        const matchesOrd =
          d.orderId === sourceOrder.id ||
          d.customerOrderId === sourceOrder.id ||
          (!d.orderId && !d.customerOrderId && sourceOrder.orderNo && d.orderNo === sourceOrder.orderNo);
        if (!matchesOrd) return false;
        if (normArt(d.article || '') !== srcArtNorm) return false;
        return normSz(d.size || 'Standard') === srcSzNorm;
      })
      .reduce((s, d) => s + (Number(d.quantity) || 0), 0);

    const availableBalance = Math.max(0, orderedForSize - deliveredForSize);
    if (qty > availableBalance) {
      throw new Error('Cannot transfer more than available Balance quantity.');
    }

    const now = new Date().toISOString();
    const transferDate = params.date || now.slice(0, 10);
    const cleanArticle = params.article.trim();
    const cleanTargetArticle = (params.targetArticle || params.article).trim() || cleanArticle;
    const tgtArtNorm = normArt(cleanTargetArticle);
    const cleanSourceSize = params.sourceSize.trim() || 'Standard';
    const cleanTargetSize = (params.targetSize || params.sourceSize).trim() || cleanSourceSize;

    // 1. Resolve or create target order
    let targetOrder: CustomerOrder | undefined;
    let targetIsNewOrder = false;
    if (params.targetMode === 'new') {
      const custName = (params.newCustomerName || sourceOrder.customerName || '').trim();
      if (!custName) throw new Error('Customer name required for new order.');
      targetOrder = await createCustomerOrder({
        customerName: custName,
        orderDate: transferDate,
        deliveryDate: transferDate,
        orderNo: params.newOrderNo?.trim() || undefined,
        items: [
          {
            title: cleanTargetArticle,
            gloveType: cleanTargetArticle,
            article: cleanTargetArticle,
            sizes: { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 },
            customSizes: [{ size: cleanTargetSize, quantity: qty }],
            totalPairs: qty,
            qty
          }
        ],
        notes: params.notes?.trim() || `Transferred from ${sourceOrder.orderNo} - Size ${cleanSourceSize} (${qty} Pairs)`
      });
      targetIsNewOrder = true;
    } else {
      targetOrder = orders.find(o => o.id === params.targetOrderId);
      if (!targetOrder) throw new Error('Target order not found.');
      if (targetOrder.id === sourceOrder.id && normSz(cleanTargetSize) === srcSzNorm) {
        throw new Error('Cannot transfer to the exact same order and size.');
      }
    }

    // 2. Reduce source order size quantity by qty (while keeping size row visible even at 0)
    let remainingToDeduct = qty;
    const updatedSourceItems: OrderItem[] = (sourceOrder.items || []).map(itm => {
      if (remainingToDeduct <= 0) return itm;
      if (normArt(itm.title || itm.gloveType || itm.article || '') !== srcArtNorm) return itm;
      const list = extractOrderItemSizesNormalized(itm);
      let changed = false;
      const nextList = list.map(cs => {
        if (remainingToDeduct <= 0 || normSz(cs.size) !== srcSzNorm) return cs;
        const deduct = Math.min(Number(cs.quantity) || 0, remainingToDeduct);
        if (deduct > 0) {
          remainingToDeduct -= deduct;
          changed = true;
          return { ...cs, quantity: Math.max(0, (Number(cs.quantity) || 0) - deduct) };
        }
        return cs;
      });
      if (!changed) return itm;
      const itemTotal = nextList.reduce((s, cs) => s + (Number(cs.quantity) || 0), 0);
      const billed = itm.billedQty || 0;
      return {
        ...itm,
        customSizes: nextList,
        sizes: buildLegacySizesMatrix(nextList),
        size: nextList[0]?.size || cleanSourceSize,
        totalPairs: itemTotal,
        originalQty: itemTotal,
        qty: itemTotal,
        pendingQty: Math.max(0, itemTotal - billed),
        amount: itm.rate !== undefined ? Number(itm.rate) * itemTotal : itm.amount
      };
    });

    const newSourceTotalPairs = updatedSourceItems.reduce((s, i) => s + (Number(i.totalPairs) || 0), 0);
    const sourceNoteAddition = `Balance Transfer: ${qty} Pairs (${cleanArticle} Size ${cleanSourceSize}) -> ${targetOrder.orderNo} (${cleanTargetSize})`;
    const updatedSourceNotes = [sourceOrder.notes, sourceNoteAddition].filter(Boolean).join(' | ');
    const updatedSourceOrder: CustomerOrder = {
      ...sourceOrder,
      items: updatedSourceItems,
      totalPairs: newSourceTotalPairs,
      originalTotalPairs: newSourceTotalPairs,
      totalQty: newSourceTotalPairs,
      remaining: Math.max(0, newSourceTotalPairs - (sourceOrder.totalDelivered || 0)),
      notes: updatedSourceNotes,
      updatedAt: now
    };

    // 3. If target is existing order, add qty to matching article/size (or append)
    let updatedTargetOrder: CustomerOrder | null = null;
    if (!targetIsNewOrder && targetOrder) {
      let addedToTarget = false;
      const tgtItems: OrderItem[] = (targetOrder.items || []).map(itm => {
        if (addedToTarget) return itm;
        if (normArt(itm.title || itm.gloveType || itm.article || '') !== tgtArtNorm) return itm;
        const list = extractOrderItemSizesNormalized(itm);
        const tgtSzNorm = normSz(cleanTargetSize);
        let sizeFound = false;
        const nextList = list.map(cs => {
          if (!sizeFound && normSz(cs.size) === tgtSzNorm) {
            sizeFound = true;
            return { ...cs, quantity: (Number(cs.quantity) || 0) + qty };
          }
          return cs;
        });
        if (!sizeFound) {
          nextList.push({ id: uniqueId('sz'), size: cleanTargetSize, quantity: qty });
        }
        addedToTarget = true;
        const itemTotal = nextList.reduce((s, cs) => s + (Number(cs.quantity) || 0), 0);
        const billed = itm.billedQty || 0;
        return {
          ...itm,
          customSizes: nextList,
          sizes: buildLegacySizesMatrix(nextList),
          totalPairs: itemTotal,
          originalQty: itemTotal,
          qty: itemTotal,
          pendingQty: Math.max(0, itemTotal - billed),
          amount: itm.rate !== undefined ? Number(itm.rate) * itemTotal : itm.amount
        };
      });
      if (!addedToTarget) {
        tgtItems.push({
          id: uniqueId('item'),
          productId: uniqueId('prod'),
          article: cleanTargetArticle,
          title: cleanTargetArticle,
          gloveType: cleanTargetArticle,
          color: '',
          sizes: buildLegacySizesMatrix([{ size: cleanTargetSize, quantity: qty }]),
          size: cleanTargetSize,
          customSizes: [{ id: uniqueId('sz'), size: cleanTargetSize, quantity: qty }],
          totalPairs: qty,
          originalQty: qty,
          qty,
          cuttingGivenQty: 0,
          stockReceivedQty: 0,
          billedQty: 0,
          pendingQty: qty
        });
      }
      const newTargetTotal = tgtItems.reduce((s, i) => s + (Number(i.totalPairs) || 0), 0);
      const tgtNoteAddition = `Transferred from ${sourceOrder.orderNo} - Size ${cleanSourceSize} (${qty} Pairs)`;
      updatedTargetOrder = {
        ...targetOrder,
        items: tgtItems,
        totalPairs: newTargetTotal,
        originalTotalPairs: newTargetTotal,
        totalQty: newTargetTotal,
        notes: [targetOrder.notes, tgtNoteAddition].filter(Boolean).join(' | '),
        updatedAt: now
      };
    }

    const transferId = uniqueId('baltrf');
    const transferRecord: BalanceTransfer = {
      id: transferId,
      sourceOrderId: sourceOrder.id,
      sourceOrderNo: sourceOrder.orderNo,
      sourceCustomerName: sourceOrder.customerName,
      sourceArticle: cleanArticle,
      sourceSize: cleanSourceSize,
      targetOrderId: targetOrder.id,
      targetOrderNo: targetOrder.orderNo,
      targetCustomerName: targetOrder.customerName,
      targetArticle: cleanTargetArticle,
      targetSize: cleanTargetSize,
      targetIsNewOrder,
      qty,
      date: transferDate,
      notes: params.notes?.trim() || `${qty} Pairs (${cleanArticle} Size ${cleanSourceSize}) transferred to ${targetOrder.orderNo} (${cleanTargetArticle} Size ${cleanTargetSize})`,
      createdAt: now
    };

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'balance_transfers', transferId), stripUndefined(transferRecord));
      batch.set(doc(db, 'customer_orders', updatedSourceOrder.id), stripUndefined({
        items: updatedSourceOrder.items,
        totalPairs: updatedSourceOrder.totalPairs,
        originalTotalPairs: updatedSourceOrder.originalTotalPairs,
        totalQty: updatedSourceOrder.totalQty,
        remaining: updatedSourceOrder.remaining,
        notes: updatedSourceOrder.notes,
        updatedAt: now
      }), { merge: true });
      if (updatedTargetOrder) {
        batch.set(doc(db, 'customer_orders', updatedTargetOrder.id), stripUndefined({
          items: updatedTargetOrder.items,
          totalPairs: updatedTargetOrder.totalPairs,
          originalTotalPairs: updatedTargetOrder.originalTotalPairs,
          totalQty: updatedTargetOrder.totalQty,
          notes: updatedTargetOrder.notes,
          updatedAt: now
        }), { merge: true });
      }
      await batch.commit();
    }

    setBalanceTransfers(prev => [transferRecord, ...prev.filter(t => t.id !== transferId)]);
    setOrders(prev =>
      prev.map(o => {
        if (o.id === updatedSourceOrder.id) return updatedSourceOrder;
        if (updatedTargetOrder && o.id === updatedTargetOrder.id) return updatedTargetOrder;
        return o;
      })
    );
    showToast(`Transferred ${qty} Pairs (${cleanArticle} Size ${cleanSourceSize}) to ${targetOrder.orderNo}`);
    return transferRecord;
  };

  const deleteBalanceTransfer = async (transferId: string): Promise<void> => {
    assertCanDelete();
    const rec = balanceTransfers.find(t => t.id === transferId);
    if (!rec) return;
    const now = new Date().toISOString();
    const qty = Math.round(Number(rec.qty) || 0);
    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '');

    let restoredSource: CustomerOrder | null = null;
    const srcOrd = orders.find(o => o.id === rec.sourceOrderId);
    if (srcOrd && qty > 0) {
      let addedBack = false;
      const nextItems: OrderItem[] = (srcOrd.items || []).map(itm => {
        if (addedBack) return itm;
        if (normArt(itm.title || itm.gloveType || itm.article || '') !== normArt(rec.sourceArticle)) return itm;
        const list = extractOrderItemSizesNormalized(itm);
        const srcSzNorm = normSz(rec.sourceSize);
        let sizeFound = false;
        const nextList = list.map(cs => {
          if (!sizeFound && normSz(cs.size) === srcSzNorm) {
            sizeFound = true;
            return { ...cs, quantity: (Number(cs.quantity) || 0) + qty };
          }
          return cs;
        });
        if (!sizeFound) {
          nextList.push({ id: uniqueId('sz'), size: rec.sourceSize, quantity: qty });
        }
        addedBack = true;
        const itemTotal = nextList.reduce((s, cs) => s + (Number(cs.quantity) || 0), 0);
        const billed = itm.billedQty || 0;
        return {
          ...itm,
          customSizes: nextList,
          sizes: buildLegacySizesMatrix(nextList),
          totalPairs: itemTotal,
          originalQty: itemTotal,
          qty: itemTotal,
          pendingQty: Math.max(0, itemTotal - billed),
          amount: itm.rate !== undefined ? Number(itm.rate) * itemTotal : itm.amount
        };
      });
      if (addedBack) {
        const newSrcTotal = nextItems.reduce((s, i) => s + (Number(i.totalPairs) || 0), 0);
        restoredSource = {
          ...srcOrd,
          items: nextItems,
          totalPairs: newSrcTotal,
          originalTotalPairs: newSrcTotal,
          totalQty: newSrcTotal,
          remaining: Math.max(0, newSrcTotal - (srcOrd.totalDelivered || 0)),
          updatedAt: now
        };
      }
    }

    let updatedTarget: CustomerOrder | null = null;
    const tgtOrd = orders.find(o => o.id === rec.targetOrderId);
    if (tgtOrd && qty > 0) {
      let remToSub = qty;
      const tgtArtNorm = normArt(rec.targetArticle || rec.sourceArticle);
      const tgtSzNorm = normSz(rec.targetSize || rec.sourceSize);
      const nextItems: OrderItem[] = (tgtOrd.items || []).map(itm => {
        if (remToSub <= 0) return itm;
        if (normArt(itm.title || itm.gloveType || itm.article || '') !== tgtArtNorm) return itm;
        const list = extractOrderItemSizesNormalized(itm);
        let changed = false;
        const nextList = list.map(cs => {
          if (remToSub <= 0 || normSz(cs.size) !== tgtSzNorm) return cs;
          const sub = Math.min(Number(cs.quantity) || 0, remToSub);
          if (sub > 0) {
            remToSub -= sub;
            changed = true;
            return { ...cs, quantity: Math.max(0, (Number(cs.quantity) || 0) - sub) };
          }
          return cs;
        });
        if (!changed) return itm;
        const itemTotal = nextList.reduce((s, cs) => s + (Number(cs.quantity) || 0), 0);
        const billed = itm.billedQty || 0;
        return {
          ...itm,
          customSizes: nextList,
          sizes: buildLegacySizesMatrix(nextList),
          totalPairs: itemTotal,
          originalQty: itemTotal,
          qty: itemTotal,
          pendingQty: Math.max(0, itemTotal - billed),
          amount: itm.rate !== undefined ? Number(itm.rate) * itemTotal : itm.amount
        };
      });
      const newTgtTotal = nextItems.reduce((s, i) => s + (Number(i.totalPairs) || 0), 0);
      updatedTarget = {
        ...tgtOrd,
        items: nextItems,
        totalPairs: newTgtTotal,
        originalTotalPairs: newTgtTotal,
        totalQty: newTgtTotal,
        remaining: Math.max(0, newTgtTotal - (tgtOrd.totalDelivered || 0)),
        updatedAt: now
      };
    }

    if (db) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'balance_transfers', transferId));
      if (restoredSource) {
        batch.set(doc(db, 'customer_orders', restoredSource.id), stripUndefined({
          items: restoredSource.items,
          totalPairs: restoredSource.totalPairs,
          originalTotalPairs: restoredSource.originalTotalPairs,
          totalQty: restoredSource.totalQty,
          remaining: restoredSource.remaining,
          updatedAt: now
        }), { merge: true });
      }
      if (updatedTarget) {
        batch.set(doc(db, 'customer_orders', updatedTarget.id), stripUndefined({
          items: updatedTarget.items,
          totalPairs: updatedTarget.totalPairs,
          originalTotalPairs: updatedTarget.originalTotalPairs,
          totalQty: updatedTarget.totalQty,
          remaining: updatedTarget.remaining,
          updatedAt: now
        }), { merge: true });
      }
      await batch.commit();
    }

    setBalanceTransfers(prev => prev.filter(t => t.id !== transferId));
    if (restoredSource || updatedTarget) {
      setOrders(prev => prev.map(o => {
        if (restoredSource && o.id === restoredSource.id) return restoredSource;
        if (updatedTarget && o.id === updatedTarget.id) return updatedTarget;
        return o;
      }));
    }
    showToast('Balance transfer reversed and quantities restored');
  };

  const addExportBill = async (params: {
    partyId: string;
    companyName: string;
    billNo: string;
    date: string;
    orderId?: string;
    orderNo?: string;
    entryMode?: 'automatic' | 'manual';
    entryType: 'give' | 'take';
    ledgerScope?: 'export' | 'local';
    isPaperBill?: boolean;
    items?: Array<{
      id: string;
      article: string;
      size: string;
      unit?: string;
      rowType?: 'plus' | 'minus';
      qty: number;
      rate: number;
      grossTotal?: number;
      discount?: number;
      amount: number;
    }>;
    totalPairs: number;
    totalPlusAmount?: number;
    totalMinusAmount?: number;
    subTotal?: number;
    othersAmount?: number;
    specialDiscount?: number;
    advanceAmount?: number;
    advanceNote?: string;
    expenseAmount?: number;
    expenseNote?: string;
    cashExpenseAmount?: number;
    cashExpenseNote?: string;
    preBalanceSnapshot?: number;
    finalTotalAmount?: number;
    paidAmount?: number;
    advanceRows?: Array<{ id: string; description: string; amount: number }>;
    advanceBalanceBefore?: number;
    advanceBalanceAfter?: number;
    billAmount: number;
    description?: string;
    markPaid?: boolean;
    linkedDeliveryIds?: string[];
  }): Promise<ExportBill> => {
    if (params.orderId) {
      const linkedOrd = orders.find(o => o.id === params.orderId);
      if (linkedOrd && (linkedOrd.status === 'Closed' || linkedOrd.status === 'Closed - Force Closed')) {
        throw new Error(`Order ${linkedOrd.orderNo} is closed. Re-Open the order first to create a Bill.`);
      }
    }
    const now = new Date().toISOString();
    const billId = uniqueId('exb');
    const effEntryType: 'give' | 'take' = params.entryType === 'give' ? 'give' : 'take';
    const effScope: 'export' | 'local' = params.ledgerScope === 'local' ? 'local' : 'export';
    const cleanPartyId = (params.partyId || '').trim();
    const hasParty = Boolean(cleanPartyId);
    const cleanCompanyName = (params.companyName || '').trim() || (hasParty ? 'Party' : 'Unassigned');
    const cleanItems = Array.isArray(params.items)
      ? params.items
          .filter(it => it && it.article.trim() && Number(it.qty) > 0)
          .map(it => {
            const q = Number(it.qty) || 0;
            const r = Number(it.rate) || 0;
            const gross = it.grossTotal !== undefined ? Number(it.grossTotal) : q * r;
            const disc = Math.max(0, Number(it.discount) || 0);
            const rowAmt = it.amount !== undefined ? Number(it.amount) : Math.max(0, gross - disc);
            return {
              id: it.id || `bi-${Math.random().toString(36).slice(2, 7)}`,
              article: it.article.trim(),
              size: (it.size || 'Standard').trim() || 'Standard',
              ...(it.unit ? { unit: it.unit.trim() } : {}),
              ...(it.rowType ? { rowType: it.rowType } : {}),
              qty: q,
              rate: r,
              ...(it.grossTotal !== undefined || disc > 0 ? { grossTotal: gross, discount: disc } : {}),
              amount: rowAmt
            };
          })
      : undefined;
    const plusItems = cleanItems ? cleanItems.filter(it => it.rowType !== 'minus') : [];
    const minusItems = cleanItems ? cleanItems.filter(it => it.rowType === 'minus') : [];
    const hasPlusMinus = effScope === 'local' && (minusItems.length > 0 || params.totalPlusAmount !== undefined || params.totalMinusAmount !== undefined);
    const plusPairs = plusItems.reduce((s, it) => s + it.qty, 0);
    const minusPairs = minusItems.reduce((s, it) => s + it.qty, 0);
    const pairs = cleanItems && cleanItems.length > 0
      ? (minusItems.length > 0 ? Math.max(0, plusPairs - minusPairs) : plusPairs)
      : (Number(params.totalPairs) || 0);
    const computedPlusAmt = plusItems.reduce((s, it) => s + it.amount, 0);
    const computedMinusAmt = minusItems.reduce((s, it) => s + it.amount, 0);
    const itemsSum = cleanItems && cleanItems.length > 0
      ? computedPlusAmt - computedMinusAmt
      : (Number(params.subTotal ?? params.billAmount) || 0);
    const hasAdvanceRowsInput = effScope === 'local' && Array.isArray(params.advanceRows) && params.advanceRows.some(r => r && (r.description.trim() || Number(r.amount) > 0));
    const isLocalPaper = effScope === 'local' && Boolean(
      params.isPaperBill ||
      params.othersAmount !== undefined ||
      params.specialDiscount !== undefined ||
      params.advanceAmount !== undefined ||
      hasAdvanceRowsInput ||
      params.expenseAmount !== undefined ||
      params.cashExpenseAmount !== undefined ||
      params.paidAmount !== undefined
    );
    const othersAmt = isLocalPaper ? Math.max(0, Number(params.othersAmount) || 0) : 0;
    const specDiscAmt = isLocalPaper ? Math.max(0, Number(params.specialDiscount) || 0) : 0;
    const rawAmount = isLocalPaper
      ? itemsSum + othersAmt - specDiscAmt
      : (cleanItems && cleanItems.length > 0 ? itemsSum : (Number(params.billAmount) || 0));
    const amount = hasPlusMinus ? rawAmount : Math.max(0, rawAmount);
    const hasPositivePlusOrMinus = hasPlusMinus && (computedPlusAmt > 0 || computedMinusAmt > 0);
    if (!params.billNo.trim() || (!hasPositivePlusOrMinus && amount <= 0)) {
      throw new Error('Bill No and positive Bill Amount are required.');
    }

    const advAmt = isLocalPaper ? Math.max(0, Number(params.advanceAmount) || 0) : 0;
    const expAmt = isLocalPaper ? Math.max(0, Number(params.expenseAmount) || 0) : 0;
    const cashExpAmt = isLocalPaper ? Math.max(0, Number(params.cashExpenseAmount) || 0) : 0;
    const initialPaidAmt = params.markPaid
      ? amount
      : isLocalPaper
        ? Math.max(0, Number(params.paidAmount) || 0)
        : 0;

    let autoLinkedDeliveryIds: string[] = [];
    if (params.linkedDeliveryIds && params.linkedDeliveryIds.length > 0) {
      autoLinkedDeliveryIds = Array.from(new Set(params.linkedDeliveryIds.filter(Boolean)));
    } else if (params.orderId && pairs > 0) {
      const alreadyLinkedIds = new Set<string>();
      exportBills
        .filter(b => b.orderId === params.orderId && !b.isCancelled)
        .forEach(b => (b.linkedDeliveryIds || []).forEach(did => alreadyLinkedIds.add(did)));
      const candidateDels = deliveryHistory
        .filter(d => (d.orderId === params.orderId || d.customerOrderId === params.orderId) && (!d.article || !d.article.includes(',')))
        .filter(d => !alreadyLinkedIds.has(d.id))
        .slice()
        .sort((a, b) => (a.date || a.createdAt || '').localeCompare(b.date || b.createdAt || ''));
      const chosen = new Set<string>();
      const normA = (s?: string) => (s || '').trim().toLowerCase();
      const normS = (s?: string) => (s || '').trim().replace(/^size\s*/i, '').trim().toLowerCase();
      const avail = new Map<string, number>();
      candidateDels.forEach(d => avail.set(d.id, Number(d.quantity) || 0));
      if (cleanItems && cleanItems.length > 0) {
        cleanItems.forEach(bi => {
          let need = bi.qty;
          const bArt = normA(bi.article);
          const bSz = normS(bi.size);
          candidateDels.forEach(d => {
            if (need <= 0) return;
            const rem = avail.get(d.id) || 0;
            if (rem <= 0) return;
            if ((!bArt || normA(d.article) === bArt) && (!bSz || bSz === 'standard' || normS(d.size) === bSz)) {
              const take = Math.min(need, rem);
              avail.set(d.id, rem - take);
              chosen.add(d.id);
              need -= take;
            }
          });
        });
      } else {
        let need = pairs;
        candidateDels.forEach(d => {
          if (need <= 0) return;
          const rem = avail.get(d.id) || 0;
          if (rem <= 0) return;
          const take = Math.min(need, rem);
          avail.set(d.id, rem - take);
          chosen.add(d.id);
          need -= take;
        });
      }
      autoLinkedDeliveryIds = Array.from(chosen);
    }

    const cleanAdvanceRows = effScope === 'local' && Array.isArray(params.advanceRows)
      ? params.advanceRows
          .filter(r => r && (r.description.trim() || Number(r.amount) > 0))
          .map(r => ({
            id: r.id || `adv-${Math.random().toString(36).slice(2, 7)}`,
            description: r.description.trim() || 'Advance',
            amount: Math.max(0, Number(r.amount) || 0)
          }))
      : undefined;
    const totalAdvanceRowsAmt = cleanAdvanceRows ? cleanAdvanceRows.reduce((s, r) => s + r.amount, 0) : 0;
    const effectiveAdvanceAmt = Math.max(advAmt, totalAdvanceRowsAmt);

    const bill: ExportBill = {
      id: billId,
      billNo: params.billNo.trim(),
      date: params.date || now.slice(0, 10),
      partyId: cleanPartyId,
      companyName: cleanCompanyName,
      orderId: params.orderId || '',
      orderNo: params.orderNo || '',
      entryMode: params.entryMode || 'manual',
      entryType: effEntryType,
      ledgerScope: effScope,
      ...(isLocalPaper ? {
        isPaperBill: Boolean(params.isPaperBill),
        subTotal: itemsSum,
        othersAmount: othersAmt,
        specialDiscount: specDiscAmt,
        advanceAmount: effectiveAdvanceAmt,
        advanceNote: params.advanceNote?.trim() || undefined,
        expenseAmount: expAmt,
        expenseNote: params.expenseNote?.trim() || undefined,
        cashExpenseAmount: cashExpAmt,
        cashExpenseNote: params.cashExpenseNote?.trim() || undefined,
        preBalanceSnapshot: params.preBalanceSnapshot
      } : {}),
      ...(effScope === 'local' && (hasPlusMinus || params.preBalanceSnapshot !== undefined || params.finalTotalAmount !== undefined || cleanAdvanceRows !== undefined) ? {
        totalPlusAmount: params.totalPlusAmount ?? computedPlusAmt,
        totalMinusAmount: params.totalMinusAmount ?? computedMinusAmt,
        ...(cleanAdvanceRows && cleanAdvanceRows.length > 0 ? { advanceRows: cleanAdvanceRows, advanceAmount: effectiveAdvanceAmt } : {}),
        ...(params.advanceBalanceBefore !== undefined ? { advanceBalanceBefore: Number(params.advanceBalanceBefore) || 0 } : {}),
        ...(params.advanceBalanceAfter !== undefined ? { advanceBalanceAfter: Number(params.advanceBalanceAfter) || 0 } : {}),
        ...(params.preBalanceSnapshot !== undefined ? { preBalanceSnapshot: params.preBalanceSnapshot } : {}),
        ...(params.finalTotalAmount !== undefined ? { finalTotalAmount: params.finalTotalAmount } : {})
      } : {}),
      items: cleanItems,
      totalPairs: pairs,
      billAmount: amount,
      paidAmount: initialPaidAmt,
      status: (params.markPaid || (isLocalPaper && initialPaidAmt + effectiveAdvanceAmt + expAmt + cashExpAmt >= amount)) ? 'paid' : 'unpaid',
      isDispatched: false,
      dispatchedOn: '',
      linkedDeliveryIds: autoLinkedDeliveryIds.length > 0 ? autoLinkedDeliveryIds : undefined,
      description: params.description?.trim() || `${effScope === 'local' ? 'Local' : 'Export'} Bill ${params.billNo.trim()}${params.orderNo ? ` (${params.orderNo})` : ''}`,
      createdAt: now,
      updatedAt: now
    };

    const newTxs: PartyTransaction[] = [];
    if (hasParty) {
      const billTxId = uniqueId('ptx-exb');
      const mainTxType: 'credit' | 'debit' =
        amount < 0
          ? (effEntryType === 'give' ? 'debit' : 'credit')
          : (effEntryType === 'give' ? 'credit' : 'debit');
      newTxs.push({
        id: billTxId,
        partyId: cleanPartyId,
        partyName: cleanCompanyName,
        type: mainTxType,
        amount: Math.abs(amount),
        date: bill.date,
        description: bill.description || `Bill ${bill.billNo}`,
        referenceType: 'export_bill',
        referenceId: billId,
        ledgerScope: effScope,
        billNo: bill.billNo,
        orderNo: bill.orderNo,
        totalPairs: pairs,
        exportBillId: billId,
        entryType: effEntryType,
        createdAt: now
      });

      if (initialPaidAmt > 0) {
        const payTxId = uniqueId('ptx-exp');
        newTxs.unshift({
          id: payTxId,
          partyId: cleanPartyId,
          partyName: cleanCompanyName,
          type: effEntryType === 'give' ? 'debit' : 'credit',
          amount: initialPaidAmt,
          date: bill.date,
          description: `${effEntryType === 'give' ? 'Payment Given' : 'Payment Received'} - ${bill.billNo}`,
          referenceType: 'cash_payment',
          referenceId: billId,
          ledgerScope: effScope,
          billNo: bill.billNo,
          orderNo: bill.orderNo,
          exportBillId: billId,
          entryType: effEntryType,
          createdAt: now
        });
      }

      if (isLocalPaper) {
        const adjTxType: 'credit' | 'debit' = effEntryType === 'give' ? 'debit' : 'credit';
        if (effectiveAdvanceAmt > 0) {
          newTxs.unshift({
            id: uniqueId('ptx-adv'),
            partyId: cleanPartyId,
            partyName: cleanCompanyName,
            type: adjTxType,
            amount: effectiveAdvanceAmt,
            date: bill.date,
            description: `Advance Payment for Bill ${bill.billNo}${params.advanceNote?.trim() ? ` (${params.advanceNote.trim()})` : ''}`,
            referenceType: 'cash_payment',
            referenceId: billId,
            ledgerScope: 'local',
            billNo: bill.billNo,
            orderNo: bill.orderNo,
            exportBillId: billId,
            entryType: effEntryType,
            billAdjustmentType: 'advance',
            createdAt: now
          });
        }
        if (expAmt > 0) {
          newTxs.unshift({
            id: uniqueId('ptx-exps'),
            partyId: cleanPartyId,
            partyName: cleanCompanyName,
            type: adjTxType,
            amount: expAmt,
            date: bill.date,
            description: `Expense for Bill ${bill.billNo}${params.expenseNote?.trim() ? ` (${params.expenseNote.trim()})` : ''}`,
            referenceType: 'cash_payment',
            referenceId: billId,
            ledgerScope: 'local',
            billNo: bill.billNo,
            orderNo: bill.orderNo,
            exportBillId: billId,
            entryType: effEntryType,
            billAdjustmentType: 'expense',
            createdAt: now
          });
        }
        if (cashExpAmt > 0) {
          newTxs.unshift({
            id: uniqueId('ptx-cexp'),
            partyId: cleanPartyId,
            partyName: cleanCompanyName,
            type: adjTxType,
            amount: cashExpAmt,
            date: bill.date,
            description: `Cash Expense for Bill ${bill.billNo}${params.cashExpenseNote?.trim() ? ` (${params.cashExpenseNote.trim()})` : ''}`,
            referenceType: 'cash_payment',
            referenceId: billId,
            ledgerScope: 'local',
            billNo: bill.billNo,
            orderNo: bill.orderNo,
            exportBillId: billId,
            entryType: effEntryType,
            billAdjustmentType: 'cash_expense',
            createdAt: now
          });
        }
      }
    }

    const nextAllTxs = upsertManyById(partyTransactions, newTxs, true);
    const targetParty = hasParty ? parties.find(p => p.id === cleanPartyId) : undefined;
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    let updatedOrder: CustomerOrder | null = null;
    if (params.orderId && cleanItems && cleanItems.length > 0) {
      const linkedOrd = orders.find(o => o.id === params.orderId);
      if (linkedOrd) {
        const nextItems = (linkedOrd.items || []).map(itm => {
          const itmName = (itm.title || itm.gloveType || itm.article || '').trim().toLowerCase();
          const matchedQty = cleanItems
            .filter(bi => bi.article.toLowerCase() === itmName)
            .reduce((s, bi) => s + bi.qty, 0);
          if (matchedQty <= 0) return itm;
          const nextBilled = (Number(itm.billedQty) || 0) + matchedQty;
          const ordQty = Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
          return {
            ...itm,
            billedQty: nextBilled,
            pendingQty: Math.max(0, ordQty - nextBilled)
          };
        });
        updatedOrder = { ...linkedOrd, items: nextItems, updatedAt: now };
      }
    }

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'export_bills', billId), stripUndefined(bill));
      newTxs.forEach(tx => batch.set(doc(db!, 'party_transactions', tx.id), stripUndefined(tx)));
      if (hasParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', cleanPartyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', cleanPartyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      if (updatedOrder) {
        batch.set(doc(db, 'customer_orders', updatedOrder.id), stripUndefined({
          items: updatedOrder.items,
          updatedAt: now
        }), { merge: true });
      }
      await batch.commit();
    }

    setExportBills(prev => upsertById(prev, bill, true));
    if (newTxs.length > 0) setPartyTransactions(nextAllTxs);
    if (hasParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === cleanPartyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    if (updatedOrder) {
      setOrders(prev => prev.map(o => (o.id === updatedOrder!.id ? updatedOrder! : o)));
    }
    showToast(`Bill ${bill.billNo} saved${!hasParty ? ' (Unassigned)' : bill.orderNo ? ` & attached to ${bill.orderNo}` : ''}`);
    return bill;
  };

  const updateExportBill = async (
    billId: string,
    updates: {
      partyId?: string;
      companyName?: string;
      billNo: string;
      date: string;
      orderId?: string;
      orderNo?: string;
      entryMode?: 'automatic' | 'manual';
      entryType?: 'give' | 'take';
      ledgerScope?: 'export' | 'local';
      isPaperBill?: boolean;
      items?: Array<{
        id: string;
        article: string;
        size: string;
        unit?: string;
        rowType?: 'plus' | 'minus';
        qty: number;
        rate: number;
        grossTotal?: number;
        discount?: number;
        amount: number;
      }>;
      totalPairs: number;
      totalPlusAmount?: number;
      totalMinusAmount?: number;
      subTotal?: number;
      othersAmount?: number;
      specialDiscount?: number;
      advanceAmount?: number;
      advanceNote?: string;
      expenseAmount?: number;
      expenseNote?: string;
      cashExpenseAmount?: number;
      cashExpenseNote?: string;
      preBalanceSnapshot?: number;
      finalTotalAmount?: number;
      paidAmount?: number;
      advanceRows?: Array<{ id: string; description: string; amount: number }>;
      advanceBalanceBefore?: number;
      advanceBalanceAfter?: number;
      billAmount: number;
      description?: string;
      markPaid?: boolean;
    }
  ): Promise<ExportBill> => {
    const existing = exportBills.find(b => b.id === billId);
    if (!existing) throw new Error('Export bill not found.');
    const now = new Date().toISOString();
    const cleanItems = Array.isArray(updates.items)
      ? updates.items
          .filter(it => it && it.article.trim() && Number(it.qty) > 0)
          .map(it => {
            const q = Number(it.qty) || 0;
            const r = Number(it.rate) || 0;
            const gross = it.grossTotal !== undefined ? Number(it.grossTotal) : q * r;
            const disc = Math.max(0, Number(it.discount) || 0);
            const rowAmt = it.amount !== undefined ? Number(it.amount) : Math.max(0, gross - disc);
            return {
              id: it.id || `bi-${Math.random().toString(36).slice(2, 7)}`,
              article: it.article.trim(),
              size: (it.size || 'Standard').trim() || 'Standard',
              ...(it.unit ? { unit: it.unit.trim() } : {}),
              ...(it.rowType ? { rowType: it.rowType } : {}),
              qty: q,
              rate: r,
              ...(it.grossTotal !== undefined || disc > 0 ? { grossTotal: gross, discount: disc } : {}),
              amount: rowAmt
            };
          })
      : existing.items;
    const plusItems = cleanItems ? cleanItems.filter(it => it.rowType !== 'minus') : [];
    const minusItems = cleanItems ? cleanItems.filter(it => it.rowType === 'minus') : [];
    const nextScope: 'export' | 'local' = updates.ledgerScope || existing.ledgerScope || 'export';
    const hasPlusMinus =
      nextScope === 'local' &&
      (minusItems.length > 0 || updates.totalPlusAmount !== undefined || updates.totalMinusAmount !== undefined);
    const plusPairs = plusItems.reduce((s, it) => s + it.qty, 0);
    const minusPairs = minusItems.reduce((s, it) => s + it.qty, 0);
    const newPairs = cleanItems && cleanItems.length > 0
      ? (minusItems.length > 0 ? Math.max(0, plusPairs - minusPairs) : plusPairs)
      : (Number(updates.totalPairs) || 0);
    const computedPlusAmt = plusItems.reduce((s, it) => s + it.amount, 0);
    const computedMinusAmt = minusItems.reduce((s, it) => s + it.amount, 0);
    const itemsSum = cleanItems && cleanItems.length > 0
      ? computedPlusAmt - computedMinusAmt
      : (Number(updates.subTotal ?? updates.billAmount) || 0);

    const oldPartyId = (existing.partyId || '').trim();
    const nextPartyId = updates.partyId !== undefined ? updates.partyId.trim() : oldPartyId;
    const nextCompanyName = updates.companyName !== undefined
      ? (updates.companyName.trim() || (nextPartyId ? existing.companyName : 'Unassigned'))
      : (nextPartyId ? existing.companyName : 'Unassigned');

    const oldOrderId = (existing.orderId || '').trim();
    const nextOrderId = updates.orderId !== undefined ? updates.orderId.trim() : oldOrderId;
    const nextOrderNo = updates.orderNo !== undefined ? updates.orderNo.trim() : (existing.orderNo || '');

    const oldType: 'give' | 'take' = existing.entryType === 'give' ? 'give' : 'take';
    const nextType: 'give' | 'take' = (updates.entryType || oldType) === 'give' ? 'give' : 'take';
    const isLocalPaperUpdate = nextScope === 'local' && Boolean(
      updates.isPaperBill ||
      existing.isPaperBill ||
      updates.othersAmount !== undefined ||
      updates.specialDiscount !== undefined ||
      updates.advanceAmount !== undefined ||
      updates.advanceRows !== undefined ||
      (existing.advanceRows && existing.advanceRows.length > 0) ||
      updates.expenseAmount !== undefined ||
      updates.cashExpenseAmount !== undefined ||
      updates.paidAmount !== undefined
    );
    const nextOthersAmt = isLocalPaperUpdate
      ? Math.max(0, Number(updates.othersAmount ?? existing.othersAmount) || 0)
      : existing.othersAmount;
    const nextSpecDiscAmt = isLocalPaperUpdate
      ? Math.max(0, Number(updates.specialDiscount ?? existing.specialDiscount) || 0)
      : existing.specialDiscount;
    const rawNewAmount = isLocalPaperUpdate
      ? itemsSum + (nextOthersAmt || 0) - (nextSpecDiscAmt || 0)
      : (cleanItems && cleanItems.length > 0 ? itemsSum : (Number(updates.billAmount) || 0));
    const newAmount = hasPlusMinus ? rawNewAmount : Math.max(0, rawNewAmount);
    const hasPositivePlusOrMinus = hasPlusMinus && (computedPlusAmt > 0 || computedMinusAmt > 0);
    if (!updates.billNo.trim() || (!hasPositivePlusOrMinus && newAmount <= 0)) {
      throw new Error('Bill No and positive Bill Amount are required.');
    }

    const nextAdvAmt = isLocalPaperUpdate ? Math.max(0, Number(updates.advanceAmount ?? existing.advanceAmount) || 0) : existing.advanceAmount;
    const nextAdvNote = isLocalPaperUpdate ? (updates.advanceNote !== undefined ? updates.advanceNote.trim() || undefined : existing.advanceNote) : existing.advanceNote;
    const nextExpAmt = isLocalPaperUpdate ? Math.max(0, Number(updates.expenseAmount ?? existing.expenseAmount) || 0) : existing.expenseAmount;
    const nextExpNote = isLocalPaperUpdate ? (updates.expenseNote !== undefined ? updates.expenseNote.trim() || undefined : existing.expenseNote) : existing.expenseNote;
    const nextCashExpAmt = isLocalPaperUpdate ? Math.max(0, Number(updates.cashExpenseAmount ?? existing.cashExpenseAmount) || 0) : existing.cashExpenseAmount;
    const nextCashExpNote = isLocalPaperUpdate ? (updates.cashExpenseNote !== undefined ? updates.cashExpenseNote.trim() || undefined : existing.cashExpenseNote) : existing.cashExpenseNote;

    const nextPaidAmount =
      updates.markPaid !== undefined
        ? (updates.markPaid ? newAmount : 0)
        : (isLocalPaperUpdate && updates.paidAmount !== undefined
            ? Math.max(0, Number(updates.paidAmount) || 0)
            : (Number(existing.paidAmount) || 0));
    const totalSettled = nextPaidAmount + (nextAdvAmt || 0) + (nextExpAmt || 0) + (nextCashExpAmt || 0);
    const nextStatus: 'paid' | 'unpaid' =
      updates.markPaid !== undefined
        ? (updates.markPaid ? 'paid' : 'unpaid')
        : (totalSettled >= newAmount ? 'paid' : 'unpaid');

    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '');

    // Stock return when unassigning/moving a linked Order bill to No Order / Unassigned
    const deletedDeliveryIdsLocal = new Set<string>();
    const updatedDeliveryMap = new Map<string, Partial<DeliveryHistoryEntry>>();
    const addedDeliveries: DeliveryHistoryEntry[] = [];
    const returnedToStockEntries: Array<{ article: string; size: string; qty: number; date: string }> = [];
    const stockDeltaByItemKey = new Map<string, { article: string; size: string; delta: number }>();

    let nextStockReturnedOnUnassign = existing.stockReturnedOnUnassign;

    if (oldOrderId && !nextOrderId && cleanItems && cleanItems.length > 0) {
      // Moving Bill to No Order / Unassigned: deduct delivered qty from order deliveries & return Pairs to Stock
      const remainingToReturn = cleanItems.map(it => ({
        article: it.article,
        size: it.size || 'Standard',
        rem: Math.abs(Number(it.qty) || 0)
      }));
      const orderDeliveries = deliveryHistory
        .filter(d => d.orderId === oldOrderId || d.customerOrderId === oldOrderId)
        .sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));

      for (const remEntry of remainingToReturn) {
        if (remEntry.rem <= 0) continue;
        for (const del of orderDeliveries) {
          if (remEntry.rem <= 0) break;
          if (deletedDeliveryIdsLocal.has(del.id)) continue;
          const delArt = normArt(del.article || '');
          const delSz = normSz(del.size || 'Standard');
          if (delArt !== normArt(remEntry.article)) continue;
          if (delSz !== normSz(remEntry.size) && remEntry.size !== 'Standard') continue;
          const curDelQty = Number((updatedDeliveryMap.get(del.id)?.quantity ?? del.quantity) || 0);
          if (curDelQty <= 0) continue;
          const take = Math.min(curDelQty, remEntry.rem);
          const nextDelQty = curDelQty - take;
          remEntry.rem -= take;
          if (nextDelQty <= 0) {
            deletedDeliveryIdsLocal.add(del.id);
          } else {
            updatedDeliveryMap.set(del.id, { quantity: nextDelQty });
          }
          returnedToStockEntries.push({
            article: remEntry.article,
            size: remEntry.size,
            qty: take,
            date: updates.date || existing.date
          });
          const skKey = toStockManagementDocId(remEntry.article, remEntry.size, activeCompanyIdRef.current);
          const prevDelta = stockDeltaByItemKey.get(skKey);
          stockDeltaByItemKey.set(skKey, {
            article: remEntry.article,
            size: remEntry.size,
            delta: (prevDelta?.delta || 0) + take
          });
        }
      }
      if (returnedToStockEntries.length > 0) {
        nextStockReturnedOnUnassign = returnedToStockEntries;
      }
    } else if (!oldOrderId && nextOrderId && existing.stockReturnedOnUnassign && existing.stockReturnedOnUnassign.length > 0) {
      // Re-assigning a previously unassigned bill back to a Party & Order: re-deduct stock & re-create order deliveries
      existing.stockReturnedOnUnassign.forEach(ret => {
        if (!ret || ret.qty <= 0) return;
        const delId = uniqueId('del-reasg');
        addedDeliveries.push({
          id: delId,
          orderId: nextOrderId,
          customerOrderId: nextOrderId,
          orderNo: nextOrderNo,
          date: updates.date || ret.date || existing.date,
          deliveryDate: updates.date || ret.date || existing.date,
          customerName: nextCompanyName,
          partyName: nextCompanyName,
          article: ret.article,
          size: ret.size,
          quantity: ret.qty,
          billNo: updates.billNo.trim(),
          createdAt: now
        });
        const skKey = toStockManagementDocId(ret.article, ret.size, activeCompanyIdRef.current);
        const prevDelta = stockDeltaByItemKey.get(skKey);
        stockDeltaByItemKey.set(skKey, {
          article: ret.article,
          size: ret.size,
          delta: (prevDelta?.delta || 0) - ret.qty
        });
      });
      nextStockReturnedOnUnassign = [];
    }

    const cleanAdvanceRows = nextScope === 'local' && updates.advanceRows !== undefined
      ? updates.advanceRows
          .filter(r => r && (r.description.trim() || Number(r.amount) > 0))
          .map(r => ({
            id: r.id || `adv-${Math.random().toString(36).slice(2, 7)}`,
            description: r.description.trim() || 'Advance',
            amount: Math.max(0, Number(r.amount) || 0)
          }))
      : existing.advanceRows;
    const totalAdvanceRowsAmt = cleanAdvanceRows ? cleanAdvanceRows.reduce((s, r) => s + r.amount, 0) : 0;
    const baseAdvAmt =
      updates.advanceRows !== undefined && updates.advanceAmount === undefined
        ? totalAdvanceRowsAmt
        : Number(nextAdvAmt) || 0;
    const effectiveNextAdvAmt = Math.max(baseAdvAmt, totalAdvanceRowsAmt);

    const updatedBill: ExportBill = {
      ...existing,
      partyId: nextPartyId,
      companyName: nextCompanyName,
      billNo: updates.billNo.trim(),
      date: updates.date || existing.date,
      orderId: nextOrderId,
      orderNo: nextOrderNo,
      entryMode: updates.entryMode || existing.entryMode || 'manual',
      entryType: nextType,
      ledgerScope: nextScope,
      ...(isLocalPaperUpdate ? {
        isPaperBill: Boolean(updates.isPaperBill ?? existing.isPaperBill),
        subTotal: itemsSum,
        othersAmount: nextOthersAmt || 0,
        specialDiscount: nextSpecDiscAmt || 0,
        advanceAmount: effectiveNextAdvAmt,
        advanceNote: nextAdvNote,
        expenseAmount: nextExpAmt || 0,
        expenseNote: nextExpNote,
        cashExpenseAmount: nextCashExpAmt || 0,
        cashExpenseNote: nextCashExpNote,
        ...(updates.preBalanceSnapshot !== undefined ? { preBalanceSnapshot: updates.preBalanceSnapshot } : {})
      } : {}),
      ...(nextScope === 'local' && (hasPlusMinus || updates.preBalanceSnapshot !== undefined || updates.finalTotalAmount !== undefined || cleanAdvanceRows !== undefined) ? {
        totalPlusAmount: updates.totalPlusAmount ?? computedPlusAmt,
        totalMinusAmount: updates.totalMinusAmount ?? computedMinusAmt,
        ...(cleanAdvanceRows !== undefined ? { advanceRows: cleanAdvanceRows, advanceAmount: effectiveNextAdvAmt } : {}),
        ...(updates.advanceBalanceBefore !== undefined ? { advanceBalanceBefore: Number(updates.advanceBalanceBefore) || 0 } : {}),
        ...(updates.advanceBalanceAfter !== undefined ? { advanceBalanceAfter: Number(updates.advanceBalanceAfter) || 0 } : {}),
        ...(updates.preBalanceSnapshot !== undefined ? { preBalanceSnapshot: updates.preBalanceSnapshot } : {}),
        ...(updates.finalTotalAmount !== undefined ? { finalTotalAmount: updates.finalTotalAmount } : {})
      } : {}),
      items: cleanItems,
      totalPairs: newPairs,
      billAmount: newAmount,
      paidAmount: nextPaidAmount,
      status: nextStatus,
      stockReturnedOnUnassign: nextStockReturnedOnUnassign,
      description: updates.description !== undefined ? updates.description.trim() : existing.description,
      updatedAt: now
    };

    const linkedTxs = partyTransactions.filter(t => t.exportBillId === billId || t.referenceId === billId);
    const linkedBillTx = linkedTxs.find(
      t => t.referenceType === 'export_bill' || (t.referenceType !== 'cash_payment' && t.type === (oldType === 'give' ? 'credit' : 'debit'))
    );
    const linkedPaymentTxs = linkedTxs.filter(
      t => t.id !== linkedBillTx?.id && t.referenceType === 'cash_payment' && !t.billAdjustmentType
    );

    const txsToDelete: string[] = [];
    const txsToUpsert: PartyTransaction[] = [];

    if (!nextPartyId) {
      linkedTxs.forEach(t => txsToDelete.push(t.id));
    } else {
      linkedTxs.forEach(t => {
        if (linkedBillTx && t.id === linkedBillTx.id) {
          const nextMainTxType: 'credit' | 'debit' =
            newAmount < 0
              ? (nextType === 'give' ? 'debit' : 'credit')
              : (nextType === 'give' ? 'credit' : 'debit');
          txsToUpsert.push({
            ...t,
            partyId: nextPartyId,
            partyName: nextCompanyName,
            type: nextMainTxType,
            entryType: nextType,
            ledgerScope: nextScope,
            amount: Math.abs(newAmount),
            date: updatedBill.date,
            billNo: updatedBill.billNo,
            orderNo: updatedBill.orderNo || '',
            totalPairs: newPairs,
            description: updatedBill.description || `Bill ${updatedBill.billNo}`
          });
        } else if (t.referenceType === 'cash_payment' && !t.billAdjustmentType) {
          if (updates.markPaid === false || (isLocalPaperUpdate && updates.paidAmount !== undefined && nextPaidAmount <= 0)) {
            txsToDelete.push(t.id);
          } else if (updates.markPaid === true || (isLocalPaperUpdate && updates.paidAmount !== undefined && nextPaidAmount > 0)) {
            if (linkedPaymentTxs[0] && t.id === linkedPaymentTxs[0].id) {
              txsToUpsert.push({
                ...t,
                partyId: nextPartyId,
                partyName: nextCompanyName,
                type: nextType === 'give' ? 'debit' : 'credit',
                entryType: nextType,
                ledgerScope: nextScope,
                amount: nextPaidAmount,
                date: updatedBill.date,
                billNo: updatedBill.billNo,
                orderNo: updatedBill.orderNo || '',
                description: `${nextType === 'give' ? 'Payment Given' : 'Payment Received'} - ${updatedBill.billNo}`
              });
            } else {
              txsToDelete.push(t.id);
            }
          } else {
            txsToUpsert.push({
              ...t,
              partyId: nextPartyId,
              partyName: nextCompanyName,
              ledgerScope: nextScope,
              billNo: updatedBill.billNo,
              orderNo: updatedBill.orderNo || ''
            });
          }
        } else if (!t.billAdjustmentType) {
          txsToUpsert.push({
            ...t,
            partyId: nextPartyId,
            partyName: nextCompanyName,
            ledgerScope: nextScope,
            billNo: updatedBill.billNo,
            orderNo: updatedBill.orderNo || ''
          });
        }
      });
      if (!linkedBillTx) {
        txsToUpsert.push({
          id: uniqueId('ptx-exb'),
          partyId: nextPartyId,
          partyName: nextCompanyName,
          type: nextType === 'give' ? 'credit' : 'debit',
          amount: newAmount,
          date: updatedBill.date,
          description: updatedBill.description || `Bill ${updatedBill.billNo}`,
          referenceType: 'export_bill',
          referenceId: billId,
          ledgerScope: nextScope,
          billNo: updatedBill.billNo,
          orderNo: updatedBill.orderNo || '',
          totalPairs: newPairs,
          exportBillId: billId,
          entryType: nextType,
          createdAt: now
        });
      }
      if ((updates.markPaid === true || (isLocalPaperUpdate && nextPaidAmount > 0)) && linkedPaymentTxs.length === 0) {
        txsToUpsert.push({
          id: uniqueId('ptx-exp'),
          partyId: nextPartyId,
          partyName: nextCompanyName,
          type: nextType === 'give' ? 'debit' : 'credit',
          amount: nextPaidAmount,
          date: updatedBill.date,
          description: `${nextType === 'give' ? 'Payment Given' : 'Payment Received'} - ${updatedBill.billNo}`,
          referenceType: 'cash_payment',
          referenceId: billId,
          ledgerScope: nextScope,
          billNo: updatedBill.billNo,
          orderNo: updatedBill.orderNo || '',
          exportBillId: billId,
          entryType: nextType,
          createdAt: now
        });
      }

      if (isLocalPaperUpdate) {
        const adjSpecs: Array<{
          key: 'advance' | 'expense' | 'cash_expense';
          amt: number;
          note?: string;
          label: string;
        }> = [
          { key: 'advance', amt: effectiveNextAdvAmt || 0, note: nextAdvNote, label: `Advance Payment for Bill ${updatedBill.billNo}` },
          { key: 'expense', amt: nextExpAmt || 0, note: nextExpNote, label: `Expense for Bill ${updatedBill.billNo}` },
          { key: 'cash_expense', amt: nextCashExpAmt || 0, note: nextCashExpNote, label: `Cash Expense for Bill ${updatedBill.billNo}` }
        ];
        adjSpecs.forEach(spec => {
          const existingAdj = linkedTxs.find(t => t.billAdjustmentType === spec.key);
          if (spec.amt > 0) {
            txsToUpsert.push({
              ...(existingAdj || {
                id: uniqueId(`ptx-${spec.key.slice(0, 4)}`),
                referenceType: 'cash_payment' as const,
                referenceId: billId,
                exportBillId: billId,
                billAdjustmentType: spec.key,
                createdAt: now
              }),
              partyId: nextPartyId,
              partyName: nextCompanyName,
              type: nextType === 'give' ? 'debit' : 'credit',
              amount: spec.amt,
              date: updatedBill.date,
              description: `${spec.label}${spec.note ? ` (${spec.note})` : ''}`,
              ledgerScope: 'local',
              billNo: updatedBill.billNo,
              orderNo: updatedBill.orderNo || '',
              entryType: nextType
            });
          } else if (existingAdj) {
            txsToDelete.push(existingAdj.id);
          }
        });
      }
    }

    const delTxSet = new Set(txsToDelete);
    const nextAllTxs = upsertManyById(
      partyTransactions.filter(t => !delTxSet.has(t.id)),
      txsToUpsert,
      true
    );

    const affectedPartyIds = Array.from(new Set([oldPartyId, nextPartyId].filter(Boolean)));
    const nextBalances = new Map<string, number>();
    affectedPartyIds.forEach(pId => {
      const p = parties.find(pt => pt.id === pId);
      if (p) nextBalances.set(pId, computePartyBalanceFromLedger(p, nextAllTxs));
    });

    // Sync Order billedQty + totalDelivered for oldOrderId and nextOrderId
    const nextOrdersToUpdate = new Map<string, CustomerOrder>();
    const recomputeOrderFromBills = (ordId: string, billsList: ExportBill[], delList: DeliveryHistoryEntry[]) => {
      const ord = orders.find(o => o.id === ordId);
      if (!ord) return;
      const ordBills = billsList.filter(b => b.orderId === ordId && !b.isCancelled);
      const ordTotalDel = delList
        .filter(d => d.orderId === ordId || d.customerOrderId === ordId)
        .reduce((s, d) => s + (Number(d.quantity) || 0), 0);
      const nextItems = (ord.items || []).map(itm => {
        const itmName = normArt(itm.title || itm.gloveType || itm.article || '');
        const billed = ordBills.reduce((s, b) => {
          const itemSum = (b.items || [])
            .filter(bi => normArt(bi.article) === itmName)
            .reduce((ss, bi) => ss + (Number(bi.qty) || 0), 0);
          return s + itemSum;
        }, 0);
        const ordQty = Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
        return {
          ...itm,
          billedQty: billed,
          pendingQty: Math.max(0, ordQty - billed)
        };
      });
      nextOrdersToUpdate.set(ordId, {
        ...ord,
        items: nextItems,
        totalDelivered: ordTotalDel,
        remaining: Math.max(0, (Number(ord.totalPairs) || 0) - ordTotalDel),
        updatedAt: now
      });
    };

    const nextBillsList = exportBills.map(b => (b.id === billId ? updatedBill : b));
    const nextDeliveryList = [
      ...addedDeliveries,
      ...deliveryHistory
        .filter(d => !deletedDeliveryIdsLocal.has(d.id))
        .map(d => (updatedDeliveryMap.has(d.id) ? { ...d, ...updatedDeliveryMap.get(d.id)! } : d))
    ];
    if (oldOrderId) recomputeOrderFromBills(oldOrderId, nextBillsList, nextDeliveryList);
    if (nextOrderId && nextOrderId !== oldOrderId) recomputeOrderFromBills(nextOrderId, nextBillsList, nextDeliveryList);

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'export_bills', billId), stripUndefined(updatedBill), { merge: true });
      txsToDelete.forEach(tId => batch.delete(doc(db!, 'party_transactions', tId)));
      txsToUpsert.forEach(t => batch.set(doc(db!, 'party_transactions', t.id), stripUndefined(t), { merge: true }));
      for (const [pId, bal] of nextBalances.entries()) {
        const pSnap = await getDoc(doc(db, 'parties', pId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', pId), { currentBalance: bal, updatedAt: now });
        }
      }
      deletedDeliveryIdsLocal.forEach(dId => batch.delete(doc(db!, 'stock_delivery_history', dId)));
      updatedDeliveryMap.forEach((patch, dId) => batch.update(doc(db!, 'stock_delivery_history', dId), stripUndefined(patch)));
      addedDeliveries.forEach(d => batch.set(doc(db!, 'stock_delivery_history', d.id), stripUndefined(d)));
      for (const [skId, info] of stockDeltaByItemKey.entries()) {
        if (info.delta === 0) continue;
        const smRef = doc(db, 'stock_management', skId);
        const smSnap = await getDoc(smRef);
        if (smSnap.exists()) {
          const sData = smSnap.data();
          const nextBal = Math.max(0, (Number(sData.balance) || 0) + info.delta);
          const nextDel = Math.max(0, (Number(sData.totalDelivered) || 0) - info.delta);
          batch.update(smRef, { balance: nextBal, totalDelivered: nextDel, updatedAt: now });
        } else if (info.delta > 0) {
          batch.set(smRef, stripUndefined({
            article: info.article,
            articleName: info.article,
            size: info.size,
            qty: info.delta,
            totalStock: info.delta,
            totalCuttingReceived: info.delta,
            totalDelivered: 0,
            balance: info.delta,
            updatedAt: now
          }), { merge: true });
        }
        const artDocId = toStockArticleDocId(info.article, activeCompanyIdRef.current);
        const artRef = doc(db, 'article_stock', artDocId);
        const artSnap = await getDoc(artRef);
        if (artSnap.exists()) {
          const aData = artSnap.data();
          batch.update(artRef, {
            totalAvailable: Math.max(0, (Number(aData.totalAvailable) || 0) + info.delta),
            totalDelivered: Math.max(0, (Number(aData.totalDelivered) || 0) - info.delta)
          });
        }
      }
      nextOrdersToUpdate.forEach((ord, oId) => {
        batch.set(doc(db!, 'customer_orders', oId), stripUndefined({
          items: ord.items,
          totalDelivered: ord.totalDelivered,
          remaining: ord.remaining,
          updatedAt: now
        }), { merge: true });
      });
      await batch.commit();
    }

    setExportBills(nextBillsList);
    setPartyTransactions(nextAllTxs);
    if (nextBalances.size > 0) {
      setParties(prev =>
        prev.map(p => (nextBalances.has(p.id) ? { ...p, currentBalance: nextBalances.get(p.id)!, updatedAt: now } : p))
      );
    }
    if (deletedDeliveryIdsLocal.size > 0 || updatedDeliveryMap.size > 0 || addedDeliveries.length > 0) {
      setDeliveryHistory(nextDeliveryList);
    }
    if (stockDeltaByItemKey.size > 0) {
      setStockManagement(prev =>
        prev.map(s => {
          const info = stockDeltaByItemKey.get(s.id);
          if (!info) return s;
          return {
            ...s,
            balance: Math.max(0, (Number(s.balance) || 0) + info.delta),
            totalDelivered: Math.max(0, (Number(s.totalDelivered) || 0) - info.delta),
            updatedAt: now
          };
        })
      );
      setArticleStock(prev =>
        prev.map(a => {
          const matchingDeltas = Array.from(stockDeltaByItemKey.values()).filter(
            x => toStockArticleDocId(x.article, activeCompanyIdRef.current) === a.id || normalizeStockDocumentId(x.article) === normalizeStockDocumentId(a.articleName)
          );
          if (matchingDeltas.length === 0) return a;
          const sumDelta = matchingDeltas.reduce((s, x) => s + x.delta, 0);
          return {
            ...a,
            totalAvailable: Math.max(0, (Number(a.totalAvailable) || 0) + sumDelta),
            totalDelivered: Math.max(0, (Number(a.totalDelivered) || 0) - sumDelta)
          };
        })
      );
    }
    if (nextOrdersToUpdate.size > 0) {
      setOrders(prev => prev.map(o => nextOrdersToUpdate.get(o.id) || o));
    }
    showToast(`Bill ${updatedBill.billNo} updated`);
    return updatedBill;
  };

  const deleteExportBill = async (billId: string): Promise<void> => {
    assertCanDelete();
    const existing = exportBills.find(b => b.id === billId);
    if (!existing) throw new Error('Export bill not found.');
    const now = new Date().toISOString();
    const linkedTxs = partyTransactions.filter(
      t => t.exportBillId === billId || t.referenceId === billId
    );
    const linkedTxIds = new Set(linkedTxs.map(t => t.id));
    const nextAllTxs = partyTransactions.filter(t => !linkedTxIds.has(t.id));
    const existingParty = existing.partyId ? parties.find(p => p.id === existing.partyId) : undefined;
    const computedBal = existingParty ? computePartyBalanceFromLedger(existingParty, nextAllTxs) : undefined;

    let updatedOrder: CustomerOrder | null = null;
    if (existing.orderId && existing.items && existing.items.length > 0) {
      const linkedOrd = orders.find(o => o.id === existing.orderId);
      if (linkedOrd) {
        const nextItems = (linkedOrd.items || []).map(itm => {
          const itmName = (itm.title || itm.gloveType || itm.article || '').trim().toLowerCase();
          const matchedQty = existing.items!
            .filter(bi => bi.article.trim().toLowerCase() === itmName)
            .reduce((s, bi) => s + (Number(bi.qty) || 0), 0);
          if (matchedQty <= 0) return itm;
          const nextBilled = Math.max(0, (Number(itm.billedQty) || 0) - matchedQty);
          const ordQty = Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
          return {
            ...itm,
            billedQty: nextBilled,
            pendingQty: Math.max(0, ordQty - nextBilled)
          };
        });
        updatedOrder = { ...linkedOrd, items: nextItems, updatedAt: now };
      }
    }

    if (db) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'export_bills', billId));
      linkedTxs.forEach(t => batch.delete(doc(db!, 'party_transactions', t.id)));
      if (existing.partyId && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', existing.partyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', existing.partyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      if (updatedOrder) {
        batch.set(doc(db, 'customer_orders', updatedOrder.id), stripUndefined({
          items: updatedOrder.items,
          updatedAt: now
        }), { merge: true });
      }
      await batch.commit();
    }

    setExportBills(prev => prev.filter(b => b.id !== billId));
    setPartyTransactions(nextAllTxs);
    if (existing.partyId && computedBal !== undefined) {
      setParties(prev => prev.map(p =>
        p.id === existing.partyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p
      ));
    }
    if (updatedOrder) {
      setOrders(prev => prev.map(o => (o.id === updatedOrder!.id ? updatedOrder! : o)));
    }
    showToast(`Bill ${existing.billNo} deleted & ledger synced`);
  };

  const cancelExportBillsInternal = async (
    billIds: string[],
    reason?: string,
    options?: { silent?: boolean; alsoZeroDelivery?: boolean }
  ): Promise<ExportBill[]> => {
    const uniqueBillIds = Array.from(new Set(billIds.filter(Boolean)));
    if (uniqueBillIds.length === 0) return [];
    const targets = exportBills.filter(b => uniqueBillIds.includes(b.id) && !b.isCancelled);
    if (targets.length === 0) return [];

    const now = new Date().toISOString();
    const cleanReason = (reason || 'Delivery Deleted by User - Delivered by Mistake').trim();
    const cancelNote = 'DELIVERY CANCELLED - GOODS NOT DELIVERED';
    const targetIdSet = new Set(targets.map(t => t.id));

    const updatedBillsMap = new Map<string, ExportBill>();
    targets.forEach(b => {
      const origAmount = Number(b.originalBillAmount ?? b.billAmount) || 0;
      const origPairs = Number(b.originalTotalPairs ?? b.totalPairs) || 0;
      const origPaid = Number(b.originalPaidAmount ?? b.paidAmount) || 0;
      updatedBillsMap.set(b.id, {
        ...b,
        isCancelled: true,
        cancelledAt: now,
        cancelReason: cleanReason,
        cancelledNote: cancelNote,
        originalBillAmount: origAmount,
        originalTotalPairs: origPairs,
        originalPaidAmount: origPaid,
        billAmount: 0,
        totalPairs: 0,
        paidAmount: 0,
        status: 'unpaid',
        isDispatched: false,
        dispatchedOn: '',
        updatedAt: now
      });
    });

    const nextBillsList = exportBills.map(b => updatedBillsMap.get(b.id) || b);
    const linkedTxs = partyTransactions.filter(
      t => (t.exportBillId && targetIdSet.has(t.exportBillId)) || (t.referenceId && targetIdSet.has(t.referenceId))
    );
    const linkedTxIdSet = new Set(linkedTxs.map(t => t.id));
    const nextAllTxs = partyTransactions.filter(t => !linkedTxIdSet.has(t.id));

    const affectedPartyIds = Array.from(
      new Set([
        ...targets.map(t => t.partyId).filter(Boolean),
        ...linkedTxs.map(t => t.partyId).filter(Boolean)
      ])
    );
    const nextBalances = new Map<string, number>();
    affectedPartyIds.forEach(pId => {
      const p = parties.find(pt => pt.id === pId);
      if (p) nextBalances.set(pId, computePartyBalanceFromLedger(p, nextAllTxs));
    });

    // If manually cancelled via "Mark Delivery as Cancelled" -> also remove/reduce linked deliveries & restore stock
    const removedDeliveryIds = new Set<string>();
    const reducedDeliveriesMap = new Map<string, number>(); // deliveryId -> newQuantity (> 0)
    const removedDispatchIds = new Set<string>();
    const removedOrderHistoryKeys: Array<{ orderId: string; historyId: string }> = [];
    const stockRestores = new Map<string, { qty: number; removedIds: Set<string> }>();
    const articleRestores = new Map<string, { qty: number; removedIds: Set<string>; reduced: Map<string, number> }>();
    const orderDeliveryReduction = new Map<string, number>();

    if (options?.alsoZeroDelivery) {
      const normA = (s?: string) => (s || '').trim().toLowerCase();
      const normS = (s?: string) => (s || '').trim().replace(/^size\s*/i, '').trim().toLowerCase();
      const availQtyByDel = new Map<string, number>();
      deliveryHistory.forEach(d => {
        if (!d.article || !d.article.includes(',')) {
          availQtyByDel.set(d.id, Number(d.quantity) || 0);
        }
      });

      const consumeDelivery = (d: DeliveryHistoryEntry, take: number) => {
        if (take <= 0) return;
        const curAvail = availQtyByDel.get(d.id) ?? (Number(d.quantity) || 0);
        const actualTake = Math.min(curAvail, take);
        if (actualTake <= 0) return;
        const rem = curAvail - actualTake;
        availQtyByDel.set(d.id, rem);

        const art = (d.article || '').trim();
        const sz = (d.size || 'Standard').trim();
        const stkId = d.linkedStockId || (art ? toStockManagementDocId(art, sz, activeCompanyIdRef.current) : '');
        if (stkId) {
          const sr = stockRestores.get(stkId) || { qty: 0, removedIds: new Set<string>() };
          sr.qty += actualTake;
          if (rem <= 0) sr.removedIds.add(d.id);
          stockRestores.set(stkId, sr);
        }
        if (art) {
          const artId = toStockArticleDocId(art, activeCompanyIdRef.current);
          const ar = articleRestores.get(artId) || { qty: 0, removedIds: new Set<string>(), reduced: new Map<string, number>() };
          ar.qty += actualTake;
          if (rem <= 0) ar.removedIds.add(d.id);
          else ar.reduced.set(d.id, rem);
          articleRestores.set(artId, ar);
        }
        const oId = d.orderId || d.customerOrderId || '';
        if (oId) {
          orderDeliveryReduction.set(oId, (orderDeliveryReduction.get(oId) || 0) + actualTake);
        }
        if (rem <= 0) {
          removedDeliveryIds.add(d.id);
          reducedDeliveriesMap.delete(d.id);
          if (d.dispatchHistoryId) removedDispatchIds.add(d.dispatchHistoryId);
          removedDispatchIds.add(d.id);
          if (d.orderHistoryId && oId) {
            removedOrderHistoryKeys.push({ orderId: oId, historyId: d.orderHistoryId });
          }
        } else {
          reducedDeliveriesMap.set(d.id, rem);
        }
      };

      targets.forEach(bill => {
        const linkedIds = bill.linkedDeliveryIds || [];
        if (linkedIds.length > 0) {
          deliveryHistory
            .filter(d => linkedIds.includes(d.id))
            .forEach(d => consumeDelivery(d, availQtyByDel.get(d.id) ?? (Number(d.quantity) || 0)));
          return;
        }
        if (!bill.orderId) return;
        const origPairs = Number(bill.originalTotalPairs ?? bill.totalPairs) || 0;
        if (origPairs <= 0) return;

        const ordDeliveries = deliveryHistory
          .filter(d => (d.orderId === bill.orderId || d.customerOrderId === bill.orderId) && (!d.article || !d.article.includes(',')))
          .slice()
          .sort((a, b) => (b.date || b.createdAt || '').localeCompare(a.date || a.createdAt || ''));

        if (bill.items && bill.items.length > 0) {
          bill.items.forEach(bi => {
            let need = Number(bi.qty) || 0;
            if (need <= 0) return;
            const bArt = normA(bi.article);
            const bSz = normS(bi.size);
            ordDeliveries.forEach(d => {
              if (need <= 0) return;
              const avail = availQtyByDel.get(d.id) ?? 0;
              if (avail <= 0) return;
              const artMatch = !bArt || normA(d.article) === bArt;
              const szMatch = !bSz || bSz === 'standard' || normS(d.size) === bSz;
              if (artMatch && szMatch) {
                const take = Math.min(need, avail);
                consumeDelivery(d, take);
                need -= take;
              }
            });
          });
        } else {
          let need = origPairs;
          ordDeliveries.forEach(d => {
            if (need <= 0) return;
            const avail = availQtyByDel.get(d.id) ?? 0;
            if (avail <= 0) return;
            const take = Math.min(need, avail);
            consumeDelivery(d, take);
            need -= take;
          });
        }
      });
    }

    if (removedDeliveryIds.size > 0) {
      await markDeliveriesDeleted(Array.from(removedDeliveryIds));
    }

    const affectedOrderIds = Array.from(
      new Set([
        ...targets.map(t => t.orderId || '').filter(Boolean),
        ...Array.from(orderDeliveryReduction.keys())
      ])
    );
    const nextOrdersMap = new Map<string, CustomerOrder>();
    const normArt = (s: string) => (s || '').trim().toLowerCase();
    affectedOrderIds.forEach(ordId => {
      const ord = orders.find(o => o.id === ordId);
      if (!ord) return;
      const remainingOrdBills = nextBillsList.filter(b => b.orderId === ordId && !b.isCancelled);
      const nextItems = (ord.items || []).map(itm => {
        const itmName = normArt(itm.title || itm.gloveType || itm.article || '');
        const billed = remainingOrdBills.reduce((s, b) => {
          const itemSum = (b.items || [])
            .filter(bi => normArt(bi.article) === itmName)
            .reduce((ss, bi) => ss + (Number(bi.qty) || 0), 0);
          return s + itemSum;
        }, 0);
        const ordQty = Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
        return {
          ...itm,
          billedQty: billed,
          pendingQty: Math.max(0, ordQty - billed)
        };
      });
      const reducedQty = orderDeliveryReduction.get(ordId) || 0;
      const nextDelivered = Math.max(0, (Number(ord.totalDelivered) || 0) - reducedQty);
      const totalOrderPairs = ord.totalPairs || ord.totalQty || 0;
      const nextStatus: CustomerOrder['status'] =
        reducedQty > 0
          ? (nextDelivered <= 0 ? 'Pending' : nextDelivered < totalOrderPairs ? 'Partial-Billed' : ord.status)
          : ord.status;
      nextOrdersMap.set(ordId, {
        ...ord,
        items: nextItems,
        totalDelivered: reducedQty > 0 ? nextDelivered : ord.totalDelivered,
        remaining: reducedQty > 0 ? Math.max(0, totalOrderPairs - nextDelivered) : ord.remaining,
        status: nextStatus,
        updatedAt: now
      });
    });

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      updatedBillsMap.forEach((ub, bId) => {
        ops.push(b => b.set(doc(db!, 'export_bills', bId), stripUndefined(ub), { merge: true }));
      });
      linkedTxs.forEach(t => {
        ops.push(b => b.delete(doc(db!, 'party_transactions', t.id)));
      });
      for (const [pId, bal] of nextBalances.entries()) {
        const pSnap = await getDoc(doc(db, 'parties', pId));
        if (pSnap.exists()) {
          ops.push(b => b.update(doc(db!, 'parties', pId), { currentBalance: bal, updatedAt: now }));
        }
      }
      nextOrdersMap.forEach((ord, ordId) => {
        const reducedQty = orderDeliveryReduction.get(ordId) || 0;
        const payload: Record<string, any> = { items: ord.items, updatedAt: now };
        if (reducedQty > 0) {
          payload.totalDelivered = ord.totalDelivered;
          payload.remaining = ord.remaining;
          payload.dispatchedPairs = ord.totalDelivered;
          payload.status = ord.status;
        }
        ops.push(b => b.set(doc(db!, 'customer_orders', ordId), stripUndefined(payload), { merge: true }));
      });
      removedDeliveryIds.forEach(dId => {
        ops.push(b => b.delete(doc(db!, 'stock_delivery_history', dId)));
      });
      reducedDeliveriesMap.forEach((newQty, dId) => {
        ops.push(b => b.update(doc(db!, 'stock_delivery_history', dId), { quantity: newQty }));
      });
      removedDispatchIds.forEach(dhId => {
        ops.push(b => b.delete(doc(db!, 'order_dispatch_history', dhId)));
      });
      removedOrderHistoryKeys.forEach(({ orderId: oId, historyId }) => {
        ops.push(b => b.delete(doc(db!, 'customer_orders', oId, 'order_history', historyId)));
      });
      for (const [stkId, agg] of stockRestores.entries()) {
        const existingStk = stockManagement.find(s => s.id === stkId);
        if (existingStk) {
          ops.push(b =>
            b.update(doc(db!, 'stock_management', stkId), {
              totalDelivered: Math.max(0, (Number(existingStk.totalDelivered) || 0) - agg.qty),
              balance: (Number(existingStk.balance) || 0) + agg.qty,
              deliveryIds: (existingStk.deliveryIds || []).filter(did => !agg.removedIds.has(did)),
              updatedAt: now
            })
          );
        }
      }
      for (const [artId, agg] of articleRestores.entries()) {
        const existingArt = articleStock.find(a => a.id === artId || toStockArticleDocId(a.articleName, activeCompanyIdRef.current) === artId);
        if (existingArt) {
          const nextHist = (existingArt.deliveryHistory || [])
            .filter(h => !h.deliveryId || !agg.removedIds.has(h.deliveryId))
            .map(h => (h.deliveryId && agg.reduced.has(h.deliveryId) ? { ...h, pairs: agg.reduced.get(h.deliveryId)! } : h));
          ops.push(b =>
            b.update(doc(db!, 'article_stock', existingArt.id), {
              totalAvailable: (Number(existingArt.totalAvailable) || 0) + agg.qty,
              totalDelivered: Math.max(0, (Number(existingArt.totalDelivered) || 0) - agg.qty),
              deliveryHistory: nextHist
            })
          );
        }
      }
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    if (removedDeliveryIds.size > 0 || reducedDeliveriesMap.size > 0) {
      setDeliveryHistory(prev =>
        prev
          .filter(d => !removedDeliveryIds.has(d.id))
          .map(d => (reducedDeliveriesMap.has(d.id) ? { ...d, quantity: reducedDeliveriesMap.get(d.id)! } : d))
      );
      if (removedDispatchIds.size > 0) {
        setOrderDispatchHistory(prev => prev.filter(h => !removedDispatchIds.has(h.id)));
      }
      setStockManagement(prev =>
        prev.map(s => {
          const agg = stockRestores.get(s.id);
          if (!agg) return s;
          return {
            ...s,
            totalDelivered: Math.max(0, (s.totalDelivered || 0) - agg.qty),
            balance: (s.balance || 0) + agg.qty,
            deliveryIds: (s.deliveryIds || []).filter(did => !agg.removedIds.has(did)),
            updatedAt: now
          };
        })
      );
      setArticleStock(prev =>
        prev.map(art => {
          const artId = toStockArticleDocId(art.articleName, activeCompanyIdRef.current);
          const agg = articleRestores.get(artId);
          if (!agg) return art;
          return {
            ...art,
            totalAvailable: (Number(art.totalAvailable) || 0) + agg.qty,
            totalDelivered: Math.max(0, (Number(art.totalDelivered) || 0) - agg.qty),
            deliveryHistory: (art.deliveryHistory || [])
              .filter(h => !h.deliveryId || !agg.removedIds.has(h.deliveryId))
              .map(h => (h.deliveryId && agg.reduced.has(h.deliveryId) ? { ...h, pairs: agg.reduced.get(h.deliveryId)! } : h))
          };
        })
      );
    }

    setExportBills(nextBillsList);
    setPartyTransactions(nextAllTxs);
    if (nextBalances.size > 0) {
      setParties(prev => prev.map(p => (nextBalances.has(p.id) ? { ...p, currentBalance: nextBalances.get(p.id)!, updatedAt: now } : p)));
    }
    if (nextOrdersMap.size > 0) {
      setOrders(prev => prev.map(o => nextOrdersMap.get(o.id) || o));
    }

    if (!options?.silent) {
      const label = targets.map(t => t.billNo).join(', ');
      showToast(`Bill ${label} — Delivery Cancelled (Rs. 0)`, 'info');
    }
    return Array.from(updatedBillsMap.values());
  };

  const cancelExportBill = async (billId: string, reason?: string): Promise<ExportBill> => {
    assertCanDelete();
    const existing = exportBills.find(b => b.id === billId);
    if (!existing) throw new Error('Bill not found.');
    if (existing.isCancelled) return existing;
    const [updated] = await cancelExportBillsInternal(
      [billId],
      reason || 'Delivery Deleted by User - Delivered by Mistake',
      { alsoZeroDelivery: true }
    );
    return updated || existing;
  };

  const moveExportBillToOrder = async (params: {
    billId: string;
    targetPartyId?: string;
    targetCustomerName: string;
    targetOrderId: string;
    targetOrderNo: string;
    reason?: string;
  }): Promise<ExportBill> => {
    const existing = exportBills.find(b => b.id === params.billId);
    if (!existing) throw new Error('Bill not found.');
    if (existing.isCancelled) throw new Error('Cannot move a cancelled bill.');
    const targetOrder = orders.find(o => o.id === params.targetOrderId);
    if (!targetOrder) throw new Error('Target Customer Order not found.');
    if (existing.orderId && existing.orderId === targetOrder.id) {
      throw new Error('Bill is already attached to this Order.');
    }

    const now = new Date().toISOString();
    const moveDate = now.slice(0, 10);
    const normStr = (s: string) => (s || '').trim().toLowerCase();
    const cleanTargetCust = (params.targetCustomerName || targetOrder.customerName || '').trim();
    const billScope: 'export' | 'local' = existing.ledgerScope === 'local' ? 'local' : 'export';

    // Resolve or create target Party in Khata
    let targetParty = params.targetPartyId ? parties.find(p => p.id === params.targetPartyId) : undefined;
    if (!targetParty && cleanTargetCust) {
      targetParty =
        parties.find(p => normStr(p.name) === normStr(cleanTargetCust) && (p.ledgerScope || 'export') === billScope) ||
        parties.find(p => normStr(p.name) === normStr(cleanTargetCust));
    }
    let createdParty: Party | null = null;
    if (!targetParty) {
      const newPartyId = uniqueId('party');
      createdParty = {
        id: newPartyId,
        name: cleanTargetCust || 'Customer',
        phone: targetOrder.customerPhone || '',
        type: 'customer',
        ledgerScope: billScope,
        openingBalance: 0,
        currentBalance: 0,
        createdAt: now,
        updatedAt: now
      };
      targetParty = createdParty;
    }

    const oldPartyId = existing.partyId || '';
    const oldCustomerName = existing.companyName || 'Unassigned';
    const oldOrderId = existing.orderId || '';
    const oldOrderNo = existing.orderNo || '';
    const resolvedTargetOrderNo = targetOrder.orderNo || params.targetOrderNo || '';

    // 1. Transfer or split matching deliveryHistory rows from Old Order -> New Order (ZERO stock qty change)
    const oldDeliveries = oldOrderId
      ? deliveryHistory.filter(d => (d.orderId === oldOrderId || d.customerOrderId === oldOrderId) && !d.isExtraSale)
      : [];
    const explicitLinkSet = new Set(existing.linkedDeliveryIds || []);

    const addedDeliveries: DeliveryHistoryEntry[] = [];
    const updatedDeliveryPatches = new Map<string, Partial<DeliveryHistoryEntry>>();
    const updatedDispatchPatches = new Map<string, Partial<OrderDispatchHistory>>();
    const addedDispatches: OrderDispatchHistory[] = [];
    const nextLinkedDeliveryIds = new Set<string>(existing.linkedDeliveryIds || []);

    if (oldOrderId && oldDeliveries.length > 0) {
      const takeNeeds: Array<{ articleKey: string; sizeKey: string; remaining: number }> =
        existing.items && existing.items.length > 0
          ? existing.items.map(it => ({
              articleKey: normStr(it.article),
              sizeKey: normStr(it.size).replace(/^size\s*/i, ''),
              remaining: Number(it.qty) || 0
            }))
          : [{ articleKey: '', sizeKey: '', remaining: Number(existing.totalPairs) || 0 }];

      // Prioritize explicitly linked deliveries first
      const orderedOldDeliveries = [
        ...oldDeliveries.filter(d => explicitLinkSet.has(d.id)),
        ...oldDeliveries.filter(d => !explicitLinkSet.has(d.id))
      ];

      orderedOldDeliveries.forEach(del => {
        const delQty = Number(del.quantity) || 0;
        if (delQty <= 0) return;
        const delArt = normStr(del.article || '');
        const delSz = normStr(del.size || '').replace(/^size\s*/i, '');
        const need = takeNeeds.find(
          n =>
            n.remaining > 0 &&
            (!n.articleKey || n.articleKey === delArt) &&
            (!n.sizeKey || n.sizeKey === delSz)
        ) || (existing.items?.length ? undefined : takeNeeds.find(n => n.remaining > 0));

        if (!need || need.remaining <= 0) return;

        if (delQty <= need.remaining) {
          // Move entire delivery record cleanly
          updatedDeliveryPatches.set(del.id, {
            orderId: targetOrder.id,
            customerOrderId: targetOrder.id,
            orderNo: resolvedTargetOrderNo,
            customerName: targetParty!.name,
            partyName: targetParty!.name
          });
          if (del.dispatchHistoryId) {
            updatedDispatchPatches.set(del.dispatchHistoryId, {
              orderId: targetOrder.id,
              orderNo: resolvedTargetOrderNo,
              notes: `Moved from ${oldOrderNo || 'previous order'} via Bill ${existing.billNo}`
            });
          }
          nextLinkedDeliveryIds.add(del.id);
          need.remaining -= delQty;
        } else {
          // Split delivery row: reduce old order delivery qty and create matching new order slice (net stock unchanged)
          const takeQty = need.remaining;
          const remainOldQty = delQty - takeQty;
          const rateVal = Number(del.rate) || 0;
          updatedDeliveryPatches.set(del.id, {
            quantity: remainOldQty,
            amount: rateVal > 0 ? remainOldQty * rateVal : del.amount
          });
          if (del.dispatchHistoryId) {
            updatedDispatchPatches.set(del.dispatchHistoryId, { quantity: remainOldQty });
          }

          const newDelId = uniqueId('del-mov');
          let newDispId: string | undefined;
          if (del.dispatchHistoryId) {
            newDispId = uniqueId('orddisp-mov');
            addedDispatches.push({
              id: newDispId,
              orderId: targetOrder.id,
              orderNo: resolvedTargetOrderNo,
              date: del.date || existing.date,
              actionType: 'dispatched_to_customer',
              article: del.article,
              size: del.size || '10',
              quantity: takeQty,
              notes: `Moved from ${oldOrderNo || oldCustomerName} (Bill ${existing.billNo})`,
              createdAt: now
            });
          }
          addedDeliveries.push({
            ...del,
            id: newDelId,
            orderId: targetOrder.id,
            customerOrderId: targetOrder.id,
            orderNo: resolvedTargetOrderNo,
            customerName: targetParty!.name,
            partyName: targetParty!.name,
            quantity: takeQty,
            amount: rateVal > 0 ? takeQty * rateVal : Math.round(((Number(del.amount) || 0) / delQty) * takeQty),
            dispatchHistoryId: newDispId,
            createdAt: now
          });
          nextLinkedDeliveryIds.delete(del.id);
          nextLinkedDeliveryIds.add(newDelId);
          need.remaining = 0;
        }
      });
    }

    const nextDeliveryList = [
      ...addedDeliveries,
      ...deliveryHistory.map(d => (updatedDeliveryPatches.has(d.id) ? { ...d, ...updatedDeliveryPatches.get(d.id)! } : d))
    ];
    const nextDispatchList = [
      ...addedDispatches,
      ...orderDispatchHistory.map(h => (updatedDispatchPatches.has(h.id) ? { ...h, ...updatedDispatchPatches.get(h.id)! } : h))
    ];

    const moveRecord = {
      fromPartyId: oldPartyId,
      fromCustomerName: oldCustomerName,
      fromOrderId: oldOrderId,
      fromOrderNo: oldOrderNo,
      toPartyId: targetParty.id,
      toCustomerName: targetParty.name,
      toOrderId: targetOrder.id,
      toOrderNo: resolvedTargetOrderNo,
      movedAt: moveDate,
      ...(params.reason?.trim() ? { reason: params.reason.trim() } : {})
    };

    const updatedBill: ExportBill = {
      ...existing,
      partyId: targetParty.id,
      companyName: targetParty.name,
      orderId: targetOrder.id,
      orderNo: resolvedTargetOrderNo,
      linkedDeliveryIds: nextLinkedDeliveryIds.size > 0 ? Array.from(nextLinkedDeliveryIds) : existing.linkedDeliveryIds,
      moveHistory: [...(existing.moveHistory || []), moveRecord],
      updatedAt: now
    };
    const nextBillsList = exportBills.map(b => (b.id === existing.id ? updatedBill : b));

    // 2. Move linked PartyTransactions from oldParty -> targetParty (or create if none existed)
    const linkedTxs = partyTransactions.filter(t => t.exportBillId === existing.id || t.referenceId === existing.id);
    const txsToUpsert: PartyTransaction[] = [];
    if (linkedTxs.length > 0) {
      linkedTxs.forEach(t => {
        txsToUpsert.push({
          ...t,
          partyId: targetParty!.id,
          partyName: targetParty!.name,
          orderNo: resolvedTargetOrderNo
        });
      });
    } else {
      const effType = existing.entryType === 'give' ? 'give' : 'take';
      txsToUpsert.push({
        id: uniqueId('ptx-exb'),
        partyId: targetParty.id,
        partyName: targetParty.name,
        type: effType === 'give' ? 'credit' : 'debit',
        amount: Number(existing.billAmount) || 0,
        date: existing.date,
        description: existing.description || `Bill ${existing.billNo}`,
        referenceType: 'export_bill',
        referenceId: existing.id,
        ledgerScope: billScope,
        billNo: existing.billNo,
        orderNo: resolvedTargetOrderNo,
        totalPairs: Number(existing.totalPairs) || 0,
        exportBillId: existing.id,
        entryType: effType,
        createdAt: now
      });
    }

    const nextAllTxs = upsertManyById(partyTransactions, txsToUpsert, true);
    const nextPartiesBase = createdParty ? [...parties, createdParty] : parties;
    const affectedPartyIds = Array.from(new Set([oldPartyId, targetParty.id].filter(Boolean)));
    const nextBalances = new Map<string, number>();
    affectedPartyIds.forEach(pId => {
      const p = nextPartiesBase.find(pt => pt.id === pId);
      if (p) nextBalances.set(pId, computePartyBalanceFromLedger(p, nextAllTxs));
    });

    // 3. Recompute BOTH oldOrder and targetOrder totals + billedQty/pendingQty
    const nextOrdersMap = new Map<string, CustomerOrder>();
    [oldOrderId, targetOrder.id].filter(Boolean).forEach(ordId => {
      const ord = orders.find(o => o.id === ordId);
      if (!ord) return;
      const ordBills = nextBillsList.filter(b => b.orderId === ordId && !b.isCancelled);
      const ordTotalDel = nextDeliveryList
        .filter(d => d.orderId === ordId || d.customerOrderId === ordId)
        .reduce((s, d) => s + (Number(d.quantity) || 0), 0);
      const nextItems = (ord.items || []).map(itm => {
        const itmName = normStr(itm.title || itm.gloveType || itm.article || '');
        const billed = ordBills.reduce((s, b) => {
          const itemSum = (b.items || [])
            .filter(bi => normStr(bi.article) === itmName)
            .reduce((ss, bi) => ss + (Number(bi.qty) || 0), 0);
          return s + itemSum;
        }, 0);
        const ordQty = Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
        return {
          ...itm,
          billedQty: billed,
          pendingQty: Math.max(0, ordQty - billed)
        };
      });
      nextOrdersMap.set(ordId, {
        ...ord,
        items: nextItems,
        totalDelivered: ordTotalDel,
        remaining: Math.max(0, (Number(ord.totalPairs) || 0) - ordTotalDel),
        updatedAt: now
      });
    });

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      if (createdParty) {
        ops.push(b => b.set(doc(db!, 'parties', createdParty!.id), stripUndefined({
          ...createdParty!,
          currentBalance: nextBalances.get(createdParty!.id) ?? 0
        })));
      }
      ops.push(b => b.set(doc(db!, 'export_bills', existing.id), stripUndefined(updatedBill), { merge: true }));
      txsToUpsert.forEach(t => ops.push(b => b.set(doc(db!, 'party_transactions', t.id), stripUndefined(t), { merge: true })));
      for (const [pId, bal] of nextBalances.entries()) {
        if (createdParty && pId === createdParty.id) continue;
        const pSnap = await getDoc(doc(db, 'parties', pId));
        if (pSnap.exists()) {
          ops.push(b => b.update(doc(db!, 'parties', pId), { currentBalance: bal, updatedAt: now }));
        }
      }
      updatedDeliveryPatches.forEach((patch, dId) => {
        ops.push(b => b.update(doc(db!, 'stock_delivery_history', dId), stripUndefined(patch)));
      });
      addedDeliveries.forEach(d => ops.push(b => b.set(doc(db!, 'stock_delivery_history', d.id), stripUndefined(d))));
      updatedDispatchPatches.forEach((patch, hId) => {
        ops.push(b => b.update(doc(db!, 'order_dispatch_history', hId), stripUndefined(patch)));
      });
      addedDispatches.forEach(h => ops.push(b => b.set(doc(db!, 'order_dispatch_history', h.id), stripUndefined(h))));
      nextOrdersMap.forEach((ord, ordId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'customer_orders', ordId),
            stripUndefined({
              items: ord.items,
              dispatchedPairs: ord.totalDelivered || 0,
              totalDelivered: ord.totalDelivered,
              remaining: ord.remaining,
              updatedAt: now
            }),
            { merge: true }
          )
        );
      });
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setExportBills(nextBillsList);
    setPartyTransactions(nextAllTxs);
    setParties(
      nextPartiesBase.map(p => (nextBalances.has(p.id) ? { ...p, currentBalance: nextBalances.get(p.id)!, updatedAt: now } : p))
    );
    if (addedDeliveries.length > 0 || updatedDeliveryPatches.size > 0) {
      setDeliveryHistory(nextDeliveryList);
    }
    if (addedDispatches.length > 0 || updatedDispatchPatches.size > 0) {
      setOrderDispatchHistory(nextDispatchList);
    }
    if (nextOrdersMap.size > 0) {
      setOrders(prev => prev.map(o => nextOrdersMap.get(o.id) || o));
    }
    showToast(`Bill ${existing.billNo} moved to ${targetParty.name} (${resolvedTargetOrderNo})`);
    return updatedBill;
  };

  const addReceiveBill = async (params: {
    partyId: string;
    partyName: string;
    cutterId?: string;
    billNo: string;
    date: string;
    receiveDate?: string;
    ledgerScope: 'export' | 'local';
    orderId?: string;
    orderNo?: string;
    entryMode?: 'automatic' | 'manual';
    items?: Array<{ id: string; article: string; size: string; qty: number; rate: number; amount: number }>;
    totalPairs?: number;
    qty?: number;
    rate?: number;
    amount: number;
    markPaid?: boolean;
    itemCategory?: string;
    description?: string;
    paymentMethod?: string;
    bankName?: string;
    receiptNo?: string;
    linkedCuttingIds?: string[];
  }): Promise<ReceiveBill> => {
    const cleanItems = Array.isArray(params.items) && params.items.length > 0
      ? params.items
          .filter(it => it && it.article.trim() && Number(it.qty) > 0)
          .map(it => {
            const q = Number(it.qty) || 0;
            const r = Number(it.rate) || 0;
            return {
              id: it.id || `rbi-${Math.random().toString(36).slice(2, 7)}`,
              article: it.article.trim(),
              size: (it.size || 'Standard').trim() || 'Standard',
              qty: q,
              rate: r,
              amount: Number(it.amount) || q * r
            };
          })
      : undefined;
    const totalPairsNum = cleanItems && cleanItems.length > 0
      ? cleanItems.reduce((s, it) => s + it.qty, 0)
      : (params.totalPairs && Number(params.totalPairs) > 0
          ? Number(params.totalPairs)
          : (params.qty && Number(params.qty) > 0 ? Number(params.qty) : undefined));
    const amount = cleanItems && cleanItems.length > 0
      ? cleanItems.reduce((s, it) => s + it.amount, 0)
      : (Number(params.amount) || 0);
    const cleanBillNo = (params.billNo || '').trim();
    if (!cleanBillNo || amount <= 0) {
      throw new Error('Bill No. and a positive Bill Amount are required.');
    }
    const now = new Date().toISOString();
    const rbId = uniqueId('rcvb');
    const effDate = params.date || now.slice(0, 10);
    const effReceiveDate = params.receiveDate || effDate;
    const qtyNum = totalPairsNum;
    const rateNum = params.rate && Number(params.rate) > 0 ? Number(params.rate) : undefined;
    const cleanPartyId = (params.partyId || '').trim();
    const hasParty = Boolean(cleanPartyId);
    const cleanPartyName = (params.partyName || '').trim() || (hasParty ? 'Party' : 'Unassigned');

    let targetParty: Party | undefined = hasParty ? parties.find(p => p.id === cleanPartyId) : undefined;
    let createdParty: Party | null = null;
    if (hasParty && !targetParty) {
      const byName = parties.find(p => p.name.trim().toLowerCase() === cleanPartyName.toLowerCase());
      if (byName) {
        targetParty = byName;
      } else {
        createdParty = {
          id: cleanPartyId,
          name: cleanPartyName,
          phone: '',
          type: 'supplier',
          ledgerScope: params.ledgerScope,
          openingBalance: 0,
          currentBalance: 0,
          createdAt: now,
          updatedAt: now
        };
        targetParty = createdParty;
      }
    }
    const resolvedPartyId = targetParty?.id || '';

    const record: ReceiveBill = {
      id: rbId,
      billNo: cleanBillNo,
      date: effDate,
      receiveDate: effReceiveDate,
      partyId: resolvedPartyId,
      partyName: cleanPartyName,
      cutterId: params.cutterId || undefined,
      ledgerScope: params.ledgerScope,
      orderId: params.orderId || undefined,
      orderNo: params.orderNo || undefined,
      entryMode: params.entryMode || (cleanItems ? 'automatic' : 'manual'),
      items: cleanItems,
      totalPairs: totalPairsNum,
      qty: qtyNum,
      rate: rateNum,
      amount,
      status: params.markPaid ? 'paid' : 'unpaid',
      itemCategory: params.itemCategory?.trim() || undefined,
      description: params.description?.trim() || undefined,
      paymentMethod: params.paymentMethod || 'Cash',
      bankName: params.bankName?.trim() || undefined,
      receiptNo: params.receiptNo?.trim() || undefined,
      linkedCuttingIds: params.linkedCuttingIds,
      createdCuttingByReceiveBill: false,
      createdAt: now,
      updatedAt: now
    };

    const descParts = [
      `Receive Bill - ${cleanBillNo}`,
      params.orderNo ? `Order ${params.orderNo}` : '',
      params.description?.trim() || ''
    ].filter(Boolean);

    const newTxs: PartyTransaction[] = [];
    if (hasParty && resolvedPartyId) {
      const txId = uniqueId('ptx-rcv');
      newTxs.push({
        id: txId,
        partyId: resolvedPartyId,
        partyName: cleanPartyName,
        type: 'credit',
        amount,
        date: effDate,
        description: descParts.join(' - '),
        referenceType: 'receive_bill',
        referenceId: rbId,
        receiveBillId: rbId,
        ledgerScope: params.ledgerScope,
        billNo: cleanBillNo,
        orderNo: params.orderNo || undefined,
        totalPairs: qtyNum,
        receiveDate: effDate,
        createdAt: now
      });

      if (params.markPaid) {
        newTxs.unshift({
          id: uniqueId('ptx-rcvp'),
          partyId: resolvedPartyId,
          partyName: cleanPartyName,
          type: 'debit',
          amount,
          date: effDate,
          description: `Payment Given - ${cleanBillNo}`,
          referenceType: 'cash_payment',
          referenceId: rbId,
          receiveBillId: rbId,
          ledgerScope: params.ledgerScope,
          billNo: cleanBillNo,
          orderNo: params.orderNo || undefined,
          createdAt: now
        });
      }
    }

    const nextAllTxs = upsertManyById(partyTransactions, newTxs, true);
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    if (db) {
      const batch = writeBatch(db);
      if (hasParty && resolvedPartyId) {
        if (createdParty && computedBal !== undefined) {
          batch.set(doc(db, 'parties', resolvedPartyId), stripUndefined({ ...createdParty, currentBalance: computedBal }));
        } else if (computedBal !== undefined) {
          const pSnap = await getDoc(doc(db, 'parties', resolvedPartyId));
          if (pSnap.exists()) {
            batch.update(doc(db, 'parties', resolvedPartyId), {
              currentBalance: computedBal,
              updatedAt: now
            });
          }
        }
      }
      batch.set(doc(db, 'receive_bills', rbId), stripUndefined(record));
      newTxs.forEach(tx => batch.set(doc(db!, 'party_transactions', tx.id), stripUndefined(tx)));
      await batch.commit();
    }

    if (hasParty && resolvedPartyId) {
      if (createdParty && computedBal !== undefined) {
        setParties(prev => upsertById(prev, { ...createdParty!, currentBalance: computedBal }, true));
      } else if (computedBal !== undefined) {
        setParties(prev =>
          prev.map(p => (p.id === resolvedPartyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
        );
      }
    }
    setReceiveBills(prev => upsertById(prev, record, true));
    if (newTxs.length > 0) setPartyTransactions(nextAllTxs);
    showToast(`Receive Bill ${cleanBillNo} saved${!hasParty ? ' (Unassigned)' : record.orderNo ? ` & attached to ${record.orderNo}` : ''}`);
    return record;
  };

  const deleteReceiveBill = async (receiveBillId: string): Promise<void> => {
    assertCanDelete();
    const existing = receiveBills.find(r => r.id === receiveBillId);
    if (!existing) return;
    const now = new Date().toISOString();
    const linkedTxs = partyTransactions.filter(
      t => t.receiveBillId === receiveBillId || t.referenceId === receiveBillId
    );
    const txIdSet = new Set(linkedTxs.map(t => t.id));
    const nextAllTxs = partyTransactions.filter(t => !txIdSet.has(t.id));
    const existingParty = existing.partyId ? parties.find(p => p.id === existing.partyId) : undefined;
    const computedBal = existingParty ? computePartyBalanceFromLedger(existingParty, nextAllTxs) : undefined;

    if (existing.createdCuttingByReceiveBill && Array.isArray(existing.linkedCuttingIds)) {
      for (const cId of existing.linkedCuttingIds) {
        try {
          await deleteCuttingEntry(cId, { skipRecycleBin: true });
        } catch (err) {
          console.warn('Receive Bill cutting cascade note:', err);
        }
      }
    }

    if (db) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'receive_bills', receiveBillId));
      linkedTxs.forEach(t => batch.delete(doc(db!, 'party_transactions', t.id)));
      if (existing.partyId && existingParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', existing.partyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', existing.partyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      await batch.commit();
    }

    setReceiveBills(prev => prev.filter(r => r.id !== receiveBillId));
    setPartyTransactions(nextAllTxs);
    if (existing.partyId && existingParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === existing.partyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    showToast(`Receive Bill ${existing.billNo} deleted & balance restored`);
  };

  const updateReceiveBill = async (
    receiveBillId: string,
    params: {
      partyId: string;
      partyName: string;
      cutterId?: string;
      billNo: string;
      date: string;
      receiveDate?: string;
      ledgerScope: 'export' | 'local';
      orderId?: string;
      orderNo?: string;
      entryMode?: 'automatic' | 'manual';
      items?: Array<{ id: string; article: string; size: string; qty: number; rate: number; amount: number }>;
      totalPairs?: number;
      qty?: number;
      rate?: number;
      amount: number;
      markPaid?: boolean;
      itemCategory?: string;
      description?: string;
      paymentMethod?: string;
      bankName?: string;
      receiptNo?: string;
      linkedCuttingIds?: string[];
    }
  ): Promise<ReceiveBill> => {
    const existing = receiveBills.find(r => r.id === receiveBillId);
    if (!existing) throw new Error('Receive bill not found.');

    if (existing.createdCuttingByReceiveBill && Array.isArray(existing.linkedCuttingIds) && existing.linkedCuttingIds.length > 0) {
      for (const cId of existing.linkedCuttingIds) {
        try {
          await deleteCuttingEntry(cId, { skipRecycleBin: true });
        } catch (err) {
          console.warn('Receive Bill update cutting reverse note:', err);
        }
      }
    }

    const now = new Date().toISOString();
    const cleanItems = Array.isArray(params.items) && params.items.length > 0
      ? params.items
          .filter(it => it && it.article.trim() && Number(it.qty) > 0)
          .map(it => {
            const q = Number(it.qty) || 0;
            const r = Number(it.rate) || 0;
            return {
              id: it.id || `rbi-${Math.random().toString(36).slice(2, 7)}`,
              article: it.article.trim(),
              size: (it.size || 'Standard').trim() || 'Standard',
              qty: q,
              rate: r,
              amount: Number(it.amount) || q * r
            };
          })
      : undefined;
    const totalPairsNum = cleanItems && cleanItems.length > 0
      ? cleanItems.reduce((s, it) => s + it.qty, 0)
      : (params.totalPairs && Number(params.totalPairs) > 0
          ? Number(params.totalPairs)
          : (params.qty && Number(params.qty) > 0 ? Number(params.qty) : undefined));
    const amount = cleanItems && cleanItems.length > 0
      ? cleanItems.reduce((s, it) => s + it.amount, 0)
      : (Number(params.amount) || 0);
    const cleanBillNo = (params.billNo || '').trim();
    if (!cleanBillNo || amount <= 0) {
      throw new Error('Bill No. and a positive Bill Amount are required.');
    }

    const effDate = params.date || existing.date;
    const effReceiveDate = params.receiveDate || effDate;
    const rateNum = params.rate && Number(params.rate) > 0 ? Number(params.rate) : undefined;
    const oldPartyId = (existing.partyId || '').trim();
    const nextPartyId = (params.partyId || '').trim();
    const nextPartyName = (params.partyName || '').trim() || (nextPartyId ? existing.partyName : 'Unassigned');
    const nextStatus: 'paid' | 'unpaid' =
      params.markPaid !== undefined
        ? (params.markPaid ? 'paid' : 'unpaid')
        : (existing.status || 'unpaid');

    const updatedRecord: ReceiveBill = {
      ...existing,
      billNo: cleanBillNo,
      date: effDate,
      receiveDate: effReceiveDate,
      partyId: nextPartyId,
      partyName: nextPartyName,
      cutterId: params.cutterId || existing.cutterId,
      ledgerScope: params.ledgerScope,
      orderId: params.orderId || undefined,
      orderNo: params.orderNo || undefined,
      entryMode: params.entryMode || existing.entryMode || 'automatic',
      items: cleanItems,
      totalPairs: totalPairsNum,
      qty: totalPairsNum,
      rate: rateNum,
      amount,
      status: nextStatus,
      itemCategory: params.itemCategory?.trim() || undefined,
      description: params.description?.trim() || undefined,
      paymentMethod: params.paymentMethod || existing.paymentMethod || 'Cash',
      bankName: params.bankName?.trim() || undefined,
      receiptNo: params.receiptNo?.trim() || undefined,
      linkedCuttingIds: params.linkedCuttingIds ?? undefined,
      createdCuttingByReceiveBill: false,
      updatedAt: now
    };

    const descParts = [
      `Receive Bill - ${cleanBillNo}`,
      params.orderNo ? `Order ${params.orderNo}` : '',
      params.description?.trim() || ''
    ].filter(Boolean);

    const linkedTxs = partyTransactions.filter(
      t => t.receiveBillId === receiveBillId || t.referenceId === receiveBillId
    );
    const linkedBillTx = linkedTxs.find(t => t.referenceType === 'receive_bill' || (t.referenceType !== 'cash_payment' && t.type === 'credit'));
    const linkedPayTxs = linkedTxs.filter(t => t.id !== linkedBillTx?.id && t.referenceType === 'cash_payment');

    const txsToDelete: string[] = [];
    const updatedTxs: PartyTransaction[] = [];

    if (!nextPartyId) {
      linkedTxs.forEach(t => txsToDelete.push(t.id));
    } else {
      linkedTxs.forEach(t => {
        if (linkedBillTx && t.id === linkedBillTx.id) {
          updatedTxs.push({
            ...t,
            partyId: nextPartyId,
            partyName: nextPartyName,
            type: 'credit',
            amount,
            date: effDate,
            description: descParts.join(' - '),
            ledgerScope: params.ledgerScope,
            billNo: cleanBillNo,
            orderNo: params.orderNo || undefined,
            totalPairs: totalPairsNum,
            receiveDate: effDate
          });
        } else if (t.referenceType === 'cash_payment') {
          if (params.markPaid === false) {
            txsToDelete.push(t.id);
          } else if (params.markPaid === true) {
            if (linkedPayTxs[0] && t.id === linkedPayTxs[0].id) {
              updatedTxs.push({
                ...t,
                partyId: nextPartyId,
                partyName: nextPartyName,
                type: 'debit',
                amount,
                date: effDate,
                description: `Payment Given - ${cleanBillNo}`,
                ledgerScope: params.ledgerScope,
                billNo: cleanBillNo,
                orderNo: params.orderNo || undefined
              });
            } else {
              txsToDelete.push(t.id);
            }
          } else {
            updatedTxs.push({
              ...t,
              partyId: nextPartyId,
              partyName: nextPartyName,
              ledgerScope: params.ledgerScope,
              billNo: cleanBillNo,
              orderNo: params.orderNo || undefined
            });
          }
        }
      });

      if (!linkedBillTx) {
        updatedTxs.push({
          id: uniqueId('ptx-rcv'),
          partyId: nextPartyId,
          partyName: nextPartyName,
          type: 'credit',
          amount,
          date: effDate,
          description: descParts.join(' - '),
          referenceType: 'receive_bill',
          referenceId: receiveBillId,
          receiveBillId,
          ledgerScope: params.ledgerScope,
          billNo: cleanBillNo,
          orderNo: params.orderNo || undefined,
          totalPairs: totalPairsNum,
          receiveDate: effDate,
          createdAt: now
        });
      }
      if (params.markPaid === true && linkedPayTxs.length === 0) {
        updatedTxs.push({
          id: uniqueId('ptx-rcvp'),
          partyId: nextPartyId,
          partyName: nextPartyName,
          type: 'debit',
          amount,
          date: effDate,
          description: `Payment Given - ${cleanBillNo}`,
          referenceType: 'cash_payment',
          referenceId: receiveBillId,
          receiveBillId,
          ledgerScope: params.ledgerScope,
          billNo: cleanBillNo,
          orderNo: params.orderNo || undefined,
          createdAt: now
        });
      }
    }

    const delTxSet = new Set(txsToDelete);
    const nextAllTxs = upsertManyById(
      partyTransactions.filter(t => !delTxSet.has(t.id)),
      updatedTxs,
      true
    );
    const affectedPartyIds = Array.from(new Set([oldPartyId, nextPartyId].filter(Boolean)));
    const nextBalances = new Map<string, number>();
    affectedPartyIds.forEach(pId => {
      const p = parties.find(pt => pt.id === pId);
      if (p) nextBalances.set(pId, computePartyBalanceFromLedger(p, nextAllTxs));
    });

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'receive_bills', receiveBillId), stripUndefined(updatedRecord), { merge: true });
      txsToDelete.forEach(tId => batch.delete(doc(db!, 'party_transactions', tId)));
      updatedTxs.forEach(t => batch.set(doc(db!, 'party_transactions', t.id), stripUndefined(t), { merge: true }));
      for (const [pId, bal] of nextBalances.entries()) {
        const pSnap = await getDoc(doc(db, 'parties', pId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', pId), { currentBalance: bal, updatedAt: now });
        }
      }
      await batch.commit();
    }

    setReceiveBills(prev => prev.map(r => (r.id === receiveBillId ? updatedRecord : r)));
    setPartyTransactions(nextAllTxs);
    if (nextBalances.size > 0) {
      setParties(prev =>
        prev.map(p => (nextBalances.has(p.id) ? { ...p, currentBalance: nextBalances.get(p.id)!, updatedAt: now } : p))
      );
    }
    showToast(`Receive Bill ${cleanBillNo} updated`);
    return updatedRecord;
  };

  const updateLocalBillSummaryAdjustments = async (
    billId: string,
    adjustments: {
      othersAmount?: number;
      specialDiscount?: number;
      advanceAmount?: number;
      advanceNote?: string;
      expenseAmount?: number;
      expenseNote?: string;
      cashExpenseAmount?: number;
      cashExpenseNote?: string;
    }
  ): Promise<ExportBill> => {
    const existing = exportBills.find(b => b.id === billId);
    if (!existing) throw new Error('Local bill not found.');
    if (existing.ledgerScope !== 'local') {
      throw new Error('Bill summary adjustments are only enabled for Local Ledger bills.');
    }
    if (existing.isCancelled) {
      throw new Error('Cancelled bill cannot be adjusted.');
    }
    const now = new Date().toISOString();
    const itemsSum =
      existing.subTotal !== undefined
        ? Number(existing.subTotal) || 0
        : existing.items && existing.items.length > 0
          ? existing.items.reduce(
              (s, it) => s + (it.rowType === 'minus' ? -(Number(it.amount) || 0) : (Number(it.amount) || 0)),
              0
            )
          : (Number(existing.billAmount) || 0);

    const nextOthers =
      adjustments.othersAmount !== undefined
        ? Math.max(0, Number(adjustments.othersAmount) || 0)
        : Math.max(0, Number(existing.othersAmount) || 0);
    const nextSpecialDisc =
      adjustments.specialDiscount !== undefined
        ? Math.max(0, Number(adjustments.specialDiscount) || 0)
        : Math.max(0, Number(existing.specialDiscount) || 0);
    const nextBillAmount = Math.max(0, itemsSum + nextOthers - nextSpecialDisc);

    const nextAdv =
      adjustments.advanceAmount !== undefined
        ? Math.max(0, Number(adjustments.advanceAmount) || 0)
        : Math.max(0, Number(existing.advanceAmount) || 0);
    const nextAdvNote =
      adjustments.advanceNote !== undefined
        ? (adjustments.advanceNote.trim() || undefined)
        : existing.advanceNote;

    const nextExp =
      adjustments.expenseAmount !== undefined
        ? Math.max(0, Number(adjustments.expenseAmount) || 0)
        : Math.max(0, Number(existing.expenseAmount) || 0);
    const nextExpNote =
      adjustments.expenseNote !== undefined
        ? (adjustments.expenseNote.trim() || undefined)
        : existing.expenseNote;

    const nextCashExp =
      adjustments.cashExpenseAmount !== undefined
        ? Math.max(0, Number(adjustments.cashExpenseAmount) || 0)
        : Math.max(0, Number(existing.cashExpenseAmount) || 0);
    const nextCashExpNote =
      adjustments.cashExpenseNote !== undefined
        ? (adjustments.cashExpenseNote.trim() || undefined)
        : existing.cashExpenseNote;

    const billEntryType: 'give' | 'take' = existing.entryType === 'give' ? 'give' : 'take';
    const paidAmt = Math.max(0, Number(existing.paidAmount) || 0);
    const totalSettled = paidAmt + nextAdv + nextExp + nextCashExp;
    const updatedBill: ExportBill = {
      ...existing,
      subTotal: itemsSum,
      othersAmount: nextOthers,
      specialDiscount: nextSpecialDisc,
      advanceAmount: nextAdv,
      advanceNote: nextAdvNote,
      expenseAmount: nextExp,
      expenseNote: nextExpNote,
      cashExpenseAmount: nextCashExp,
      cashExpenseNote: nextCashExpNote,
      billAmount: nextBillAmount,
      status: totalSettled >= nextBillAmount && nextBillAmount > 0 ? 'paid' : 'unpaid',
      updatedAt: now
    };

    const linkedTxs = partyTransactions.filter(t => t.exportBillId === billId || t.referenceId === billId);
    const mainBillTx = linkedTxs.find(t => t.referenceType === 'export_bill');
    const txsToUpsert: PartyTransaction[] = [];
    const txsToDelete: string[] = [];

    if (existing.partyId) {
      if (mainBillTx && mainBillTx.amount !== nextBillAmount) {
        txsToUpsert.push({
          ...mainBillTx,
          amount: nextBillAmount
        });
      }
      const adjTxType: 'credit' | 'debit' = billEntryType === 'give' ? 'debit' : 'credit';
      const specs: Array<{
        key: 'advance' | 'expense' | 'cash_expense';
        amt: number;
        note?: string;
        prefix: string;
      }> = [
        { key: 'advance', amt: nextAdv, note: nextAdvNote, prefix: `Advance Payment for Bill ${existing.billNo}` },
        { key: 'expense', amt: nextExp, note: nextExpNote, prefix: `Expense for Bill ${existing.billNo}` },
        { key: 'cash_expense', amt: nextCashExp, note: nextCashExpNote, prefix: `Cash Expense for Bill ${existing.billNo}` }
      ];
      specs.forEach(sp => {
        const curTx = linkedTxs.find(t => t.billAdjustmentType === sp.key);
        if (sp.amt > 0) {
          txsToUpsert.push({
            ...(curTx || {
              id: uniqueId(`ptx-${sp.key.slice(0, 4)}`),
              partyId: existing.partyId,
              partyName: existing.companyName,
              type: adjTxType,
              date: existing.date,
              referenceType: 'cash_payment' as const,
              referenceId: billId,
              exportBillId: billId,
              ledgerScope: 'local',
              billNo: existing.billNo,
              orderNo: existing.orderNo || undefined,
              entryType: billEntryType,
              billAdjustmentType: sp.key,
              createdAt: now
            }),
            amount: sp.amt,
            description: `${sp.prefix}${sp.note ? ` (${sp.note})` : ''}`
          });
        } else if (curTx) {
          txsToDelete.push(curTx.id);
        }
      });
    }

    const delSet = new Set(txsToDelete);
    const nextAllTxs = upsertManyById(
      partyTransactions.filter(t => !delSet.has(t.id)),
      txsToUpsert,
      true
    );
    const targetParty = existing.partyId ? parties.find(p => p.id === existing.partyId) : undefined;
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'export_bills', billId), stripUndefined(updatedBill), { merge: true });
      txsToDelete.forEach(tId => batch.delete(doc(db!, 'party_transactions', tId)));
      txsToUpsert.forEach(t => batch.set(doc(db!, 'party_transactions', t.id), stripUndefined(t), { merge: true }));
      if (targetParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', targetParty.id));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', targetParty.id), { currentBalance: computedBal, updatedAt: now });
        }
      }
      await batch.commit();
    }

    setExportBills(prev => prev.map(b => (b.id === billId ? updatedBill : b)));
    setPartyTransactions(nextAllTxs);
    if (targetParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === targetParty.id ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    showToast(`Bill ${existing.billNo} summary & ledger updated`);
    return updatedBill;
  };

  const updateReceiveBillSummaryAdjustments = async (
    receiveBillId: string,
    adjustments: {
      othersAmount?: number;
      specialDiscount?: number;
      advanceAmount?: number;
      advanceNote?: string;
      expenseAmount?: number;
      expenseNote?: string;
      cashExpenseAmount?: number;
      cashExpenseNote?: string;
    }
  ): Promise<ReceiveBill> => {
    const existing = receiveBills.find(r => r.id === receiveBillId);
    if (!existing) throw new Error('Receive bill not found.');
    const now = new Date().toISOString();
    const itemsSum =
      existing.subTotal !== undefined
        ? Number(existing.subTotal) || 0
        : existing.items && existing.items.length > 0
          ? existing.items.reduce((s, it) => s + (Number(it.amount) || 0), 0)
          : (Number(existing.amount) || 0);

    const nextOthers =
      adjustments.othersAmount !== undefined
        ? Math.max(0, Number(adjustments.othersAmount) || 0)
        : Math.max(0, Number(existing.othersAmount) || 0);
    const nextSpecialDisc =
      adjustments.specialDiscount !== undefined
        ? Math.max(0, Number(adjustments.specialDiscount) || 0)
        : Math.max(0, Number(existing.specialDiscount) || 0);
    const nextAmount = Math.max(0, itemsSum + nextOthers - nextSpecialDisc);

    const nextAdv =
      adjustments.advanceAmount !== undefined
        ? Math.max(0, Number(adjustments.advanceAmount) || 0)
        : Math.max(0, Number(existing.advanceAmount) || 0);
    const nextAdvNote =
      adjustments.advanceNote !== undefined
        ? (adjustments.advanceNote.trim() || undefined)
        : existing.advanceNote;

    const nextExp =
      adjustments.expenseAmount !== undefined
        ? Math.max(0, Number(adjustments.expenseAmount) || 0)
        : Math.max(0, Number(existing.expenseAmount) || 0);
    const nextExpNote =
      adjustments.expenseNote !== undefined
        ? (adjustments.expenseNote.trim() || undefined)
        : existing.expenseNote;

    const nextCashExp =
      adjustments.cashExpenseAmount !== undefined
        ? Math.max(0, Number(adjustments.cashExpenseAmount) || 0)
        : Math.max(0, Number(existing.cashExpenseAmount) || 0);
    const nextCashExpNote =
      adjustments.cashExpenseNote !== undefined
        ? (adjustments.cashExpenseNote.trim() || undefined)
        : existing.cashExpenseNote;

    const linkedTxs = partyTransactions.filter(
      t => t.receiveBillId === receiveBillId || t.referenceId === receiveBillId
    );
    const mainRcvTx = linkedTxs.find(t => t.referenceType === 'receive_bill');
    const paidFromTxs = linkedTxs
      .filter(t => t.referenceType === 'cash_payment' && !t.billAdjustmentType)
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const paidAmt = existing.status === 'paid' ? nextAmount : Math.max(paidFromTxs, Number(existing.paidAmount) || 0);
    const totalSettled = paidAmt + nextAdv + nextExp + nextCashExp;

    const updatedRecord: ReceiveBill = {
      ...existing,
      subTotal: itemsSum,
      othersAmount: nextOthers,
      specialDiscount: nextSpecialDisc,
      advanceAmount: nextAdv,
      advanceNote: nextAdvNote,
      expenseAmount: nextExp,
      expenseNote: nextExpNote,
      cashExpenseAmount: nextCashExp,
      cashExpenseNote: nextCashExpNote,
      paidAmount: paidAmt,
      amount: nextAmount,
      status: existing.status === 'paid' || (totalSettled >= nextAmount && nextAmount > 0) ? 'paid' : 'unpaid',
      updatedAt: now
    };

    const txsToUpsert: PartyTransaction[] = [];
    const txsToDelete: string[] = [];

    if (existing.partyId) {
      if (mainRcvTx && mainRcvTx.amount !== nextAmount) {
        txsToUpsert.push({
          ...mainRcvTx,
          amount: nextAmount
        });
      }
      const specs: Array<{
        key: 'advance' | 'expense' | 'cash_expense';
        amt: number;
        note?: string;
        prefix: string;
      }> = [
        { key: 'advance', amt: nextAdv, note: nextAdvNote, prefix: `Advance Payment for Bill ${existing.billNo}` },
        { key: 'expense', amt: nextExp, note: nextExpNote, prefix: `Expense for Bill ${existing.billNo}` },
        { key: 'cash_expense', amt: nextCashExp, note: nextCashExpNote, prefix: `Cash Expense for Bill ${existing.billNo}` }
      ];
      specs.forEach(sp => {
        const curTx = linkedTxs.find(t => t.billAdjustmentType === sp.key);
        if (sp.amt > 0) {
          txsToUpsert.push({
            ...(curTx || {
              id: uniqueId(`ptx-r${sp.key.slice(0, 3)}`),
              partyId: existing.partyId,
              partyName: existing.partyName,
              type: 'debit' as const,
              date: existing.date,
              referenceType: 'cash_payment' as const,
              referenceId: receiveBillId,
              receiveBillId,
              ledgerScope: existing.ledgerScope,
              billNo: existing.billNo,
              orderNo: existing.orderNo || undefined,
              billAdjustmentType: sp.key,
              createdAt: now
            }),
            amount: sp.amt,
            description: `${sp.prefix}${sp.note ? ` (${sp.note})` : ''}`
          });
        } else if (curTx) {
          txsToDelete.push(curTx.id);
        }
      });
    }

    const delSet = new Set(txsToDelete);
    const nextAllTxs = upsertManyById(
      partyTransactions.filter(t => !delSet.has(t.id)),
      txsToUpsert,
      true
    );
    const targetParty = existing.partyId ? parties.find(p => p.id === existing.partyId) : undefined;
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'receive_bills', receiveBillId), stripUndefined(updatedRecord), { merge: true });
      txsToDelete.forEach(tId => batch.delete(doc(db!, 'party_transactions', tId)));
      txsToUpsert.forEach(t => batch.set(doc(db!, 'party_transactions', t.id), stripUndefined(t), { merge: true }));
      if (targetParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', targetParty.id));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', targetParty.id), { currentBalance: computedBal, updatedAt: now });
        }
      }
      await batch.commit();
    }

    setReceiveBills(prev => prev.map(r => (r.id === receiveBillId ? updatedRecord : r)));
    setPartyTransactions(nextAllTxs);
    if (targetParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === targetParty.id ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    showToast(`Receive Bill ${existing.billNo} summary & ledger updated`);
    return updatedRecord;
  };

  const toggleDispatchExportBill = async (billId: string, isDispatched: boolean): Promise<void> => {
    const existing = exportBills.find(b => b.id === billId);
    if (!existing) throw new Error('Export bill not found.');
    const now = new Date().toISOString();
    const dispatchedOn = isDispatched ? now.slice(0, 10) : '';
    if (db) {
      await updateDoc(doc(db, 'export_bills', billId), {
        isDispatched,
        dispatchedOn,
        updatedAt: now
      });
    }
    setExportBills(prev => prev.map(b =>
      b.id === billId ? { ...b, isDispatched, dispatchedOn, updatedAt: now } : b
    ));
    showToast(isDispatched ? `Bill ${existing.billNo} marked Dispatched (${dispatchedOn})` : `Bill ${existing.billNo} dispatch cleared`);
  };

  const addExportPayment = async (params: {
    partyId: string;
    companyName: string;
    amount: number;
    date: string;
    billId?: string;
    billNo?: string;
    description?: string;
    ledgerScope?: 'export' | 'local';
  }): Promise<void> => {
    const amount = Number(params.amount) || 0;
    if (!params.partyId || amount <= 0) {
      throw new Error('Valid party and positive payment amount required.');
    }
    const now = new Date().toISOString();
    const txId = uniqueId('ptx-exp');
    const matchedBill = params.billId ? exportBills.find(b => b.id === params.billId) : undefined;
    const resolvedBillNo = (params.billNo || '').trim() || matchedBill?.billNo || '';
    const effScope: 'export' | 'local' = params.ledgerScope || matchedBill?.ledgerScope || 'export';

    const payTx: PartyTransaction = {
      id: txId,
      partyId: params.partyId,
      partyName: params.companyName,
      type: 'credit',
      amount,
      date: params.date || now.slice(0, 10),
      description:
        params.description?.trim() ||
        (resolvedBillNo ? `Payment Received against ${resolvedBillNo}` : 'Payment Received'),
      referenceType: 'cash_payment',
      referenceId: matchedBill?.id,
      ledgerScope: effScope,
      billNo: resolvedBillNo || undefined,
      exportBillId: matchedBill?.id,
      createdAt: now
    };

    const nextAllTxs = upsertById(partyTransactions, payTx, true);
    const targetParty = parties.find(p => p.id === params.partyId);
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    const billUpdates: Array<{ id: string; paidAmount: number; status: 'paid' | 'unpaid' }> = [];
    if (matchedBill) {
      const nextPaid = (Number(matchedBill.paidAmount) || 0) + amount;
      billUpdates.push({
        id: matchedBill.id,
        paidAmount: nextPaid,
        status: nextPaid >= matchedBill.billAmount ? 'paid' : 'unpaid'
      });
    }

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'party_transactions', txId), stripUndefined(payTx));
      if (targetParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', params.partyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', params.partyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      billUpdates.forEach(bu => {
        batch.update(doc(db!, 'export_bills', bu.id), {
          paidAmount: bu.paidAmount,
          status: bu.status,
          updatedAt: now
        });
      });
      await batch.commit();
    }

    setPartyTransactions(nextAllTxs);
    if (targetParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === params.partyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    if (billUpdates.length > 0) {
      setExportBills(prev =>
        prev.map(b => {
          const u = billUpdates.find(x => x.id === b.id);
          return u ? { ...b, paidAmount: u.paidAmount, status: u.status, updatedAt: now } : b;
        })
      );
    }
    showToast(`Payment of ${amount.toLocaleString()} recorded`);
  };

  const addExportDirectDebit = async (params: {
    partyId: string;
    companyName: string;
    amount: number;
    date: string;
    billNo?: string;
    description?: string;
    ledgerScope?: 'export' | 'local';
  }): Promise<void> => {
    const amount = Number(params.amount) || 0;
    if (!params.partyId || amount <= 0) {
      throw new Error('Valid party and positive amount required.');
    }
    const now = new Date().toISOString();
    const txId = uniqueId('ptx-exd');
    const effScope: 'export' | 'local' = params.ledgerScope || 'export';
    const debitTx: PartyTransaction = {
      id: txId,
      partyId: params.partyId,
      partyName: params.companyName,
      type: 'debit',
      amount,
      date: params.date || now.slice(0, 10),
      billNo: params.billNo?.trim() || undefined,
      description: params.description?.trim() || 'Cash / Direct Payment Given',
      referenceType: 'cash_payment',
      ledgerScope: effScope,
      createdAt: now
    };

    const nextAllTxs = upsertById(partyTransactions, debitTx, true);
    const targetParty = parties.find(p => p.id === params.partyId);
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'party_transactions', txId), stripUndefined(debitTx));
      if (targetParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', params.partyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', params.partyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      await batch.commit();
    }

    setPartyTransactions(nextAllTxs);
    if (targetParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === params.partyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    showToast(`Entry of ${amount.toLocaleString()} added to Ledger`);
  };

  const addLocalLedgerEntry = async (params: {
    partyId: string;
    partyName: string;
    entryKind: 'you_gave' | 'you_got';
    billNo: string;
    amount: number;
    date: string;
    description: string;
  }): Promise<PartyTransaction> => {
    const amount = Number(params.amount) || 0;
    const cleanBillNo = (params.billNo || '').trim();
    const cleanDesc = (params.description || '').trim();
    if (!params.partyId || amount <= 0 || !cleanBillNo || !cleanDesc) {
      throw new Error('Party, Bill No., Description, and positive Amount are required.');
    }
    const now = new Date().toISOString();
    const txId = uniqueId('ptx-loc');
    // Match Local Ledger Statement columns:
    // You Gave (Credit/Payable) -> 'credit' (Red) | You Got (Debit/Receivable) -> 'debit' (Green)
    const txType: 'credit' | 'debit' = params.entryKind === 'you_gave' ? 'credit' : 'debit';
    const newTx: PartyTransaction = {
      id: txId,
      partyId: params.partyId,
      partyName: params.partyName,
      type: txType,
      amount,
      date: params.date || now.slice(0, 10),
      billNo: cleanBillNo,
      description: cleanDesc,
      referenceType: 'cash_payment',
      ledgerScope: 'local',
      entryType: params.entryKind === 'you_gave' ? 'give' : 'take',
      createdAt: now
    };

    const nextAllTxs = upsertById(partyTransactions, newTx, true);
    const targetParty = parties.find(p => p.id === params.partyId);
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'party_transactions', txId), stripUndefined(newTx));
      if (targetParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', params.partyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', params.partyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      await batch.commit();
    }

    setPartyTransactions(nextAllTxs);
    if (targetParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === params.partyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    showToast(`${params.entryKind === 'you_gave' ? 'You Gave' : 'You Got'} Rs. ${amount.toLocaleString()} saved (${cleanBillNo})`);
    return newTx;
  };

  const updateExportTransaction = async (
    txId: string,
    updates: { amount: number; date: string; description: string; billNo?: string }
  ): Promise<void> => {
    const existing = partyTransactions.find(t => t.id === txId);
    if (!existing) throw new Error('Transaction not found.');
    const newAmt = Number(updates.amount) || 0;
    if (newAmt <= 0) throw new Error('Amount must be greater than 0.');
    const oldAmt = Number(existing.amount) || 0;
    const amtDiff = newAmt - oldAmt;
    const now = new Date().toISOString();
    const nextBillNo =
      updates.billNo !== undefined ? (updates.billNo.trim() || undefined) : existing.billNo;

    const nextAllTxs = partyTransactions.map(t =>
      t.id === txId
        ? {
            ...t,
            amount: newAmt,
            date: updates.date || t.date,
            billNo: nextBillNo,
            description: updates.description.trim() || t.description
          }
        : t
    );
    const targetParty = parties.find(p => p.id === existing.partyId);
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    let updatedBill: ExportBill | null = null;
    let updatedAdjustmentBill: ExportBill | null = null;
    let updatedAdjustmentReceiveBill: ReceiveBill | null = null;
    const linkedBillId = existing.exportBillId || existing.referenceId;
    const linkedAdjReceiveId = existing.receiveBillId || (existing.referenceType === 'receive_bill' ? existing.referenceId : undefined);
    const adjFieldMap = {
      advance: { amount: 'advanceAmount', note: 'advanceNote' },
      expense: { amount: 'expenseAmount', note: 'expenseNote' },
      cash_expense: { amount: 'cashExpenseAmount', note: 'cashExpenseNote' }
    } as const;

    if (existing.billAdjustmentType) {
      const mapping = adjFieldMap[existing.billAdjustmentType];
      if (existing.referenceType === 'receive_bill' && linkedAdjReceiveId) {
        const matchedRb = receiveBills.find(r => r.id === linkedAdjReceiveId);
        if (matchedRb) {
          updatedAdjustmentReceiveBill = {
            ...matchedRb,
            [mapping.amount]: newAmt,
            updatedAt: now
          };
        }
      } else if (linkedBillId) {
        const matchedBill = exportBills.find(b => b.id === linkedBillId);
        if (matchedBill) {
          updatedAdjustmentBill = {
            ...matchedBill,
            [mapping.amount]: newAmt,
            updatedAt: now
          };
        }
      }
    } else if (existing.type === 'credit' && linkedBillId) {
      const matchedBill = exportBills.find(b => b.id === linkedBillId);
      if (matchedBill) {
        const nextPaid = Math.max(0, (Number(matchedBill.paidAmount) || 0) + amtDiff);
        updatedBill = {
          ...matchedBill,
          paidAmount: nextPaid,
          status: nextPaid >= matchedBill.billAmount ? 'paid' : 'unpaid',
          updatedAt: now
        };
      }
    }

    if (db) {
      const batch = writeBatch(db);
      const txUpdatePayload: Record<string, any> = {
        amount: newAmt,
        date: updates.date || existing.date,
        description: updates.description.trim() || existing.description
      };
      if (updates.billNo !== undefined) {
        txUpdatePayload.billNo = updates.billNo.trim() || '';
      } else if (nextBillNo) {
        txUpdatePayload.billNo = nextBillNo;
      }
      batch.update(doc(db, 'party_transactions', txId), txUpdatePayload);
      if (targetParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', existing.partyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', existing.partyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      if (updatedBill) {
        batch.update(doc(db, 'export_bills', updatedBill.id), {
          paidAmount: updatedBill.paidAmount,
          status: updatedBill.status,
          updatedAt: now
        });
      }
      if (updatedAdjustmentBill && existing.billAdjustmentType) {
        const mapping = adjFieldMap[existing.billAdjustmentType];
        batch.update(doc(db, 'export_bills', updatedAdjustmentBill.id), {
          [mapping.amount]: newAmt,
          updatedAt: now
        });
      }
      if (updatedAdjustmentReceiveBill && existing.billAdjustmentType) {
        const mapping = adjFieldMap[existing.billAdjustmentType];
        batch.update(doc(db, 'receive_bills', updatedAdjustmentReceiveBill.id), {
          [mapping.amount]: newAmt,
          updatedAt: now
        });
      }
      await batch.commit();
    }

    setPartyTransactions(nextAllTxs);
    if (targetParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === existing.partyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    if (updatedBill) {
      setExportBills(prev => prev.map(b => (b.id === updatedBill!.id ? updatedBill! : b)));
    }
    if (updatedAdjustmentBill) {
      setExportBills(prev => prev.map(b => (b.id === updatedAdjustmentBill!.id ? updatedAdjustmentBill! : b)));
    }
    if (updatedAdjustmentReceiveBill) {
      setReceiveBills(prev => prev.map(r => (r.id === updatedAdjustmentReceiveBill!.id ? updatedAdjustmentReceiveBill! : r)));
    }
    showToast('Khata entry updated');
  };

  const deleteExportTransaction = async (txId: string): Promise<void> => {
    assertCanDelete();
    const existing = partyTransactions.find(t => t.id === txId);
    if (!existing) throw new Error('Transaction not found.');
    const amt = Number(existing.amount) || 0;
    const now = new Date().toISOString();

    const nextAllTxs = partyTransactions.filter(t => t.id !== txId);
    const targetParty = parties.find(p => p.id === existing.partyId);
    const computedBal = targetParty ? computePartyBalanceFromLedger(targetParty, nextAllTxs) : undefined;

    let updatedBill: ExportBill | null = null;
    let updatedAdjustmentBill: ExportBill | null = null;
    let updatedAdjustmentReceiveBill: ReceiveBill | null = null;
    const linkedBillId = existing.exportBillId || existing.referenceId;
    const linkedAdjReceiveId = existing.receiveBillId || (existing.referenceType === 'receive_bill' ? existing.referenceId : undefined);
    const adjFieldMap = {
      advance: { amount: 'advanceAmount', note: 'advanceNote' },
      expense: { amount: 'expenseAmount', note: 'expenseNote' },
      cash_expense: { amount: 'cashExpenseAmount', note: 'cashExpenseNote' }
    } as const;

    if (existing.billAdjustmentType) {
      const mapping = adjFieldMap[existing.billAdjustmentType];
      if (existing.referenceType === 'receive_bill' && linkedAdjReceiveId) {
        const matchedRb = receiveBills.find(r => r.id === linkedAdjReceiveId);
        if (matchedRb) {
          updatedAdjustmentReceiveBill = {
            ...matchedRb,
            [mapping.amount]: 0,
            [mapping.note]: '',
            updatedAt: now
          };
        }
      } else if (linkedBillId) {
        const matchedBill = exportBills.find(b => b.id === linkedBillId);
        if (matchedBill) {
          updatedAdjustmentBill = {
            ...matchedBill,
            [mapping.amount]: 0,
            [mapping.note]: '',
            updatedAt: now
          };
        }
      }
    } else if (existing.type === 'credit' && linkedBillId) {
      const matchedBill = exportBills.find(b => b.id === linkedBillId);
      if (matchedBill) {
        const nextPaid = Math.max(0, (Number(matchedBill.paidAmount) || 0) - amt);
        updatedBill = {
          ...matchedBill,
          paidAmount: nextPaid,
          status: nextPaid >= matchedBill.billAmount ? 'paid' : 'unpaid',
          updatedAt: now
        };
      }
    }

    const linkedReceiveId =
      existing.referenceType === 'receive_bill' && !existing.billAdjustmentType
        ? (existing.receiveBillId || existing.referenceId)
        : undefined;
    if (db) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'party_transactions', txId));
      if (linkedReceiveId) {
        batch.delete(doc(db, 'receive_bills', linkedReceiveId));
      }
      if (targetParty && computedBal !== undefined) {
        const pSnap = await getDoc(doc(db, 'parties', existing.partyId));
        if (pSnap.exists()) {
          batch.update(doc(db, 'parties', existing.partyId), {
            currentBalance: computedBal,
            updatedAt: now
          });
        }
      }
      if (updatedBill) {
        batch.update(doc(db, 'export_bills', updatedBill.id), {
          paidAmount: updatedBill.paidAmount,
          status: updatedBill.status,
          updatedAt: now
        });
      }
      if (updatedAdjustmentBill && existing.billAdjustmentType) {
        const mapping = adjFieldMap[existing.billAdjustmentType];
        batch.update(doc(db, 'export_bills', updatedAdjustmentBill.id), {
          [mapping.amount]: 0,
          [mapping.note]: '',
          updatedAt: now
        });
      }
      if (updatedAdjustmentReceiveBill && existing.billAdjustmentType) {
        const mapping = adjFieldMap[existing.billAdjustmentType];
        batch.update(doc(db, 'receive_bills', updatedAdjustmentReceiveBill.id), {
          [mapping.amount]: 0,
          [mapping.note]: '',
          updatedAt: now
        });
      }
      await batch.commit();
    }

    setPartyTransactions(nextAllTxs);
    if (linkedReceiveId) {
      setReceiveBills(prev => prev.filter(r => r.id !== linkedReceiveId));
    }
    if (targetParty && computedBal !== undefined) {
      setParties(prev =>
        prev.map(p => (p.id === existing.partyId ? { ...p, currentBalance: computedBal, updatedAt: now } : p))
      );
    }
    if (updatedBill) {
      setExportBills(prev => prev.map(b => (b.id === updatedBill!.id ? updatedBill! : b)));
    }
    if (updatedAdjustmentBill) {
      setExportBills(prev => prev.map(b => (b.id === updatedAdjustmentBill!.id ? updatedAdjustmentBill! : b)));
    }
    if (updatedAdjustmentReceiveBill) {
      setReceiveBills(prev => prev.map(r => (r.id === updatedAdjustmentReceiveBill!.id ? updatedAdjustmentReceiveBill! : r)));
    }
    showToast('Khata entry deleted');
  };

  const transferOrderParty = async (params: {
    orderId: string;
    targetPartyId: string;
    targetPartyName: string;
    date?: string;
  }): Promise<void> => {
    const ord = orders.find(o => o.id === params.orderId);
    if (!ord) throw new Error('Order not found.');
    const now = new Date().toISOString();
    const trfDate = params.date || now.slice(0, 10);
    const oldCustomerName = (ord.customerName || 'Unassigned').trim() || 'Unassigned';
    const nextPartyId = (params.targetPartyId || '').trim();
    const targetParty = nextPartyId ? parties.find(p => p.id === nextPartyId) : undefined;
    const nextCustomerName = nextPartyId
      ? (params.targetPartyName.trim() || targetParty?.name || 'Customer')
      : 'Unassigned';
    const nextPhone = targetParty?.phone || (nextPartyId ? ord.customerPhone || '' : '');

    const logMessage = nextPartyId
      ? `Transferred from ${oldCustomerName} to ${nextCustomerName} on ${trfDate}`
      : `Removed party ${oldCustomerName} (Unassigned) on ${trfDate}`;
    const newLog = {
      id: uniqueId('ordtrf'),
      fromPartyName: oldCustomerName,
      toPartyName: nextCustomerName,
      date: trfDate,
      message: logMessage,
      createdAt: now
    };
    const nextTransferLogs = [...(ord.transferLogs || []), newLog];

    // Identify linked Export Bills & Party Transactions
    const oldNorm = oldCustomerName.toLowerCase();
    const linkedBills = exportBills.filter(
      b =>
        b.orderId === ord.id ||
        (Boolean(ord.orderNo) && b.orderNo === ord.orderNo && (b.companyName || '').trim().toLowerCase() === oldNorm)
    );
    const linkedBillIdSet = new Set(linkedBills.map(b => b.id));
    const oldPartyIds = new Set<string>([
      ...(ord.customerId ? [ord.customerId] : []),
      ...parties.filter(p => p.name.trim().toLowerCase() === oldNorm).map(p => p.id),
      ...linkedBills.map(b => b.partyId).filter(Boolean)
    ]);

    const txsToDelete: string[] = [];
    const txsToUpsert: PartyTransaction[] = [];

    linkedBills.forEach(b => {
      const billTxs = partyTransactions.filter(t => t.exportBillId === b.id || t.referenceId === b.id);
      if (!nextPartyId) {
        billTxs.forEach(t => txsToDelete.push(t.id));
      } else {
        billTxs.forEach(t => {
          txsToUpsert.push({
            ...t,
            partyId: nextPartyId,
            partyName: nextCustomerName
          });
        });
        const hasBillDebitOrCredit = billTxs.some(t => t.referenceType === 'export_bill');
        if (!hasBillDebitOrCredit && (Number(b.billAmount) || 0) > 0) {
          const effType = b.entryType === 'give' ? 'give' : 'take';
          txsToUpsert.push({
            id: uniqueId('ptx-exb'),
            partyId: nextPartyId,
            partyName: nextCustomerName,
            type: effType === 'give' ? 'credit' : 'debit',
            amount: Number(b.billAmount) || 0,
            date: b.date,
            description: b.description || `Bill ${b.billNo}`,
            referenceType: 'export_bill',
            referenceId: b.id,
            ledgerScope: b.ledgerScope || 'export',
            billNo: b.billNo,
            orderNo: ord.orderNo,
            totalPairs: b.totalPairs,
            exportBillId: b.id,
            entryType: effType,
            createdAt: now
          });
        }
      }
    });

    const delTxSet = new Set(txsToDelete);
    const nextAllTxs = upsertManyById(
      partyTransactions.filter(t => !delTxSet.has(t.id)),
      txsToUpsert,
      true
    );

    const affectedPartyIds = Array.from(new Set([...oldPartyIds, ...(nextPartyId ? [nextPartyId] : [])]));
    const nextBalances = new Map<string, number>();
    affectedPartyIds.forEach(pId => {
      const p = parties.find(pt => pt.id === pId);
      if (p) nextBalances.set(pId, computePartyBalanceFromLedger(p, nextAllTxs));
    });

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      ops.push(b => b.set(doc(db!, 'customer_orders', ord.id), stripUndefined({
        customerId: nextPartyId,
        customerName: nextCustomerName,
        customerPhone: nextPhone,
        transferLogs: nextTransferLogs,
        updatedAt: now
      }), { merge: true }));

      if (nextPartyId) {
        const normComp = nextCustomerName.toLowerCase();
        const compDocId = orderCompanies.find(c => (c.normalizedName || c.name || '').trim().toLowerCase() === normComp)?.id || `comp-${normComp}`;
        ops.push(b => b.set(doc(db!, 'order_companies', compDocId), stripUndefined({
          id: compDocId,
          name: nextCustomerName,
          normalizedName: normComp,
          phone: nextPhone || undefined,
          status: 'active',
          updatedAt: now
        }), { merge: true }));
      }

      cuttingEntries
        .filter(e => e.orderId === ord.id)
        .forEach(e => {
          ops.push(b => b.update(doc(db!, 'cuttingEntries', e.id), { customerName: nextCustomerName }));
        });
      cuttingTransactions
        .filter(t => t.orderId === ord.id)
        .forEach(t => {
          ops.push(b => b.update(doc(db!, 'cutting_transactions', t.id), { customerName: nextCustomerName }));
        });
      cuttings
        .filter(c => c.orderId === ord.id)
        .forEach(c => {
          ops.push(b => b.update(doc(db!, 'cuttings', c.id), { personName: c.personName }));
        });
      deliveryHistory
        .filter(d => d.orderId === ord.id || d.customerOrderId === ord.id)
        .forEach(d => {
          ops.push(b => b.update(doc(db!, 'stock_delivery_history', d.id), {
            customerName: nextCustomerName,
            partyName: nextCustomerName
          }));
        });
      linkedBills.forEach(lb => {
        ops.push(b => b.update(doc(db!, 'export_bills', lb.id), {
          partyId: nextPartyId,
          companyName: nextCustomerName,
          updatedAt: now
        }));
      });
      txsToDelete.forEach(tId => ops.push(b => b.delete(doc(db!, 'party_transactions', tId))));
      txsToUpsert.forEach(t => ops.push(b => b.set(doc(db!, 'party_transactions', t.id), stripUndefined(t), { merge: true })));

      for (const [pId, bal] of nextBalances.entries()) {
        const pSnap = await getDoc(doc(db, 'parties', pId));
        if (pSnap.exists()) {
          ops.push(b => b.update(doc(db!, 'parties', pId), { currentBalance: bal, updatedAt: now }));
        }
      }

      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setOrders(prev => prev.map(o => (
      o.id === ord.id
        ? { ...o, customerId: nextPartyId, customerName: nextCustomerName, customerPhone: nextPhone, transferLogs: nextTransferLogs, updatedAt: now }
        : o
    )));
    setCuttingEntries(prev => prev.map(e => (e.orderId === ord.id ? { ...e, customerName: nextCustomerName } : e)));
    setCuttingTransactions(prev => prev.map(t => (t.orderId === ord.id ? { ...t, customerName: nextCustomerName } : t)));
    setDeliveryHistory(prev => prev.map(d => (
      d.orderId === ord.id || d.customerOrderId === ord.id
        ? { ...d, customerName: nextCustomerName, partyName: nextCustomerName }
        : d
    )));
    if (linkedBillIdSet.size > 0) {
      setExportBills(prev => prev.map(b => (
        linkedBillIdSet.has(b.id)
          ? { ...b, partyId: nextPartyId, companyName: nextCustomerName, updatedAt: now }
          : b
      )));
    }
    setPartyTransactions(nextAllTxs);
    if (nextBalances.size > 0) {
      setParties(prev => prev.map(p => (nextBalances.has(p.id) ? { ...p, currentBalance: nextBalances.get(p.id)!, updatedAt: now } : p)));
    }
    showToast(logMessage);
  };

  const updateCustomerOrderNo = async (orderId: string, newOrderNo: string): Promise<void> => {
    const trimmed = newOrderNo.trim();
    if (!trimmed) throw new Error('Order number cannot be empty.');
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) throw new Error('Order not found.');
    const now = new Date().toISOString();

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
        b => b.update(doc(db!, 'customer_orders', orderId), { orderNo: trimmed, updatedAt: now })
      ];

      const linkedCollections = [
        'cuttingEntries',
        'cutting_transactions',
        'cuttings',
        'stitching_orders',
        'stitching_history',
        'stock_delivery_history',
        'order_dispatch_history',
        'sales_invoices',
        'stock_ledger'
      ];

      const snaps = await Promise.all(linkedCollections.map(col => getDocs(collection(db!, col))));
      snaps.forEach((snap, idx) => {
        const colName = linkedCollections[idx];
        snap.docs.forEach(d => {
          const data = d.data();
          if (data?.orderId === orderId || data?.customerOrderId === orderId) {
            ops.push(b => b.update(doc(db!, colName, d.id), { orderNo: trimmed }));
          }
        });
      });

      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setOrders(prev => prev.map(o => (o.id === orderId ? { ...o, orderNo: trimmed, updatedAt: now } : o)));
    const linkedPosForNo = purchaseOrders.filter(po => po.convertedOrderId === orderId);
    if (linkedPosForNo.length > 0) {
      setPurchaseOrders(prev =>
        prev.map(po => (po.convertedOrderId === orderId ? { ...po, convertedOrderNo: trimmed, updatedAt: now } : po))
      );
      if (db) {
        await Promise.all(
          linkedPosForNo.map(po =>
            updateDoc(doc(db!, 'purchase_orders', po.id), { convertedOrderNo: trimmed, updatedAt: now }).catch(() => {})
          )
        );
      }
    }
    setCuttingEntries(prev => prev.map(e => (e.orderId === orderId ? { ...e, orderNo: trimmed } : e)));
    setCuttingTransactions(prev => prev.map(t => (t.orderId === orderId ? { ...t, orderNo: trimmed } : t)));
    setCuttings(prev => prev.map(c => (c.orderId === orderId ? { ...c, orderNo: trimmed } : c)));
    setStitchingOrders(prev => prev.map(s => (s.orderId === orderId ? { ...s, orderNo: trimmed } : s)));
    setStitchingHistory(prev => prev.map(h => (h.orderId === orderId ? { ...h, orderNo: trimmed } : h)));
    setDeliveryHistory(prev =>
      prev.map(d => (d.orderId === orderId || d.customerOrderId === orderId ? { ...d, orderNo: trimmed } : d))
    );
    setOrderDispatchHistory(prev => prev.map(h => (h.orderId === orderId ? { ...h, orderNo: trimmed } : h)));
    setInvoices(prev => prev.map(i => (i.orderId === orderId ? { ...i, orderNo: trimmed } : i)));
    setStockLedger(prev => prev.map(l => (l.orderId === orderId ? { ...l, orderNo: trimmed } : l)));

    showToast(`Order number updated to #${trimmed}`);
  };

  const writeOrderAuditHistory = async (
    orderId: string,
    payload: {
      action: string;
      message: string;
      performedBy?: string;
      reason?: string;
      extra?: Record<string, any>;
    }
  ) => {
    if (!db) return;
    const histId = uniqueId('oh');
    await rawSetDoc(
      rawDoc(db, 'customer_orders', orderId, 'order_history', histId),
      stripUndefined({
        id: histId,
        orderId,
        companyId: activeCompanyIdRef.current,
        action: payload.action,
        message: payload.message,
        performedBy: payload.performedBy || currentUser?.fullName || currentUser?.name || 'Admin',
        reason: payload.reason,
        ...payload.extra,
        createdAt: new Date().toISOString()
      })
    ).catch(() => {});
  };

  const closeCustomerOrder = async (orderId: string): Promise<void> => {
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) throw new Error('Order not found.');
    const now = new Date().toISOString();
    const actor = currentUser?.fullName || currentUser?.name || 'Admin';
    if (db) {
      await updateDoc(doc(db, 'customer_orders', orderId), {
        status: 'Closed',
        updatedAt: now
      });
    }
    await writeOrderAuditHistory(orderId, {
      action: 'close',
      message: `Order ${targetOrder.orderNo} closed (all steps completed).`,
      performedBy: actor
    });
    setOrders(prev => prev.map(o => (o.id === orderId ? { ...o, status: 'Closed', updatedAt: now } : o)));
    const linkedPos = purchaseOrders.filter(po => po.convertedOrderId === orderId && po.status !== 'Cancelled' && po.status !== 'Completed');
    for (const po of linkedPos) {
      setPurchaseOrders(prev => prev.map(x => (x.id === po.id ? { ...x, status: 'Completed', updatedAt: now } : x)));
      if (db) {
        await updateDoc(doc(db, 'purchase_orders', po.id), { status: 'Completed', updatedAt: now }).catch(() => {});
      }
    }
    showToast(`Order ${targetOrder.orderNo} closed.`);
  };

  const forceCloseCustomerOrder = async (
    orderId: string,
    reason: string,
    closedRemainingPairs?: number
  ): Promise<void> => {
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) throw new Error('Order not found.');
    const cleanReason = (reason || 'Other').trim();
    const now = new Date().toISOString();
    const actor = currentUser?.fullName || currentUser?.name || 'Admin';
    const remPairs = Math.max(0, Math.round(Number(closedRemainingPairs) || 0));

    if (db) {
      await updateDoc(
        doc(db, 'customer_orders', orderId),
        stripUndefined({
          status: 'Closed - Force Closed',
          forceClosedAt: now,
          forceClosedBy: actor,
          forceCloseReason: cleanReason,
          closedRemainingPairs: remPairs,
          updatedAt: now
        })
      );
    }
    await writeOrderAuditHistory(orderId, {
      action: 'force_close',
      message: `Order ${targetOrder.orderNo} Force Closed (${cleanReason}). Closed Remaining: ${remPairs} Pairs - Not Delivered.`,
      performedBy: actor,
      reason: cleanReason,
      extra: {
        forceClosedAt: now,
        forceClosedBy: actor,
        forceCloseReason: cleanReason,
        closedRemainingPairs: remPairs
      }
    });
    setOrders(prev =>
      prev.map(o =>
        o.id === orderId
          ? {
              ...o,
              status: 'Closed - Force Closed',
              forceClosedAt: now,
              forceClosedBy: actor,
              forceCloseReason: cleanReason,
              closedRemainingPairs: remPairs,
              updatedAt: now
            }
          : o
      )
    );
    const linkedPos = purchaseOrders.filter(
      po => po.convertedOrderId === orderId && po.status !== 'Cancelled' && po.status !== 'Completed'
    );
    for (const po of linkedPos) {
      setPurchaseOrders(prev => prev.map(x => (x.id === po.id ? { ...x, status: 'Completed', updatedAt: now } : x)));
      if (db) {
        await updateDoc(doc(db, 'purchase_orders', po.id), { status: 'Completed', updatedAt: now }).catch(() => {});
      }
    }
    showToast(`Order ${targetOrder.orderNo} Force Closed Successfully`, 'success');
  };

  const reopenCustomerOrder = async (orderId: string): Promise<void> => {
    if (currentUser && currentUser.role !== 'admin') {
      throw new Error('Only Admin can re-open a closed order.');
    }
    const targetOrder = orders.find(o => o.id === orderId);
    if (!targetOrder) throw new Error('Order not found.');
    const now = new Date().toISOString();
    const actor = currentUser?.fullName || currentUser?.name || 'Admin';
    const totalOrdered = Number(targetOrder.originalTotalPairs || targetOrder.totalPairs || targetOrder.totalQty || 0);
    const nextStatus: CustomerOrder['status'] = totalOrdered === 0 ? 'Zero Order - Editable' : 'In-Production';
    if (db) {
      await updateDoc(
        doc(db, 'customer_orders', orderId),
        stripUndefined({
          status: nextStatus,
          reopenedAt: now,
          reopenedBy: actor,
          updatedAt: now
        })
      );
    }
    await writeOrderAuditHistory(orderId, {
      action: 'reopen',
      message: `Order ${targetOrder.orderNo} re-opened by ${actor}.`,
      performedBy: actor,
      extra: { reopenedAt: now, reopenedBy: actor }
    });
    setOrders(prev =>
      prev.map(o =>
        o.id === orderId
          ? { ...o, status: nextStatus, reopenedAt: now, reopenedBy: actor, updatedAt: now }
          : o
      )
    );
    const linkedPos = purchaseOrders.filter(po => po.convertedOrderId === orderId && po.status === 'Completed');
    for (const po of linkedPos) {
      setPurchaseOrders(prev => prev.map(x => (x.id === po.id ? { ...x, status: 'Converted to Order', updatedAt: now } : x)));
      if (db) {
        await updateDoc(doc(db, 'purchase_orders', po.id), { status: 'Converted to Order', updatedAt: now }).catch(() => {});
      }
    }
    showToast(`Order ${targetOrder.orderNo} re-opened.`);
  };

  const transferCuttingStockToOrder: FactoryContextType['transferCuttingStockToOrder'] = async params => {
    const qty = Math.round(Number(params.qty) || 0);
    if (qty <= 0) throw new Error('Enter transfer quantity greater than 0.');
    const sourceOrder = orders.find(o => o.id === params.sourceOrderId);
    if (!sourceOrder) throw new Error('Source order not found.');

    const normArt = (s?: string) => (s || '').trim().toLowerCase();
    const normSz = (s?: string) => (s || '').trim().replace(/^size\s+/i, '').trim().toLowerCase() || 'standard';
    const srcArtNorm = normArt(params.sourceArticle);
    const srcSzNorm = normSz(params.sourceSize);

    // Compute live Cutting Received - Delivered - Already Transferred Out for this article + size
    let cutReceivedForSize = 0;
    cuttingEntries.forEach(e => {
      if (e.isDeleted || e.hideInOrder) return;
      const matchesOrd = e.orderId === sourceOrder.id || (!e.orderId && e.orderNo === sourceOrder.orderNo);
      if (!matchesOrd) return;
      if (normArt(e.articleTitle || e.article || '') !== srcArtNorm) return;
      if (normSz(e.sizeName || e.size || 'Standard') !== srcSzNorm) return;
      const q = Math.abs(Number(e.pairs ?? e.totalQty ?? e.quantity ?? 0));
      if (e.type === 'RECEIVE') cutReceivedForSize += q;
      else if (e.type === 'RETURN') cutReceivedForSize -= q;
    });

    const deliveredForSize = (deliveryHistory || [])
      .filter(d => {
        if (d.article && d.article.includes(',')) return false;
        const matchesOrd = d.orderId === sourceOrder.id || d.customerOrderId === sourceOrder.id || (!d.orderId && !d.customerOrderId && d.orderNo === sourceOrder.orderNo);
        if (!matchesOrd) return false;
        if (normArt(d.article) !== srcArtNorm) return false;
        if (normSz(d.size) !== srcSzNorm) return false;
        return true;
      })
      .reduce((s, d) => {
        const q = Math.abs(Number(d.quantity) || 0);
        return s + (d.entryType === 'return_inward' ? -q : q);
      }, 0);

    const transferredOutFromStock = (cuttingStockTransfers || [])
      .filter(
        t =>
          t.sourceOrderId === sourceOrder.id &&
          normArt(t.sourceArticle) === srcArtNorm &&
          normSz(t.sourceSize) === srcSzNorm
      )
      .reduce((s, t) => s + (Number(t.qty) || 0), 0);

    const transferredOutExtra = (extraCuttingTransfers || [])
      .filter(
        t =>
          t.sourceOrderId === sourceOrder.id &&
          normArt(t.article) === srcArtNorm &&
          normSz(t.size) === srcSzNorm
      )
      .reduce((s, t) => s + (Number(t.qty) || 0), 0);

    const availableStock = Math.max(0, cutReceivedForSize - deliveredForSize - transferredOutFromStock - transferredOutExtra);
    if (qty > availableStock) {
      throw new Error(`Only ${availableStock} pairs of Cutting Stock available for ${params.sourceArticle} (${params.sourceSize}).`);
    }

    const now = new Date().toISOString();
    const transferDate = params.date || now.slice(0, 10);
    const cleanSourceArticle = params.sourceArticle.trim();
    const cleanSourceSize = params.sourceSize.trim() || 'Standard';
    const cleanTargetArticle = (params.targetArticle || cleanSourceArticle).trim() || cleanSourceArticle;
    const tgtArtNorm = normArt(cleanTargetArticle);

    let targetOrder: CustomerOrder;
    let targetIsNewOrder = false;

    if (params.targetMode === 'new') {
      const custName = (params.newCustomerName || '').trim();
      const newOrderName = (params.newOrderNo || '').trim();
      if (!custName) throw new Error('Customer name is required for New Order.');
      if (!newOrderName) throw new Error('Order number is required for New Order.');
      targetIsNewOrder = true;
      targetOrder = await createCustomerOrder({
        customerName: custName,
        orderDate: transferDate,
        deliveryDate: transferDate,
        orderNo: newOrderName,
        status: 'Zero Order - Editable',
        cuttingArticleSizes: [{ article: cleanTargetArticle, size: cleanSourceSize }],
        items: [],
        notes: `Stock Transferred from ${sourceOrder.orderNo} (${cleanSourceArticle} - ${qty} Pairs)`
      });
    } else {
      const existing = orders.find(o => o.id === params.targetOrderId);
      if (!existing) throw new Error('Target order not found.');
      if (existing.id === sourceOrder.id && tgtArtNorm === srcArtNorm) {
        throw new Error('Select a different target order or article.');
      }
      if (existing.status === 'Closed' || existing.status === 'Closed - Force Closed') {
        throw new Error(`Target order ${existing.orderNo} is closed.`);
      }
      const existingCas = Array.isArray(existing.cuttingArticleSizes) ? existing.cuttingArticleSizes : [];
      const hasInItems = (existing.items || []).some(itm => {
        if (normArt(itm.title || itm.gloveType || itm.article || '') !== tgtArtNorm) return false;
        const list = extractOrderItemSizesNormalized(itm);
        return list.some(cs => normSz(cs.size) === srcSzNorm);
      });
      const hasInCas = existingCas.some(
        c => normArt(c.article) === tgtArtNorm && normSz(c.size) === srcSzNorm
      );
      if (!hasInItems && !hasInCas) {
        const nextCas = [...existingCas, { article: cleanTargetArticle, size: cleanSourceSize }];
        if (db) {
          await updateDoc(doc(db, 'customer_orders', existing.id), stripUndefined({ cuttingArticleSizes: nextCas, updatedAt: now }));
        }
        targetOrder = { ...existing, cuttingArticleSizes: nextCas, updatedAt: now };
        setOrders(prev => prev.map(o => (o.id === existing.id ? targetOrder : o)));
      } else {
        targetOrder = existing;
      }
    }

    const transferId = uniqueId('cst');
    const creditEntryId = uniqueId('cut-stk');
    const actor = currentUser?.fullName || currentUser?.name || 'Admin';
    const transferNote = `Transferred from ${sourceOrder.orderNo} Article ${cleanSourceArticle}${params.notes?.trim() ? ` - ${params.notes.trim()}` : ''}`;

    const creditedCuttingEntry: CuttingEntry = {
      id: creditEntryId,
      cutterId: 'cutting-stock-transfer',
      cutterName: transferNote,
      type: 'RECEIVE',
      date: transferDate,
      customerName: targetOrder.customerName,
      article: cleanTargetArticle,
      articleTitle: cleanTargetArticle,
      size: cleanSourceSize,
      sizeName: cleanSourceSize,
      average: '',
      remarks: transferNote,
      pairs: qty,
      quantity: qty,
      totalQty: qty,
      rate: 0,
      boxRate: 0,
      lotTotal: 0,
      totalBalance: 0,
      customerOrder: targetOrder.orderNo,
      orderId: targetOrder.id,
      orderNo: targetOrder.orderNo,
      runningBalance: 0,
      billNo: `STK-TRF-${sourceOrder.orderNo}`,
      isExtraCutting: false,
      extraCuttingQty: 0,
      isExtraTransferCredit: true,
      extraTransferId: transferId,
      transferredFromOrderNo: sourceOrder.orderNo,
      createdAt: now
    };

    const logMessage = `${qty} Pairs (${cleanSourceArticle} • Size ${cleanSourceSize}) Transferred from ${sourceOrder.orderNo} to ${targetOrder.orderNo} (${cleanTargetArticle})`;
    const record: CuttingStockTransfer = {
      id: transferId,
      companyId: activeCompanyIdRef.current,
      sourceOrderId: sourceOrder.id,
      sourceOrderNo: sourceOrder.orderNo,
      sourceCustomerName: sourceOrder.customerName,
      sourceArticle: cleanSourceArticle,
      sourceSize: cleanSourceSize,
      targetOrderId: targetOrder.id,
      targetOrderNo: targetOrder.orderNo,
      targetCustomerName: targetOrder.customerName,
      targetArticle: cleanTargetArticle,
      targetSize: cleanSourceSize,
      targetIsNewOrder,
      qty,
      date: transferDate,
      notes: params.notes?.trim() || undefined,
      creditedCuttingEntryId: creditEntryId,
      logMessage,
      createdBy: actor,
      createdAt: now
    };

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'cuttingEntries', creditEntryId), stripUndefined(creditedCuttingEntry));
      batch.set(doc(db, 'cutting_stock_transfers', transferId), stripUndefined(record));
      await batch.commit();
    }

    await Promise.all([
      writeOrderAuditHistory(sourceOrder.id, {
        action: 'cutting_stock_transfer_out',
        message: logMessage,
        performedBy: actor,
        reason: params.notes?.trim()
      }),
      writeOrderAuditHistory(targetOrder.id, {
        action: 'cutting_stock_transfer_in',
        message: logMessage,
        performedBy: actor,
        reason: params.notes?.trim()
      })
    ]);

    setCuttingEntries(prev => [creditedCuttingEntry, ...prev.filter(e => e.id !== creditEntryId)]);
    setCuttingStockTransfers(prev => [record, ...prev.filter(t => t.id !== transferId)]);
    showToast(`${qty} Pairs Transferred from ${sourceOrder.orderNo} to ${targetOrder.orderNo}`, 'success');
    return record;
  };

  const createCustomPartyCategory: FactoryContextType['createCustomPartyCategory'] = async params => {
    const cleanName = (params.name || '').trim();
    if (!cleanName) throw new Error('Category Name is required.');
    if (cleanName.toLowerCase() === 'all') {
      throw new Error('All tab cannot be edited or deleted.');
    }
    const scope = params.ledgerScope || 'both';
    const checkScopeDup = (targetScope: 'local' | 'export'): boolean => {
      const builtInDefaults: Array<{ key: string; defName: string }> =
        targetScope === 'local'
          ? [
              { key: 'customer', defName: 'Customers' },
              { key: 'supplier', defName: 'Leather Suppliers' },
              { key: 'cutter_maker', defName: 'Cutter Makers' }
            ]
          : [
              { key: 'customer', defName: 'Customers' },
              { key: 'supplier', defName: 'Suppliers' },
              { key: 'bank', defName: 'Banks' }
            ];
      const activeBuiltIn = builtInDefaults.some(b => {
        const meta = settings.ledgerCategoryMeta?.[`${targetScope}_${b.key}`];
        if (meta?.deleted) return false;
        const effectiveName = (meta?.name || b.defName).trim().toLowerCase();
        return effectiveName === cleanName.toLowerCase();
      });
      if (activeBuiltIn) return true;
      return (customPartyCategories || []).some(
        c =>
          c.name.trim().toLowerCase() === cleanName.toLowerCase() &&
          (c.ledgerScope === targetScope || c.ledgerScope === 'both')
      );
    };

    const dupExists =
      scope === 'both'
        ? checkScopeDup('local') || checkScopeDup('export')
        : checkScopeDup(scope);
    if (dupExists) {
      throw new Error('This category name already exists.');
    }
    const now = new Date().toISOString();
    const cat: CustomPartyCategory = {
      id: uniqueId('pcat'),
      companyId: activeCompanyIdRef.current,
      name: cleanName,
      color: params.color || 'blue',
      ledgerScope: scope,
      createdAt: now,
      createdBy: currentUser?.fullName || currentUser?.name || 'Admin',
      updatedAt: now
    };
    if (db) {
      await rawSetDoc(rawDoc(db, 'custom_party_categories', cat.id), stripUndefined(cat));
    }
    setCustomPartyCategories(prev => [...prev.filter(x => x.id !== cat.id), cat].sort((a, b) => a.name.localeCompare(b.name)));
    showToast(`Category "${cleanName}" added.`, 'success');
    return cat;
  };

  const renameCustomPartyCategory = async (id: string, name: string, color?: CustomCategoryColor): Promise<void> => {
    const target = (customPartyCategories || []).find(c => c.id === id);
    if (!target) throw new Error('Category not found.');
    const targetScope: 'local' | 'export' = target.ledgerScope === 'local' ? 'local' : 'export';
    await renameLedgerCategory({ scope: targetScope, categoryKey: id, name, color });
  };

  const deleteCustomPartyCategory = async (id: string): Promise<void> => {
    assertCanDelete();
    const target = (customPartyCategories || []).find(c => c.id === id);
    if (!target) throw new Error('Category not found.');
    const usingCount = (parties || []).filter(p => p.customCategory === id).length;
    if (usingCount > 0) {
      throw new Error(`Cannot delete "${target.name}". Move or re-assign its ${usingCount} existing party/parties first.`);
    }
    if (db) {
      await deleteDoc(doc(db, 'custom_party_categories', id));
    }
    setCustomPartyCategories(prev => prev.filter(c => c.id !== id));
    showToast(`Category "${target.name}" deleted.`, 'info');
  };

  const renameLedgerCategory: FactoryContextType['renameLedgerCategory'] = async params => {
    const { scope, categoryKey, color } = params;
    const cleanName = (params.name || '').trim();
    if (!cleanName) throw new Error('Category Name cannot be empty.');
    if (categoryKey === 'all' || cleanName.toLowerCase() === 'all') {
      throw new Error('All tab cannot be edited or deleted.');
    }

    const builtInDefaults: Array<{ key: string; defName: string }> =
      scope === 'local'
        ? [
            { key: 'customer', defName: 'Customers' },
            { key: 'supplier', defName: 'Leather Suppliers' },
            { key: 'cutter_maker', defName: 'Cutter Makers' }
          ]
        : [
            { key: 'customer', defName: 'Customers' },
            { key: 'supplier', defName: 'Suppliers' },
            { key: 'bank', defName: 'Banks' }
          ];

    const dupBuiltIn = builtInDefaults.some(b => {
      if (b.key === categoryKey) return false;
      const meta = settings.ledgerCategoryMeta?.[`${scope}_${b.key}`];
      if (meta?.deleted) return false;
      const effName = (meta?.name || b.defName).trim().toLowerCase();
      return effName === cleanName.toLowerCase();
    });
    const dupCustom = (customPartyCategories || []).some(
      c =>
        c.id !== categoryKey &&
        (c.ledgerScope === 'both' || c.ledgerScope === scope) &&
        c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (dupBuiltIn || dupCustom) {
      throw new Error('This category name already exists.');
    }

    const now = new Date().toISOString();
    const isBuiltInKey = builtInDefaults.some(b => b.key === categoryKey);
    if (isBuiltInKey) {
      const metaKey = `${scope}_${categoryKey}`;
      const nextMeta = {
        ...(settings.ledgerCategoryMeta || {}),
        [metaKey]: {
          ...(settings.ledgerCategoryMeta?.[metaKey] || {}),
          name: cleanName,
          ...(color ? { color } : {}),
          deleted: false
        }
      };
      const cid = activeCompanyIdRef.current;
      if (db) {
        await rawSetDoc(
          rawDoc(db, 'settings', toCompanyScopedDocId('factory', cid)),
          stripUndefined({ companyId: cid, ledgerCategoryMeta: nextMeta, updatedAt: now }),
          { merge: true }
        );
      }
      setSettings(prev => ({ ...prev, ledgerCategoryMeta: nextMeta }));
      showToast(`Category renamed to "${cleanName}".`, 'success');
      return;
    }

    const target = (customPartyCategories || []).find(c => c.id === categoryKey);
    if (!target) throw new Error('Category not found.');
    const updates = stripUndefined({
      name: cleanName,
      ...(color ? { color } : {}),
      updatedAt: now
    });
    if (db) {
      await rawSetDoc(rawDoc(db, 'custom_party_categories', categoryKey), updates, { merge: true });
    }
    setCustomPartyCategories(prev =>
      prev.map(c => (c.id === categoryKey ? { ...c, ...updates } : c)).sort((a, b) => a.name.localeCompare(b.name))
    );
    showToast(`Category renamed to "${cleanName}".`, 'success');
  };

  const deleteLedgerCategory: FactoryContextType['deleteLedgerCategory'] = async params => {
    assertCanDelete();
    const { scope, categoryKey, moveToKey = 'all' } = params;
    if (categoryKey === 'all') {
      throw new Error('All tab cannot be edited or deleted.');
    }
    const builtInKeys = scope === 'local' ? ['customer', 'supplier', 'cutter_maker'] : ['customer', 'supplier', 'bank'];
    const isBuiltInKey = builtInKeys.includes(categoryKey);
    const customTarget = !isBuiltInKey ? (customPartyCategories || []).find(c => c.id === categoryKey) : undefined;
    if (!isBuiltInKey && !customTarget) {
      throw new Error('Category not found.');
    }

    const partyInScope = (p: Party) =>
      scope === 'local' ? p.ledgerScope === 'local' : p.ledgerScope !== 'local';

    const doesPartyBelongToCategory = (p: Party): boolean => {
      if (!partyInScope(p)) return false;
      if (!isBuiltInKey) {
        return p.customCategory === categoryKey;
      }
      if (p.customCategory) return false;
      if (scope === 'local') {
        if (categoryKey === 'customer') return p.type !== 'supplier' && p.type !== 'cutter_maker';
        return p.type === categoryKey;
      }
      const effExpCat = p.exportCategory || (p.type === 'supplier' ? 'supplier' : 'customer');
      return effExpCat === categoryKey;
    };

    const affectedParties = (parties || []).filter(doesPartyBelongToCategory);
    const now = new Date().toISOString();

    if (affectedParties.length > 0) {
      if (!moveToKey || moveToKey === categoryKey) {
        throw new Error('Please choose a valid destination category to move parties.');
      }
      const moveIsBuiltIn = builtInKeys.includes(moveToKey);
      const batch = db ? rawWriteBatch(db) : null;
      const updatedPartiesMap = new Map<string, Party>();

      affectedParties.forEach(p => {
        let nextParty: Party;
        let firestorePatch: Record<string, any>;
        if (moveToKey === 'all') {
          nextParty = { ...p, customCategory: '__all_only__', updatedAt: now };
          firestorePatch = { customCategory: '__all_only__', updatedAt: now };
        } else if (moveIsBuiltIn) {
          if (scope === 'local') {
            const nextType: PartyType =
              moveToKey === 'supplier'
                ? 'supplier'
                : moveToKey === 'cutter_maker'
                  ? 'cutter_maker'
                  : 'customer';
            nextParty = { ...p, type: nextType, updatedAt: now };
            delete nextParty.customCategory;
            firestorePatch = { type: nextType, customCategory: deleteField(), updatedAt: now };
          } else {
            const nextType: PartyType = moveToKey === 'supplier' ? 'supplier' : 'buyer';
            const nextExpCat: ExportPartyCategory =
              moveToKey === 'supplier' || moveToKey === 'bank' ? (moveToKey as ExportPartyCategory) : 'customer';
            nextParty = { ...p, type: nextType, exportCategory: nextExpCat, updatedAt: now };
            delete nextParty.customCategory;
            firestorePatch = { type: nextType, exportCategory: nextExpCat, customCategory: deleteField(), updatedAt: now };
          }
        } else {
          nextParty = { ...p, customCategory: moveToKey, updatedAt: now };
          firestorePatch = { customCategory: moveToKey, updatedAt: now };
        }
        updatedPartiesMap.set(p.id, nextParty);
        if (batch && db) {
          batch.update(doc(db, 'parties', p.id), firestorePatch);
        }
      });

      if (batch) {
        await batch.commit();
      }
      setParties(prev => prev.map(p => updatedPartiesMap.get(p.id) || p));
    }

    if (isBuiltInKey) {
      const metaKey = `${scope}_${categoryKey}`;
      const nextMeta = {
        ...(settings.ledgerCategoryMeta || {}),
        [metaKey]: {
          ...(settings.ledgerCategoryMeta?.[metaKey] || {}),
          deleted: true
        }
      };
      const cid = activeCompanyIdRef.current;
      if (db) {
        await rawSetDoc(
          rawDoc(db, 'settings', toCompanyScopedDocId('factory', cid)),
          stripUndefined({ companyId: cid, ledgerCategoryMeta: nextMeta, updatedAt: now }),
          { merge: true }
        );
      }
      setSettings(prev => ({ ...prev, ledgerCategoryMeta: nextMeta }));
      const label = settings.ledgerCategoryMeta?.[metaKey]?.name || categoryKey;
      showToast(`Category "${label}" deleted.`, 'info');
      return;
    }

    if (customTarget && customTarget.ledgerScope === 'both') {
      const remainingScope: 'local' | 'export' = scope === 'local' ? 'export' : 'local';
      if (db) {
        await rawSetDoc(
          rawDoc(db, 'custom_party_categories', categoryKey),
          { ledgerScope: remainingScope, updatedAt: now },
          { merge: true }
        );
      }
      setCustomPartyCategories(prev =>
        prev.map(c => (c.id === categoryKey ? { ...c, ledgerScope: remainingScope, updatedAt: now } : c))
      );
      showToast(`Category "${customTarget.name}" deleted.`, 'info');
      return;
    }

    if (db) {
      await deleteDoc(doc(db, 'custom_party_categories', categoryKey));
    }
    setCustomPartyCategories(prev => prev.filter(c => c.id !== categoryKey));
    showToast(`Category "${customTarget?.name || 'Category'}" deleted.`, 'info');
  };

  const mergeDuplicateParties = async (primaryId: string, duplicateIds: string[]): Promise<void> => {
    if (currentUser && currentUser.role !== 'admin') {
      throw new Error('Only Admin can merge duplicate parties.');
    }
    const primary = parties.find(p => p.id === primaryId);
    if (!primary) throw new Error('Primary party not found.');
    const dupSet = new Set(duplicateIds.filter(id => id && id !== primaryId));
    if (dupSet.size === 0) return;

    const dupParties = parties.filter(p => dupSet.has(p.id));
    const dupNameNorms = new Set(dupParties.map(p => p.name.trim().toLowerCase()));
    const addedOpening = dupParties.reduce((s, p) => s + (Number(p.openingBalance) || 0), 0);
    const addedBalance = dupParties.reduce((s, p) => s + (Number(p.currentBalance) || 0), 0);
    const now = new Date().toISOString();

    if (db) {
      const batch = writeBatch(db);
      if (addedOpening !== 0 || addedBalance !== 0) {
        batch.update(doc(db, 'parties', primary.id), {
          openingBalance: (Number(primary.openingBalance) || 0) + addedOpening,
          currentBalance: (Number(primary.currentBalance) || 0) + addedBalance,
          updatedAt: now
        });
      }
      exportBills.forEach(b => {
        if (dupSet.has(b.partyId)) {
          batch.update(doc(db!, 'export_bills', b.id), {
            partyId: primary.id,
            companyName: primary.name,
            updatedAt: now
          });
        }
      });
      receiveBills.forEach(r => {
        if (dupSet.has(r.partyId)) {
          batch.update(doc(db!, 'receive_bills', r.id), {
            partyId: primary.id,
            partyName: primary.name,
            updatedAt: now
          });
        }
      });
      partyTransactions.forEach(tx => {
        if (dupSet.has(tx.partyId)) {
          batch.update(doc(db!, 'party_transactions', tx.id), {
            partyId: primary.id,
            partyName: primary.name
          });
        }
      });
      orders.forEach(o => {
        if (
          dupSet.has(o.customerId || '') ||
          dupNameNorms.has((o.customerName || '').trim().toLowerCase())
        ) {
          batch.update(doc(db!, 'customer_orders', o.id), {
            customerId: primary.id,
            customerName: primary.name,
            updatedAt: now
          });
        }
      });
      dupSet.forEach(dId => {
        batch.delete(doc(db!, 'parties', dId));
      });
      await batch.commit();
    }

    setExportBills(prev =>
      prev.map(b => (dupSet.has(b.partyId) ? { ...b, partyId: primary.id, companyName: primary.name, updatedAt: now } : b))
    );
    setReceiveBills(prev =>
      prev.map(r => (dupSet.has(r.partyId) ? { ...r, partyId: primary.id, partyName: primary.name, updatedAt: now } : r))
    );
    setPartyTransactions(prev =>
      prev.map(tx => (dupSet.has(tx.partyId) ? { ...tx, partyId: primary.id, partyName: primary.name } : tx))
    );
    setOrders(prev =>
      prev.map(o =>
        dupSet.has(o.customerId || '') || dupNameNorms.has((o.customerName || '').trim().toLowerCase())
          ? { ...o, customerId: primary.id, customerName: primary.name, updatedAt: now }
          : o
      )
    );
    setParties(prev =>
      prev
        .filter(p => !dupSet.has(p.id))
        .map(p =>
          p.id === primary.id
            ? {
                ...p,
                openingBalance: (Number(p.openingBalance) || 0) + addedOpening,
                currentBalance: (Number(p.currentBalance) || 0) + addedBalance,
                updatedAt: now
              }
            : p
        )
    );

    showToast(`Merged ${dupParties.length} duplicate party record(s) into "${primary.name}".`, 'success');
  };

  const deleteCustomerOrder = async (orderId: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const targetOrder = orders.find(o => o.id === orderId);
    const targetOrderNo = (targetOrder?.orderNo || '').trim();

    const matchesOrder = (record: any): boolean => {
      if (!record) return false;
      if (record.orderId === orderId || record.customerOrderId === orderId) return true;
      if (targetOrderNo && record.orderNo && String(record.orderNo).trim() === targetOrderNo) return true;
      return false;
    };

    if (!opts?.skipRecycleBin && targetOrder) {
      await archiveToRecycleBin({
        whatWasDeleted: `Customer Order: ${targetOrder.orderNo} (${targetOrder.customerName})`,
        module: 'Customer Orders',
        itemType: 'order',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: targetOrder,
        relatedRecords: {
          cuttingEntries: cuttingEntries.filter(matchesOrder),
          cuttingTransactions: cuttingTransactions.filter(matchesOrder),
          cuttings: cuttings.filter(matchesOrder),
          deliveryHistory: deliveryHistory.filter(matchesOrder),
          orderDispatchHistory: orderDispatchHistory.filter(matchesOrder),
          stitchingOrders: stitchingOrders.filter(matchesOrder),
          stitchingHistory: stitchingHistory.filter(matchesOrder),
          stitcherKhataTransactions: stitcherKhataTransactions.filter(matchesOrder),
          stockLedger: stockLedger.filter(matchesOrder)
        }
      });
    }

    // Persist blocklist so seed orders or offline snapshots never resurrect this order
    await markOrdersDeleted([orderId]);

    const cuttingIdsToDelete = new Set<string>();
    const deliveryIdsToDelete = new Set<string>();
    const dispatchHistoryIdsToDelete = new Set<string>();
    const stitchingOrderIdsToDelete = new Set<string>();
    const stitchingHistoryIdsToDelete = new Set<string>();
    const khataIdsToDelete = new Set<string>();
    const invoiceIdsToDelete = new Set<string>();
    const stockLedgerIdsToDelete = new Set<string>();
    const legacyCuttingIdsToDelete = new Set<string>();
    const partyTxIdsToDelete = new Set<string>();
    const cashbookIdsToDelete = new Set<string>();
    const partyBalanceAdjustments = new Map<string, number>();

    // Gather matching IDs from local state first
    cuttingEntries.filter(matchesOrder).forEach(e => cuttingIdsToDelete.add(e.id));
    cuttingTransactions.filter(matchesOrder).forEach(t => cuttingIdsToDelete.add(t.id));
    cuttings.filter(matchesOrder).forEach(c => legacyCuttingIdsToDelete.add(c.id));
    deliveryHistory.filter(matchesOrder).forEach(d => {
      deliveryIdsToDelete.add(d.id);
      if (d.dispatchHistoryId) dispatchHistoryIdsToDelete.add(d.dispatchHistoryId);
    });
    orderDispatchHistory.filter(matchesOrder).forEach(h => dispatchHistoryIdsToDelete.add(h.id));
    stitchingOrders.filter(matchesOrder).forEach(so => stitchingOrderIdsToDelete.add(so.id));
    stitchingHistory
      .filter(h => matchesOrder(h) || (h.stitchingOrderId && stitchingOrderIdsToDelete.has(h.stitchingOrderId)))
      .forEach(h => stitchingHistoryIdsToDelete.add(h.id));
    stitcherKhataTransactions
      .filter(k => matchesOrder(k) || (k.stitchingOrderId && stitchingOrderIdsToDelete.has(k.stitchingOrderId)))
      .forEach(k => khataIdsToDelete.add(k.id));
    invoices.filter(matchesOrder).forEach(inv => invoiceIdsToDelete.add(inv.id));

    if (db) {
      try {
        const [
          entriesSnap,
          txSnap,
          cuttingsSnap,
          deliveriesSnap,
          dispatchSnap,
          stitchOrdersSnap,
          stitchHistorySnap,
          khataSnap,
          stockLedgerSnap,
          invoicesSnap,
          articleStockSnap,
          stockMgmtSnap,
          orderHistSubSnap,
          partyTxSnap,
          cashbookSnap
        ] = await Promise.all([
          getDocs(collection(db, 'cuttingEntries')),
          getDocs(collection(db, 'cutting_transactions')),
          getDocs(collection(db, 'cuttings')),
          getDocs(collection(db, 'stock_delivery_history')),
          getDocs(collection(db, 'order_dispatch_history')),
          getDocs(collection(db, 'stitching_orders')),
          getDocs(collection(db, 'stitching_history')),
          getDocs(collection(db, 'stitcher_khata_transactions')),
          getDocs(collection(db, 'stock_ledger')),
          getDocs(collection(db, 'sales_invoices')),
          getDocs(collection(db, 'article_stock')),
          getDocs(collection(db, 'stock_management')),
          getDocs(collection(db, 'customer_orders', orderId, 'order_history')),
          getDocs(collection(db, 'party_transactions')),
          getDocs(collection(db, 'cashbook'))
        ]);

        entriesSnap.docs.forEach(d => { if (matchesOrder(d.data())) cuttingIdsToDelete.add(d.id); });
        txSnap.docs.forEach(d => { if (matchesOrder(d.data())) cuttingIdsToDelete.add(d.id); });
        cuttingsSnap.docs.forEach(d => { if (matchesOrder(d.data())) legacyCuttingIdsToDelete.add(d.id); });
        deliveriesSnap.docs.forEach(d => {
          const data = d.data();
          if (matchesOrder(data)) {
            deliveryIdsToDelete.add(d.id);
            if (data.dispatchHistoryId) dispatchHistoryIdsToDelete.add(String(data.dispatchHistoryId));
          }
        });
        dispatchSnap.docs.forEach(d => {
          const data = d.data();
          if (matchesOrder(data)) {
            dispatchHistoryIdsToDelete.add(d.id);
            if (data.actionType === 'dispatched_to_customer') deliveryIdsToDelete.add(d.id);
          }
        });
        stitchOrdersSnap.docs.forEach(d => { if (matchesOrder(d.data())) stitchingOrderIdsToDelete.add(d.id); });
        stitchHistorySnap.docs.forEach(d => {
          const data = d.data();
          if (matchesOrder(data) || (data.stitchingOrderId && stitchingOrderIdsToDelete.has(String(data.stitchingOrderId)))) {
            stitchingHistoryIdsToDelete.add(d.id);
          }
        });
        khataSnap.docs.forEach(d => {
          const data = d.data();
          if (matchesOrder(data) || (data.stitchingOrderId && stitchingOrderIdsToDelete.has(String(data.stitchingOrderId)))) {
            khataIdsToDelete.add(d.id);
          }
        });
        invoicesSnap.docs.forEach(d => {
          const data = d.data();
          if (matchesOrder(data)) {
            invoiceIdsToDelete.add(d.id);
            const cId = String(data.customerId || '');
            const rem = Number(data.remaining) || 0;
            if (cId && rem > 0) {
              partyBalanceAdjustments.set(cId, (partyBalanceAdjustments.get(cId) || 0) + rem);
            }
          }
        });
        stockLedgerSnap.docs.forEach(d => {
          const data = d.data();
          const refId = String(data.referenceId || '');
          if (
            matchesOrder(data) ||
            (refId && (cuttingIdsToDelete.has(refId) || deliveryIdsToDelete.has(refId) || invoiceIdsToDelete.has(refId))) ||
            cuttingIdsToDelete.has(d.id.replace(/^stk-/, ''))
          ) {
            stockLedgerIdsToDelete.add(d.id);
          }
        });
        partyTxSnap.docs.forEach(d => {
          const refId = String(d.data()?.referenceId || '');
          if (refId && (invoiceIdsToDelete.has(refId) || cuttingIdsToDelete.has(refId) || legacyCuttingIdsToDelete.has(refId))) {
            partyTxIdsToDelete.add(d.id);
          }
        });
        cashbookSnap.docs.forEach(d => {
          const refId = String(d.data()?.referenceId || '');
          if (refId && (invoiceIdsToDelete.has(refId) || deliveryIdsToDelete.has(refId))) {
            cashbookIdsToDelete.add(d.id);
          }
        });

        await Promise.all([
          markCuttingIdsDeleted([...cuttingIdsToDelete, ...legacyCuttingIdsToDelete]),
          markDeliveriesDeleted([...deliveryIdsToDelete])
        ]);

        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

        cuttingIdsToDelete.forEach(cId => {
          ops.push(b => b.delete(doc(db!, 'cuttingEntries', cId)));
          ops.push(b => b.delete(doc(db!, 'cutting_transactions', cId)));
        });
        legacyCuttingIdsToDelete.forEach(cId => {
          ops.push(b => b.delete(doc(db!, 'cuttings', cId)));
        });
        deliveryIdsToDelete.forEach(delId => {
          ops.push(b => b.delete(doc(db!, 'stock_delivery_history', delId)));
        });
        dispatchHistoryIdsToDelete.forEach(dhId => {
          ops.push(b => b.delete(doc(db!, 'order_dispatch_history', dhId)));
        });
        stitchingOrderIdsToDelete.forEach(soId => {
          ops.push(b => b.delete(doc(db!, 'stitching_orders', soId)));
        });
        stitchingHistoryIdsToDelete.forEach(shId => {
          ops.push(b => b.delete(doc(db!, 'stitching_history', shId)));
        });
        khataIdsToDelete.forEach(kId => {
          ops.push(b => b.delete(doc(db!, 'stitcher_khata_transactions', kId)));
        });
        invoiceIdsToDelete.forEach(invId => {
          ops.push(b => b.delete(doc(db!, 'sales_invoices', invId)));
        });
        stockLedgerIdsToDelete.forEach(slId => {
          ops.push(b => b.delete(doc(db!, 'stock_ledger', slId)));
        });
        partyTxIdsToDelete.forEach(ptId => {
          ops.push(b => b.delete(doc(db!, 'party_transactions', ptId)));
        });
        cashbookIdsToDelete.forEach(cbId => {
          ops.push(b => b.delete(doc(db!, 'cashbook', cbId)));
        });
        orderHistSubSnap.docs.forEach(subDoc => {
          ops.push(b => b.delete(doc(db!, 'customer_orders', orderId, 'order_history', subDoc.id)));
        });

        for (const [pId, deductAmt] of partyBalanceAdjustments.entries()) {
          const pSnap = await getDoc(doc(db, 'parties', pId));
          if (pSnap.exists()) {
            const cur = Number(pSnap.data()?.currentBalance) || 0;
            ops.push(b => b.update(doc(db!, 'parties', pId), {
              currentBalance: cur - deductAmt,
              updatedAt: new Date().toISOString()
            }));
          }
        }

        // Clean matching entries from article_stock
        articleStockSnap.docs.forEach(aDoc => {
          const data = aDoc.data();
          const cutHist: any[] = Array.isArray(data.cuttingHistory) ? data.cuttingHistory : [];
          const delHist: any[] = Array.isArray(data.deliveryHistory) ? data.deliveryHistory : [];

          const nextCutHist = cutHist.filter(h => !matchesOrder(h) && !cuttingIdsToDelete.has(String(h?.receiveId || '')));
          const nextDelHist = delHist.filter(h => !matchesOrder(h) && !deliveryIdsToDelete.has(String(h?.deliveryId || '')));

          if (nextCutHist.length !== cutHist.length || nextDelHist.length !== delHist.length) {
            const removedCutPairs = cutHist
              .filter(h => matchesOrder(h) || cuttingIdsToDelete.has(String(h?.receiveId || '')))
              .reduce((s, h) => s + (Number(h?.pairs) || 0), 0);
            const removedDelPairs = delHist
              .filter(h => matchesOrder(h) || deliveryIdsToDelete.has(String(h?.deliveryId || '')))
              .reduce((s, h) => s + (Number(h?.pairs) || 0), 0);

            const nextReceived = Math.max(0, (Number(data.totalReceived) || 0) - removedCutPairs);
            const nextDelivered = Math.max(0, (Number(data.totalDelivered) || 0) - removedDelPairs);
            const nextAvailable = nextReceived - nextDelivered;

            ops.push(b => b.update(doc(db!, 'article_stock', aDoc.id), {
              cuttingHistory: nextCutHist,
              deliveryHistory: nextDelHist,
              totalReceived: nextReceived,
              totalDelivered: nextDelivered,
              totalAvailable: nextAvailable,
              lastUpdated: new Date().toISOString()
            }));
          }
        });

        // Clean matching cutting receiveIds and deliveryIds from stock_management
        stockMgmtSnap.docs.forEach(sDoc => {
          const data = sDoc.data();
          const recIds: string[] = Array.isArray(data.receiveIds) ? data.receiveIds : [];
          const delIds: string[] = Array.isArray(data.deliveryIds) ? data.deliveryIds : [];

          const removedRecIds = recIds.filter(rId => cuttingIdsToDelete.has(rId));
          const removedDelIds = delIds.filter(dId => deliveryIdsToDelete.has(dId));

          if (removedRecIds.length > 0 || removedDelIds.length > 0) {
            const removedRecQty = removedRecIds.reduce((sum, rId) => {
              const eDoc = entriesSnap.docs.find(d => d.id === rId);
              const tDoc = txSnap.docs.find(d => d.id === rId);
              const raw = eDoc?.data() || tDoc?.data();
              return sum + Math.abs(Number(raw?.pairs ?? raw?.totalQty ?? raw?.qty ?? 0));
            }, 0);
            const removedDelQty = removedDelIds.reduce((sum, dId) => {
              const dDoc = deliveriesSnap.docs.find(d => d.id === dId);
              const localD = deliveryHistory.find(d => d.id === dId);
              const raw = dDoc?.data() || localD;
              return sum + Math.abs(Number(raw?.quantity ?? 0));
            }, 0);

            const nextRecIds = recIds.filter(rId => !cuttingIdsToDelete.has(rId));
            const nextDelIds = delIds.filter(dId => !deliveryIdsToDelete.has(dId));
            const nextCuttingReceived = Math.max(0, (Number(data.totalCuttingReceived) || 0) - removedRecQty);
            const nextDelivered = Math.max(0, (Number(data.totalDelivered) || 0) - removedDelQty);
            const nextBalance = nextCuttingReceived - nextDelivered;

            if (nextRecIds.length === 0 && nextDelIds.length === 0 && nextCuttingReceived === 0 && nextDelivered === 0) {
              ops.push(b => b.delete(doc(db!, 'stock_management', sDoc.id)));
            } else {
              ops.push(b => b.update(doc(db!, 'stock_management', sDoc.id), {
                receiveIds: nextRecIds,
                deliveryIds: nextDelIds,
                totalCuttingReceived: nextCuttingReceived,
                totalStock: nextCuttingReceived,
                qty: nextCuttingReceived,
                totalDelivered: nextDelivered,
                balance: nextBalance,
                updatedAt: new Date().toISOString()
              }));
            }
          }
        });

        // Recalculate affected cutters' balances from remaining cutting entries
        const remainingEntriesForCutters = entriesSnap.docs
          .filter(d => !cuttingIdsToDelete.has(d.id) && !d.data()?.isDeleted)
          .map(d => d.data());
        const affectedCutterIds = new Set<string>();
        entriesSnap.docs.forEach(d => {
          if (cuttingIdsToDelete.has(d.id) && d.data()?.cutterId) {
            affectedCutterIds.add(String(d.data().cutterId));
          }
        });
        txSnap.docs.forEach(d => {
          if (cuttingIdsToDelete.has(d.id) && d.data()?.cutterId) {
            affectedCutterIds.add(String(d.data().cutterId));
          }
        });
        affectedCutterIds.forEach(cutterId => {
          const cutterRows = remainingEntriesForCutters.filter(e => e.cutterId === cutterId);
          const totalGiven = cutterRows
            .filter(e => e.type === 'GIVE')
            .reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty ?? e.qty ?? 0)), 0);
          const totalReceived = cutterRows
            .filter(e => e.type === 'RECEIVE')
            .reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty ?? e.qty ?? 0)), 0);
          const totalReturned = cutterRows
            .filter(e => e.type === 'RETURN')
            .reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty ?? e.qty ?? 0)), 0);
          ops.push(b => b.update(doc(db!, 'cutters', cutterId), {
            totalGiven,
            totalReceived: Math.max(0, totalReceived - totalReturned),
            pendingBalance: Math.max(0, totalGiven - Math.max(0, totalReceived - totalReturned)),
            updatedAt: new Date().toISOString()
          }));
        });

        // Finally delete the customer_orders document itself
        ops.push(b => b.delete(doc(db!, 'customer_orders', orderId)));

        // Commit in chunks of 450 operations to stay safely under Firestore 500-op batch limit
        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      } catch (e) {
        console.error('Error cascade deleting customer order from Firestore:', e);
      }
    } else {
      await Promise.all([
        markCuttingIdsDeleted([...cuttingIdsToDelete, ...legacyCuttingIdsToDelete]),
        markDeliveriesDeleted([...deliveryIdsToDelete])
      ]);
    }

    // Update all React state immediately so UI updates without refresh
    setOrders(prev => prev.filter(o => o.id !== orderId));
    setCuttingEntries(prev => prev.filter(e => !matchesOrder(e) && !cuttingIdsToDelete.has(e.id)));
    setCuttingTransactions(prev => prev.filter(t => !matchesOrder(t) && !cuttingIdsToDelete.has(t.id)));
    setCuttings(prev => prev.filter(c => !matchesOrder(c) && !legacyCuttingIdsToDelete.has(c.id)));
    setDeliveryHistory(prev => prev.filter(d => !matchesOrder(d) && !deliveryIdsToDelete.has(d.id)));
    setOrderDispatchHistory(prev => prev.filter(h => !matchesOrder(h) && !dispatchHistoryIdsToDelete.has(h.id)));
    setStitchingOrders(prev => prev.filter(so => !matchesOrder(so) && !stitchingOrderIdsToDelete.has(so.id)));
    setStitchingHistory(prev => prev.filter(h => !matchesOrder(h) && !stitchingHistoryIdsToDelete.has(h.id)));
    setStitcherKhataTransactions(prev => prev.filter(k => !matchesOrder(k) && !khataIdsToDelete.has(k.id)));
    setInvoices(prev => prev.filter(inv => !matchesOrder(inv) && !invoiceIdsToDelete.has(inv.id)));
    setPartyTransactions(prev => prev.filter(pt => !partyTxIdsToDelete.has(pt.id) && !invoiceIdsToDelete.has(pt.referenceId || '') && !cuttingIdsToDelete.has(pt.referenceId || '')));
    setCashbook(prev => prev.filter(cb => !cashbookIdsToDelete.has(cb.id) && !invoiceIdsToDelete.has(cb.referenceId || '') && !deliveryIdsToDelete.has(cb.referenceId || '')));
    if (partyBalanceAdjustments.size > 0) {
      setParties(prev => prev.map(p => {
        const deduct = partyBalanceAdjustments.get(p.id);
        return deduct ? { ...p, currentBalance: p.currentBalance - deduct } : p;
      }));
    }
    setStockLedger(prev => prev.filter(sl =>
      !matchesOrder(sl) &&
      !stockLedgerIdsToDelete.has(sl.id) &&
      !cuttingIdsToDelete.has(sl.referenceId || '') &&
      !deliveryIdsToDelete.has(sl.referenceId || '') &&
      !invoiceIdsToDelete.has(sl.referenceId || '')
    ));

    setArticleStock(prev => prev.map(a => {
      const nextCut = (a.cuttingHistory || []).filter(h => !matchesOrder(h) && !cuttingIdsToDelete.has(h.receiveId || ''));
      const nextDel = (a.deliveryHistory || []).filter(h => !matchesOrder(h) && !deliveryIdsToDelete.has(h.deliveryId || ''));
      if (nextCut.length === (a.cuttingHistory || []).length && nextDel.length === (a.deliveryHistory || []).length) {
        return a;
      }
      const nextRec = nextCut.reduce((s, h) => s + (Number(h.pairs) || 0), 0);
      const nextOut = nextDel.reduce((s, h) => s + (Number(h.pairs) || 0), 0);
      return {
        ...a,
        cuttingHistory: nextCut,
        deliveryHistory: nextDel,
        totalReceived: nextRec,
        totalDelivered: nextOut,
        totalAvailable: nextRec - nextOut
      };
    }));

    setStockManagement(prev => prev.map(s => ({
      ...s,
      receiveIds: (s.receiveIds || []).filter(rId => !cuttingIdsToDelete.has(rId)),
      deliveryIds: (s.deliveryIds || []).filter(dId => !deliveryIdsToDelete.has(dId))
    })));

    const totalCuttingRemoved = cuttingIdsToDelete.size + legacyCuttingIdsToDelete.size;
    const totalStockOutRemoved = deliveryIdsToDelete.size + dispatchHistoryIdsToDelete.size;

    if (selectedOrderId === orderId) setSelectedOrderId(null);
    showToast(`Order & all related records deleted (Cutting: ${totalCuttingRemoved}, Stock Out: ${totalStockOutRemoved})`, 'info');
  };

  // --- CUTTERS & DUAL ENTRY BATCH TRANSACTIONS ---
  const addCutter = async (data: { name: string; khataName?: string; phone?: string; address?: string; perPairRate?: number; cutterType: CutterCategory }): Promise<Cutter> => {
    const id = 'cutter-' + Date.now();
    const now = new Date().toISOString();
    const newCutter: Cutter = {
      id,
      name: data.name.trim(),
      khataName: data.khataName?.trim() || `${data.name.trim()} Ledger`,
      phone: data.phone?.trim() || '',
      address: data.address?.trim() || '',
      perPairRate: Number(data.perPairRate) || 0,
      cutterType: data.cutterType,
      totalGiven: 0,
      totalReceived: 0,
      pendingBalance: 0,
      createdAt: now,
      updatedAt: now,
      isActive: true,
      status: 'active'
    };

    if (db) {
      try {
        await setDoc(doc(db, 'cutters', id), newCutter);
      } catch (e) {
        console.error('Error saving cutter:', e);
        throw e;
      }
    } else {
      throw new Error('Firestore is not available. The cutter was not saved.');
    }

    setCutters(prev => dedupeCuttersList([...prev.filter(c => c.id !== id), newCutter]));
    showToast(`Cutter "${newCutter.name}" added successfully`);
    return newCutter;
  };

  const updateCutter = async (
    id: string,
    updates: Pick<Cutter, 'name' | 'khataName' | 'phone' | 'perPairRate'>
  ): Promise<void> => {
    if (!db) throw new Error('Firestore is not available. Cutter details were not updated.');
    const normalized = {
      ...updates,
      name: updates.name.trim(),
      khataName: updates.khataName?.trim() || `${updates.name.trim()} Ledger`,
      phone: updates.phone?.trim() || '',
      perPairRate: Number(updates.perPairRate) || 0,
      updatedAt: new Date().toISOString()
    };
    await updateDoc(doc(db, 'cutters', id), normalized);
    setCutters(previous => previous.map(cutter => cutter.id === id ? { ...cutter, ...normalized } : cutter));
    showToast('Ledger updated successfully.');
  };

  const setCutterActive = async (id: string, isActive: boolean): Promise<void> => {
    if (!db) throw new Error('Firestore is not available. Status was not updated.');
    const statusUpdates = isActive
      ? { isActive: true, status: 'active' as const, deactivatedAt: null, deactivatedReason: '' }
      : { isActive: false, status: 'deactive' as const, deactivatedAt: serverTimestamp() };
    await updateDoc(doc(db, 'cutters', id), statusUpdates);
    setCutters(previous => previous.map(cutter => cutter.id === id ? {
      ...cutter,
      ...statusUpdates,
      deactivatedAt: isActive ? undefined : new Date().toISOString()
    } : cutter));
  };

  const deleteCutterWithOptions = async (
    id: string,
    options: CutterDeleteOptions,
    reason?: string
  ): Promise<void> => {
    assertCanDelete();
    if (!db) throw new Error('Firestore is not available. The cutter was not deleted.');
    if (!options.deleteCutterFromRoster && !options.deleteOrderCutting && !options.deleteStockDetail) {
      throw new Error('Please select at least 1 box first.');
    }

    const targetCutter = cutters.find(c => c.id === id);
    const cutterName = targetCutter?.name || 'Cutter';

    const [entrySnap, transactionSnap, cuttingsSnap, nasimPaySnap, orderHistDispatchSnap] = await Promise.all([
      getDocs(collection(db, 'cuttingEntries')),
      getDocs(collection(db, 'cutting_transactions')),
      getDocs(collection(db, 'cuttings')),
      getDocs(collection(db, 'nasim_ledger_payments')),
      getDocs(collection(db, 'order_dispatch_history'))
    ]);

    const matchedEntryDocs = entrySnap.docs.filter(d => d.data().cutterId === id);
    const matchedTxDocs = transactionSnap.docs.filter(d => d.data().cutterId === id);
    const matchedLegacyDocs = cuttingsSnap.docs.filter(d => d.data().personId === id);
    const isNasim = id === 'cutter-nasim' || cutterName.trim().toLowerCase().includes('nasim');
    const matchedNasimDocs = isNasim ? nasimPaySnap.docs : [];

    // Archive complete reversible snapshot to Recycle Bin
    await archiveToRecycleBin({
      whatWasDeleted: `Cutter Action: ${cutterName} (${[
        options.deleteCutterFromRoster ? 'Roster' : '',
        options.deleteOrderCutting ? 'Order Cutting' : '',
        options.deleteStockDetail ? 'Stock Detail' : ''
      ].filter(Boolean).join(', ')})`,
      module: 'Cutting Management',
      itemType: 'cutter',
      deletedBy: 'Admin',
      reason,
      originalData: { cutter: targetCutter || { id, name: cutterName }, options },
      relatedRecords: {
        cuttingEntries: matchedEntryDocs.map(d => ({ ...d.data(), id: d.id })),
        cuttingTransactions: matchedTxDocs.map(d => ({ ...d.data(), id: d.id })),
        cuttings: matchedLegacyDocs.map(d => ({ ...d.data(), id: d.id })),
        nasimPayments: matchedNasimDocs.map(d => ({ ...d.data(), id: d.id }))
      }
    });

    const entryIds = matchedEntryDocs.map(d => d.id);
    const transactionIds = matchedTxDocs.map(d => d.id);
    const legacyCuttingIds = matchedLegacyDocs.map(d => d.id);
    const allEntryIdSet = new Set([...entryIds, ...transactionIds, ...legacyCuttingIds]);
    const affectedArticles = Array.from(
      new Set(
        [
          ...matchedEntryDocs.map(d => String(d.data().articleTitle || d.data().article || '').trim()),
          ...matchedTxDocs.map(d => String(d.data().articleTitle || d.data().article || '').trim())
        ].filter(Boolean)
      )
    );
    const deletedCutterLabel = options.deleteCutterFromRoster ? `${cutterName} (Cutter Deleted)` : cutterName;
    const now = new Date().toISOString();
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    if (options.deleteOrderCutting && options.deleteStockDetail) {
      // Case A: Both Order cutting and Stock detail deleted permanently
      await markCuttingIdsDeleted(allEntryIdSet);
      entryIds.forEach(eId => ops.push(b => b.delete(doc(db!, 'cuttingEntries', eId))));
      transactionIds.forEach(txId => ops.push(b => b.delete(doc(db!, 'cutting_transactions', txId))));
      legacyCuttingIds.forEach(cId => ops.push(b => b.delete(doc(db!, 'cuttings', cId))));
      orderHistDispatchSnap.docs.forEach(d => {
        if (allEntryIdSet.has(d.id) || allEntryIdSet.has(String(d.data()?.cuttingId || ''))) {
          ops.push(b => b.delete(doc(db!, 'order_dispatch_history', d.id)));
        }
      });
      allEntryIdSet.forEach(eId => {
        ops.push(b => b.delete(doc(db!, 'stock_ledger', `stk-${eId}`)));
      });
      for (const ord of orders) {
        const subSnap = await getDocs(collection(db, 'customer_orders', ord.id, 'order_history'));
        subSnap.docs.forEach(s => {
          if (allEntryIdSet.has(s.id) || allEntryIdSet.has(String(s.data()?.cuttingId || ''))) {
            ops.push(b => b.delete(doc(db!, 'customer_orders', ord.id, 'order_history', s.id)));
          }
        });
      }
    } else if (options.deleteOrderCutting && !options.deleteStockDetail) {
      // Case B: Remove from Order ONLY, keep as Factory Stock in Stock Management
      matchedEntryDocs.forEach(d => {
        ops.push(b =>
          b.set(
            doc(db!, 'cuttingEntries', d.id),
            stripUndefined({
              orderId: '',
              orderNo: '',
              customerName: 'Factory Stock',
              customerOrder: 'Factory Stock',
              hideInOrder: true,
              hideInStock: false,
              isDirectStock: true,
              isCompanyStockFromCutterDelete: true,
              deletedCutterDisplay: deletedCutterLabel,
              updatedAt: now
            }),
            { merge: true }
          )
        );
      });
      matchedTxDocs.forEach(d => {
        ops.push(b =>
          b.set(
            doc(db!, 'cutting_transactions', d.id),
            stripUndefined({
              orderId: '',
              orderNo: '',
              customerName: 'Factory Stock',
              customerOrder: 'Factory Stock',
              hideInOrder: true,
              hideInStock: false,
              isDirectStock: true,
              isCompanyStockFromCutterDelete: true,
              deletedCutterDisplay: deletedCutterLabel,
              updatedAt: now
            }),
            { merge: true }
          )
        );
      });
      legacyCuttingIds.forEach(cId => ops.push(b => b.delete(doc(db!, 'cuttings', cId))));
      orderHistDispatchSnap.docs.forEach(d => {
        if (allEntryIdSet.has(d.id) || allEntryIdSet.has(String(d.data()?.cuttingId || ''))) {
          ops.push(b => b.delete(doc(db!, 'order_dispatch_history', d.id)));
        }
      });
      for (const ord of orders) {
        const subSnap = await getDocs(collection(db, 'customer_orders', ord.id, 'order_history'));
        subSnap.docs.forEach(s => {
          if (allEntryIdSet.has(s.id) || allEntryIdSet.has(String(s.data()?.cuttingId || ''))) {
            ops.push(b => b.delete(doc(db!, 'customer_orders', ord.id, 'order_history', s.id)));
          }
        });
      }
    } else if (!options.deleteOrderCutting && options.deleteStockDetail) {
      // Case C: Remove from Stock Management ONLY, keep in Customer Orders
      matchedEntryDocs.forEach(d => {
        ops.push(b =>
          b.set(
            doc(db!, 'cuttingEntries', d.id),
            stripUndefined({
              hideInStock: true,
              deletedCutterDisplay: deletedCutterLabel,
              updatedAt: now
            }),
            { merge: true }
          )
        );
      });
      matchedTxDocs.forEach(d => {
        ops.push(b =>
          b.set(
            doc(db!, 'cutting_transactions', d.id),
            stripUndefined({
              hideInStock: true,
              deletedCutterDisplay: deletedCutterLabel,
              updatedAt: now
            }),
            { merge: true }
          )
        );
      });
      allEntryIdSet.forEach(eId => {
        ops.push(b => b.delete(doc(db!, 'stock_ledger', `stk-${eId}`)));
      });
    } else if (options.deleteCutterFromRoster) {
      // Case D: Only cutter removed from Roster — mark kept entries with "<Name> (Cutter Deleted)"
      matchedEntryDocs.forEach(d => {
        ops.push(b =>
          b.set(
            doc(db!, 'cuttingEntries', d.id),
            stripUndefined({ deletedCutterDisplay: deletedCutterLabel, updatedAt: now }),
            { merge: true }
          )
        );
      });
      matchedTxDocs.forEach(d => {
        ops.push(b =>
          b.set(
            doc(db!, 'cutting_transactions', d.id),
            stripUndefined({ deletedCutterDisplay: deletedCutterLabel, updatedAt: now }),
            { merge: true }
          )
        );
      });
    }

    if (options.deleteCutterFromRoster) {
      if (isNasim) {
        matchedNasimDocs.forEach(d => ops.push(b => b.delete(doc(db!, 'nasim_ledger_payments', d.id))));
      }
      ops.push(b => b.delete(doc(db!, 'cutters', id)));
    } else if (options.deleteOrderCutting && options.deleteStockDetail) {
      ops.push(b => b.update(doc(db!, 'cutters', id), { totalGiven: 0, totalReceived: 0, pendingBalance: 0, updatedAt: now }));
    }

    for (let i = 0; i < ops.length; i += 450) {
      const batch = writeBatch(db);
      ops.slice(i, i + 450).forEach(fn => fn(batch));
      await batch.commit();
    }

    // Immediate local React state updates
    if (options.deleteCutterFromRoster) {
      setCutters(previous => previous.filter(c => c.id !== id));
    } else if (options.deleteOrderCutting && options.deleteStockDetail) {
      setCutters(previous => previous.map(c => (c.id === id ? { ...c, totalGiven: 0, totalReceived: 0, pendingBalance: 0 } : c)));
    }

    if (options.deleteOrderCutting && options.deleteStockDetail) {
      setCuttingEntries(previous => previous.filter(entry => entry.cutterId !== id));
      setCuttingTransactions(previous => previous.filter(tx => tx.cutterId !== id));
      setCuttings(previous => previous.filter(c => c.personId !== id));
      setOrderDispatchHistory(previous => previous.filter(h => !allEntryIdSet.has(h.id) && !allEntryIdSet.has((h as any).cuttingId || '')));
    } else if (options.deleteOrderCutting && !options.deleteStockDetail) {
      setCuttingEntries(previous =>
        previous.map(e =>
          e.cutterId === id
            ? {
                ...e,
                orderId: '',
                orderNo: '',
                customerName: 'Factory Stock',
                customerOrder: 'Factory Stock',
                hideInOrder: true,
                hideInStock: false,
                isDirectStock: true,
                isCompanyStockFromCutterDelete: true,
                deletedCutterDisplay: deletedCutterLabel
              }
            : e
        )
      );
      setCuttingTransactions(previous =>
        previous.map(tx =>
          tx.cutterId === id
            ? {
                ...tx,
                orderId: '',
                orderNo: '',
                customerName: 'Factory Stock',
                customerOrder: 'Factory Stock',
                hideInOrder: true,
                hideInStock: false,
                isDirectStock: true,
                isCompanyStockFromCutterDelete: true,
                deletedCutterDisplay: deletedCutterLabel
              }
            : tx
        )
      );
      setCuttings(previous => previous.filter(c => c.personId !== id));
      setOrderDispatchHistory(previous => previous.filter(h => !allEntryIdSet.has(h.id) && !allEntryIdSet.has((h as any).cuttingId || '')));
    } else if (!options.deleteOrderCutting && options.deleteStockDetail) {
      setCuttingEntries(previous =>
        previous.map(e => (e.cutterId === id ? { ...e, hideInStock: true, deletedCutterDisplay: deletedCutterLabel } : e))
      );
      setCuttingTransactions(previous =>
        previous.map(tx => (tx.cutterId === id ? { ...tx, hideInStock: true, deletedCutterDisplay: deletedCutterLabel } : tx))
      );
    } else if (options.deleteCutterFromRoster) {
      setCuttingEntries(previous =>
        previous.map(e => (e.cutterId === id ? { ...e, deletedCutterDisplay: deletedCutterLabel } : e))
      );
      setCuttingTransactions(previous =>
        previous.map(tx => (tx.cutterId === id ? { ...tx, deletedCutterDisplay: deletedCutterLabel } : tx))
      );
    }

    if (options.deleteStockDetail && affectedArticles.length > 0) {
      await resyncStockFromHistory(affectedArticles, { silent: true });
    }

    showToast(`Cutter delete action completed (${cutterName}). Archived in Recycle Bin.`, 'info');
  };

  const deleteCutter = async (id: string, deleteLedgerData = false, reason?: string): Promise<void> => {
    assertCanDelete();
    await deleteCutterWithOptions(
      id,
      {
        deleteCutterFromRoster: true,
        deleteOrderCutting: deleteLedgerData,
        deleteStockDetail: deleteLedgerData
      },
      reason
    );
  };

  const saveCuttingTransaction = async (data: {
    cutterId: string;
    cutterName: string;
    cutterType: CutterCategory;
    type: 'GIVE' | 'RECEIVE';
    date: string;
    qty: number;
    totalQty?: number;
    rate?: number;
    article: string;
    articleTitle?: string;
    orderId?: string;
    orderNo?: string;
    customerName?: string;
    size?: string;
    sizeName?: string;
    average?: string;
    remarks?: string;
    totalBalance?: number;
    customerOrder?: string;
    sizes?: SizeMatrix;
    billNo?: string;
    factoryName?: string;
    addToStock?: boolean;
    isExtraCutting?: boolean;
    extraCuttingQty?: number;
    isMismatch?: boolean;
    mismatchConfirmed?: boolean;
    orderArticlesAtTime?: string[];
    mismatchNote?: string;
    isDirectStock?: boolean;
    notes?: string;
  }): Promise<CuttingTransaction> => {
    const now = new Date().toISOString();
    const txId = 'CUT-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);
    const targetCutter = cutters.find(c => c.id === data.cutterId);
    const safeCutterName = String(data.cutterName || targetCutter?.name || targetCutter?.khataName || 'Cutting Master').trim() || 'Cutting Master';
    const safeCutterType: CutterCategory = data.cutterType || targetCutter?.cutterType || 'cutting_man';
    const safeArticle = String(data.article || data.articleTitle || '').trim();
    const safeArticleTitle = String(data.articleTitle || safeArticle).trim();
    const resolvedCustomerName = data.customerName?.trim() || (data.type === 'RECEIVE' && !data.orderId ? 'Stock - No Order' : '');
    const resolvedCustomerOrder = data.customerOrder?.trim() || (data.orderId ? data.orderNo || '' : (data.type === 'RECEIVE' ? 'Stock - No Order' : 'Direct Cutting'));
    const isExtraCutting = Boolean(data.isExtraCutting && data.type === 'RECEIVE');
    const extraCuttingQty = isExtraCutting ? Math.abs(data.qty) : 0;
    const isMismatch = Boolean(data.isMismatch && data.type === 'RECEIVE');
    const mismatchConfirmed = Boolean(data.mismatchConfirmed && isMismatch);
    const orderArticlesAtTime = Array.isArray(data.orderArticlesAtTime) ? data.orderArticlesAtTime : undefined;
    const mismatchNote = data.mismatchNote || undefined;

    const txDoc: CuttingTransaction = stripUndefined({
      id: txId,
      cutterId: data.cutterId,
      cutterName: safeCutterName,
      cutterType: safeCutterType,
      type: data.type,
      date: data.date || now.slice(0, 10),
      qty: Number(data.qty) || 0,
      totalQty: data.totalQty ?? data.qty,
      rate: Number(data.rate) || 0,
      lotTotal: data.qty * (Number(data.rate) || 0),
      article: safeArticle,
      articleTitle: safeArticleTitle,
      size: data.size || '',
      sizeName: data.sizeName || data.size || '',
      average: data.average || '',
      remarks: data.remarks || '',
      totalBalance: data.totalBalance ?? data.qty * (Number(data.rate) || 0),
      customerOrder: resolvedCustomerOrder,
      orderId: data.orderId || '',
      orderNo: data.orderNo || '',
      customerName: resolvedCustomerName,
      sizes: data.sizes || { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 },
      billNo: data.billNo || '',
      factoryName: data.factoryName || '',
      addToStock: data.type === 'RECEIVE' ? true : !!data.addToStock,
      isExtraCutting,
      extraCuttingQty,
      isMismatch,
      mismatchConfirmed,
      orderArticlesAtTime,
      mismatchNote,
      isDirectStock: Boolean(data.isDirectStock),
      notes: data.notes || '',
      createdAt: now
    });
    const entry: CuttingEntry = stripUndefined({
      id: txId,
      cutterId: data.cutterId,
      cutterName: safeCutterName,
      type: data.type,
      date: data.date || now.slice(0, 10),
      customerName: resolvedCustomerName,
      article: safeArticle,
      articleTitle: safeArticleTitle,
      size: data.size || '',
      sizeName: data.sizeName || data.size || '',
      average: data.average || '',
      remarks: data.remarks || '',
      pairs: Number(data.qty) || 0,
      totalQty: data.totalQty ?? data.qty,
      rate: Number(data.rate) || 0,
      lotTotal: data.qty * (Number(data.rate) || 0),
      totalBalance: data.totalBalance ?? data.qty * (Number(data.rate) || 0),
      customerOrder: resolvedCustomerOrder,
      orderId: data.orderId || '',
      orderNo: data.orderNo || '',
      isDirectStock: Boolean(data.isDirectStock),
      runningBalance: 0,
      billNo: data.billNo || '',
      isExtraCutting,
      extraCuttingQty,
      isMismatch,
      mismatchConfirmed,
      orderArticlesAtTime,
      mismatchNote,
      createdAt: now
    });
    const legacyEntries = cuttingTransactions
      .filter(tx => tx.cutterId === data.cutterId && tx.id !== entry.id && !cuttingEntries.some(saved => saved.id === tx.id))
      .map(tx => stripUndefined({
        id: tx.id,
        cutterId: tx.cutterId,
        cutterName: String(tx.cutterName || safeCutterName).trim() || 'Cutting Master',
        type: tx.type,
        date: tx.date || now.slice(0, 10),
        customerName: tx.customerName || '',
        article: tx.article || tx.articleTitle || '',
        articleTitle: tx.articleTitle || tx.article || '',
        size: tx.size || '',
        sizeName: tx.sizeName || tx.size || '',
        average: tx.average || '',
        remarks: tx.remarks || tx.notes || '',
        pairs: tx.totalQty || tx.qty || 0,
        totalQty: tx.totalQty || tx.qty || 0,
        rate: tx.rate || 0,
        lotTotal: tx.lotTotal || (tx.qty || 0) * (tx.rate || 0),
        totalBalance: tx.totalBalance || tx.lotTotal || (tx.qty || 0) * (tx.rate || 0),
        customerOrder: tx.customerOrder || tx.orderNo || 'Direct Cutting',
        runningBalance: 0,
        billNo: tx.billNo || '',
        createdAt: tx.createdAt || now
      } satisfies CuttingEntry));
    const nextEntries = [...cuttingEntries.filter(item => item.id !== entry.id), ...legacyEntries, entry]
      .sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.createdAt, b.createdAt) || safeStringCompare(a.id, b.id));
    const cutterBalances = new Map<string, number>();
    const balancedEntries = nextEntries.map(item => {
      const balance = (cutterBalances.get(item.cutterId) || 0) + item.lotTotal;
      cutterBalances.set(item.cutterId, balance);
      return { ...item, runningBalance: balance };
    });

    const targetOrder = data.orderId ? orders.find(order => order.id === data.orderId) : undefined;
    // GOLDEN RULE: Every Receive Cutting ALWAYS goes into Stock IN History (never auto-deduct as directDelivery)
    const directDelivery = false;
    if (data.orderId && !targetOrder) throw new Error('The selected customer order no longer exists.');
    const currentGiven = targetCutter?.totalGiven || 0;
    const currentReceived = targetCutter?.totalReceived || 0;

    const newGiven = data.type === 'GIVE' ? currentGiven + data.qty : currentGiven;
    const newReceived = data.type === 'RECEIVE' ? currentReceived + data.qty : currentReceived;
    const newPending = Math.max(0, newGiven - newReceived);

    // GOLDEN RULE: Receiving Cutting for an article unblocks it from deleted_products so Stock Management ALWAYS shows it
    if (data.type === 'RECEIVE') {
      await unmarkDeletedArticle(data.article);
    }

    // Dual Entry Batched Write
    if (!db) throw new Error('Firestore is not available. The cutting entry was not saved.');
    const directDispatchHistoryRef = directDelivery ? doc(db, 'order_dispatch_history', `disp-${txId}`) : null;
    const directOrderHistoryRef = directDelivery && data.orderId
      ? doc(db, 'customer_orders', data.orderId, 'order_history', `disp-${txId}`)
      : null;

    const articleName = safeArticle;
    const articleId = toStockArticleDocId(articleName, activeCompanyIdRef.current);
    const sizeName = (data.sizeName || data.size || 'Standard').trim() || 'Standard';
    const stockItemId = toStockManagementDocId(articleName, sizeName, activeCompanyIdRef.current);
    const deliveredQty = directDelivery ? data.qty : 0;
    const stkId = `stk-${txId}`;
    const receivedHistoryEntry = stripUndefined({
      date: data.date,
      pairs: data.qty,
      receiveId: txId,
      source: safeCutterName,
      cutterName: safeCutterName,
      customerName: targetOrder?.customerName || resolvedCustomerName || 'Stock - No Order',
      orderNo: data.orderNo || targetOrder?.orderNo || '',
      orderId: data.orderId || '',
      size: sizeName,
      article: articleName,
      isExtraCutting,
      extraCuttingQty
    });
    const nextOrderItems = targetOrder
      ? targetOrder.items.map(itm => {
          if (itm.title.toLowerCase() === articleName.toLowerCase() || itm.gloveType.toLowerCase() === articleName.toLowerCase()) {
            return {
              ...itm,
              cuttingGivenQty: data.type === 'GIVE' ? itm.cuttingGivenQty + data.qty : itm.cuttingGivenQty,
              stockReceivedQty: data.type === 'RECEIVE' ? itm.stockReceivedQty + data.qty : itm.stockReceivedQty
            };
          }
          return itm;
        })
      : null;

    {
      try {
        const batch = writeBatch(db);

        // 1. Write cutting_transactions doc
        const txRef = doc(db, 'cutting_transactions', txId);
        batch.set(txRef, stripUndefined(txDoc));

        // 2. Write the editable notebook entry and refresh its running balances.
        const savedEntryIds = new Set(cuttingEntries.map(saved => saved.id));
        balancedEntries.forEach(item => {
          const entryRef = doc(db, 'cuttingEntries', item.id);
          if (item.id === txId) batch.set(entryRef, stripUndefined(item));
          else if (savedEntryIds.has(item.id)) batch.set(entryRef, { runningBalance: Number(item.runningBalance) || 0 }, { merge: true });
          else batch.set(entryRef, stripUndefined(item));
        });

        // 3. Update the cutter ledger summary safely with merge (prevents NOT_FOUND on preset cutters).
        const cutterRef = doc(db, 'cutters', data.cutterId);
        batch.set(cutterRef, stripUndefined({
          ...(targetCutter ? {} : {
            id: data.cutterId,
            name: safeCutterName,
            khataName: `${safeCutterName} Ledger`,
            cutterType: safeCutterType,
            isActive: true,
            status: 'active',
            createdAt: now
          }),
          totalGiven: newGiven,
          totalReceived: newReceived,
          pendingBalance: newPending,
          lastTransactionDate: data.date,
          updatedAt: now
        }), { merge: true });

        // 4. Customer order history & live progress tracking (deterministic txId for clean 1-click delete)
        if (data.orderId) {
          const subHistoryRef = doc(db, 'customer_orders', data.orderId, 'order_history', txId);
          batch.set(subHistoryRef, stripUndefined({
            id: txId,
            cuttingId: txId,
            date: data.date,
            actionType: data.type === 'GIVE' ? 'cutting_given' : 'stock_received',
            quantity: data.qty,
            personName: safeCutterName,
            article: articleName,
            size: sizeName,
            isExtraCutting,
            extraCuttingQty,
            isMismatch,
            mismatchConfirmed,
            orderArticlesAtTime,
            mismatchNote,
            notes: data.notes || (isMismatch ? (mismatchNote || `User confirmed mismatch cutting in Order ${data.orderNo || targetOrder?.orderNo || ''}: ${articleName} (${data.qty} Pairs)`) : (isExtraCutting ? `Extra Cutting (${data.qty} Pairs)` : (data.type === 'GIVE' ? 'Cutting Assigned' : 'Cutting Received'))),
            createdAt: now
          }));

          const topHistoryRef = doc(db, 'order_dispatch_history', txId);
          batch.set(topHistoryRef, stripUndefined({
            id: txId,
            cuttingId: txId,
            orderId: data.orderId,
            orderNo: data.orderNo || targetOrder?.orderNo || '',
            date: data.date,
            actionType: data.type === 'GIVE' ? 'cutting_given' : 'stock_received',
            quantity: data.qty,
            personName: safeCutterName,
            article: articleName,
            size: sizeName,
            isExtraCutting,
            extraCuttingQty,
            isMismatch,
            mismatchConfirmed,
            orderArticlesAtTime,
            mismatchNote,
            notes: data.notes || (isMismatch ? (mismatchNote || `User confirmed mismatch cutting in Order ${data.orderNo || targetOrder?.orderNo || ''}: ${articleName} (${data.qty} Pairs)`) : (isExtraCutting ? `Extra Cutting (${data.qty} Pairs)` : '')),
            createdAt: now
          }));

          if (targetOrder && nextOrderItems) {
            batch.set(doc(db, 'customer_orders', data.orderId), stripUndefined({
              items: nextOrderItems,
              status: targetOrder.status === 'Pending' ? 'Cutting-Given' : targetOrder.status,
              updatedAt: now
            }), { merge: true });
          }

          if (directDispatchHistoryRef && directOrderHistoryRef) {
            batch.set(directDispatchHistoryRef, stripUndefined({
              orderId: data.orderId,
              orderNo: data.orderNo || targetOrder?.orderNo || '',
              date: data.date,
              actionType: 'dispatched_to_customer',
              quantity: data.qty,
              personName: safeCutterName,
              article: articleName,
              sizes: { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 },
              notes: `Direct cutting delivery · ${sizeName}`,
              createdAt: now
            }));
            batch.set(directOrderHistoryRef, stripUndefined({
              date: data.date,
              actionType: 'dispatched_to_customer',
              quantity: data.qty,
              personName: safeCutterName,
              article: articleName,
              size: sizeName,
              notes: 'Directly delivered from cutting receive',
              createdAt: now
            }));
          }

          // Mirror in cuttings collection
          const cuttingRef = doc(db, 'cuttings', txId);
          batch.set(cuttingRef, stripUndefined({
            id: txId,
            orderId: data.orderId,
            orderNo: data.orderNo || targetOrder?.orderNo || '',
            orderItemId: '',
            gloveType: articleName,
            size: sizeName,
            color: '',
            date: data.date,
            cuttingType: safeCutterType === 'cutting_man' ? 'cutting_man' : 'cutter_maker',
            personId: data.cutterId,
            personName: safeCutterName,
            qty: data.qty,
            rate: Number(data.rate) || 0,
            totalAmount: data.qty * (Number(data.rate) || 0),
            status: data.type === 'GIVE' ? 'Given' : 'Received',
            receivedDate: data.type === 'RECEIVE' ? data.date : '',
            isExtraCutting,
            extraCuttingQty,
            notes: data.notes || '',
            createdAt: now
          }));
        }

        if (data.type === 'RECEIVE') {
          const articleAvailable = articleStock.find(item =>
            item.articleName.trim().toLocaleLowerCase() === articleName.toLocaleLowerCase()
          )?.totalAvailable || 0;
          const deliveryHistoryRef = directDelivery ? doc(collection(db, 'stock_delivery_history')) : null;
          const deliveryRecord: DeliveryHistoryEntry | null = directDelivery && deliveryHistoryRef ? stripUndefined({
            id: deliveryHistoryRef.id,
            orderId: data.orderId || '',
            customerOrderId: data.orderId || '',
            orderNo: data.orderNo || targetOrder?.orderNo || '',
            linkedStockId: stockItemId,
            stockId: stockItemId,
            dispatchHistoryId: directDispatchHistoryRef?.id || '',
            orderHistoryId: directOrderHistoryRef?.id || '',
            date: data.date,
            deliveryDate: data.date,
            customerName: targetOrder?.customerName || data.customerName || '',
            partyName: targetOrder?.customerName || data.customerName || '',
            article: articleName,
            size: sizeName,
            quantity: deliveredQty,
            createdAt: now
          }) : null;

          const stockRef = doc(db, 'stock_management', stockItemId);
          batch.set(stockRef, {
            article: articleName,
            articleName,
            size: sizeName,
            qty: increment(data.qty),
            totalStock: increment(data.qty),
            totalCuttingReceived: increment(data.qty),
            totalDelivered: increment(deliveredQty),
            balance: increment(data.qty - deliveredQty),
            rate: 0,
            receiveIds: arrayUnion(txId),
            ...(deliveryRecord ? { deliveryIds: arrayUnion(deliveryRecord.id) } : {}),
            updatedAt: now
          }, { merge: true });

          const articleRef = doc(db, 'article_stock', articleId);
          const articleDelivery = deliveryRecord ? stripUndefined({
            date: data.date,
            orderNo: deliveryRecord.orderNo || '',
            customerName: deliveryRecord.customerName,
            pairs: deliveredQty,
            remainingAfter: articleAvailable + data.qty - deliveredQty,
            deliveryId: deliveryRecord.id
          }) : null;
          batch.set(articleRef, {
            articleName,
            totalReceived: increment(data.qty),
            totalAvailable: increment(data.qty - deliveredQty),
            totalDelivered: increment(deliveredQty),
            cuttingHistory: arrayUnion(receivedHistoryEntry),
            ...(articleDelivery ? { deliveryHistory: arrayUnion(articleDelivery) } : {})
          }, { merge: true });
          if (deliveryRecord && deliveryHistoryRef) batch.set(deliveryHistoryRef, stripUndefined(deliveryRecord));

          // Deterministic stk-${txId} so Stock Ledger and Deletes stay 100% synced by 1 ID
          const stkRef = doc(db, 'stock_ledger', stkId);
          batch.set(stkRef, stripUndefined({
            id: stkId,
            productId: 'prod-' + articleName.toLowerCase().replace(/\s+/g, '-'),
            productName: articleName,
            orderId: data.orderId || '',
            orderNo: data.orderNo || targetOrder?.orderNo || '',
            type: 'in',
            qty: data.qty,
            date: data.date,
            referenceId: txId,
            isExtraCutting,
            extraCuttingQty,
            notes: `Cutting received from ${safeCutterName}${isExtraCutting ? ' [Extra Cutting]' : ''}${data.billNo ? ` (Bill #${data.billNo})` : ''}`,
            createdAt: now
          }));
        }

        await batch.commit();
      } catch (e) {
        console.error('Error executing dual entry batched write:', e);
        throw e;
      }
    }

    // Immediate Local state updates (no manual refresh required)
    const nextCutters = cutters.map(c => c.id === data.cutterId ? {
      ...c,
      totalGiven: newGiven,
      totalReceived: newReceived,
      pendingBalance: newPending,
      lastTransactionDate: data.date,
      updatedAt: now
    } : c);
    setCutters(nextCutters);

    const nextTxs = [txDoc, ...cuttingTransactions];
    setCuttingTransactions(nextTxs);
    setCuttingEntries([...balancedEntries].sort((a, b) => safeStringCompare(b.date, a.date)));

    if (data.type === 'RECEIVE') {
      setStockManagement(prev => {
        const idx = prev.findIndex(s => s.id === stockItemId);
        if (idx >= 0) {
          const existing = prev[idx];
          if ((existing.receiveIds || []).includes(txId)) return prev;
          const updated: FactoryStockItem = {
            ...existing,
            qty: (Number(existing.qty) || 0) + data.qty,
            totalStock: (Number(existing.totalStock) || 0) + data.qty,
            totalCuttingReceived: (Number(existing.totalCuttingReceived) || 0) + data.qty,
            balance: (Number(existing.balance) || 0) + data.qty,
            receiveIds: [...(existing.receiveIds || []), txId],
            updatedAt: now
          };
          return prev.map((s, i) => i === idx ? updated : s);
        }
        return [...prev, {
          id: stockItemId,
          article: articleName,
          articleName,
          size: sizeName,
          qty: data.qty,
          totalStock: data.qty,
          totalCuttingReceived: data.qty,
          totalDelivered: 0,
          balance: data.qty,
          rate: 0,
          receiveIds: [txId],
          deliveryIds: [],
          updatedAt: now
        } as FactoryStockItem].sort((a, b) => a.article.localeCompare(b.article) || a.size.localeCompare(b.size));
      });

      setArticleStock(prev => {
        const idx = prev.findIndex(a => toStockArticleDocId(a.articleName, activeCompanyIdRef.current) === articleId || a.id === articleId);
        if (idx >= 0) {
          const existing = prev[idx];
          if ((existing.cuttingHistory || []).some(h => h.receiveId === txId)) return prev;
          const updated: ArticleStockItem = {
            ...existing,
            totalReceived: (Number(existing.totalReceived) || 0) + data.qty,
            totalAvailable: (Number(existing.totalAvailable) || 0) + data.qty,
            cuttingHistory: [...(existing.cuttingHistory || []), receivedHistoryEntry]
          };
          return prev.map((a, i) => i === idx ? updated : a);
        }
        return [...prev, {
          id: articleId,
          articleName,
          totalReceived: data.qty,
          totalAvailable: data.qty,
          totalDelivered: 0,
          cuttingHistory: [receivedHistoryEntry],
          deliveryHistory: []
        } as ArticleStockItem].sort((a, b) => a.articleName.localeCompare(b.articleName));
      });

      setStockLedger(prev => {
        if (prev.some(l => l.id === stkId || l.referenceId === txId)) return prev;
        const nextLedger: StockLedgerEntry[] = [{
          id: stkId,
          productId: 'prod-' + articleName.toLowerCase().replace(/\s+/g, '-'),
          productName: articleName,
          orderId: data.orderId || '',
          orderNo: data.orderNo || targetOrder?.orderNo || '',
          type: 'in',
          qty: data.qty,
          date: data.date,
          referenceId: txId,
          notes: `Cutting received from ${data.cutterName}${data.billNo ? ` (Bill #${data.billNo})` : ''}`,
          createdAt: now
        }, ...prev];
        return nextLedger;
      });
    }

    if (data.orderId) {
      setCuttings(prev => {
        if (prev.some(c => c.id === txId)) return prev;
        const nextCuttings: Cutting[] = [{
          id: txId,
          orderId: data.orderId!,
          orderNo: data.orderNo || targetOrder?.orderNo || '',
          orderItemId: '',
          gloveType: articleName,
          size: sizeName,
          color: '',
          date: data.date,
          cuttingType: data.cutterType === 'cutting_man' ? 'cutting_man' : 'cutter_maker',
          personId: data.cutterId,
          personName: data.cutterName,
          qty: data.qty,
          rate: Number(data.rate) || 0,
          totalAmount: data.qty * (Number(data.rate) || 0),
          status: data.type === 'GIVE' ? 'Given' : 'Received',
          receivedDate: data.type === 'RECEIVE' ? data.date : '',
          isExtraCutting,
          extraCuttingQty,
          isMismatch,
          mismatchConfirmed,
          orderArticlesAtTime,
          mismatchNote,
          notes: data.notes || '',
          createdAt: now
        }, ...prev];
        return nextCuttings;
      });

      setOrderDispatchHistory(prev => {
        if (prev.some(h => h.id === txId)) return prev;
        const nextHist: OrderDispatchHistory[] = [{
          id: txId,
          orderId: data.orderId!,
          orderNo: data.orderNo || targetOrder?.orderNo || '',
          date: data.date,
          actionType: data.type === 'GIVE' ? 'cutting_given' : 'stock_received',
          quantity: data.qty,
          personName: data.cutterName,
          article: articleName,
          size: sizeName,
          isExtraCutting,
          extraCuttingQty,
          isMismatch,
          mismatchConfirmed,
          orderArticlesAtTime,
          mismatchNote,
          notes: data.notes || (isMismatch ? (mismatchNote || `User confirmed mismatch cutting in Order ${data.orderNo || targetOrder?.orderNo || ''}: ${articleName} (${data.qty} Pairs)`) : ''),
          createdAt: now
        }, ...prev];
        return nextHist;
      });

      const nextOrders = orders.map(ord => {
        if (ord.id === data.orderId && nextOrderItems) {
          return {
            ...ord,
            status: ord.status === 'Pending' ? 'Cutting-Given' : ord.status,
            items: nextOrderItems,
            updatedAt: now
          };
        }
        return ord;
      });
      setOrders(nextOrders);
    }

    showToast('Cutting entry saved successfully.');
    return txDoc;
  };

  const updateCuttingReturn = async (
    id: string,
    updates: Pick<CuttingEntry, 'date' | 'remarks' | 'pairs' | 'rate'>
  ): Promise<void> => {
    if (!db) throw new Error('Firestore is not available. The return was not updated.');
    const current = cuttingEntries.find(entry => entry.id === id);
    if (!current || current.type !== 'RETURN' || !current.returnReferenceId) {
      throw new Error('The cutting return no longer exists.');
    }
    const original = cuttingEntries.find(entry => entry.id === current.returnReferenceId);
    if (!original) throw new Error('The original cutting entry no longer exists.');
    const quantity = Math.abs(Number(updates.pairs));
    const rate = Number(updates.rate);
    if (!updates.date || !Number.isInteger(quantity) || quantity < 0 || !Number.isFinite(rate) || rate < 0) {
      throw new Error('Enter a valid return date, whole-number quantity, and rate.');
    }

    const articleName = (original.articleTitle || original.article).trim();
    const sizeName = (original.sizeName || original.size || 'Unspecified').trim();
    const [stockDocuments, articleDocuments] = await Promise.all([
      getDocs(collection(db, 'stock_management')),
      getDocs(collection(db, 'article_stock'))
    ]);
    const matchedStock = stockDocuments.docs.find(snapshot => {
      const stock = snapshot.data();
      return String(stock.article || stock.articleName || '').trim().toLocaleLowerCase() === articleName.toLocaleLowerCase() &&
        String(stock.size || '').trim().toLocaleLowerCase() === sizeName.toLocaleLowerCase();
    });
    const matchedArticle = articleDocuments.docs.find(snapshot =>
      String(snapshot.data().articleName || '').trim().toLocaleLowerCase() === articleName.toLocaleLowerCase()
    );
    const stockRef = matchedStock ? doc(db, 'stock_management', matchedStock.id) : null;
    const articleRef = matchedArticle ? doc(db, 'article_stock', matchedArticle.id) : null;
    const returnRef = doc(db, 'cuttingEntries', id);
    const totalsRef = doc(db, 'cutting_return_totals', current.returnReferenceId);
    const cutterRef = doc(db, 'cutters', current.cutterId);
    const oldQuantity = Math.abs(current.pairs);
    const updated: CuttingEntry = {
      ...current,
      date: updates.date,
      pairs: -quantity,
      quantity: -quantity,
      totalQty: -quantity,
      rate,
      lotTotal: -quantity * rate,
      totalBalance: -quantity * rate,
      remarks: updates.remarks,
      editedAt: new Date().toISOString(),
      editedBy: 'User'
    };
    const nextEntries = cuttingEntries.map(entry => entry.id === id ? updated : entry);
    const balanced = nextEntries
      .filter(entry => entry.cutterId === current.cutterId)
      .sort((a, b) => safeStringCompare(a.date, b.date) ||
        safeStringCompare(a.createdAt, b.createdAt) || safeStringCompare(a.id, b.id));
    let runningBalance = 0;
    const balancedEntries = balanced.map(entry => {
      runningBalance += entry.lotTotal;
      return { ...entry, runningBalance };
    });
    const totalGiven = balancedEntries.filter(entry => entry.type === 'GIVE').reduce((sum, entry) => sum + entry.pairs, 0);
    const totalReceived = balancedEntries
      .filter(entry => entry.type === 'RECEIVE' || entry.type === 'RETURN')
      .reduce((sum, entry) => sum + entry.pairs, 0);
    let updatedStockAdjustment = 0;
    let updatedArticleAdjustment = 0;

    await runTransaction(db, async transaction => {
      const [returnSnapshot, totalsSnapshot, stockSnapshot, articleSnapshot] = await Promise.all([
        transaction.get(returnRef),
        transaction.get(totalsRef),
        stockRef ? transaction.get(stockRef) : Promise.resolve(null),
        articleRef ? transaction.get(articleRef) : Promise.resolve(null)
      ]);
      if (!returnSnapshot.exists()) throw new Error('The cutting return no longer exists.');
      const trackedReturns = Number(totalsSnapshot.data()?.returnedPairs) || oldQuantity;
      if (trackedReturns - oldQuantity + quantity > original.pairs) {
        throw new Error(`Only ${Math.max(0, original.pairs - trackedReturns + oldQuantity)} pairs remain eligible for return.`);
      }

      const oldStockAdjustment = Number(returnSnapshot.data().stockAdjustedQty) || 0;
      const oldArticleAdjustment = Number(returnSnapshot.data().articleStockAdjustedQty) || 0;
      const currentStockBalance = stockSnapshot?.exists()
        ? Number(stockSnapshot.data().balance ?? stockSnapshot.data().qty ?? 0) || 0
        : 0;
      const currentArticleBalance = articleSnapshot?.exists()
        ? Number(articleSnapshot.data().totalAvailable) || 0
        : 0;
      const newStockAdjustment = stockSnapshot?.exists()
        ? Math.min(quantity, Math.max(0, currentStockBalance + oldStockAdjustment))
        : 0;
      const newArticleAdjustment = articleSnapshot?.exists()
        ? Math.min(quantity, Math.max(0, currentArticleBalance + oldArticleAdjustment))
        : 0;
      updatedStockAdjustment = newStockAdjustment;
      updatedArticleAdjustment = newArticleAdjustment;
      const updatedWithAdjustments: CuttingEntry = {
        ...updated,
        stockAdjustedQty: newStockAdjustment,
        articleStockAdjustedQty: newArticleAdjustment
      };
      transaction.update(returnRef, {
        ...updatedWithAdjustments,
        runningBalance: balancedEntries.find(entry => entry.id === id)?.runningBalance || 0,
        editedAt: serverTimestamp(),
        editedBy: 'User'
      });
      transaction.set(totalsRef, {
        returnedPairs: trackedReturns - oldQuantity + quantity,
        updatedAt: new Date().toISOString()
      });

      if (stockSnapshot?.exists() && stockRef) {
        const adjustmentDelta = newStockAdjustment - oldStockAdjustment;
        const stock = stockSnapshot.data();
        transaction.update(stockRef, {
          qty: Math.max(0, (Number(stock.qty) || 0) - adjustmentDelta),
          totalStock: Math.max(0, (Number(stock.totalStock) || 0) - adjustmentDelta),
          totalCuttingReceived: Math.max(0, (Number(stock.totalCuttingReceived) || 0) - adjustmentDelta),
          balance: Math.max(0, currentStockBalance - adjustmentDelta),
          updatedAt: new Date().toISOString()
        });
      }
      if (articleSnapshot?.exists() && articleRef) {
        const adjustmentDelta = newArticleAdjustment - oldArticleAdjustment;
        const article = articleSnapshot.data();
        const history = (Array.isArray(article.cuttingHistory) ? article.cuttingHistory : [])
          .filter((entry: { receiveId?: string }) => entry.receiveId !== id);
        history.push({
          date: updates.date,
          pairs: -quantity,
          receiveId: id,
          source: 'Nasim Cutting Return',
          reason: current.returnReason,
          returnReferenceId: current.returnReferenceId,
          totalBalance: -quantity * rate
        });
        transaction.update(articleRef, {
          totalReceived: Math.max(0, (Number(article.totalReceived) || 0) - adjustmentDelta),
          totalAvailable: Math.max(0, currentArticleBalance - adjustmentDelta),
          cuttingHistory: history,
          updatedAt: new Date().toISOString()
        });
      }
      transaction.update(cutterRef, {
        totalGiven,
        totalReceived,
        pendingBalance: Math.max(0, totalGiven - totalReceived),
        updatedAt: new Date().toISOString()
      });
      balancedEntries.forEach(entry => {
        if (entry.id !== id) {
          transaction.update(doc(db, 'cuttingEntries', entry.id), { runningBalance: entry.runningBalance });
        }
      });
    });

    const now = new Date().toISOString();
    const committedEntries = balancedEntries.map(entry => entry.id === id
      ? { ...entry, stockAdjustedQty: updatedStockAdjustment, articleStockAdjustedQty: updatedArticleAdjustment }
      : entry);

    // Also sync order_dispatch_history, customer_orders order_history, and order item totals
    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const linkedOrderId = (current.orderId || '').trim();
    const linkedOrder = linkedOrderId
      ? orders.find(o => o.id === linkedOrderId)
      : (current.orderNo ? orders.find(o => o.orderNo === current.orderNo) : undefined);

    try {
      const sideBatch = writeBatch(db);
      sideBatch.set(doc(db, 'order_dispatch_history', id), stripUndefined({
        date: updates.date,
        quantity: -quantity,
        notes: updates.remarks || current.remarks || '',
        updatedAt: now
      }), { merge: true });
      if (linkedOrder) {
        sideBatch.set(doc(db, 'customer_orders', linkedOrder.id, 'order_history', id), stripUndefined({
          date: updates.date,
          quantity: -quantity,
          notes: updates.remarks || current.remarks || '',
          updatedAt: now
        }), { merge: true });
        const allForOrder = nextEntries.filter(
          e => !e.isDeleted && !deletedCuttingIdsRef.current.has(e.id) && !e.isDirectStock && !e.hideInOrder &&
            (e.orderId === linkedOrder.id || (!e.orderId && linkedOrder.orderNo && e.orderNo === linkedOrder.orderNo))
        );
        const updatedItems = (linkedOrder.items || []).map(itm => {
          const itmArt = normArt(itm.title || itm.gloveType || itm.article || '');
          const recSum = Math.max(
            0,
            allForOrder
              .filter(r => (r.type === 'RECEIVE' || r.type === 'RETURN') && normArt(r.articleTitle || r.article || '') === itmArt)
              .reduce((s, r) => {
                const q = Math.abs(Number(r.pairs ?? r.totalQty) || 0);
                return r.type === 'RETURN' ? s - q : s + q;
              }, 0)
          );
          return { ...itm, stockReceivedQty: recSum };
        });
        sideBatch.update(doc(db, 'customer_orders', linkedOrder.id), { items: updatedItems, updatedAt: now });
        setOrders(prev => prev.map(o => o.id === linkedOrder.id ? { ...o, items: updatedItems, updatedAt: now } : o));
      }
      await sideBatch.commit();
    } catch (syncErr) {
      console.warn('Return edit side sync notice:', syncErr);
    }

    setCuttingEntries(previous => [
      ...previous.filter(entry => entry.cutterId !== current.cutterId),
      ...committedEntries
    ].sort((a, b) => safeStringCompare(b.date, a.date)));
    setOrderDispatchHistory(prev => prev.map(h => (h.id === id || (h as any).cuttingId === id) ? { ...h, date: updates.date, quantity: -quantity } : h));
    setCutters(previous => previous.map(cutter => cutter.id === current.cutterId ? {
      ...cutter,
      totalGiven,
      totalReceived,
      pendingBalance: Math.max(0, totalGiven - totalReceived)
    } : cutter));
    await resyncStockFromHistory(articleName ? [articleName] : undefined, { silent: true });
  };

  const deleteCuttingReturn = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    if (!db) throw new Error('Firestore is not available. The return was not deleted.');
    const current = cuttingEntries.find(entry => entry.id === id);
    if (!current || current.type !== 'RETURN' || !current.returnReferenceId) {
      throw new Error('The cutting return no longer exists.');
    }
    if (!opts?.skipRecycleBin) {
      await archiveToRecycleBin({
        whatWasDeleted: `Cutting Return: ${Math.abs(current.pairs)} pairs (${current.articleTitle || current.article} / ${current.cutterName})`,
        module: 'Cutting Management',
        itemType: 'cutting_return',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: current
      });
    }
    const articleName = (current.articleTitle || current.article).trim();
    const sizeName = (current.sizeName || current.size || 'Unspecified').trim();
    const [stockDocuments, articleDocuments] = await Promise.all([
      getDocs(collection(db, 'stock_management')),
      getDocs(collection(db, 'article_stock'))
    ]);
    const matchedStock = stockDocuments.docs.find(snapshot => {
      const stock = snapshot.data();
      return String(stock.article || stock.articleName || '').trim().toLocaleLowerCase() === articleName.toLocaleLowerCase() &&
        String(stock.size || '').trim().toLocaleLowerCase() === sizeName.toLocaleLowerCase();
    });
    const matchedArticle = articleDocuments.docs.find(snapshot =>
      String(snapshot.data().articleName || '').trim().toLocaleLowerCase() === articleName.toLocaleLowerCase()
    );
    const stockRef = matchedStock ? doc(db, 'stock_management', matchedStock.id) : null;
    const articleRef = matchedArticle ? doc(db, 'article_stock', matchedArticle.id) : null;
    const returnRef = doc(db, 'cuttingEntries', id);
    const totalsRef = doc(db, 'cutting_return_totals', current.returnReferenceId);
    const quantity = Math.abs(current.pairs);
    const nextEntries = cuttingEntries.filter(entry => entry.id !== id && !entry.isDeleted && !deletedCuttingIdsRef.current.has(entry.id));
    const balanced = nextEntries
      .filter(entry => entry.cutterId === current.cutterId)
      .sort((a, b) => safeStringCompare(a.date, b.date) ||
        safeStringCompare(a.createdAt, b.createdAt) || safeStringCompare(a.id, b.id));
    let runningBalance = 0;
    const balancedEntries = balanced.map(entry => {
      const absLot = Math.abs(Number(entry.lotTotal ?? entry.totalBalance ?? ((Math.abs(Number(entry.pairs ?? entry.totalQty) || 0)) * (Number(entry.rate) || 0))) || 0);
      runningBalance += entry.type === 'RETURN' ? -absLot : absLot;
      return { ...entry, runningBalance };
    });
    const totalGiven = balancedEntries.filter(entry => entry.type === 'GIVE').reduce((sum, entry) => sum + Math.abs(Number(entry.pairs) || 0), 0);
    const totalReceived = balancedEntries
      .filter(entry => entry.type === 'RECEIVE' || entry.type === 'RETURN')
      .reduce((sum, entry) => {
        const q = Math.abs(Number(entry.pairs) || 0);
        return entry.type === 'RETURN' ? sum - q : sum + q;
      }, 0);

    await runTransaction(db, async transaction => {
      const [returnSnapshot, totalsSnapshot, stockSnapshot, articleSnapshot] = await Promise.all([
        transaction.get(returnRef),
        transaction.get(totalsRef),
        stockRef ? transaction.get(stockRef) : Promise.resolve(null),
        articleRef ? transaction.get(articleRef) : Promise.resolve(null)
      ]);
      if (!returnSnapshot.exists()) throw new Error('The cutting return no longer exists.');
      const returnData = returnSnapshot.data();
      const trackedReturns = Number(totalsSnapshot.data()?.returnedPairs) || quantity;
      const stockAdjustment = Number(returnData.stockAdjustedQty) || 0;
      const articleAdjustment = Number(returnData.articleStockAdjustedQty) || 0;
      transaction.delete(returnRef);
      if (trackedReturns - quantity > 0) {
        transaction.set(totalsRef, { returnedPairs: trackedReturns - quantity, updatedAt: new Date().toISOString() });
      } else {
        transaction.delete(totalsRef);
      }
      if (stockSnapshot?.exists() && stockRef && stockAdjustment > 0) {
        const stock = stockSnapshot.data();
        transaction.update(stockRef, {
          qty: (Number(stock.qty) || 0) + stockAdjustment,
          totalStock: (Number(stock.totalStock) || 0) + stockAdjustment,
          totalCuttingReceived: (Number(stock.totalCuttingReceived) || 0) + stockAdjustment,
          balance: (Number(stock.balance) || 0) + stockAdjustment,
          updatedAt: new Date().toISOString()
        });
      }
      if (articleSnapshot?.exists() && articleRef) {
        const article = articleSnapshot.data();
        transaction.update(articleRef, {
          totalReceived: (Number(article.totalReceived) || 0) + articleAdjustment,
          totalAvailable: (Number(article.totalAvailable) || 0) + articleAdjustment,
          cuttingHistory: (Array.isArray(article.cuttingHistory) ? article.cuttingHistory : [])
            .filter((entry: { receiveId?: string }) => entry.receiveId !== id),
          updatedAt: new Date().toISOString()
        });
      }
      transaction.update(doc(db, 'cutters', current.cutterId), {
        totalGiven,
        totalReceived,
        pendingBalance: Math.max(0, totalGiven - totalReceived),
        updatedAt: new Date().toISOString()
      });
      balancedEntries.forEach(entry => {
        transaction.update(doc(db, 'cuttingEntries', entry.id), { runningBalance: entry.runningBalance });
      });
    });

    await markCuttingIdsDeleted([id]);

    // Also clean order_dispatch_history, customer_orders order_history, cutting_transactions, khata/staff ledger, and recompute linked order
    const now = new Date().toISOString();
    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const linkedOrderId = (current.orderId || '').trim();
    const linkedOrder = linkedOrderId
      ? orders.find(o => o.id === linkedOrderId)
      : (current.orderNo ? orders.find(o => o.orderNo === current.orderNo && (!current.customerName || normArt(o.customerName) === normArt(current.customerName))) : undefined);

    const removedPtxIds = new Set<string>();
    const removedSlIds = new Set<string>();
    const updatedPartyBalances = new Map<string, number>();
    const updatedStaffBalances = new Map<string, number>();

    try {
      const [txSnap, ptxSnap, slSnap, nasimSnap, partiesSnap, staffSnap] = await Promise.all([
        getDocs(collection(db, 'cutting_transactions')),
        getDocs(collection(db, 'party_transactions')),
        getDocs(collection(db, 'staff_ledger')),
        getDocs(collection(db, 'nasim_ledger_payments')),
        getDocs(collection(db, 'parties')),
        getDocs(collection(db, 'staff'))
      ]);
      const existingTxIds = new Set(txSnap.docs.map(d => d.id));
      const cleanupBatch = writeBatch(db);
      cleanupBatch.delete(doc(db, 'cutting_transactions', id));
      cleanupBatch.delete(doc(db, 'cuttings', id));
      cleanupBatch.delete(doc(db, 'order_dispatch_history', id));
      balancedEntries.forEach(entry => {
        if (existingTxIds.has(entry.id)) {
          cleanupBatch.update(doc(db, 'cutting_transactions', entry.id), { runningBalance: entry.runningBalance });
        }
      });

      const touchedPartyIds = new Set<string>();
      ptxSnap.docs.forEach(d => {
        const data = d.data();
        if (data.referenceType === 'cutting' && String(data.referenceId || '') === id) {
          removedPtxIds.add(d.id);
          if (data.partyId) touchedPartyIds.add(String(data.partyId));
          cleanupBatch.delete(doc(db, 'party_transactions', d.id));
        }
      });
      if (touchedPartyIds.size > 0) {
        const remPtxs = ptxSnap.docs.filter(d => !removedPtxIds.has(d.id)).map(d => ({ ...d.data(), id: d.id } as PartyTransaction));
        partiesSnap.docs.forEach(pDoc => {
          if (!touchedPartyIds.has(pDoc.id)) return;
          const liveBal = computePartyBalanceFromLedger({ ...pDoc.data(), id: pDoc.id } as Party, remPtxs);
          updatedPartyBalances.set(pDoc.id, liveBal);
          cleanupBatch.update(doc(db, 'parties', pDoc.id), { currentBalance: liveBal, updatedAt: now });
        });
      }

      const touchedStaffIds = new Set<string>();
      slSnap.docs.forEach(d => {
        const data = d.data();
        if (String(data.cuttingId || '') === id) {
          removedSlIds.add(d.id);
          if (data.staffId) touchedStaffIds.add(String(data.staffId));
          cleanupBatch.delete(doc(db, 'staff_ledger', d.id));
        }
      });
      if (touchedStaffIds.size > 0) {
        const remSl = slSnap.docs.filter(d => !removedSlIds.has(d.id)).map(d => d.data());
        staffSnap.docs.forEach(sDoc => {
          if (!touchedStaffIds.has(sDoc.id)) return;
          const liveBal = Math.max(0, remSl
            .filter(sl => sl.staffId === sDoc.id)
            .reduce((sum, sl) => sum + (sl.type === 'credit' ? (Number(sl.amount) || 0) : -(Number(sl.amount) || 0)), 0));
          updatedStaffBalances.set(sDoc.id, liveBal);
          cleanupBatch.update(doc(db, 'staff', sDoc.id), { currentBalance: liveBal, updatedAt: now });
        });
      }

      nasimSnap.docs.forEach(d => {
        if (String(d.data()?.lotId || '') === id) {
          cleanupBatch.delete(doc(db, 'nasim_ledger_payments', d.id));
        }
      });

      if (linkedOrder) {
        cleanupBatch.delete(doc(db, 'customer_orders', linkedOrder.id, 'order_history', id));
        const allForOrder = nextEntries.filter(
          e => !e.isDirectStock && !e.hideInOrder &&
            (e.orderId === linkedOrder.id || (!e.orderId && linkedOrder.orderNo && e.orderNo === linkedOrder.orderNo && (!e.customerName || normArt(e.customerName) === normArt(linkedOrder.customerName))))
        );
        const updatedItems = (linkedOrder.items || []).map(itm => {
          const itmArt = normArt(itm.title || itm.gloveType || itm.article || '');
          const recSum = Math.max(
            0,
            allForOrder
              .filter(r => (r.type === 'RECEIVE' || r.type === 'RETURN') && normArt(r.articleTitle || r.article || '') === itmArt)
              .reduce((s, r) => {
                const q = Math.abs(Number(r.pairs ?? r.totalQty) || 0);
                return r.type === 'RETURN' ? s - q : s + q;
              }, 0)
          );
          return { ...itm, stockReceivedQty: recSum };
        });
        cleanupBatch.update(doc(db, 'customer_orders', linkedOrder.id), { items: updatedItems, updatedAt: now });
        setOrders(prev => prev.map(o => o.id === linkedOrder.id ? { ...o, items: updatedItems, updatedAt: now } : o));
      }
      await cleanupBatch.commit();
    } catch (cleanupErr) {
      console.warn('Cutting return delete cleanup notice:', cleanupErr);
    }

    setCuttingEntries(previous => [
      ...previous.filter(entry => entry.cutterId !== current.cutterId && entry.id !== id),
      ...balancedEntries
    ].sort((a, b) => safeStringCompare(b.date, a.date)));
    setCuttingTransactions(previous => previous
      .filter(t => t.id !== id)
      .map(t => {
        const b = balancedEntries.find(e => e.id === t.id);
        return b ? { ...t, runningBalance: b.runningBalance } : t;
      })
    );
    setCuttings(previous => previous.filter(c => c.id !== id));
    setOrderDispatchHistory(previous => previous.filter(h => h.id !== id && (h as any).cuttingId !== id));
    if (removedPtxIds.size > 0) setPartyTransactions(prev => prev.filter(pt => !removedPtxIds.has(pt.id)));
    if (removedSlIds.size > 0) setStaffLedger(prev => prev.filter(sl => !removedSlIds.has(sl.id)));
    if (updatedPartyBalances.size > 0) {
      setParties(prev => prev.map(p => updatedPartyBalances.has(p.id) ? { ...p, currentBalance: updatedPartyBalances.get(p.id)!, updatedAt: now } : p));
    }
    if (updatedStaffBalances.size > 0) {
      setStaff(prev => prev.map(s => updatedStaffBalances.has(s.id) ? { ...s, currentBalance: updatedStaffBalances.get(s.id)!, updatedAt: now } : s));
    }
    setCutters(previous => previous.map(cutter => cutter.id === current.cutterId ? {
      ...cutter,
      totalGiven,
      totalReceived,
      pendingBalance: Math.max(0, totalGiven - totalReceived)
    } : cutter));
    await resyncStockFromHistory(articleName ? [articleName] : undefined, { silent: true });
  };

  const updateCuttingEntry = async (
    id: string,
    updates: Partial<CuttingEntry>
  ): Promise<void> => {
    const currentEntry = cuttingEntries.find(entry => entry.id === id);
    const legacyTx = cuttingTransactions.find(tx => tx.id === id);
    const current = currentEntry || (legacyTx ? {
      id: legacyTx.id,
      cutterId: legacyTx.cutterId,
      cutterName: legacyTx.cutterName,
      type: legacyTx.type,
      date: legacyTx.date,
      customerName: legacyTx.customerName || '',
      article: legacyTx.article,
      size: legacyTx.size || '',
      average: legacyTx.average || '',
      remarks: legacyTx.remarks || '',
      pairs: legacyTx.qty,
      rate: legacyTx.rate || 0,
      lotTotal: legacyTx.lotTotal || legacyTx.qty * (legacyTx.rate || 0),
      runningBalance: 0,
      billNo: legacyTx.billNo || '',
      orderId: legacyTx.orderId || '',
      orderNo: legacyTx.orderNo || '',
      createdAt: legacyTx.createdAt
    } satisfies CuttingEntry : undefined);
    if (!current) throw new Error('Cutting entry no longer exists.');
    if (current.type === 'RETURN') {
      await updateCuttingReturn(id, {
        date: updates.date || current.date,
        remarks: updates.remarks !== undefined ? updates.remarks : (current.remarks || ''),
        pairs: updates.pairs !== undefined ? Number(updates.pairs) : Number(current.pairs),
        rate: updates.rate !== undefined ? Number(updates.rate) : Number(current.rate)
      });
      return;
    }

    if (!db) throw new Error('Firestore is not available. The entry was not updated.');

    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '').trim() || 'standard';

    const oldPairs = Math.abs(Number(current.pairs ?? (current as any).totalQty ?? (current as any).qty ?? 0));
    const newPairs = updates.pairs !== undefined ? Math.abs(Number(updates.pairs)) : oldPairs;
    const oldRate = Number(current.rate) || 0;
    const newRate = updates.rate !== undefined ? Number(updates.rate) : oldRate;
    const oldArticle = (current.articleTitle || current.article || '').trim();
    const newArticle = (updates.articleTitle || updates.article || oldArticle).trim();
    const oldSize = (current.sizeName || current.size || 'Standard').trim() || 'Standard';
    const newSize = (updates.sizeName || updates.size || oldSize).trim() || 'Standard';

    const rawOldOrderId = (current.orderId || '').trim();
    const resolvedOldOrder = rawOldOrderId
      ? orders.find(o => o.id === rawOldOrderId)
      : (current.orderNo ? orders.find(o => o.orderNo === current.orderNo && (!current.customerName || normArt(o.customerName) === normArt(current.customerName))) : undefined);
    const oldOrderId = resolvedOldOrder?.id || rawOldOrderId;

    const rawNewOrderId = updates.orderId !== undefined ? (updates.orderId || '').trim() : oldOrderId;
    const targetOrder = rawNewOrderId
      ? orders.find(o => o.id === rawNewOrderId)
      : (updates.orderNo ? orders.find(o => o.orderNo === updates.orderNo) : undefined);
    const newOrderId = targetOrder?.id || rawNewOrderId;

    const resolvedCutterFromName = (updates.cutterName || current.cutterName || '').trim().toLowerCase();
    const matchedCutterByName = resolvedCutterFromName
      ? cutters.find(c => c.name.trim().toLowerCase() === resolvedCutterFromName)
      : undefined;
    const oldCutterId = (current.cutterId || '').trim();
    const newCutterId = (updates.cutterId || oldCutterId || matchedCutterByName?.id || '').trim();
    const newOrderNo = newOrderId
      ? (updates.orderNo || targetOrder?.orderNo || current.orderNo || '')
      : (updates.orderNo !== undefined ? updates.orderNo : '');
    const newCustomerName = newOrderId
      ? (targetOrder?.customerName || updates.customerName || current.customerName || 'Customer Order')
      : (updates.customerName || current.customerName || 'Direct Stock (No Order)');
    const now = new Date().toISOString();
    const resolvedCutterObj = cutters.find(c => c.id === newCutterId);
    const resolvedCutterName = updates.cutterName || resolvedCutterObj?.name || current.cutterName || 'Cutting Master';

    const updated: CuttingEntry = {
      ...current,
      ...updates,
      id,
      cutterId: newCutterId,
      cutterName: resolvedCutterName,
      orderId: newOrderId,
      orderNo: newOrderNo,
      isDirectStock: newOrderId
        ? false
        : (updates.isDirectStock !== undefined ? Boolean(updates.isDirectStock) : (updates.orderId === '' ? true : Boolean(current.isDirectStock))),
      customerName: newCustomerName,
      customerOrder: newOrderNo ? `${newCustomerName} - ${newOrderNo}` : newCustomerName,
      article: newArticle,
      articleTitle: newArticle,
      size: newSize,
      sizeName: newSize,
      date: updates.date || current.date,
      average: updates.average !== undefined ? updates.average : (current.average || ''),
      remarks: updates.remarks !== undefined ? updates.remarks : (current.remarks || ''),
      billNo: updates.billNo !== undefined ? updates.billNo : (current.billNo || ''),
      pairs: newPairs,
      quantity: newPairs,
      totalQty: newPairs,
      rate: newRate,
      boxRate: newRate,
      lotTotal: newPairs * newRate,
      totalBalance: newPairs * newRate,
      editedAt: now,
      editedBy: 'User'
    };

    const [allEntriesSnap, allTxSnap, stockSnap, articleSnap, ledgerSnap, extraTrfSnap, extraSaleSnap, deliverySnap, ptxSnap, slSnap, partiesSnap, staffSnap] = await Promise.all([
      getDocs(collection(db, 'cuttingEntries')),
      getDocs(collection(db, 'cutting_transactions')),
      getDocs(collection(db, 'stock_management')),
      getDocs(collection(db, 'article_stock')),
      getDocs(collection(db, 'stock_ledger')),
      getDocs(collection(db, 'extra_cutting_transfers')),
      getDocs(collection(db, 'extra_cutting_sales')),
      getDocs(collection(db, 'stock_delivery_history')),
      getDocs(collection(db, 'party_transactions')),
      getDocs(collection(db, 'staff_ledger')),
      getDocs(collection(db, 'parties')),
      getDocs(collection(db, 'staff'))
    ]);

    const batch = writeBatch(db);
    const existingEntryIdsInDb = new Set(allEntriesSnap.docs.map(d => d.id));
    const existingTxIdsInDb = new Set(allTxSnap.docs.map(d => d.id));

    // Build unified active cutting entries list with `updated` replacing `id`
    const activeEntriesMap = new Map<string, CuttingEntry>();
    allEntriesSnap.docs.forEach(d => {
      const data = d.data() as CuttingEntry;
      if (d.id === id) return;
      if (data.isDeleted || deletedCuttingIdsRef.current.has(d.id)) return;
      activeEntriesMap.set(d.id, { ...data, id: d.id });
    });
    allTxSnap.docs.forEach(d => {
      const tx = d.data() as any;
      if (d.id === id || activeEntriesMap.has(d.id)) return;
      if (tx.isDeleted || deletedCuttingIdsRef.current.has(d.id)) return;
      activeEntriesMap.set(d.id, {
        ...tx,
        id: d.id,
        pairs: Number(tx.pairs ?? tx.totalQty ?? tx.qty ?? 0),
        totalQty: Number(tx.totalQty ?? tx.qty ?? 0),
        lotTotal: Number(tx.totalBalance ?? tx.lotTotal ?? (Number(tx.qty ?? 0) * (Number(tx.rate) || 0))),
        article: tx.articleTitle || tx.article || '',
        size: tx.sizeName || tx.size || ''
      } as CuttingEntry);
    });
    if (!updated.isDeleted && !deletedCuttingIdsRef.current.has(id)) {
      activeEntriesMap.set(id, updated);
    }
    const unifiedActiveEntries = Array.from(activeEntriesMap.values());

    // Extra Cutting cleanup if edited qty drops below ordered qty (or below transferred+sold excess) on oldOrderId
    const deletedExtraTransferIds = new Set<string>();
    const deletedExtraSaleIds = new Set<string>();
    const creditedCuttingIdsToDelete = new Set<string>();
    const extraAffectedOrderIds = new Set<string>();

    if (oldOrderId && current.type === 'RECEIVE') {
      const oldOrdObj = orders.find(o => o.id === oldOrderId);
      const remForOldArtSz = unifiedActiveEntries
        .filter(e =>
          !e.isDirectStock && !e.hideInStock &&
          (e.orderId === oldOrderId || (!e.orderId && oldOrdObj?.orderNo && e.orderNo === oldOrdObj.orderNo)) &&
          normArt(e.articleTitle || e.article || '') === normArt(oldArticle) &&
          normSz(e.sizeName || e.size || 'Standard') === normSz(oldSize)
        )
        .reduce((sum, e) => {
          const q = Math.abs(Number(e.pairs ?? e.totalQty ?? 0));
          return e.type === 'RECEIVE' ? sum + q : e.type === 'RETURN' ? sum - q : sum;
        }, 0);
      let orderedForArtSz = 0;
      (oldOrdObj?.items || []).forEach(itm => {
        if (normArt(itm.title || itm.gloveType || itm.article || '') !== normArt(oldArticle)) return;
        if (Array.isArray(itm.customSizes) && itm.customSizes.length > 0) {
          itm.customSizes.forEach(cs => {
            if (normSz(cs.size) === normSz(oldSize)) orderedForArtSz += Number(cs.quantity) || 0;
          });
        } else {
          orderedForArtSz += Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
        }
      });
      const maxAllowedExtra = Math.max(0, remForOldArtSz - orderedForArtSz);
      const matchesOldOrder = (data: any) =>
        data.sourceOrderId === oldOrderId ||
        (!data.sourceOrderId && oldOrdObj?.orderNo && normArt(data.sourceOrderNo || '') === normArt(oldOrdObj.orderNo));
      const matchingTrfs = extraTrfSnap.docs
        .filter(d => {
          const data = d.data();
          return matchesOldOrder(data) && normArt(data.article || '') === normArt(oldArticle) && normSz(data.size || 'Standard') === normSz(oldSize);
        })
        .sort((a, b) => safeStringCompare(b.data().date || b.data().createdAt, a.data().date || a.data().createdAt));
      const matchingSales = extraSaleSnap.docs
        .filter(d => {
          const data = d.data();
          return matchesOldOrder(data) && normArt(data.article || '') === normArt(oldArticle) && normSz(data.size || 'Standard') === normSz(oldSize);
        })
        .sort((a, b) => safeStringCompare(b.data().date || b.data().createdAt, a.data().date || a.data().createdAt));

      let usedExtra =
        matchingTrfs.reduce((s, d) => s + Math.abs(Number(d.data().qty) || 0), 0) +
        matchingSales.reduce((s, d) => s + Math.abs(Number(d.data().qty) || 0), 0);

      for (const d of matchingTrfs) {
        if (maxAllowedExtra <= 0 || usedExtra > maxAllowedExtra) {
          const data = d.data();
          usedExtra -= Math.abs(Number(data.qty) || 0);
          deletedExtraTransferIds.add(d.id);
          batch.delete(doc(db, 'extra_cutting_transfers', d.id));
          if (data.creditedCuttingEntryId) {
            const cid = String(data.creditedCuttingEntryId);
            creditedCuttingIdsToDelete.add(cid);
            activeEntriesMap.delete(cid);
            batch.delete(doc(db, 'cuttingEntries', cid));
            batch.delete(doc(db, 'cutting_transactions', cid));
            batch.delete(doc(db, 'cuttings', cid));
            batch.delete(doc(db, 'stock_ledger', `stk-${cid}`));
            batch.delete(doc(db, 'order_dispatch_history', cid));
          }
          if (data.targetOrderId) extraAffectedOrderIds.add(String(data.targetOrderId));
        }
      }
      for (const d of matchingSales) {
        if (maxAllowedExtra <= 0 || usedExtra > maxAllowedExtra) {
          const data = d.data();
          usedExtra -= Math.abs(Number(data.qty) || 0);
          deletedExtraSaleIds.add(d.id);
          batch.delete(doc(db, 'extra_cutting_sales', d.id));
        }
      }
    }
    if (creditedCuttingIdsToDelete.size > 0) {
      await markCuttingIdsDeleted(creditedCuttingIdsToDelete);
    }

    const finalUnifiedEntries = Array.from(activeEntriesMap.values());

    // 1. Stock Move & Full Recomputation Sync (if RECEIVE entry)
    const touchedStockMgmtMap = new Map<string, FactoryStockItem>();
    const removedStockMgmtIds = new Set<string>();
    const touchedArticleStockMap = new Map<string, ArticleStockItem>();
    let updatedLedgerRow: StockLedgerEntry | null = null;

    if (current.type === 'RECEIVE') {
      const affectedNormArts = new Set<string>([normArt(oldArticle), normArt(newArticle)].filter(Boolean));
      const articleDisplayMap = new Map<string, string>();
      if (oldArticle) articleDisplayMap.set(normArt(oldArticle), oldArticle);
      if (newArticle) articleDisplayMap.set(normArt(newArticle), newArticle);

      // Aggregate exact live RECEIVE / RETURN & non-cutting ledger & deliveries for affected articles
      const sizeAgg = new Map<string, {
        article: string;
        size: string;
        inQty: number;
        outQty: number;
        receiveIds: string[];
        deliveryIds: string[];
      }>();
      const artAgg = new Map<string, {
        articleName: string;
        inQty: number;
        outQty: number;
        cuttingHistory: any[];
        deliveryHistory: any[];
      }>();

      const ensureArt = (aName: string) => {
        const k = normArt(aName);
        const disp = articleDisplayMap.get(k) || aName.trim();
        articleDisplayMap.set(k, disp);
        if (!artAgg.has(k)) {
          artAgg.set(k, { articleName: disp, inQty: 0, outQty: 0, cuttingHistory: [], deliveryHistory: [] });
        }
        return artAgg.get(k)!;
      };
      const ensureSz = (aName: string, szName: string) => {
        const aK = normArt(aName);
        const disp = articleDisplayMap.get(aK) || aName.trim();
        articleDisplayMap.set(aK, disp);
        const cleanSz = szName.trim() || 'Standard';
        const sK = normSz(cleanSz);
        const key = `${aK}__${sK}`;
        if (!sizeAgg.has(key)) {
          sizeAgg.set(key, { article: disp, size: cleanSz, inQty: 0, outQty: 0, receiveIds: [], deliveryIds: [] });
        }
        return sizeAgg.get(key)!;
      };

      const cuttingRefSet = new Set<string>(finalUnifiedEntries.map(e => e.id));
      finalUnifiedEntries.forEach(e => {
        if (e.isExtraTransferCredit || e.hideInStock) return;
        const aName = (e.articleTitle || e.article || '').trim();
        if (!aName || !affectedNormArts.has(normArt(aName))) return;
        if (e.type !== 'RECEIVE' && e.type !== 'RETURN') return;
        const q = Math.abs(Number(e.pairs ?? e.totalQty ?? 0));
        if (q <= 0) return;
        const szName = (e.sizeName || e.size || 'Standard').trim() || 'Standard';
        const aRec = ensureArt(aName);
        const sRec = ensureSz(aName, szName);
        if (e.type === 'RECEIVE') {
          aRec.inQty += q;
          sRec.inQty += q;
          sRec.receiveIds.push(e.id);
          aRec.cuttingHistory.push(stripUndefined({
            date: e.date,
            pairs: q,
            receiveId: e.id,
            source: e.cutterName || 'Cutting Master',
            cutterName: e.cutterName || 'Cutting Master',
            customerName: e.customerName || 'Direct Stock IN - No Order',
            orderNo: e.orderNo || '',
            orderId: e.orderId || '',
            size: szName,
            article: aName
          }));
        } else {
          aRec.inQty -= q;
          sRec.inQty -= q;
          aRec.cuttingHistory.push(stripUndefined({
            date: e.date,
            pairs: -q,
            receiveId: e.id,
            source: `${e.cutterName || 'Cutting Master'} (Return)`,
            cutterName: e.cutterName || 'Cutting Master',
            customerName: e.customerName || 'Direct Stock IN - No Order',
            orderNo: e.orderNo || '',
            orderId: e.orderId || '',
            size: szName,
            article: aName
          }));
        }
      });

      ledgerSnap.docs.forEach(d => {
        const data = d.data() as any;
        const refId = String(data.referenceId || '');
        if (refId && (cuttingRefSet.has(refId) || refId.startsWith('CUT-') || deletedCuttingIdsRef.current.has(refId))) return;
        if (d.id.startsWith('stk-') || data.isDeleted) return;
        const isIn = data.type === 'in' || data.entryType === 'Stock In';
        if (!isIn) return;
        const aName = (data.productName || data.article || '').trim();
        if (!aName || !affectedNormArts.has(normArt(aName))) return;
        const q = Math.abs(Number(data.qty ?? data.quantity) || 0);
        if (q <= 0) return;
        const szName = (data.size || 'Standard').trim() || 'Standard';
        const aRec = ensureArt(aName);
        const sRec = ensureSz(aName, szName);
        aRec.inQty += q;
        sRec.inQty += q;
        sRec.receiveIds.push(d.id);
        aRec.cuttingHistory.push(stripUndefined({
          date: data.date || now.slice(0, 10),
          pairs: q,
          receiveId: d.id,
          source: data.notes || data.remarks || 'Direct Stock Entry',
          customerName: 'Direct Stock IN - No Order',
          orderNo: '',
          orderId: '',
          size: szName,
          article: aName
        }));
      });

      deliverySnap.docs.forEach(dDoc => {
        const del = { ...dDoc.data(), id: dDoc.id } as DeliveryHistoryEntry;
        if (deletedDeliveryIdsRef.current.has(del.id)) return;
        if (del.orderId && deletedOrderIdsRef.current.has(del.orderId)) return;
        if (del.customerOrderId && deletedOrderIdsRef.current.has(del.customerOrderId)) return;
        if (del.article && del.article.includes(',')) return;
        const aName = (del.article || '').trim();
        if (!aName || !affectedNormArts.has(normArt(aName))) return;
        const q = Math.abs(Number(del.quantity) || 0);
        if (q <= 0) return;
        const szName = (del.size || 'Standard').trim() || 'Standard';
        const aRec = ensureArt(aName);
        const sRec = ensureSz(aName, szName);
        aRec.outQty += q;
        sRec.outQty += q;
        sRec.deliveryIds.push(del.id);
        aRec.deliveryHistory.push(stripUndefined({
          date: del.date || del.deliveryDate || now.slice(0, 10),
          orderNo: del.orderNo || '',
          customerName: del.customerName || del.partyName || 'Customer',
          pairs: q,
          remainingAfter: aRec.inQty - aRec.outQty,
          deliveryId: del.id,
          deliveryGroupId: del.deliveryGroupId,
          size: szName,
          billNo: del.billNo || '',
          gatePassNo: del.gatePassNo || '',
          rate: Number(del.rate) || 0,
          amount: Number(del.amount) || 0
        }));
      });

      // Map existing stock_management docs for affected articles so normalized size/article IDs stay consistent
      const existingStockByNormKey = new Map<string, { id: string; data: any }>();
      stockSnap.docs.forEach(d => {
        const data = d.data();
        const aK = normArt(String(data.article || data.articleName || ''));
        if (!affectedNormArts.has(aK)) return;
        const sK = normSz(String(data.size || 'Standard'));
        const normKey = `${aK}__${sK}`;
        if (!existingStockByNormKey.has(normKey)) {
          existingStockByNormKey.set(normKey, { id: d.id, data });
        } else {
          // duplicate doc for same normalized key
          removedStockMgmtIds.add(d.id);
          batch.delete(doc(db, 'stock_management', d.id));
        }
      });

      const keptStockDocIds = new Set<string>();
      sizeAgg.forEach((s, normKey) => {
        const existingMatch = existingStockByNormKey.get(normKey);
        const docId = existingMatch?.id || toStockManagementDocId(s.article, s.size, activeCompanyIdRef.current);
        const safeIn = Math.max(0, s.inQty);
        const avail = Math.max(0, safeIn - s.outQty);
        if (s.receiveIds.length === 0 && s.outQty === 0 && safeIn === 0) {
          removedStockMgmtIds.add(docId);
          batch.delete(doc(db, 'stock_management', docId));
          return;
        }
        keptStockDocIds.add(docId);
        const stockObj: FactoryStockItem = {
          id: docId,
          article: s.article,
          articleName: s.article,
          size: s.size,
          qty: avail,
          totalStock: safeIn,
          totalCuttingReceived: safeIn,
          totalDelivered: s.outQty,
          balance: avail,
          rate: Number(existingMatch?.data?.rate) || 0,
          receiveIds: s.receiveIds,
          deliveryIds: s.deliveryIds,
          updatedAt: now
        };
        touchedStockMgmtMap.set(docId, stockObj);
        batch.set(doc(db, 'stock_management', docId), stripUndefined(stockObj));
      });

      stockSnap.docs.forEach(d => {
        const data = d.data();
        const aK = normArt(String(data.article || data.articleName || ''));
        if (affectedNormArts.has(aK) && !keptStockDocIds.has(d.id)) {
          removedStockMgmtIds.add(d.id);
          batch.delete(doc(db, 'stock_management', d.id));
        }
      });

      affectedNormArts.forEach(aK => {
        const existingArtDoc = articleSnap.docs.find(d => normArt(String(d.data().articleName || d.id)) === aK);
        const agg = artAgg.get(aK);
        const docId = existingArtDoc?.id || toStockArticleDocId(agg?.articleName || articleDisplayMap.get(aK) || aK, activeCompanyIdRef.current);
        const safeIn = Math.max(0, agg?.inQty || 0);
        const outQ = agg?.outQty || 0;
        const avail = Math.max(0, safeIn - outQ);
        const artObj: ArticleStockItem = {
          id: docId,
          articleName: agg?.articleName || String(existingArtDoc?.data()?.articleName || articleDisplayMap.get(aK) || aK),
          totalReceived: safeIn,
          totalDelivered: outQ,
          totalAvailable: avail,
          cuttingHistory: (agg?.cuttingHistory || []) as any,
          deliveryHistory: (agg?.deliveryHistory || []) as any,
          lastUpdated: now
        };
        touchedArticleStockMap.set(docId, artObj);
        batch.set(doc(db, 'article_stock', docId), stripUndefined(artObj));
      });

      // Sync stock_ledger order linkage if this entry is a RECEIVE
      const stkId = `stk-${id}`;
      const existingStkDoc = ledgerSnap.docs.find(d => d.id === stkId || d.data()?.referenceId === id);
      const existingStk = existingStkDoc ? ({ ...existingStkDoc.data(), id: existingStkDoc.id } as StockLedgerEntry) : stockLedger.find(s => s.id === stkId || s.referenceId === id);
      const targetStkId = existingStk?.id || stkId;
      updatedLedgerRow = {
        id: targetStkId,
        productId: existingStk?.productId || ('prod-' + newArticle.toLowerCase().replace(/\s+/g, '-')),
        productName: newArticle,
        orderId: newOrderId,
        orderNo: newOrderNo,
        type: 'in',
        qty: newPairs,
        date: updated.date,
        referenceId: id,
        notes: `Cutting received from ${resolvedCutterName}${updated.billNo ? ` (Bill #${updated.billNo})` : ''}`,
        createdAt: existingStk?.createdAt || current.createdAt || now
      };
      batch.set(doc(db, 'stock_ledger', targetStkId), stripUndefined(updatedLedgerRow), { merge: true });
    }

    // 2. Customer Order Move & Exact Recomputation Sync
    const ordersToRecompute = new Set<string>([oldOrderId, newOrderId, ...Array.from(extraAffectedOrderIds)].filter(Boolean));
    const updatedOrdersMap = new Map<string, CustomerOrder>();

    ordersToRecompute.forEach(ordId => {
      const ordObj = orders.find(o => o.id === ordId);
      if (!ordObj) return;
      const ordNoNorm = (ordObj.orderNo || '').trim().toLowerCase();
      const ordCustNorm = (ordObj.customerName || '').trim().toLowerCase();
      const ordEntries = finalUnifiedEntries.filter(e =>
        !e.isDeleted &&
        !e.isDirectStock &&
        !e.hideInOrder &&
        (e.orderId === ordId || (!e.orderId && ordNoNorm && (e.orderNo || '').trim().toLowerCase() === ordNoNorm && (!e.customerName || normArt(e.customerName) === ordCustNorm)))
      );
      const updatedItems = (ordObj.items || []).map(itm => {
        const itmArt = normArt(itm.title || itm.gloveType || itm.article || '');
        const givenSum = ordEntries
          .filter(r => r.type === 'GIVE' && normArt(r.articleTitle || r.article || '') === itmArt)
          .reduce((s, r) => s + Math.abs(Number(r.pairs ?? r.totalQty) || 0), 0);
        const recSum = Math.max(
          0,
          ordEntries
            .filter(r => (r.type === 'RECEIVE' || r.type === 'RETURN') && normArt(r.articleTitle || r.article || '') === itmArt)
            .reduce((s, r) => {
              const q = Math.abs(Number(r.pairs ?? r.totalQty) || 0);
              return r.type === 'RETURN' ? s - q : s + q;
            }, 0)
        );
        return { ...itm, cuttingGivenQty: givenSum, stockReceivedQty: recSum };
      });
      const totalGivenAll = updatedItems.reduce((s, it) => s + (Number(it.cuttingGivenQty) || 0), 0);
      const totalRecAll = updatedItems.reduce((s, it) => s + (Number(it.stockReceivedQty) || 0), 0);
      const totalDelAll = Number(ordObj.totalDelivered) || 0;
      let nextStatus = ordObj.status;
      if (totalGivenAll === 0 && totalRecAll === 0 && totalDelAll === 0 && ['Cutting-Given', 'In-Production', 'Stock-Ready', 'Completed'].includes(ordObj.status)) {
        nextStatus = 'Pending';
      } else if (ordId === newOrderId && (totalGivenAll > 0 || totalRecAll > 0) && ordObj.status === 'Pending') {
        nextStatus = 'Cutting-Given';
      }
      const nextOrd: CustomerOrder = { ...ordObj, items: updatedItems, status: nextStatus, updatedAt: now };
      updatedOrdersMap.set(ordId, nextOrd);
      batch.set(doc(db, 'customer_orders', ordId), stripUndefined({
        items: updatedItems,
        status: nextStatus,
        updatedAt: now
      }), { merge: true });
    });

    if (oldOrderId && oldOrderId !== newOrderId) {
      batch.delete(doc(db, 'customer_orders', oldOrderId, 'order_history', id));
    }

    if (newOrderId && targetOrder) {
      batch.set(doc(db, 'customer_orders', newOrderId, 'order_history', id), stripUndefined({
        id,
        cuttingId: id,
        date: updated.date,
        actionType: current.type === 'GIVE' ? 'cutting_given' : 'stock_received',
        quantity: newPairs,
        personName: resolvedCutterName,
        article: newArticle,
        size: newSize,
        isExtraCutting: Boolean(updated.isExtraCutting),
        extraCuttingQty: Number(updated.extraCuttingQty) || 0,
        isMismatch: Boolean(updated.isMismatch),
        mismatchConfirmed: Boolean(updated.mismatchConfirmed),
        orderArticlesAtTime: updated.orderArticlesAtTime,
        mismatchNote: updated.mismatchNote,
        notes: updated.mismatchNote || updated.remarks || (current.type === 'GIVE' ? 'Cutting Assigned' : 'Cutting Received'),
        createdAt: current.createdAt || now
      }), { merge: true });

      batch.set(doc(db, 'order_dispatch_history', id), stripUndefined({
        id,
        cuttingId: id,
        orderId: newOrderId,
        orderNo: newOrderNo,
        date: updated.date,
        actionType: current.type === 'GIVE' ? 'cutting_given' : 'stock_received',
        quantity: newPairs,
        personName: resolvedCutterName,
        article: newArticle,
        size: newSize,
        isExtraCutting: Boolean(updated.isExtraCutting),
        extraCuttingQty: Number(updated.extraCuttingQty) || 0,
        isMismatch: Boolean(updated.isMismatch),
        mismatchConfirmed: Boolean(updated.mismatchConfirmed),
        orderArticlesAtTime: updated.orderArticlesAtTime,
        mismatchNote: updated.mismatchNote,
        notes: updated.mismatchNote || updated.remarks || '',
        createdAt: current.createdAt || now
      }), { merge: true });

      const resolvedCutterCategory: CutterCategory = resolvedCutterObj?.cutterType || 'cutting_man';
      batch.set(doc(db, 'cuttings', id), stripUndefined({
        id,
        orderId: newOrderId,
        orderNo: newOrderNo,
        orderItemId: '',
        gloveType: newArticle,
        size: newSize,
        color: '',
        date: updated.date,
        cuttingType: resolvedCutterCategory === 'cutting_man' ? 'cutting_man' : 'cutter_maker',
        personId: newCutterId,
        personName: resolvedCutterName,
        qty: newPairs,
        rate: newRate,
        totalAmount: newPairs * newRate,
        status: current.type === 'GIVE' ? 'Given' : 'Received',
        receivedDate: current.type === 'RECEIVE' ? updated.date : '',
        isExtraCutting: Boolean(updated.isExtraCutting),
        extraCuttingQty: Number(updated.extraCuttingQty) || 0,
        isMismatch: Boolean(updated.isMismatch),
        mismatchConfirmed: Boolean(updated.mismatchConfirmed),
        orderArticlesAtTime: updated.orderArticlesAtTime,
        mismatchNote: updated.mismatchNote,
        notes: updated.mismatchNote || updated.remarks || '',
        createdAt: current.createdAt || now
      }), { merge: true });
    } else if (oldOrderId && !newOrderId) {
      batch.delete(doc(db, 'cuttings', id));
      batch.delete(doc(db, 'order_dispatch_history', id));
    }

    // 3. Cutter Ledger Balances Recalculation from clean non-deleted unified entries
    const cuttersToBalance = new Set([oldCutterId, newCutterId].map(v => (v || '').trim()).filter(Boolean));
    let finalUpdatedRunningBalance = Number(updated.runningBalance) || 0;
    const cutterTotalsMap = new Map<string, { totalGiven: number; totalReceived: number; pendingBalance: number }>();

    for (const cId of cuttersToBalance) {
      const cutterEntriesList = finalUnifiedEntries
        .filter(e => e.cutterId === cId)
        .sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.createdAt, b.createdAt) || safeStringCompare(a.id, b.id));

      let cBal = 0;
      cutterEntriesList.forEach(e => {
        const absLot = Math.abs(Number(e.lotTotal ?? e.totalBalance ?? ((Math.abs(Number(e.pairs ?? e.totalQty) || 0)) * (Number(e.rate) || 0))) || 0);
        cBal += e.type === 'RETURN' ? -absLot : absLot;
        if (e.id === id) finalUpdatedRunningBalance = cBal;
        if (e.id !== id) {
          if (existingEntryIdsInDb.has(e.id)) {
            batch.set(doc(db, 'cuttingEntries', e.id), { runningBalance: cBal }, { merge: true });
          }
          if (existingTxIdsInDb.has(e.id)) {
            batch.set(doc(db, 'cutting_transactions', e.id), { runningBalance: cBal }, { merge: true });
          }
        }
      });

      const totalGiven = cutterEntriesList.filter(e => e.type === 'GIVE').reduce((s, e) => s + Math.abs(Number(e.pairs ?? e.totalQty) || 0), 0);
      const totalReceived = cutterEntriesList
        .filter(e => e.type === 'RECEIVE' || e.type === 'RETURN')
        .reduce((s, e) => {
          const q = Math.abs(Number(e.pairs ?? e.totalQty) || 0);
          return e.type === 'RETURN' ? s - q : s + q;
        }, 0);
      const pendingBalance = Math.max(0, totalGiven - totalReceived);
      cutterTotalsMap.set(cId, { totalGiven, totalReceived, pendingBalance });
      batch.set(doc(db, 'cutters', cId), {
        totalGiven,
        totalReceived,
        pendingBalance,
        updatedAt: now
      }, { merge: true });
    }

    const finalUpdated: CuttingEntry = {
      ...updated,
      runningBalance: finalUpdatedRunningBalance
    };

    // 4. Sync linked party_transactions & staff_ledger and recompute Khata / Staff balances live
    const updatedPartyTxsMap = new Map<string, Partial<PartyTransaction>>();
    const updatedStaffLedgerMap = new Map<string, Partial<StaffLedgerEntry>>();
    const updatedPartyBalancesMap = new Map<string, number>();
    const updatedStaffBalancesMap = new Map<string, number>();

    const nextAmount = newPairs * newRate;
    const nextDesc = `Cutting Job: ${newPairs} pairs ${newArticle}${newOrderNo ? ` for ${newOrderNo}` : ''}`;
    const touchedPartyIds = new Set<string>();
    const patchedPtxList = ptxSnap.docs.map(d => {
      const data = d.data() as PartyTransaction;
      if (data.referenceType === 'cutting' && String(data.referenceId || '') === id) {
        if (data.partyId) touchedPartyIds.add(String(data.partyId));
        const patch: Partial<PartyTransaction> = { amount: nextAmount, date: updated.date, description: nextDesc };
        updatedPartyTxsMap.set(d.id, patch);
        batch.set(doc(db, 'party_transactions', d.id), patch, { merge: true });
        return { ...data, ...patch, id: d.id } as PartyTransaction;
      }
      return { ...data, id: d.id } as PartyTransaction;
    });
    if (touchedPartyIds.size > 0) {
      partiesSnap.docs.forEach(pDoc => {
        if (!touchedPartyIds.has(pDoc.id)) return;
        const liveBal = computePartyBalanceFromLedger({ ...pDoc.data(), id: pDoc.id } as Party, patchedPtxList);
        updatedPartyBalancesMap.set(pDoc.id, liveBal);
        batch.set(doc(db, 'parties', pDoc.id), { currentBalance: liveBal, updatedAt: now }, { merge: true });
      });
    }

    const touchedStaffIds = new Set<string>();
    const patchedSlList = slSnap.docs.map(d => {
      const data = d.data() as StaffLedgerEntry;
      if (String(data.cuttingId || '') === id) {
        if (data.staffId) touchedStaffIds.add(String(data.staffId));
        const patch: Partial<StaffLedgerEntry> = {
          amount: nextAmount,
          qty: newPairs,
          date: updated.date,
          description: `Cutting ${current.type === 'GIVE' ? 'assigned' : 'received'}: ${newPairs} pairs ${newArticle}${newOrderNo ? ` (${newOrderNo})` : ''}`
        };
        updatedStaffLedgerMap.set(d.id, patch);
        batch.set(doc(db, 'staff_ledger', d.id), patch, { merge: true });
        return { ...data, ...patch, id: d.id } as StaffLedgerEntry;
      }
      return { ...data, id: d.id } as StaffLedgerEntry;
    });
    if (touchedStaffIds.size > 0) {
      staffSnap.docs.forEach(sDoc => {
        if (!touchedStaffIds.has(sDoc.id)) return;
        const liveBal = Math.max(0, patchedSlList
          .filter(sl => sl.staffId === sDoc.id)
          .reduce((sum, sl) => sum + (sl.type === 'credit' ? (Number(sl.amount) || 0) : -(Number(sl.amount) || 0)), 0));
        updatedStaffBalancesMap.set(sDoc.id, liveBal);
        batch.set(doc(db, 'staff', sDoc.id), { currentBalance: liveBal, updatedAt: now }, { merge: true });
      });
    }

    // 5. Update cuttingEntries and cutting_transactions with SAME Cutting Entry ID
    batch.set(doc(db, 'cuttingEntries', id), stripUndefined({ ...finalUpdated, qty: newPairs }), { merge: true });
    batch.set(doc(db, 'cutting_transactions', id), stripUndefined({
      ...finalUpdated,
      qty: newPairs,
      quantity: newPairs,
      totalQty: newPairs
    }), { merge: true });

    await batch.commit();

    // Immediately re-fetch Cutting list from cuttingEntries in Firestore and update React state in-place
    try {
      const freshSnap = await getDocs(collection(db, 'cuttingEntries'));
      const pickFreshNum = (...vals: unknown[]): number | undefined => {
        for (const v of vals) {
          if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) return Number(v);
        }
        return undefined;
      };
      const refreshedEntries: CuttingEntry[] = [];
      freshSnap.docs.forEach(d => {
        const data = d.data();
        if (data.isDeleted || creditedCuttingIdsToDelete.has(d.id)) return;
        const rawPairs = pickFreshNum(data.pairs, data.totalQty, data.quantity, data.qty) ?? 0;
        const pairs = data.type === 'RETURN' ? -Math.abs(rawPairs) : Math.abs(rawPairs);
        const rate = pickFreshNum(data.rate, data.boxRate) ?? 0;
        const rawTotal = pickFreshNum(data.totalBalance, data.lotTotal) ?? (Math.abs(pairs) * rate);
        const totalBalance = data.type === 'RETURN' ? -Math.abs(rawTotal) : Math.abs(rawTotal);
        refreshedEntries.push({
          ...data,
          id: d.id,
          companyId: getDocCompanyId(data),
          customerName: data.customerName || data.customerOrder || 'Direct',
          orderId: data.orderId || '',
          orderNo: data.orderNo || '',
          article: data.article || data.articleTitle || '',
          size: data.size || data.sizeName || '',
          pairs,
          quantity: pairs,
          totalQty: pairs,
          rate,
          boxRate: rate,
          lotTotal: totalBalance,
          totalBalance,
          average: data.average || '',
          runningBalance: Number(data.runningBalance) || 0,
          createdAt: toComparableString(data.createdAt) || new Date().toISOString()
        } as CuttingEntry);
      });
      if (!refreshedEntries.some(e => e.id === id)) {
        refreshedEntries.push(finalUpdated);
      }
      refreshedEntries.sort((a, b) => safeStringCompare(b.date || b.createdAt, a.date || a.createdAt));
      setCuttingEntries(refreshedEntries);
    } catch {
      setCuttingEntries(prev => {
        const exists = prev.some(e => e.id === id);
        const cleaned = prev.filter(e => !creditedCuttingIdsToDelete.has(e.id));
        return exists
          ? cleaned.map(e => (e.id === id ? finalUpdated : e))
          : [finalUpdated, ...cleaned];
      });
    }

    // Immediate local React state updates across ALL screens (Cutting, Order, Stock, Khata)
    if (updatedPartyTxsMap.size > 0) {
      setPartyTransactions(prev => prev.map(pt => updatedPartyTxsMap.has(pt.id) ? { ...pt, ...updatedPartyTxsMap.get(pt.id)! } : pt));
    }
    if (updatedPartyBalancesMap.size > 0) {
      setParties(prev => prev.map(p => updatedPartyBalancesMap.has(p.id) ? { ...p, currentBalance: updatedPartyBalancesMap.get(p.id)!, updatedAt: now } : p));
    }
    if (updatedStaffLedgerMap.size > 0) {
      setStaffLedger(prev => prev.map(sl => updatedStaffLedgerMap.has(sl.id) ? { ...sl, ...updatedStaffLedgerMap.get(sl.id)! } : sl));
    }
    if (updatedStaffBalancesMap.size > 0) {
      setStaff(prev => prev.map(s => updatedStaffBalancesMap.has(s.id) ? { ...s, currentBalance: updatedStaffBalancesMap.get(s.id)!, updatedAt: now } : s));
    }
    setCuttingTransactions(prev => {
      const exists = prev.some(t => t.id === id);
      const cleaned = prev.filter(t => !creditedCuttingIdsToDelete.has(t.id));
      const txPatch = { ...finalUpdated, type: current.type === 'GIVE' ? 'GIVE' : 'RECEIVE', qty: newPairs, quantity: newPairs, totalQty: newPairs } as any;
      return exists
        ? cleaned.map(t => (t.id === id ? txPatch : t))
        : [txPatch, ...cleaned];
    });
    if (deletedExtraTransferIds.size > 0) {
      setExtraCuttingTransfers(prev => prev.filter(t => !deletedExtraTransferIds.has(t.id)));
    }
    if (deletedExtraSaleIds.size > 0) {
      setExtraCuttingSales(prev => prev.filter(s => !deletedExtraSaleIds.has(s.id)));
    }
    if (updatedOrdersMap.size > 0) {
      setOrders(prev => prev.map(o => updatedOrdersMap.get(o.id) || o));
    }
    if (current.type === 'RECEIVE') {
      if (removedStockMgmtIds.size > 0 || touchedStockMgmtMap.size > 0) {
        setStockManagement(prev => {
          const kept = prev.filter(s => !removedStockMgmtIds.has(s.id) && !touchedStockMgmtMap.has(s.id));
          return [...kept, ...Array.from(touchedStockMgmtMap.values())];
        });
      }
      if (touchedArticleStockMap.size > 0) {
        setArticleStock(prev => {
          const kept = prev.filter(a => !touchedArticleStockMap.has(a.id));
          return [...kept, ...Array.from(touchedArticleStockMap.values())];
        });
      }
      if (updatedLedgerRow) {
        setStockLedger(prev => {
          const filtered = prev.filter(l =>
            !creditedCuttingIdsToDelete.has(l.referenceId || '') &&
            !creditedCuttingIdsToDelete.has(l.id.replace(/^stk-/, ''))
          );
          const idx = filtered.findIndex(l => l.id === updatedLedgerRow!.id || l.referenceId === id);
          if (idx >= 0) {
            return filtered.map((l, i) => i === idx ? updatedLedgerRow! : l);
          }
          return [updatedLedgerRow!, ...filtered];
        });
      }
    }
    if (cutterTotalsMap.size > 0) {
      setCutters(prev => prev.map(c => {
        const totals = cutterTotalsMap.get(c.id);
        return totals ? { ...c, ...totals, updatedAt: now } : c;
      }));
    }
    if (newOrderId && targetOrder) {
      setCuttings(prev => {
        const filtered = prev.filter(c => c.id !== id && !creditedCuttingIdsToDelete.has(c.id));
        const cutterCat: CutterCategory = resolvedCutterObj?.cutterType || 'cutting_man';
        const nextCut: Cutting = {
          id,
          orderId: newOrderId,
          orderNo: newOrderNo,
          orderItemId: '',
          gloveType: newArticle,
          size: newSize,
          color: '',
          date: updated.date,
          cuttingType: cutterCat === 'cutting_man' ? 'cutting_man' : 'cutter_maker',
          personId: newCutterId,
          personName: resolvedCutterName,
          qty: newPairs,
          rate: newRate,
          totalAmount: newPairs * newRate,
          status: current.type === 'GIVE' ? 'Given' : 'Received',
          receivedDate: current.type === 'RECEIVE' ? updated.date : '',
          isExtraCutting: Boolean(updated.isExtraCutting),
          extraCuttingQty: Number(updated.extraCuttingQty) || 0,
          notes: updated.remarks || '',
          createdAt: current.createdAt || now
        };
        return [nextCut, ...filtered];
      });
      setOrderDispatchHistory(prev => {
        const filtered = prev.filter(h => h.id !== id && (h as any).cuttingId !== id && !creditedCuttingIdsToDelete.has((h as any).cuttingId || ''));
        const nextHist: OrderDispatchHistory = {
          id,
          cuttingId: id,
          orderId: newOrderId,
          orderNo: newOrderNo,
          date: updated.date,
          actionType: current.type === 'GIVE' ? 'cutting_given' : 'stock_received',
          quantity: newPairs,
          personName: resolvedCutterName,
          article: newArticle,
          isExtraCutting: Boolean(updated.isExtraCutting),
          extraCuttingQty: Number(updated.extraCuttingQty) || 0,
          notes: updated.remarks || '',
          createdAt: current.createdAt || now
        };
        return [nextHist, ...filtered];
      });
    } else if (oldOrderId && !newOrderId) {
      setCuttings(prev => prev.filter(c => c.id !== id && !creditedCuttingIdsToDelete.has(c.id)));
      setOrderDispatchHistory(prev => prev.filter(h => h.id !== id && (h as any).cuttingId !== id));
    }

    if (oldCutterId && newCutterId && oldCutterId !== newCutterId) {
      const oldCutterName = cutters.find(c => c.id === oldCutterId)?.name || current.cutterName || 'Previous Cutter';
      const newCutterName = cutters.find(c => c.id === newCutterId)?.name || resolvedCutterName || 'New Cutter';
      showToast(`Entry moved from ${oldCutterName} to ${newCutterName}.`);
    } else {
      showToast('Cutting entry updated everywhere successfully.');
    }
  };

  const deleteCuttingEntry = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    if (!id || !id.trim()) throw new Error('Invalid cutting entry ID.');
    if (!db) throw new Error('Firestore is not available. The entry was not deleted.');

    let current: any =
      cuttingEntries.find(entry => entry.id === id) ||
      cuttingTransactions.find(tx => tx.id === id) ||
      cuttings.find(c => c.id === id);

    if (!current) {
      const [entrySnap, txSnap, legacyCutSnap] = await Promise.all([
        getDoc(doc(db, 'cuttingEntries', id)),
        getDoc(doc(db, 'cutting_transactions', id)),
        getDoc(doc(db, 'cuttings', id))
      ]);
      if (entrySnap.exists()) {
        current = { ...entrySnap.data(), id: entrySnap.id };
      } else if (txSnap.exists()) {
        current = { ...txSnap.data(), id: txSnap.id };
      } else if (legacyCutSnap.exists()) {
        const d = legacyCutSnap.data();
        current = {
          ...d,
          id: legacyCutSnap.id,
          cutterId: d.personId,
          cutterName: d.personName,
          article: d.gloveType,
          articleTitle: d.gloveType,
          sizeName: d.size,
          pairs: d.qty,
          type: d.status === 'Received' ? 'RECEIVE' : 'GIVE'
        };
      }
    }

    if (current?.type === 'RETURN') {
      await deleteCuttingReturn(id, opts);
      return;
    }

    if (!opts?.skipRecycleBin && current) {
      await archiveToRecycleBin({
        whatWasDeleted: `Cutting Entry (${current.type || 'RECEIVE'}): ${current.pairs || current.qty || 0} pairs ${current.articleTitle || current.article || ''} (${current.cutterName || current.personName || 'Cutter'})`,
        module: 'Cutting Management',
        itemType: 'cutting_entry',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: current
      });
    }

    const normArt = (s: string) => (s || '').trim().toLowerCase();
    const normSz = (s: string) => (s || '').trim().toLowerCase().replace(/^size\s*/i, '').trim() || 'standard';

    const allIdsToDelete = new Set<string>([id]);
    cuttingEntries.forEach(e => {
      if (e.parentCuttingId === id || e.returnReferenceId === id) allIdsToDelete.add(e.id);
    });
    cuttingTransactions.forEach(t => {
      if ((t as any).parentCuttingId === id || (t as any).returnReferenceId === id) allIdsToDelete.add(t.id);
    });

    const targetSignature = current ? getCuttingSignature(current) : '';
    const articleName = (current?.articleTitle || current?.article || current?.gloveType || '').trim();
    const sizeName = (current?.sizeName || current?.size || 'Standard').trim() || 'Standard';
    const pairs = Math.abs(Number(current?.pairs ?? current?.totalQty ?? current?.quantity ?? current?.qty ?? 0));
    const entryType: 'GIVE' | 'RECEIVE' = current?.type === 'GIVE' || current?.status === 'Given' ? 'GIVE' : 'RECEIVE';
    const currentDate = (current?.date || '').slice(0, 10);
    const currentCutterNorm = (current?.cutterName || current?.personName || '').trim().toLowerCase();
    const currentCutterId = (current?.cutterId || current?.personId || '').trim();

    const affectedOrderIds = new Set<string>();
    const collectOrderIdFromDoc = (data: any) => {
      if (data?.orderId && String(data.orderId).trim()) {
        affectedOrderIds.add(String(data.orderId).trim());
      }
      if (data?.orderNo) {
        const ordNoNorm = String(data.orderNo).trim().toLowerCase();
        const cNorm = String(data.customerName || '').trim().toLowerCase();
        const matched = orders.find(o =>
          o.orderNo && o.orderNo.trim().toLowerCase() === ordNoNorm &&
          (!cNorm || cNorm.includes('direct') || !o.customerName || o.customerName.trim().toLowerCase() === cNorm)
        );
        if (matched) affectedOrderIds.add(matched.id);
      }
    };
    collectOrderIdFromDoc(current);

    const resolveDocOrderId = (raw: any): string => {
      const direct = String(raw?.orderId || '').trim();
      if (direct) return direct;
      const ordNoNorm = String(raw?.orderNo || '').trim().toLowerCase();
      if (!ordNoNorm) return '';
      const cNorm = String(raw?.customerName || '').trim().toLowerCase();
      return orders.find(o => o.orderNo && o.orderNo.trim().toLowerCase() === ordNoNorm && (!cNorm || o.customerName.trim().toLowerCase() === cNorm))?.id || '';
    };
    const currentResolvedOrdId = resolveDocOrderId(current);

    const matchesFlexibleSignature = (raw: any): boolean => {
      if (!current) return false;
      if (targetSignature && getCuttingSignature(raw) === targetSignature) return true;
      const rArt = normArt(raw.articleTitle || raw.article || raw.gloveType || '');
      const rSz = normSz(raw.sizeName || raw.size || 'Standard');
      const rPairs = Math.abs(Number(raw.pairs ?? raw.totalQty ?? raw.quantity ?? raw.qty ?? 0));
      const rDate = String(raw.date || '').slice(0, 10);
      const rType = raw.type || (raw.status === 'Given' ? 'GIVE' : 'RECEIVE');
      const rCutterId = String(raw.cutterId || raw.personId || '').trim();
      const rCutterName = String(raw.cutterName || raw.personName || '').trim().toLowerCase();
      if (
        rArt === normArt(articleName) &&
        rSz === normSz(sizeName) &&
        rPairs === pairs &&
        rDate === currentDate &&
        rType === entryType &&
        ((currentCutterId && rCutterId === currentCutterId) || (currentCutterNorm && rCutterName === currentCutterNorm))
      ) {
        const rOrd = resolveDocOrderId(raw);
        const rOrdNo = String(raw.orderNo || '').trim().toLowerCase();
        const cOrdNo = String(current.orderNo || '').trim().toLowerCase();
        if (
          (currentResolvedOrdId && rOrd && currentResolvedOrdId === rOrd) ||
          (cOrdNo && rOrdNo && cOrdNo === rOrdNo) ||
          (!currentResolvedOrdId && !rOrd && !cOrdNo && !rOrdNo)
        ) {
          return true;
        }
      }
      return false;
    };

    // Scan cuttingEntries, cutting_transactions AND legacy cuttings so no duplicate/legacy doc survives to resurrect rows
    const [allCuttingEntriesSnap, allCuttingTxSnap, allCuttingsSnap] = await Promise.all([
      getDocs(collection(db, 'cuttingEntries')),
      getDocs(collection(db, 'cutting_transactions')),
      getDocs(collection(db, 'cuttings'))
    ]);

    const existingCuttingEntryDocIds = new Set<string>();
    const existingCuttingTxDocIds = new Set<string>();
    const affectedCutterIds = new Set<string>();
    if (currentCutterId) affectedCutterIds.add(currentCutterId);

    const returnRefAdjustments = new Map<string, number>();

    allCuttingEntriesSnap.docs.forEach(d => {
      existingCuttingEntryDocIds.add(d.id);
      const data = d.data();
      if (d.id === id || data.parentCuttingId === id || data.returnReferenceId === id || matchesFlexibleSignature(data)) {
        allIdsToDelete.add(d.id);
        collectOrderIdFromDoc(data);
        if (data.cutterId) affectedCutterIds.add(String(data.cutterId).trim());
        if (data.type === 'RETURN' && data.returnReferenceId && data.returnReferenceId !== id) {
          returnRefAdjustments.set(String(data.returnReferenceId), (returnRefAdjustments.get(String(data.returnReferenceId)) || 0) + Math.abs(Number(data.pairs) || 0));
        }
      }
    });
    allCuttingTxSnap.docs.forEach(d => {
      existingCuttingTxDocIds.add(d.id);
      const data = d.data();
      if (d.id === id || data.parentCuttingId === id || data.returnReferenceId === id || matchesFlexibleSignature(data)) {
        allIdsToDelete.add(d.id);
        collectOrderIdFromDoc(data);
        if (data.cutterId) affectedCutterIds.add(String(data.cutterId).trim());
      }
    });
    allCuttingsSnap.docs.forEach(d => {
      const data = d.data();
      if (d.id === id || data.parentCuttingId === id || data.returnReferenceId === id || matchesFlexibleSignature(data)) {
        allIdsToDelete.add(d.id);
        collectOrderIdFromDoc(data);
        if (data.personId) affectedCutterIds.add(String(data.personId).trim());
      }
    });

    // Fallback order matching by customerName if still no order matched
    if (affectedOrderIds.size === 0 && current?.customerName) {
      const cName = String(current.customerName).trim().toLowerCase();
      if (!cName.includes('direct') && !cName.includes('no order') && !cName.includes('company stock') && !cName.includes('factory stock')) {
        orders.forEach(o => {
          if (o.customerName && o.customerName.trim().toLowerCase() === cName) {
            affectedOrderIds.add(o.id);
          }
        });
      }
    }

    // Build unified remaining Firestore cutting docs (excluding allIdsToDelete & isDeleted)
    const remainingCuttingMap = new Map<string, any>();
    allCuttingEntriesSnap.docs.forEach(d => {
      if (allIdsToDelete.has(d.id)) return;
      const data = d.data();
      if (data.isDeleted || deletedCuttingIdsRef.current.has(d.id)) return;
      remainingCuttingMap.set(d.id, { ...data, id: d.id });
    });
    allCuttingTxSnap.docs.forEach(d => {
      if (allIdsToDelete.has(d.id) || remainingCuttingMap.has(d.id)) return;
      const data = d.data();
      if (data.isDeleted || deletedCuttingIdsRef.current.has(d.id)) return;
      remainingCuttingMap.set(d.id, {
        ...data,
        id: d.id,
        pairs: Number(data.pairs ?? data.totalQty ?? data.qty ?? 0),
        totalQty: Number(data.totalQty ?? data.qty ?? 0),
        lotTotal: Number(data.totalBalance ?? data.lotTotal ?? (Number(data.qty ?? 0) * (Number(data.rate) || 0)))
      });
    });

    // Extra Cutting Transfers & Sales Cascade Cleanup (collect credited entries & target orders BEFORE stock recalc)
    const deletedExtraTransferIds = new Set<string>();
    const deletedExtraSaleIds = new Set<string>();
    const creditedCuttingIdsToDelete = new Set<string>();
    const creditedStockReversals: Array<{ article: string; size: string; qty: number }> = [];

    const [extraTrfSnap, extraSaleSnap] = await Promise.all([
      getDocs(collection(db, 'extra_cutting_transfers')),
      getDocs(collection(db, 'extra_cutting_sales'))
    ]);

    if (current?.extraTransferId) {
      deletedExtraTransferIds.add(String(current.extraTransferId));
    }
    extraTrfSnap.docs.forEach(d => {
      const data = d.data();
      if (data.creditedCuttingEntryId && allIdsToDelete.has(String(data.creditedCuttingEntryId))) {
        deletedExtraTransferIds.add(d.id);
        if (data.sourceOrderId) affectedOrderIds.add(String(data.sourceOrderId));
      }
    });

    for (const ordId of Array.from(affectedOrderIds)) {
      const linkedOrd = orders.find(o => o.id === ordId);
      const ordNoNorm = (linkedOrd?.orderNo || '').trim().toLowerCase();
      const ordEntries = Array.from(remainingCuttingMap.values()).filter(data => {
        if (data.isDirectStock || data.hideInOrder) return false;
        const dOrdId = String(data.orderId || '').trim();
        const dOrdNo = String(data.orderNo || '').trim().toLowerCase();
        return dOrdId === ordId || (!dOrdId && ordNoNorm && dOrdNo === ordNoNorm);
      });

      const remCutTotal = ordEntries.reduce((sum, data) => {
        const q = Math.abs(Number(data.pairs ?? data.totalQty ?? 0));
        return data.type === 'RECEIVE' ? sum + q : data.type === 'RETURN' ? sum - q : sum;
      }, 0);
      const remCutForArtSz = ordEntries
        .filter(data => {
          const a = normArt(data.articleTitle || data.article || '');
          const sz = normSz(data.sizeName || data.size || 'Standard');
          return a === normArt(articleName) && sz === normSz(sizeName);
        })
        .reduce((sum, data) => {
          const q = Math.abs(Number(data.pairs ?? data.totalQty ?? 0));
          return data.type === 'RECEIVE' ? sum + q : data.type === 'RETURN' ? sum - q : sum;
        }, 0);

      let orderedForArtSz = 0;
      (linkedOrd?.items || []).forEach(itm => {
        if (normArt(itm.title || itm.gloveType || itm.article || '') !== normArt(articleName)) return;
        if (Array.isArray(itm.customSizes) && itm.customSizes.length > 0) {
          itm.customSizes.forEach(cs => {
            if (normSz(cs.size) === normSz(sizeName)) orderedForArtSz += Number(cs.quantity) || 0;
          });
        } else {
          orderedForArtSz += Number(itm.originalQty || itm.totalPairs || itm.qty) || 0;
        }
      });

      const maxAllowedExtra = Math.max(0, remCutForArtSz - orderedForArtSz);
      const matchesOrdRef = (data: any) =>
        data.sourceOrderId === ordId ||
        (!data.sourceOrderId && ordNoNorm && normArt(data.sourceOrderNo || '') === ordNoNorm);

      const matchingTrfs = extraTrfSnap.docs
        .filter(d => {
          const data = d.data();
          return matchesOrdRef(data) && (remCutTotal <= 0 || (normArt(data.article || '') === normArt(articleName) && normSz(data.size || 'Standard') === normSz(sizeName)));
        })
        .sort((a, b) => safeStringCompare(b.data().date || b.data().createdAt, a.data().date || a.data().createdAt));

      const matchingSales = extraSaleSnap.docs
        .filter(d => {
          const data = d.data();
          return matchesOrdRef(data) && (remCutTotal <= 0 || (normArt(data.article || '') === normArt(articleName) && normSz(data.size || 'Standard') === normSz(sizeName)));
        })
        .sort((a, b) => safeStringCompare(b.data().date || b.data().createdAt, a.data().date || a.data().createdAt));

      let usedExtra =
        matchingTrfs.reduce((s, d) => s + Math.abs(Number(d.data().qty) || 0), 0) +
        matchingSales.reduce((s, d) => s + Math.abs(Number(d.data().qty) || 0), 0);

      matchingTrfs.forEach(d => {
        const data = d.data();
        if (remCutTotal <= 0 || maxAllowedExtra <= 0 || usedExtra > maxAllowedExtra) {
          usedExtra -= Math.abs(Number(data.qty) || 0);
          deletedExtraTransferIds.add(d.id);
          if (data.creditedCuttingEntryId) {
            const cid = String(data.creditedCuttingEntryId);
            creditedCuttingIdsToDelete.add(cid);
            allIdsToDelete.add(cid);
            remainingCuttingMap.delete(cid);
          }
          if (data.targetOrderId) {
            affectedOrderIds.add(String(data.targetOrderId));
          }
          if (Number(data.qty) > 0 && data.article) {
            creditedStockReversals.push({
              article: String(data.article),
              size: String(data.size || 'Standard'),
              qty: Math.abs(Number(data.qty) || 0)
            });
          }
        }
      });

      matchingSales.forEach(d => {
        const data = d.data();
        if (remCutTotal <= 0 || maxAllowedExtra <= 0 || usedExtra > maxAllowedExtra) {
          usedExtra -= Math.abs(Number(data.qty) || 0);
          deletedExtraSaleIds.add(d.id);
        }
      });
    }

    // Persist deleted IDs blocklist immediately in Firestore
    await markCuttingIdsDeleted(allIdsToDelete);

    const batch = writeBatch(db);
    const now = new Date().toISOString();

    deletedExtraTransferIds.forEach(tId => batch.delete(doc(db!, 'extra_cutting_transfers', tId)));
    deletedExtraSaleIds.forEach(sId => batch.delete(doc(db!, 'extra_cutting_sales', sId)));
    allIdsToDelete.forEach(delId => batch.delete(doc(db!, 'cutting_return_totals', delId)));
    for (const [refId, decReturned] of returnRefAdjustments.entries()) {
      if (allIdsToDelete.has(refId)) continue;
      const totSnap = await getDoc(doc(db, 'cutting_return_totals', refId));
      if (totSnap.exists()) {
        const curRet = Number(totSnap.data()?.returnedPairs) || 0;
        const nextRet = curRet - decReturned;
        if (nextRet > 0) batch.set(doc(db, 'cutting_return_totals', refId), { returnedPairs: nextRet, updatedAt: now });
        else batch.delete(doc(db, 'cutting_return_totals', refId));
      }
    }

    // Compute remaining live RECEIVE - RETURN cutting totals per normalized article+size & article from Firestore docs
    const liveReceiveByArtSz = new Map<string, number>();
    const liveReceiveByArt = new Map<string, number>();
    const seenLiveSigs = new Set<string>();
    remainingCuttingMap.forEach(data => {
      if (data.isExtraTransferCredit || data.hideInStock) return;
      if (data.type !== 'RECEIVE' && data.type !== 'RETURN') return;
      const sig = `${data.type}|${getCuttingSignature(data)}`;
      if (seenLiveSigs.has(sig)) return;
      seenLiveSigs.add(sig);
      const q = Math.abs(Number(data.pairs ?? data.totalQty ?? data.qty ?? 0));
      if (q <= 0) return;
      const signedQ = data.type === 'RETURN' ? -q : q;
      const aNorm = normalizeStockDocumentId(String(data.articleTitle || data.article || ''));
      const sNorm = normalizeStockDocumentId(String((data.sizeName || data.size || 'Standard').replace(/^size\s*/i, '').trim() || 'Standard'));
      if (aNorm) {
        liveReceiveByArt.set(aNorm, (liveReceiveByArt.get(aNorm) || 0) + signedQ);
        liveReceiveByArtSz.set(`${aNorm}__${sNorm}`, (liveReceiveByArtSz.get(`${aNorm}__${sNorm}`) || 0) + signedQ);
      }
    });

    // 1. Stock Reversal (Hard delete / clamp in stock_management, article_stock & stock_ledger — never negative or stale)
    const removedStockIds = new Set<string>();
    const updatedStockMgmtMap = new Map<string, Partial<FactoryStockItem>>();
    const updatedArticleStockMap = new Map<string, Partial<ArticleStockItem>>();
    const deletedLedgerIds = new Set<string>();

    if (entryType === 'RECEIVE' || creditedStockReversals.length > 0) {
      const targetArtNorm = normalizeStockDocumentId(articleName);
      const targetSzNorm = normalizeStockDocumentId(sizeName.replace(/^size\s*/i, '').trim() || 'Standard');
      const stockDocId = articleName ? toStockManagementDocId(articleName, sizeName, activeCompanyIdRef.current) : '';
      const articleDocId = articleName ? toStockArticleDocId(articleName, activeCompanyIdRef.current) : '';

      const [stockSnap, articleSnap, ledgerSnap] = await Promise.all([
        getDocs(collection(db, 'stock_management')),
        getDocs(collection(db, 'article_stock')),
        getDocs(collection(db, 'stock_ledger'))
      ]);

      // Count any non-cutting manual stock_ledger IN entries per article+size
      const nonCuttingInByArtSz = new Map<string, number>();
      const nonCuttingInByArt = new Map<string, number>();
      ledgerSnap.docs.forEach(d => {
        const data = d.data();
        const refId = String(data?.referenceId || '');
        const strippedId = d.id.replace(/^stk-/, '');
        if (allIdsToDelete.has(d.id) || allIdsToDelete.has(strippedId) || (refId && allIdsToDelete.has(refId))) {
          batch.delete(doc(db, 'stock_ledger', d.id));
          deletedLedgerIds.add(d.id);
          return;
        }
        if (data?.isDeleted || data?.type !== 'in' || d.id.startsWith('stk-') || refId.startsWith('CUT-')) return;
        const aNorm = normalizeStockDocumentId(String(data.productName || data.article || ''));
        const sNorm = normalizeStockDocumentId(String((data.size || 'Standard').replace(/^size\s*/i, '').trim() || 'Standard'));
        const q = Math.abs(Number(data.qty ?? data.quantity) || 0);
        if (aNorm && q > 0) {
          nonCuttingInByArt.set(aNorm, (nonCuttingInByArt.get(aNorm) || 0) + q);
          nonCuttingInByArtSz.set(`${aNorm}__${sNorm}`, (nonCuttingInByArtSz.get(`${aNorm}__${sNorm}`) || 0) + q);
        }
      });

      stockSnap.docs.forEach(d => {
        const data = d.data();
        const existingReceiveIds: string[] = Array.isArray(data.receiveIds) ? data.receiveIds : [];
        const hasAnyId = existingReceiveIds.some(rId => allIdsToDelete.has(rId));
        const dArtNorm = normalizeStockDocumentId(String(data.article || data.articleName || ''));
        const dSzNorm = normalizeStockDocumentId(String((data.size || 'Standard').replace(/^size\s*/i, '').trim() || 'Standard'));
        const matchesSameArtSz = Boolean(targetArtNorm && dArtNorm === targetArtNorm && dSzNorm === targetSzNorm);
        const matchesCreditedTransfer = creditedStockReversals.some(
          cr => normalizeStockDocumentId(cr.article) === dArtNorm &&
            normalizeStockDocumentId(cr.size.replace(/^size\s*/i, '').trim() || 'Standard') === dSzNorm
        );
        const liveRemForArtSz = Math.max(0, liveReceiveByArtSz.get(`${dArtNorm}__${dSzNorm}`) || 0);
        const nonCuttingForArtSz = nonCuttingInByArtSz.get(`${dArtNorm}__${dSzNorm}`) || 0;
        const expectedTotalForArtSz = liveRemForArtSz + nonCuttingForArtSz;
        const staleCuttingInStock =
          (matchesSameArtSz || matchesCreditedTransfer) &&
          ((Number(data.totalCuttingReceived) || 0) > liveRemForArtSz || (Number(data.totalStock) || 0) > expectedTotalForArtSz);
        const matchesIdFallback = !hasAnyId && stockDocId && d.id === stockDocId && existingReceiveIds.length === 0;

        if (hasAnyId || matchesIdFallback || staleCuttingInStock) {
          const nextReceiveIds = existingReceiveIds.filter(rId => !allIdsToDelete.has(rId));
          const decQty = hasAnyId || matchesIdFallback ? pairs : Math.max(0, (Number(data.totalCuttingReceived) || 0) - liveRemForArtSz);
          const nextCuttingReceived = (matchesSameArtSz || matchesCreditedTransfer)
            ? liveRemForArtSz
            : Math.max(0, (Number(data.totalCuttingReceived) || 0) - decQty);
          const nextDelivered = Number(data.totalDelivered) || 0;
          const computedTotalStock = (matchesSameArtSz || matchesCreditedTransfer)
            ? expectedTotalForArtSz
            : Math.max(0, (Number(data.totalStock) || 0) - decQty);
          const nextBalance = Math.max(0, computedTotalStock - nextDelivered);
          const nextQty = nextBalance;
          if (nextReceiveIds.length === 0 && nextDelivered === 0 && nextCuttingReceived === 0 && computedTotalStock === 0) {
            batch.delete(doc(db, 'stock_management', d.id));
            removedStockIds.add(d.id);
          } else {
            const patch = {
              qty: nextQty,
              totalStock: computedTotalStock,
              totalCuttingReceived: nextCuttingReceived,
              balance: nextBalance,
              receiveIds: nextReceiveIds,
              updatedAt: now
            };
            batch.update(doc(db, 'stock_management', d.id), patch);
            updatedStockMgmtMap.set(d.id, patch);
          }
        }
      });

      articleSnap.docs.forEach(d => {
        const data = d.data();
        const hist: any[] = Array.isArray(data.cuttingHistory) ? data.cuttingHistory : [];
        const matchedHist = hist.filter(h =>
          allIdsToDelete.has(h?.receiveId || '') ||
          (
            articleDocId &&
            d.id === articleDocId &&
            Math.abs(Number(h?.pairs) || 0) === pairs &&
            String(h?.date || '').slice(0, 10) === currentDate &&
            normSz(String(h?.size || 'Standard')) === normSz(sizeName) &&
            (!h?.cutterName || String(h.cutterName).trim().toLowerCase() === currentCutterNorm)
          )
        );
        const dArtKey = normalizeStockDocumentId(String(data.articleName || '')) || d.id.replace(new RegExp(`^${activeCompanyIdRef.current}__`), '');
        const liveRemArt = Math.max(0, liveReceiveByArt.get(dArtKey) || 0) + (nonCuttingInByArt.get(dArtKey) || 0);
        const staleArticleTotal = articleDocId && d.id === articleDocId && Number(data.totalReceived) > liveRemArt;

        if (matchedHist.length > 0 || staleArticleTotal) {
          const matchedSet = new Set(matchedHist);
          const nextHist = hist.filter(h => !allIdsToDelete.has(h?.receiveId || '') && !matchedSet.has(h));
          const histRemainingSum = Math.max(0, nextHist.reduce((s, h) => s + (Number(h?.pairs) || 0), 0));
          const removedHistPairs = matchedHist.reduce((sum, h) => sum + Math.abs(Number(h?.pairs) || 0), 0);
          const decQty = removedHistPairs > 0 ? removedHistPairs : Math.max(pairs, Math.max(0, (Number(data.totalReceived) || 0) - liveRemArt));
          const nextReceived = articleDocId && d.id === articleDocId
            ? Math.min(Math.max(0, (Number(data.totalReceived) || 0) - decQty), Math.max(liveRemArt, histRemainingSum))
            : Math.max(0, (Number(data.totalReceived) || 0) - decQty);
          const nextAvailable = Math.max(0, nextReceived - (Number(data.totalDelivered) || 0));
          const patch = {
            totalReceived: nextReceived,
            totalAvailable: nextAvailable,
            cuttingHistory: nextHist
          };
          batch.update(doc(db, 'article_stock', d.id), patch);
          updatedArticleStockMap.set(d.id, patch);
        }
      });
    }

    // 2. Order Dispatch History & Sub-History Cleanup across ALL affected orders
    const deletedDispatchHistoryIds = new Set<string>(allIdsToDelete);
    const dispatchSnap = await getDocs(collection(db, 'order_dispatch_history'));
    dispatchSnap.docs.forEach(d => {
      const data = d.data();
      const cuttingId = String(data?.cuttingId || '');
      const legacyMatch = !cuttingId && affectedOrderIds.has(String(data.orderId || '')) &&
        String(data.date || '').slice(0, 10) === currentDate &&
        Math.abs(Number(data.quantity) || 0) === pairs &&
        normArt(String(data.article || '')) === normArt(articleName) &&
        (!currentCutterNorm || String(data.personName || '').trim().toLowerCase() === currentCutterNorm);
      if (allIdsToDelete.has(d.id) || (cuttingId && allIdsToDelete.has(cuttingId)) || legacyMatch) {
        batch.delete(doc(db, 'order_dispatch_history', d.id));
        deletedDispatchHistoryIds.add(d.id);
      }
    });

    // Recompute affected Customer Orders directly from remaining non-deleted cutting entries
    const remainingLiveOrdersCutting: Array<{
      orderId: string;
      orderNo: string;
      customerName: string;
      type: 'GIVE' | 'RECEIVE' | 'RETURN';
      article: string;
      pairs: number;
    }> = [];
    const seenRemKeys = new Set<string>();
    const pushRem = (raw: any, docId: string, isLegacyCut = false) => {
      if (allIdsToDelete.has(docId) || deletedCuttingIdsRef.current.has(docId) || raw.isDeleted || raw.isDirectStock || raw.hideInOrder) return;
      const t: 'GIVE' | 'RECEIVE' | 'RETURN' = isLegacyCut
        ? (raw.status === 'Received' ? 'RECEIVE' : 'GIVE')
        : (raw.type === 'GIVE' ? 'GIVE' : raw.type === 'RETURN' ? 'RETURN' : 'RECEIVE');
      const art = (isLegacyCut ? raw.gloveType : (raw.articleTitle || raw.article || '')).trim();
      const q = Math.abs(Number(isLegacyCut ? raw.qty : (raw.pairs ?? raw.totalQty ?? raw.quantity ?? raw.qty ?? 0)));
      if (!art || q <= 0) return;
      const sig = `${t}|${getCuttingSignature({ ...raw, article: art, pairs: q, type: t })}`;
      if (seenRemKeys.has(sig)) return;
      seenRemKeys.add(sig);
      remainingLiveOrdersCutting.push({
        orderId: String(raw.orderId || '').trim(),
        orderNo: String(raw.orderNo || '').trim().toLowerCase(),
        customerName: String(raw.customerName || '').trim().toLowerCase(),
        type: t,
        article: art,
        pairs: q
      });
    };
    allCuttingEntriesSnap.docs.forEach(d => pushRem(d.data(), d.id, false));
    allCuttingTxSnap.docs.forEach(d => pushRem(d.data(), d.id, false));
    allCuttingsSnap.docs.forEach(d => pushRem(d.data(), d.id, true));

    const updatedOrdersMap = new Map<string, { items: OrderItem[]; status?: CustomerOrder['status'] }>();
    for (const ordId of Array.from(affectedOrderIds)) {
      const [orderDocSnap, subHistorySnap] = await Promise.all([
        getDoc(doc(db, 'customer_orders', ordId)),
        getDocs(collection(db, 'customer_orders', ordId, 'order_history'))
      ]);
      subHistorySnap.docs.forEach(d => {
        const data = d.data();
        const cuttingId = String(data?.cuttingId || '');
        const legacyMatch = !cuttingId && current &&
          String(data.date || '').slice(0, 10) === currentDate &&
          Math.abs(Number(data.quantity) || 0) === pairs &&
          normArt(String(data.article || '')) === normArt(articleName) &&
          (!currentCutterNorm || String(data.personName || '').trim().toLowerCase() === currentCutterNorm);
        if (allIdsToDelete.has(d.id) || (cuttingId && allIdsToDelete.has(cuttingId)) || legacyMatch) {
          batch.delete(doc(db, 'customer_orders', ordId, 'order_history', d.id));
        }
      });

      if (orderDocSnap.exists()) {
        const ordData = orderDocSnap.data();
        const ordNoNorm = String(ordData.orderNo || '').trim().toLowerCase();
        const ordCustNorm = String(ordData.customerName || '').trim().toLowerCase();
        const remoteItems: OrderItem[] = Array.isArray(ordData.items) ? ordData.items : [];
        const ordEntries = remainingLiveOrdersCutting.filter(
          r => (r.orderId && r.orderId === ordId) || (!r.orderId && ordNoNorm && r.orderNo === ordNoNorm && (!r.customerName || !ordCustNorm || r.customerName === ordCustNorm))
        );
        const updatedItems = remoteItems.map(itm => {
          const itmArt = normArt(itm.title || itm.gloveType || itm.article || '');
          const givenSum = ordEntries
            .filter(r => r.type === 'GIVE' && normArt(r.article) === itmArt)
            .reduce((s, r) => s + r.pairs, 0);
          const recSum = Math.max(
            0,
            ordEntries
              .filter(r => (r.type === 'RECEIVE' || r.type === 'RETURN') && normArt(r.article) === itmArt)
              .reduce((s, r) => (r.type === 'RETURN' ? s - r.pairs : s + r.pairs), 0)
          );
          return {
            ...itm,
            cuttingGivenQty: givenSum,
            stockReceivedQty: recSum
          };
        });
        const totalGivenAll = updatedItems.reduce((s, it) => s + (Number(it.cuttingGivenQty) || 0), 0);
        const totalRecAll = updatedItems.reduce((s, it) => s + (Number(it.stockReceivedQty) || 0), 0);
        const totalDelAll = Number(ordData.totalDelivered) || 0;
        const currentStatus = String(ordData.status || 'Pending') as CustomerOrder['status'];
        const nextStatus: CustomerOrder['status'] =
          totalGivenAll === 0 && totalRecAll === 0 && totalDelAll === 0 &&
          ['Cutting-Given', 'In-Production', 'Stock-Ready', 'Completed'].includes(currentStatus)
            ? 'Pending'
            : currentStatus;
        updatedOrdersMap.set(ordId, { items: updatedItems, status: nextStatus });
        batch.update(doc(db, 'customer_orders', ordId), { items: updatedItems, status: nextStatus, updatedAt: now });
      }
    }

    // 3. Delete from cuttings, cuttingEntries, cutting_transactions, stock_ledger & order_dispatch_history
    for (const delId of allIdsToDelete) {
      batch.delete(doc(db, 'cuttings', delId));
      batch.delete(doc(db, 'cuttingEntries', delId));
      batch.delete(doc(db, 'cutting_transactions', delId));
      batch.delete(doc(db, 'stock_ledger', `stk-${delId}`));
      batch.delete(doc(db, 'order_dispatch_history', delId));
    }

    // Also remove any staff_ledger / party_transactions / nasim_ledger_payments rows tied to deleted cutting IDs
    const removedStaffLedgerIds = new Set<string>();
    const removedPartyTxIds = new Set<string>();
    const touchedStaffIds = new Set<string>();
    const touchedPartyIds = new Set<string>();
    const [slSnap, ptxSnap, nasimSnap, staffSnap, partiesSnap] = await Promise.all([
      getDocs(collection(db, 'staff_ledger')),
      getDocs(collection(db, 'party_transactions')),
      getDocs(collection(db, 'nasim_ledger_payments')),
      getDocs(collection(db, 'staff')),
      getDocs(collection(db, 'parties'))
    ]);
    slSnap.docs.forEach(d => {
      const data = d.data();
      if (data.cuttingId && allIdsToDelete.has(String(data.cuttingId))) {
        removedStaffLedgerIds.add(d.id);
        if (data.staffId) touchedStaffIds.add(String(data.staffId));
        batch.delete(doc(db, 'staff_ledger', d.id));
      }
    });
    ptxSnap.docs.forEach(d => {
      const data = d.data();
      if (data.referenceType === 'cutting' && data.referenceId && allIdsToDelete.has(String(data.referenceId))) {
        removedPartyTxIds.add(d.id);
        if (data.partyId) touchedPartyIds.add(String(data.partyId));
        batch.delete(doc(db, 'party_transactions', d.id));
      }
    });
    nasimSnap.docs.forEach(d => {
      const data = d.data();
      if (data.lotId && allIdsToDelete.has(String(data.lotId))) {
        batch.delete(doc(db, 'nasim_ledger_payments', d.id));
      }
    });

    const liveStaffBalanceMap = new Map<string, number>();
    if (touchedStaffIds.size > 0) {
      const remSlDocs = slSnap.docs.filter(d => !removedStaffLedgerIds.has(d.id)).map(d => d.data());
      staffSnap.docs.forEach(sDoc => {
        if (!touchedStaffIds.has(sDoc.id)) return;
        const liveBal = Math.max(0, remSlDocs
          .filter(sl => sl.staffId === sDoc.id)
          .reduce((sum, sl) => sum + (sl.type === 'credit' ? (Number(sl.amount) || 0) : -(Number(sl.amount) || 0)), 0));
        liveStaffBalanceMap.set(sDoc.id, liveBal);
        batch.set(doc(db, 'staff', sDoc.id), stripUndefined({ currentBalance: liveBal, updatedAt: now }), { merge: true });
      });
    }

    const livePartyBalanceMap = new Map<string, number>();
    if (touchedPartyIds.size > 0) {
      const remPtxDocs = ptxSnap.docs.filter(d => !removedPartyTxIds.has(d.id)).map(d => ({ ...d.data(), id: d.id } as PartyTransaction));
      partiesSnap.docs.forEach(pDoc => {
        if (!touchedPartyIds.has(pDoc.id)) return;
        const liveBal = computePartyBalanceFromLedger({ ...pDoc.data(), id: pDoc.id } as Party, remPtxDocs);
        livePartyBalanceMap.set(pDoc.id, liveBal);
        batch.set(doc(db, 'parties', pDoc.id), stripUndefined({ currentBalance: liveBal, updatedAt: now }), { merge: true });
      });
    }

    // 4. Recalculate cutter ledger running balances safely across all affected cutters from live Firestore docs
    const cutterTotalsMap = new Map<string, { totalGiven: number; totalReceived: number; pendingBalance: number }>();
    const updatedRunningBalMap = new Map<string, number>();
    for (const cId of Array.from(affectedCutterIds)) {
      if (!cId) continue;
      const remaining = Array.from(remainingCuttingMap.values()).filter(entry => entry.cutterId === cId);
      let balance = 0;
      const balanced = remaining
        .slice()
        .sort((a, b) => safeStringCompare(a.date, b.date) || safeStringCompare(a.createdAt, b.createdAt) || safeStringCompare(a.id, b.id))
        .map(entry => {
          const isRet = entry.type === 'RETURN';
          const absPairs = Math.abs(Number(entry.pairs ?? entry.totalQty ?? 0));
          const pairsVal = isRet ? -absPairs : absPairs;
          const rateVal = Number(entry.rate) || 0;
          const absLot = Math.abs(Number(entry.lotTotal ?? entry.totalBalance ?? (absPairs * rateVal)) || 0);
          balance += isRet ? -absLot : absLot;
          return { ...entry, pairs: pairsVal, runningBalance: balance };
        });
      balanced.forEach(entry => {
        updatedRunningBalMap.set(entry.id, entry.runningBalance);
        if (existingCuttingEntryDocIds.has(entry.id)) {
          batch.update(doc(db, 'cuttingEntries', entry.id), { runningBalance: entry.runningBalance });
        }
        if (existingCuttingTxDocIds.has(entry.id)) {
          batch.update(doc(db, 'cutting_transactions', entry.id), { runningBalance: entry.runningBalance });
        }
      });

      const totalGiven = balanced.filter(entry => entry.type === 'GIVE').reduce((sum, entry) => sum + Math.abs(Number(entry.pairs) || 0), 0);
      const totalReceived = balanced
        .filter(entry => entry.type === 'RECEIVE' || entry.type === 'RETURN')
        .reduce((sum, entry) => {
          const q = Math.abs(Number(entry.pairs) || 0);
          return entry.type === 'RETURN' ? sum - q : sum + q;
        }, 0);
      const pendingBalance = Math.max(0, totalGiven - totalReceived);
      cutterTotalsMap.set(cId, { totalGiven, totalReceived, pendingBalance });
      const cutterSnap = await getDoc(doc(db, 'cutters', cId));
      if (cutterSnap.exists()) {
        batch.update(doc(db, 'cutters', cId), {
          totalGiven,
          totalReceived,
          pendingBalance,
          updatedAt: now
        });
      }
    }

    await batch.commit();

    // 5. Immediately update ALL React states so deleted rows never reappear
    setCuttingEntries(prev => prev
      .filter(e => !allIdsToDelete.has(e.id))
      .map(e => updatedRunningBalMap.has(e.id) ? { ...e, runningBalance: updatedRunningBalMap.get(e.id)! } : e)
    );
    setCuttingTransactions(prev => prev
      .filter(t => !allIdsToDelete.has(t.id))
      .map(t => updatedRunningBalMap.has(t.id) ? { ...t, runningBalance: updatedRunningBalMap.get(t.id)! } : t)
    );
    setCuttings(prev => prev.filter(c => !allIdsToDelete.has(c.id)));
    if (deletedExtraTransferIds.size > 0) {
      setExtraCuttingTransfers(prev => prev.filter(t => !deletedExtraTransferIds.has(t.id)));
    }
    if (deletedExtraSaleIds.size > 0) {
      setExtraCuttingSales(prev => prev.filter(s => !deletedExtraSaleIds.has(s.id)));
    }
    setOrderDispatchHistory(prev => prev.filter(h => !deletedDispatchHistoryIds.has(h.id) && !allIdsToDelete.has((h as any).cuttingId || '')));
    if (entryType === 'RECEIVE' || creditedStockReversals.length > 0) {
      setStockLedger(prev => prev.filter(l =>
        !deletedLedgerIds.has(l.id) &&
        !allIdsToDelete.has(l.id) &&
        !allIdsToDelete.has(l.id.replace(/^stk-/, '')) &&
        !allIdsToDelete.has(l.referenceId || '')
      ));
      setStockManagement(prev =>
        prev
          .filter(s => !removedStockIds.has(s.id))
          .map(s => updatedStockMgmtMap.has(s.id) ? { ...s, ...updatedStockMgmtMap.get(s.id)! } : s)
      );
      setArticleStock(prev =>
        prev.map(a => updatedArticleStockMap.has(a.id) ? { ...a, ...updatedArticleStockMap.get(a.id)! } : a)
      );
    }
    if (updatedOrdersMap.size > 0) {
      setOrders(prev => prev.map(ord => {
        const upd = updatedOrdersMap.get(ord.id);
        return upd ? { ...ord, items: upd.items, status: upd.status || ord.status, updatedAt: now } : ord;
      }));
    }
    if (cutterTotalsMap.size > 0) {
      setCutters(prev => prev.map(c => {
        const tot = cutterTotalsMap.get(c.id);
        return tot ? { ...c, ...tot, updatedAt: now } : c;
      }));
    }
    if (removedStaffLedgerIds.size > 0) {
      setStaffLedger(prev => prev.filter(sl => !removedStaffLedgerIds.has(sl.id)));
    }
    if (removedPartyTxIds.size > 0) {
      setPartyTransactions(prev => prev.filter(pt => !removedPartyTxIds.has(pt.id)));
    }
    if (liveStaffBalanceMap.size > 0) {
      setStaff(prev => prev.map(s => liveStaffBalanceMap.has(s.id)
        ? { ...s, currentBalance: liveStaffBalanceMap.get(s.id)!, updatedAt: now }
        : s));
    }
    if (livePartyBalanceMap.size > 0) {
      setParties(prev => prev.map(p => livePartyBalanceMap.has(p.id)
        ? { ...p, currentBalance: livePartyBalanceMap.get(p.id)!, updatedAt: now }
        : p));
    }
  };

  const returnCutting = async (data: {
    originalEntryId: string;
    quantity: number;
    reason: 'Damaged' | 'Wrong Size' | 'Quality' | string;
    date: string;
    remarks?: string;
  }): Promise<CuttingEntry> => {
    if (!db) throw new Error('Firestore is not available. The return was not saved.');
    const original = cuttingEntries.find(entry => entry.id === data.originalEntryId);
    if (!original || original.type !== 'RECEIVE' || original.pairs <= 0) {
      throw new Error('The original received cutting entry could not be found.');
    }
    if (!Number.isInteger(data.quantity) || data.quantity <= 0 || !data.date) {
      throw new Error('Enter a valid return date and whole-number quantity.');
    }

    const articleName = (original.articleTitle || original.article).trim();
    const articleKey = articleName.toLocaleLowerCase();
    const sizeName = (original.sizeName || original.size || 'Unspecified').trim();
    const sizeKey = sizeName.toLocaleLowerCase();
    const [stockDocuments, articleDocuments] = await Promise.all([
      getDocs(collection(db, 'stock_management')),
      getDocs(collection(db, 'article_stock'))
    ]);
    const matchedStock = stockDocuments.docs.find(snapshot => {
      const stock = snapshot.data();
      return String(stock.article || stock.articleName || '').trim().toLocaleLowerCase() === articleKey &&
        String(stock.size || '').trim().toLocaleLowerCase() === sizeKey;
    });
    const matchedArticle = articleDocuments.docs.find(snapshot =>
      String(snapshot.data().articleName || '').trim().toLocaleLowerCase() === articleKey
    );
    const stockItemId = toStockManagementDocId(articleName, sizeName, activeCompanyIdRef.current);
    const stockRef = doc(db, 'stock_management', matchedStock?.id || stockItemId);
    const articleRef = doc(db, 'article_stock', matchedArticle?.id || toStockArticleDocId(articleName, activeCompanyIdRef.current));
    const originalRef = doc(db, 'cuttingEntries', original.id);
    const returnTotalsRef = doc(db, 'cutting_return_totals', original.id);
    const returnRef = doc(collection(db, 'cuttingEntries'));
    const existingReturns = cuttingEntries
      .filter(entry => entry.type === 'RETURN' && entry.returnReferenceId === original.id)
      .reduce((sum, entry) => sum + Math.abs(entry.pairs), 0);
    let stockUnavailableForReturn = false;

    const returnedEntry: CuttingEntry = {
      ...original,
      id: returnRef.id,
      type: 'RETURN',
      date: data.date,
      pairs: -data.quantity,
      quantity: -data.quantity,
      totalQty: -data.quantity,
      lotTotal: -data.quantity * original.rate,
      totalBalance: -data.quantity * original.rate,
      runningBalance: 0,
      remarks: data.remarks || `Return Cutting - ${articleName} - ${data.quantity} pairs`,
      returnReferenceId: original.id,
      returnReason: data.reason,
      createdAt: new Date().toISOString()
    };
    let stockAdjustedQty = 0;
    let articleStockAdjustedQty = 0;

    await runTransaction(db, async transaction => {
      const [originalSnapshot, stockSnapshot, articleSnapshot, totalsSnapshot] = await Promise.all([
        transaction.get(originalRef),
        transaction.get(stockRef),
        transaction.get(articleRef),
        transaction.get(returnTotalsRef)
      ]);
      if (!originalSnapshot.exists()) throw new Error('The original cutting entry no longer exists.');

      const stock = stockSnapshot.exists() ? stockSnapshot.data() : null;
      const articleStockData = articleSnapshot.exists() ? articleSnapshot.data() : null;
      const trackedReturns = Number(totalsSnapshot.data()?.returnedPairs) || existingReturns;
      if (trackedReturns + data.quantity > original.pairs) {
        throw new Error(`Only ${Math.max(0, original.pairs - trackedReturns)} pairs remain eligible for return.`);
      }

      const now = new Date().toISOString();
      transaction.set(returnTotalsRef, { returnedPairs: trackedReturns + data.quantity, updatedAt: now });
      if (stock) {
        const stockBalance = Number(stock.balance ?? stock.qty ?? stock.totalStock) || 0;
        if (stockBalance < data.quantity) stockUnavailableForReturn = true;
        stockAdjustedQty = Math.min(data.quantity, Math.max(0, stockBalance));
        transaction.update(stockRef, {
          qty: Math.max(0, (Number(stock.qty) || 0) - stockAdjustedQty),
          totalStock: Math.max(0, (Number(stock.totalStock) || 0) - stockAdjustedQty),
          totalCuttingReceived: Math.max(0, (Number(stock.totalCuttingReceived) || 0) - stockAdjustedQty),
          balance: Math.max(0, stockBalance - stockAdjustedQty),
          updatedAt: now
        });
      }
      if (articleStockData) {
        const available = Number(articleStockData.totalAvailable) || 0;
        const received = Number(articleStockData.totalReceived) || 0;
        if (available < data.quantity) stockUnavailableForReturn = true;
        articleStockAdjustedQty = Math.min(data.quantity, Math.max(0, available));
        transaction.update(articleRef, {
          totalReceived: Math.max(0, received - articleStockAdjustedQty),
          totalAvailable: Math.max(0, available - articleStockAdjustedQty),
          cuttingHistory: arrayUnion({
          date: data.date,
          pairs: -articleStockAdjustedQty,
          receiveId: returnRef.id,
          source: 'Nasim Cutting Return',
          reason: data.reason,
          returnReferenceId: original.id,
          totalBalance: -data.quantity * original.rate
          }),
          updatedAt: now
        });
      }
      transaction.set(returnRef, {
        ...returnedEntry,
        stockAdjustedQty,
        articleStockAdjustedQty,
        createdAt: serverTimestamp(),
        source: 'Cutting Return'
      });

      const cutterEntries = cuttingEntries.filter(entry => entry.cutterId === original.cutterId);
      const totalGiven = cutterEntries.filter(entry => entry.type === 'GIVE').reduce((sum, entry) => sum + entry.pairs, 0);
      const totalReceived = cutterEntries
        .filter(entry => entry.type === 'RECEIVE' || entry.type === 'RETURN')
        .reduce((sum, entry) => sum + entry.pairs, 0) - data.quantity;
      transaction.update(doc(db, 'cutters', original.cutterId), {
        totalGiven,
        totalReceived,
        pendingBalance: Math.max(0, totalGiven - totalReceived),
        updatedAt: now
      });
    });
    const savedReturnedEntry = { ...returnedEntry, stockAdjustedQty, articleStockAdjustedQty };
    const nextEntries = [...cuttingEntries, savedReturnedEntry].sort((a, b) =>
      safeStringCompare(b.date, a.date) || safeStringCompare(b.createdAt, a.createdAt)
    );
    setCuttingEntries(nextEntries);
    setCutters(previous => previous.map(cutter => {
      if (cutter.id !== original.cutterId) return cutter;
      const totalReceived = nextEntries
        .filter(entry => entry.cutterId === cutter.id && (entry.type === 'RECEIVE' || entry.type === 'RETURN'))
        .reduce((sum, entry) => sum + entry.pairs, 0);
      return {
        ...cutter,
        totalReceived,
        pendingBalance: Math.max(0, (cutter.totalGiven || 0) - totalReceived)
      };
    }));
    const stockWasAvailable = Boolean(matchedStock && matchedArticle) && !stockUnavailableForReturn;
    showToast(stockWasAvailable
      ? `${data.quantity} pairs returned and stock updated.`
      : `Stock did not have this full balance; ${data.quantity} pairs were recorded in the ledger and stock was reduced to zero where available.`,
    stockWasAvailable ? 'success' : 'info');
    return savedReturnedEntry;
  };

  const createArticleMaster = async (data: Omit<FactoryArticleMaster, 'id' | 'createdAt'>): Promise<FactoryArticleMaster> => {
    const articleName = data.articleName.trim();
    const sizes = data.sizes
      .map(size => ({ sizeName: size.sizeName.trim(), pairs: Number(size.pairs) }))
      .filter(size => size.sizeName && Number.isFinite(size.pairs) && size.pairs >= 0);
    if (!articleName || sizes.length === 0) throw new Error('Article name and at least one valid size are required.');
    if (!db) throw new Error('Firestore is not available. The article was not saved.');
    if ([...articlesMaster, ...articleCatalog, ...legacyArticleMaster].some(article => article.articleName.toLocaleLowerCase() === articleName.toLocaleLowerCase())) {
      throw new Error(`Article "${articleName}" already exists.`);
    }

    await unmarkDeletedArticle(articleName);

    const createdAt = new Date().toISOString();
    const articleRef = await addDoc(collection(db, 'articles_master'), { articleName, sizes, createdAt });
    await updateDoc(articleRef, { id: articleRef.id });
    const created = { id: articleRef.id, articleName, articleCode: data.articleCode || '', sizes, createdAt };
    setArticlesMaster(previous => [...previous, created].sort((a, b) => a.articleName.localeCompare(b.articleName)));
    try {
      await resyncStockFromHistory([articleName], { silent: true });
    } catch (syncErr) {
      console.warn('Auto re-sync on article creation skipped:', syncErr);
    }
    return created;
  };

  const deliverFromStock = async (data: {
    stockId?: string;
    orderId?: string;
    customerName: string;
    quantity: number;
    date: string;
    article?: string;
    size?: string;
    billNo?: string;
    gatePassNo?: string;
    deliveryGroupId?: string;
    rate?: number;
    amount?: number;
    vehicleNo?: string;
    driverName?: string;
    biltyNo?: string;
    status?: 'Delivered' | 'Partial Delivered' | 'Pending';
    notes?: string;
    isExtraDeliveryConfirmed?: boolean;
    extraDeliveredQty?: number;
  }): Promise<void> => {
    const order = data.orderId ? orders.find(item => item.id === data.orderId) : undefined;
    if (data.orderId && !order) throw new Error('The selected customer order no longer exists.');
    if (order && (order.status === 'Closed' || order.status === 'Closed - Force Closed')) {
      throw new Error(`Order ${order.orderNo} is closed. Re-Open the order first to deliver stock.`);
    }
    if (!Number.isFinite(data.quantity) || data.quantity <= 0 || !data.date || !data.customerName.trim()) {
      throw new Error('Enter a valid delivery quantity, date, and customer.');
    }

    const articleName = (typeof data.article === 'string' ? data.article.trim() : '') || (order?.items?.[0]?.title || order?.items?.[0]?.gloveType || '');
    const rawSize = typeof data.size === 'string' ? data.size.trim() : '';
    const sizeName = (rawSize === '10000' || rawSize === '10,000') ? '' : rawSize;
    if (!articleName) {
      throw new Error('Article name is required for delivery.');
    }
    if (!sizeName) {
      throw new Error('Size is compulsory when recording a delivery.');
    }

    // Strict Duplicate Gate Pass check: block duplicate GP No on the same order
    const normGp = (data.gatePassNo || '').trim().toLowerCase();
    const gpAlreadyExists = normGp
      ? (deliveryHistory || []).some(d =>
          d.entryType !== 'return_inward' &&
          !deletedDeliveryIdsRef.current.has(d.id) &&
          (d.orderId || d.customerOrderId || '') === (data.orderId || '') &&
          (d.gatePassNo || '').trim().toLowerCase() === normGp &&
          (!data.deliveryGroupId || d.deliveryGroupId !== data.deliveryGroupId)
        )
      : false;
    if (gpAlreadyExists) {
      throw new Error('Gate Pass Already Exists - Duplicate Blocked');
    }

    const isDuplicate = (deliveryHistory || []).some(d => {
      if (d.entryType === 'return_inward' || deletedDeliveryIdsRef.current.has(d.id)) return false;
      const sameOrderOrCust =
        (d.orderId || '') === (data.orderId || '') &&
        (d.customerName || '').trim().toLowerCase() === data.customerName.trim().toLowerCase();
      const sameItemSizeDate =
        sameOrderOrCust &&
        (d.article || '').trim().toLowerCase() === articleName.toLowerCase() &&
        (d.size || '').trim().toLowerCase() === sizeName.toLowerCase() &&
        (d.date || d.deliveryDate || '').slice(0, 10) === (data.date || '').slice(0, 10);
      if (normGp && sameItemSizeDate && (d.gatePassNo || '').trim().toLowerCase() === normGp) {
        return true;
      }
      return (
        sameItemSizeDate &&
        d.quantity === data.quantity &&
        (d.billNo === data.billNo?.trim() || d.gatePassNo === data.gatePassNo?.trim()) &&
        Date.now() - new Date(d.createdAt || 0).getTime() < 4000
      );
    });
    if (isDuplicate) {
      throw new Error('Gate Pass Already Exists - Duplicate Blocked');
    }

    let stockItem = data.stockId ? stockManagement.find(item => item.id === data.stockId) : undefined;
    if (!stockItem) {
      stockItem = stockManagement.find(item => 
        (item.article || item.articleName || '').trim().toLowerCase() === articleName.toLowerCase() &&
        (item.size || '').trim().toLowerCase() === sizeName.toLowerCase()
      );
    }
    if (!stockItem) {
      stockItem = stockManagement.find(item => 
        (item.article || item.articleName || '').trim().toLowerCase() === articleName.toLowerCase()
      );
    }

    const existingGatePassNumbers = (deliveryHistory || [])
      .map(d => {
        const match = (d.gatePassNo || '').match(/^(?:GP|Pass)-(\d+)$/i);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(n => !isNaN(n) && n > 0);
    const maxGp = existingGatePassNumbers.length > 0 ? Math.max(...existingGatePassNumbers) : 0;
    const assignedGatePassNo = data.gatePassNo?.trim() || `GP-${String(maxGp + 1).padStart(3, '0')}`;
    const assignedBillNo = data.billNo?.trim() || `Bill No. ${(deliveryHistory || []).length + 19}`;

    const matchingOrderItem = order?.items?.find(i => 
      (i.title || i.gloveType || i.article || '').trim().toLowerCase() === articleName.toLowerCase()
    );
    const finalRate = data.rate !== undefined && data.rate !== null && (data.rate as any) !== ''
      ? Number(data.rate)
      : (matchingOrderItem?.rate !== undefined ? Number(matchingOrderItem.rate) : 0);
    const finalAmount = data.rate !== undefined && data.rate !== null && (data.rate as any) !== ''
      ? data.quantity * Number(data.rate)
      : (Number(data.amount) || (data.quantity * finalRate));
    const assignedVehicleNo = typeof data.vehicleNo === 'string' ? data.vehicleNo.trim() : '';
    const assignedDriverName = typeof data.driverName === 'string' ? data.driverName.trim() : '';
    const assignedBiltyNo = typeof data.biltyNo === 'string' ? data.biltyNo.trim() : '';

    const extraQty = data.isExtraDeliveryConfirmed ? Math.max(0, Number(data.extraDeliveredQty) || 0) : 0;
    const extraNote = extraQty > 0
      ? `${data.quantity} Delivered - Is me ${extraQty} Extra Delivered - User ne YES kiya`
      : '';
    const combinedNote = [data.notes?.trim(), extraNote].filter(Boolean).join(' · ');

    const stockItemId = stockItem?.id || toStockManagementDocId(articleName, sizeName, activeCompanyIdRef.current);
    const articleId = toStockArticleDocId(articleName, activeCompanyIdRef.current);
    const deliveryId = `del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const dispatchHistoryId = order ? `disp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : '';
    const orderHistoryId = order ? `ordhist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : '';
    const now = new Date().toISOString();

    const delivery: DeliveryHistoryEntry = {
      id: deliveryId,
      deliveryGroupId: data.deliveryGroupId,
      orderId: order?.id || '',
      customerOrderId: order?.id || '',
      orderNo: order?.orderNo || '',
      linkedStockId: stockItemId,
      stockId: stockItemId,
      dispatchHistoryId: dispatchHistoryId,
      orderHistoryId: orderHistoryId,
      date: data.date,
      deliveryDate: data.date,
      billNo: assignedBillNo,
      gatePassNo: assignedGatePassNo,
      customerName: data.customerName.trim(),
      partyName: data.customerName.trim(),
      article: articleName,
      size: sizeName,
      quantity: data.quantity,
      rate: finalRate,
      amount: finalAmount,
      vehicleNo: assignedVehicleNo,
      driverName: assignedDriverName,
      biltyNo: assignedBiltyNo,
      extraDeliveredQty: extraQty > 0 ? extraQty : undefined,
      isExtraDeliveryConfirmed: extraQty > 0 ? true : undefined,
      notes: combinedNote || undefined,
      createdAt: now
    };

    const articleDelivery = {
      date: data.date,
      orderNo: order?.orderNo || '',
      customerName: data.customerName.trim(),
      pairs: data.quantity,
      remainingAfter: (stockItem?.balance || 0) - data.quantity,
      deliveryId,
      billNo: assignedBillNo,
      gatePassNo: assignedGatePassNo,
      rate: finalRate,
      amount: finalAmount,
      vehicleNo: assignedVehicleNo,
      driverName: assignedDriverName,
      biltyNo: assignedBiltyNo
    };

    const currentTotalDelivered = order?.totalDelivered || 0;
    const newTotalDelivered = currentTotalDelivered + data.quantity;
    const totalOrderPairs = order?.totalPairs || order?.totalQty || 0;
    const newRemainingPairs = totalOrderPairs - newTotalDelivered;
    const updatedStatus = order
      ? (newRemainingPairs <= 0 ? 'Completed' : (newTotalDelivered > 0 ? 'Partial-Billed' : order.status))
      : undefined;

    if (db) {
      try {
        const stockRef = doc(db, 'stock_management', stockItemId);
        const articleRef = doc(db, 'article_stock', articleId);
        const deliveryRef = doc(db, 'stock_delivery_history', deliveryId);

        const batch = writeBatch(db);
        batch.set(deliveryRef, stripUndefined(delivery));
        if (order && dispatchHistoryId && orderHistoryId) {
          const dispatchHistoryRef = doc(db, 'order_dispatch_history', dispatchHistoryId);
          const orderHistoryRef = doc(db, 'customer_orders', order.id, 'order_history', orderHistoryId);
          const orderDocRef = doc(db, 'customer_orders', order.id);

          batch.set(dispatchHistoryRef, {
            id: dispatchHistoryId,
            orderId: order.id,
            orderNo: order.orderNo,
            date: data.date,
            actionType: 'dispatched_to_customer',
            quantity: data.quantity,
            article: articleName,
            billNo: assignedBillNo,
            gatePassNo: assignedGatePassNo,
            notes: combinedNote || `Stock delivery · ${sizeName} · Gate Pass: ${assignedGatePassNo} · Bill: ${assignedBillNo}`,
            createdAt: now
          });
          batch.set(orderHistoryRef, {
            id: orderHistoryId,
            date: data.date,
            actionType: 'dispatched_to_customer',
            quantity: data.quantity,
            article: articleName,
            size: sizeName,
            billNo: assignedBillNo,
            gatePassNo: assignedGatePassNo,
            notes: combinedNote || `Delivered · GP: ${assignedGatePassNo} · Bill: ${assignedBillNo}`,
            createdAt: now
          });
          batch.set(orderDocRef, {
            id: order.id,
            orderNo: order.orderNo,
            customerName: order.customerName,
            totalDelivered: increment(data.quantity),
            remaining: newRemainingPairs,
            status: updatedStatus,
            updatedAt: now
          }, { merge: true });
        }
        batch.set(stockRef, {
          id: stockItemId,
          article: articleName,
          articleName,
          size: sizeName,
          totalStock: increment(0),
          totalDelivered: increment(data.quantity),
          balance: increment(-data.quantity),
          deliveryIds: arrayUnion(deliveryId),
          updatedAt: now
        }, { merge: true });
        batch.set(articleRef, {
          id: articleId,
          articleName,
          totalDelivered: increment(data.quantity),
          totalAvailable: increment(-data.quantity),
          deliveryHistory: arrayUnion(articleDelivery),
          lastUpdated: now
        }, { merge: true });

        await batch.commit();
      } catch (err) {
        console.warn('Firestore delivery write notice:', err);
      }
    }

    const nextDeliveries = [delivery, ...deliveryHistory.filter(d => d.id !== delivery.id)];
    setDeliveryHistory(nextDeliveries);
    if (order && dispatchHistoryId) {
      setOrderDispatchHistory(prev => [{
        id: dispatchHistoryId,
        orderId: order.id,
        orderNo: order.orderNo,
        date: data.date,
        actionType: 'dispatched_to_customer',
        quantity: data.quantity,
        article: articleName,
        billNo: assignedBillNo,
        gatePassNo: assignedGatePassNo,
        notes: combinedNote || `Stock delivery · ${sizeName} · Gate Pass: ${assignedGatePassNo} · Bill: ${assignedBillNo}`,
        createdAt: now
      }, ...prev]);
      setOrders(prev => prev.map(o => {
        if (o.id === order.id) {
          return {
            ...o,
            totalDelivered: newTotalDelivered,
            remaining: newRemainingPairs,
            status: updatedStatus || o.status,
            updatedAt: now
          };
        }
        return o;
      }));
    }
    setStockManagement(prev => {
      const idx = prev.findIndex(s => s.id === stockItemId);
      if (idx >= 0) {
        const updated = {
          ...prev[idx],
          totalDelivered: (prev[idx].totalDelivered || 0) + data.quantity,
          balance: (prev[idx].balance || 0) - data.quantity,
          deliveryIds: [...(prev[idx].deliveryIds || []), deliveryId]
        };
        return prev.map((s, i) => i === idx ? updated : s);
      }
      return prev;
    });
  };

  const deliverBulkFromStock = async (data: {
    orderId: string;
    customerName: string;
    date: string;
    gatePassNo: string;
    billNo?: string;
    vehicleNo?: string;
    driverName?: string;
    biltyNo?: string;
    isExtraDeliveryConfirmed?: boolean;
    totalExtraDeliveredQty?: number;
    items: Array<{
      article: string;
      size: string;
      quantity: number;
      extraDeliveredQty?: number;
    }>;
  }): Promise<{ gatePassNo: string; totalPairs: number; deliveryGroupId: string }> => {
    const order = orders.find(item => item.id === data.orderId);
    if (!order) throw new Error('The selected customer order no longer exists.');
    if (order.status === 'Closed' || order.status === 'Closed - Force Closed') {
      throw new Error(`Order ${order.orderNo} is closed. Re-Open the order first to create a Gate Pass.`);
    }
    const validItems = (data.items || [])
      .map(i => ({
        article: String(i.article || '').trim(),
        size: String(i.size || '').trim(),
        quantity: Math.round(Number(i.quantity) || 0),
        extraDeliveredQty: Math.max(0, Math.round(Number(i.extraDeliveredQty) || 0))
      }))
      .filter(i => i.article.length > 0 && i.quantity > 0);

    if (!data.date || validItems.length === 0) {
      throw new Error('Enter a valid date and at least one article/size quantity greater than 0.');
    }
    if (validItems.some(i => !i.size)) {
      throw new Error('Size is compulsory for every delivered quantity row.');
    }

    const existingNums = (deliveryHistory || [])
      .filter(d => d.entryType !== 'return_inward')
      .map(d => {
        const match = (d.gatePassNo || '').match(/^(?:GP|Pass)-(\d+)$/i);
        return match ? parseInt(match[1], 10) : 0;
      })
      .filter(n => !isNaN(n) && n > 0);
    const maxNum = existingNums.length > 0 ? Math.max(...existingNums) : 0;
    const assignedGatePassNo = data.gatePassNo?.trim() || `GP-${String(maxNum + 1).padStart(3, '0')}`;
    const normGp = assignedGatePassNo.trim().toLowerCase();

    // Strict Gate Pass duplicate block on same order
    const gpAlreadyExists = (deliveryHistory || []).some(d =>
      d.entryType !== 'return_inward' &&
      !deletedDeliveryIdsRef.current.has(d.id) &&
      (d.orderId || d.customerOrderId || '') === order.id &&
      (d.gatePassNo || '').trim().toLowerCase() === normGp
    );
    if (gpAlreadyExists) {
      throw new Error('Gate Pass Already Exists - Duplicate Blocked');
    }

    const dedupedItems = validItems;

    const assignedBillNo = data.billNo !== undefined ? data.billNo.trim() : '';
    const assignedVehicleNo = data.vehicleNo?.trim() || '';
    const assignedDriverName = data.driverName?.trim() || '';
    const assignedBiltyNo = data.biltyNo?.trim() || '';
    const deliveryGroupId = uniqueId('bulk');
    const now = new Date().toISOString();
    const customerName = data.customerName.trim() || order.customerName;

    const newDeliveries: DeliveryHistoryEntry[] = [];
    const newDispatches: any[] = [];
    const stockAdjustments = new Map<string, { articleName: string; sizeName: string; qty: number; delIds: string[] }>();
    const articleAdjustments = new Map<string, { articleName: string; qty: number; histories: any[] }>();

    dedupedItems.forEach((itm, idx) => {
      const matchedStock =
        stockManagement.find(s =>
          (s.article || s.articleName || '').trim().toLowerCase() === itm.article.toLowerCase() &&
          (s.size || '').trim().toLowerCase() === itm.size.toLowerCase()
        ) ||
        stockManagement.find(s =>
          (s.article || s.articleName || '').trim().toLowerCase() === itm.article.toLowerCase()
        );

      const stockItemId =
        matchedStock?.id ||
        toStockManagementDocId(itm.article, itm.size, activeCompanyIdRef.current);
      const articleId = toStockArticleDocId(itm.article, activeCompanyIdRef.current);
      const deliveryId = uniqueId(`del-${idx}`);
      const dispatchHistoryId = uniqueId(`disp-${idx}`);
      const orderHistoryId = uniqueId(`ordhist-${idx}`);
      const itemExtraQty = data.isExtraDeliveryConfirmed ? itm.extraDeliveredQty : 0;
      const itemExtraNote = itemExtraQty > 0
        ? `${itm.quantity} Delivered - Is me ${itemExtraQty} Extra Delivered - User ne YES kiya`
        : '';

      const deliveryDoc: DeliveryHistoryEntry = {
        id: deliveryId,
        deliveryGroupId,
        orderId: order.id,
        customerOrderId: order.id,
        orderNo: order.orderNo,
        linkedStockId: stockItemId,
        stockId: stockItemId,
        dispatchHistoryId,
        orderHistoryId,
        date: data.date,
        deliveryDate: data.date,
        billNo: assignedBillNo,
        gatePassNo: assignedGatePassNo,
        customerName,
        partyName: customerName,
        article: itm.article,
        size: itm.size,
        quantity: itm.quantity,
        rate: 0,
        amount: 0,
        vehicleNo: assignedVehicleNo,
        driverName: assignedDriverName,
        biltyNo: assignedBiltyNo,
        extraDeliveredQty: itemExtraQty > 0 ? itemExtraQty : undefined,
        isExtraDeliveryConfirmed: itemExtraQty > 0 ? true : undefined,
        notes: itemExtraNote || undefined,
        createdAt: now
      };
      newDeliveries.push(deliveryDoc);

      newDispatches.push({
        id: dispatchHistoryId,
        orderId: order.id,
        orderNo: order.orderNo,
        date: data.date,
        actionType: 'dispatched_to_customer',
        quantity: itm.quantity,
        article: itm.article,
        size: itm.size,
        billNo: assignedBillNo,
        gatePassNo: assignedGatePassNo,
        deliveryGroupId,
        notes: itemExtraNote || `Gate Pass · ${itm.article} (${itm.size}) · ${assignedGatePassNo}`,
        createdAt: now
      });

      const stkAgg = stockAdjustments.get(stockItemId) || {
        articleName: itm.article,
        sizeName: itm.size,
        qty: 0,
        delIds: []
      };
      stkAgg.qty += itm.quantity;
      stkAgg.delIds.push(deliveryId);
      stockAdjustments.set(stockItemId, stkAgg);

      const artAgg = articleAdjustments.get(articleId) || {
        articleName: itm.article,
        qty: 0,
        histories: []
      };
      artAgg.qty += itm.quantity;
      artAgg.histories.push({
        date: data.date,
        orderNo: order.orderNo,
        customerName,
        pairs: itm.quantity,
        remainingAfter: (matchedStock?.balance || 0) - stkAgg.qty,
        deliveryId,
        deliveryGroupId,
        size: itm.size,
        billNo: assignedGatePassNo,
        gatePassNo: assignedGatePassNo,
        rate: 0,
        amount: 0
      });
      articleAdjustments.set(articleId, artAgg);
    });

    const totalBatchPairs = dedupedItems.reduce((sum, i) => sum + i.quantity, 0);
    const currentTotalDelivered = order.totalDelivered || 0;
    const newTotalDelivered = currentTotalDelivered + totalBatchPairs;
    const totalOrderPairs = order.totalPairs || order.totalQty || 0;
    const newRemainingPairs = totalOrderPairs - newTotalDelivered;
    const updatedStatus = newRemainingPairs <= 0 ? 'Completed' : (newTotalDelivered > 0 ? 'Partial-Billed' : order.status);

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      newDeliveries.forEach((del, idx) => {
        const disp = newDispatches[idx];
        ops.push(b => b.set(doc(db!, 'stock_delivery_history', del.id), stripUndefined(del)));
        ops.push(b => b.set(doc(db!, 'order_dispatch_history', disp.id), stripUndefined(disp)));
        ops.push(b =>
          b.set(
            doc(db!, 'customer_orders', order.id, 'order_history', del.orderHistoryId!),
            stripUndefined({
              id: del.orderHistoryId,
              date: data.date,
              actionType: 'dispatched_to_customer',
              quantity: del.quantity,
              article: del.article,
              size: del.size,
              billNo: assignedBillNo,
              gatePassNo: assignedGatePassNo,
              deliveryGroupId,
              notes: del.notes || `Gate Pass · ${assignedGatePassNo}`,
              createdAt: now
            })
          )
        );
      });

      stockAdjustments.forEach((agg, stockItemId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'stock_management', stockItemId),
            {
              id: stockItemId,
              article: agg.articleName,
              articleName: agg.articleName,
              size: agg.sizeName,
              totalStock: increment(0),
              totalDelivered: increment(agg.qty),
              balance: increment(-agg.qty),
              deliveryIds: arrayUnion(...agg.delIds),
              updatedAt: now
            },
            { merge: true }
          )
        );
      });

      articleAdjustments.forEach((agg, articleId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'article_stock', articleId),
            {
              id: articleId,
              articleName: agg.articleName,
              totalDelivered: increment(agg.qty),
              totalAvailable: increment(-agg.qty),
              deliveryHistory: arrayUnion(...agg.histories),
              lastUpdated: now
            },
            { merge: true }
          )
        );
      });

      ops.push(b =>
        b.set(
          doc(db!, 'customer_orders', order.id),
          {
            id: order.id,
            orderNo: order.orderNo,
            customerName: order.customerName,
            totalDelivered: increment(totalBatchPairs),
            remaining: newRemainingPairs,
            status: updatedStatus,
            updatedAt: now
          },
          { merge: true }
        )
      );

      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setDeliveryHistory(prev => [...newDeliveries, ...prev]);
    setOrderDispatchHistory(prev => [...newDispatches, ...prev]);
    setOrders(prev =>
      prev.map(o =>
        o.id === order.id
          ? {
              ...o,
              totalDelivered: newTotalDelivered,
              remaining: newRemainingPairs,
              status: updatedStatus,
              updatedAt: now
            }
          : o
      )
    );
    setStockManagement(prev =>
      prev.map(s => {
        const adj = stockAdjustments.get(s.id);
        if (!adj) return s;
        return {
          ...s,
          totalDelivered: (s.totalDelivered || 0) + adj.qty,
          balance: (s.balance || 0) - adj.qty,
          deliveryIds: [...(s.deliveryIds || []), ...adj.delIds],
          updatedAt: now
        };
      })
    );
    setArticleStock(prev =>
      prev.map(art => {
        const artId = toStockArticleDocId(art.articleName, activeCompanyIdRef.current);
        const adj = articleAdjustments.get(artId);
        if (!adj) return art;
        return {
          ...art,
          totalDelivered: (Number(art.totalDelivered) || 0) + adj.qty,
          totalAvailable: (Number(art.totalAvailable) || 0) - adj.qty,
          deliveryHistory: [...(art.deliveryHistory || []), ...adj.histories],
          lastUpdated: now
        };
      })
    );

    const nextDelHistory = [...newDeliveries, ...deliveryHistory];
    const derivedAfter = getOrderDerivedMetrics({
      order,
      deliveryHistory: nextDelHistory,
      orderDispatchHistory: [...newDispatches, ...orderDispatchHistory],
      deletedDeliveryIds: deletedDeliveryIdsRef.current,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds: deletedCuttingIdsRef.current,
      extraCuttingTransfers,
      exportBills
    });
    const syncRes = verifyOrderSyncConsistency(derivedAfter, {
      topDelivered: derivedAfter.delivered,
      historyDelivered: derivedAfter.delivered,
      sectionADelivered: derivedAfter.delivered
    });
    console.log(syncRes.message);

    return { gatePassNo: assignedGatePassNo, totalPairs: totalBatchPairs, deliveryGroupId };
  };

  const updateBulkDeliveryPass = async (data: {
    ids: string[];
    orderId: string;
    customerName: string;
    date: string;
    gatePassNo: string;
    billNo?: string;
    vehicleNo?: string;
    driverName?: string;
    biltyNo?: string;
    items: Array<{
      id?: string;
      article: string;
      size: string;
      quantity: number;
    }>;
  }): Promise<{ gatePassNo: string; totalPairs: number }> => {
    const order = orders.find(item => item.id === data.orderId);
    if (!order) throw new Error('Customer order no longer exists.');
    const existingRows = deliveryHistory.filter(d => data.ids.includes(d.id) && d.entryType !== 'return_inward');
    if (existingRows.length === 0) throw new Error('Gate Pass records not found.');

    const cleanItems = (data.items || [])
      .map(i => ({
        id: i.id,
        article: String(i.article || '').trim(),
        size: String(i.size || '').trim(),
        quantity: Math.max(0, Math.round(Number(i.quantity) || 0))
      }))
      .filter(i => i.article.length > 0 && i.size.length > 0);

    const totalNewQty = cleanItems.reduce((s, i) => s + i.quantity, 0);
    if (!data.date || totalNewQty <= 0) {
      throw new Error('Enter a valid date and at least one size quantity greater than 0.');
    }

    const now = new Date().toISOString();
    const gpNo = data.gatePassNo.trim() || existingRows[0].gatePassNo || 'GP-001';
    const billNo = data.billNo !== undefined ? data.billNo.trim() : (existingRows[0].billNo || '');
    const vehicleNo = data.vehicleNo !== undefined ? data.vehicleNo.trim() : (existingRows[0].vehicleNo || '');
    const driverName = data.driverName !== undefined ? data.driverName.trim() : (existingRows[0].driverName || '');
    const biltyNo = data.biltyNo !== undefined ? data.biltyNo.trim() : (existingRows[0].biltyNo || '');
    const groupId = existingRows[0].deliveryGroupId || uniqueId('bulk');
    const customerName = data.customerName.trim() || order.customerName;

    const existingById = new Map(existingRows.map(r => [r.id, r]));
    const updatedRows: DeliveryHistoryEntry[] = [];
    const addedRows: DeliveryHistoryEntry[] = [];
    const removedRows: DeliveryHistoryEntry[] = [];
    const matchedExistingIds = new Set<string>();

    const stockDeltaMap = new Map<string, { article: string; size: string; delta: number; addId?: string; removeId?: string }>();
    const articleDeltaMap = new Map<string, { article: string; delta: number }>();

    const addStockDelta = (article: string, size: string, delta: number, addId?: string, removeId?: string) => {
      if (delta === 0 && !addId && !removeId) return;
      const stkId = toStockManagementDocId(article, size, activeCompanyIdRef.current);
      const cur = stockDeltaMap.get(stkId) || { article, size, delta: 0 };
      cur.delta += delta;
      if (addId) cur.addId = addId;
      if (removeId) cur.removeId = removeId;
      stockDeltaMap.set(stkId, cur);
      const artId = toStockArticleDocId(article, activeCompanyIdRef.current);
      const artCur = articleDeltaMap.get(artId) || { article, delta: 0 };
      artCur.delta += delta;
      articleDeltaMap.set(artId, artCur);
    };

    cleanItems.forEach((itm, idx) => {
      const matched =
        (itm.id ? existingById.get(itm.id) : undefined) ||
        existingRows.find(
          r =>
            !matchedExistingIds.has(r.id) &&
            r.article.trim().toLowerCase() === itm.article.toLowerCase() &&
            r.size.trim().toLowerCase() === itm.size.toLowerCase()
        );

      if (matched) {
        matchedExistingIds.add(matched.id);
        if (itm.quantity === 0) {
          removedRows.push(matched);
          addStockDelta(matched.article, matched.size, -Math.abs(Number(matched.quantity) || 0), undefined, matched.id);
        } else {
          const oldQ = Math.abs(Number(matched.quantity) || 0);
          const delta = itm.quantity - oldQ;
          const nextRow: DeliveryHistoryEntry = {
            ...matched,
            date: data.date,
            deliveryDate: data.date,
            gatePassNo: gpNo,
            billNo,
            vehicleNo,
            driverName,
            biltyNo,
            customerName,
            partyName: customerName,
            article: itm.article,
            size: itm.size,
            quantity: itm.quantity,
            amount: (matched.rate || 0) * itm.quantity
          };
          updatedRows.push(nextRow);
          addStockDelta(itm.article, itm.size, delta);
        }
      } else if (itm.quantity > 0) {
        const deliveryId = uniqueId(`del-edit-${idx}`);
        const dispatchHistoryId = uniqueId(`disp-edit-${idx}`);
        const orderHistoryId = uniqueId(`ordhist-edit-${idx}`);
        const stockItemId = toStockManagementDocId(itm.article, itm.size, activeCompanyIdRef.current);
        const newRow: DeliveryHistoryEntry = {
          id: deliveryId,
          deliveryGroupId: groupId,
          orderId: order.id,
          customerOrderId: order.id,
          orderNo: order.orderNo,
          linkedStockId: stockItemId,
          stockId: stockItemId,
          dispatchHistoryId,
          orderHistoryId,
          date: data.date,
          deliveryDate: data.date,
          billNo,
          gatePassNo: gpNo,
          customerName,
          partyName: customerName,
          article: itm.article,
          size: itm.size,
          quantity: itm.quantity,
          rate: 0,
          amount: 0,
          vehicleNo,
          driverName,
          biltyNo,
          entryType: 'delivery',
          createdAt: now
        };
        addedRows.push(newRow);
        addStockDelta(itm.article, itm.size, itm.quantity, deliveryId);
      }
    });

    existingRows.forEach(r => {
      if (!matchedExistingIds.has(r.id)) {
        removedRows.push(r);
        addStockDelta(r.article, r.size, -Math.abs(Number(r.quantity) || 0), undefined, r.id);
      }
    });

    const removedIds = new Set(removedRows.map(r => r.id));
    if (removedRows.length > 0) {
      await markDeliveriesDeleted(Array.from(removedIds));
    }

    const updatedMap = new Map(updatedRows.map(r => [r.id, r]));
    const nextDeliveries = [
      ...addedRows,
      ...deliveryHistory.filter(d => !removedIds.has(d.id)).map(d => updatedMap.get(d.id) || d)
    ];

    const derived = getOrderDerivedMetrics({
      order,
      deliveryHistory: nextDeliveries,
      orderDispatchHistory,
      deletedDeliveryIds: deletedDeliveryIdsRef.current,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds: deletedCuttingIdsRef.current,
      extraCuttingTransfers,
      exportBills
    });
    const nextStatus: CustomerOrder['status'] =
      derived.remainingToDeliver <= 0 ? 'Completed' : derived.delivered > 0 ? 'Partial-Billed' : 'Pending';

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      updatedRows.forEach(r => {
        ops.push(b => b.set(doc(db!, 'stock_delivery_history', r.id), stripUndefined(r), { merge: true }));
        if (r.dispatchHistoryId) {
          ops.push(b =>
            b.set(
              doc(db!, 'order_dispatch_history', r.dispatchHistoryId!),
              stripUndefined({
                date: r.date,
                quantity: r.quantity,
                article: r.article,
                size: r.size,
                billNo: r.billNo,
                gatePassNo: r.gatePassNo
              }),
              { merge: true }
            )
          );
        }
      });
      addedRows.forEach(r => {
        ops.push(b => b.set(doc(db!, 'stock_delivery_history', r.id), stripUndefined(r)));
        if (r.dispatchHistoryId) {
          ops.push(b =>
            b.set(
              doc(db!, 'order_dispatch_history', r.dispatchHistoryId!),
              stripUndefined({
                id: r.dispatchHistoryId,
                orderId: order.id,
                orderNo: order.orderNo,
                date: r.date,
                actionType: 'dispatched_to_customer',
                quantity: r.quantity,
                article: r.article,
                size: r.size,
                billNo: r.billNo,
                gatePassNo: r.gatePassNo,
                deliveryGroupId: groupId,
                createdAt: now
              })
            )
          );
        }
      });
      removedRows.forEach(r => {
        ops.push(b => b.delete(doc(db!, 'stock_delivery_history', r.id)));
        if (r.dispatchHistoryId) ops.push(b => b.delete(doc(db!, 'order_dispatch_history', r.dispatchHistoryId!)));
        if (r.orderHistoryId) ops.push(b => b.delete(doc(db!, 'customer_orders', order.id, 'order_history', r.orderHistoryId!)));
      });
      stockDeltaMap.forEach((agg, stkId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'stock_management', stkId),
            {
              id: stkId,
              article: agg.article,
              articleName: agg.article,
              size: agg.size,
              totalDelivered: increment(agg.delta),
              balance: increment(-agg.delta),
              updatedAt: now
            },
            { merge: true }
          )
        );
      });
      articleDeltaMap.forEach((agg, artId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'article_stock', artId),
            {
              id: artId,
              articleName: agg.article,
              totalDelivered: increment(agg.delta),
              totalAvailable: increment(-agg.delta),
              lastUpdated: now
            },
            { merge: true }
          )
        );
      });
      ops.push(b =>
        b.set(
          doc(db!, 'customer_orders', order.id),
          {
            totalDelivered: derived.delivered,
            remaining: Math.max(0, derived.remainingToDeliver),
            status: nextStatus,
            updatedAt: now
          },
          { merge: true }
        )
      );
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setDeliveryHistory(nextDeliveries);
    setOrders(prev =>
      prev.map(o =>
        o.id === order.id
          ? {
              ...o,
              totalDelivered: derived.delivered,
              remaining: Math.max(0, derived.remainingToDeliver),
              status: nextStatus,
              updatedAt: now
            }
          : o
      )
    );
    showToast(`Gate Pass ${gpNo} updated (${totalNewQty.toLocaleString()} Pairs).`, 'success');
    const syncRes = verifyOrderSyncConsistency(derived, {
      topDelivered: derived.delivered,
      historyDelivered: derived.delivered,
      sectionADelivered: derived.delivered
    });
    console.log(syncRes.message);
    return { gatePassNo: gpNo, totalPairs: totalNewQty };
  };

  const addReturnInward = async (data: {
    orderId: string;
    customerName: string;
    date: string;
    returnNo: string;
    returnReason: string;
    returnNote?: string;
    vehicleNo?: string;
    driverName?: string;
    items: Array<{ article: string; size: string; quantity: number }>;
  }): Promise<{ returnNo: string; totalPairs: number }> => {
    const order = orders.find(item => item.id === data.orderId);
    if (!order) throw new Error('Customer order no longer exists.');
    const validItems = (data.items || [])
      .map(i => ({
        article: String(i.article || '').trim(),
        size: String(i.size || '').trim(),
        quantity: Math.round(Number(i.quantity) || 0)
      }))
      .filter(i => i.article.length > 0 && i.size.length > 0 && i.quantity > 0);
    if (!data.date || validItems.length === 0) {
      throw new Error('Enter a valid Return Date and at least one size quantity greater than 0.');
    }

    const existingNums = (deliveryHistory || [])
      .filter(d => d.entryType === 'return_inward')
      .map(d => {
        const m = (d.returnNo || d.gatePassNo || '').match(/RT-(\d+)/i);
        return m ? parseInt(m[1], 10) : 0;
      })
      .filter(n => !isNaN(n) && n > 0);
    const maxRt = existingNums.length > 0 ? Math.max(...existingNums) : 0;
    const assignedReturnNo = data.returnNo.trim() || `RT-${String(maxRt + 1).padStart(2, '0')}`;
    const deliveryGroupId = uniqueId('rtgrp');
    const now = new Date().toISOString();
    const customerName = data.customerName.trim() || order.customerName;

    const returnDocs: DeliveryHistoryEntry[] = [];
    const dispatchDocs: any[] = [];
    const stockAdds = new Map<string, { article: string; size: string; qty: number }>();
    const artAdds = new Map<string, { article: string; qty: number }>();

    validItems.forEach((itm, idx) => {
      const stockItemId = toStockManagementDocId(itm.article, itm.size, activeCompanyIdRef.current);
      const artId = toStockArticleDocId(itm.article, activeCompanyIdRef.current);
      const id = uniqueId(`ret-${idx}`);
      const dispatchHistoryId = uniqueId(`disp-ret-${idx}`);
      const orderHistoryId = uniqueId(`ordhist-ret-${idx}`);
      const noteText = `Return Inward Add: +${itm.quantity} Pairs · Reason: ${data.returnReason}${data.returnNote ? ` · ${data.returnNote}` : ''}`;

      returnDocs.push({
        id,
        deliveryGroupId,
        orderId: order.id,
        customerOrderId: order.id,
        orderNo: order.orderNo,
        linkedStockId: stockItemId,
        stockId: stockItemId,
        dispatchHistoryId,
        orderHistoryId,
        date: data.date,
        deliveryDate: data.date,
        billNo: '-',
        gatePassNo: assignedReturnNo,
        returnNo: assignedReturnNo,
        entryType: 'return_inward',
        returnReason: data.returnReason,
        returnNote: data.returnNote?.trim() || '',
        customerName,
        partyName: customerName,
        article: itm.article,
        size: itm.size,
        quantity: itm.quantity,
        rate: 0,
        amount: 0,
        vehicleNo: data.vehicleNo?.trim() || '',
        driverName: data.driverName?.trim() || '',
        biltyNo: '',
        notes: noteText,
        createdAt: now
      });

      dispatchDocs.push({
        id: dispatchHistoryId,
        orderId: order.id,
        orderNo: order.orderNo,
        date: data.date,
        actionType: 'returned_to_factory',
        quantity: itm.quantity,
        article: itm.article,
        size: itm.size,
        gatePassNo: assignedReturnNo,
        deliveryGroupId,
        notes: noteText,
        createdAt: now
      });

      const curStk = stockAdds.get(stockItemId) || { article: itm.article, size: itm.size, qty: 0 };
      curStk.qty += itm.quantity;
      stockAdds.set(stockItemId, curStk);

      const curArt = artAdds.get(artId) || { article: itm.article, qty: 0 };
      curArt.qty += itm.quantity;
      artAdds.set(artId, curArt);
    });

    const totalReturnPairs = validItems.reduce((s, i) => s + i.quantity, 0);
    const nextDeliveries = [...returnDocs, ...deliveryHistory];
    const derived = getOrderDerivedMetrics({
      order,
      deliveryHistory: nextDeliveries,
      orderDispatchHistory: [...dispatchDocs, ...orderDispatchHistory],
      deletedDeliveryIds: deletedDeliveryIdsRef.current,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds: deletedCuttingIdsRef.current,
      extraCuttingTransfers,
      exportBills
    });
    const nextStatus: CustomerOrder['status'] =
      derived.remainingToDeliver <= 0 ? 'Completed' : derived.delivered > 0 ? 'Partial-Billed' : 'Pending';

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      returnDocs.forEach((rd, idx) => {
        ops.push(b => b.set(doc(db!, 'stock_delivery_history', rd.id), stripUndefined(rd)));
        ops.push(b => b.set(doc(db!, 'order_dispatch_history', dispatchDocs[idx].id), stripUndefined(dispatchDocs[idx])));
        ops.push(b =>
          b.set(
            doc(db!, 'customer_orders', order.id, 'order_history', rd.orderHistoryId!),
            stripUndefined({
              id: rd.orderHistoryId,
              date: rd.date,
              actionType: 'returned_to_factory',
              quantity: rd.quantity,
              article: rd.article,
              size: rd.size,
              gatePassNo: assignedReturnNo,
              notes: rd.notes,
              createdAt: now
            })
          )
        );
      });
      stockAdds.forEach((agg, stkId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'stock_management', stkId),
            {
              id: stkId,
              article: agg.article,
              articleName: agg.article,
              size: agg.size,
              totalDelivered: increment(-agg.qty),
              balance: increment(agg.qty),
              updatedAt: now
            },
            { merge: true }
          )
        );
      });
      artAdds.forEach((agg, artId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'article_stock', artId),
            {
              id: artId,
              articleName: agg.article,
              totalDelivered: increment(-agg.qty),
              totalAvailable: increment(agg.qty),
              lastUpdated: now
            },
            { merge: true }
          )
        );
      });
      ops.push(b =>
        b.set(
          doc(db!, 'customer_orders', order.id),
          {
            totalDelivered: derived.delivered,
            remaining: Math.max(0, derived.remainingToDeliver),
            status: nextStatus,
            updatedAt: now
          },
          { merge: true }
        )
      );
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setDeliveryHistory(nextDeliveries);
    setOrderDispatchHistory(prev => [...dispatchDocs, ...prev]);
    setStockManagement(prev =>
      prev.map(s => {
        const adj = stockAdds.get(s.id);
        if (!adj) return s;
        return {
          ...s,
          totalDelivered: Math.max(0, (s.totalDelivered || 0) - adj.qty),
          balance: (s.balance || 0) + adj.qty,
          updatedAt: now
        };
      })
    );
    setArticleStock(prev =>
      prev.map(a => {
        const artId = toStockArticleDocId(a.articleName, activeCompanyIdRef.current);
        const adj = artAdds.get(artId);
        if (!adj) return a;
        return {
          ...a,
          totalDelivered: Math.max(0, (Number(a.totalDelivered) || 0) - adj.qty),
          totalAvailable: (Number(a.totalAvailable) || 0) + adj.qty,
          lastUpdated: now
        };
      })
    );
    setOrders(prev =>
      prev.map(o =>
        o.id === order.id
          ? {
              ...o,
              totalDelivered: derived.delivered,
              remaining: Math.max(0, derived.remainingToDeliver),
              status: nextStatus,
              updatedAt: now
            }
          : o
      )
    );
    showToast(`Return Inward ${assignedReturnNo} recorded (+${totalReturnPairs.toLocaleString()} Pairs returned to Stock).`, 'success');
    return { returnNo: assignedReturnNo, totalPairs: totalReturnPairs };
  };

  const updateReturnInward = async (data: {
    ids: string[];
    orderId: string;
    customerName: string;
    date: string;
    returnNo: string;
    returnReason: string;
    returnNote?: string;
    vehicleNo?: string;
    driverName?: string;
    items: Array<{ id?: string; article: string; size: string; quantity: number }>;
  }): Promise<{ returnNo: string; totalPairs: number }> => {
    const order = orders.find(item => item.id === data.orderId);
    if (!order) throw new Error('Customer order no longer exists.');
    const existingRows = deliveryHistory.filter(d => data.ids.includes(d.id) && d.entryType === 'return_inward');
    if (existingRows.length === 0) throw new Error('Return Inward records not found.');

    const cleanItems = (data.items || [])
      .map(i => ({
        id: i.id,
        article: String(i.article || '').trim(),
        size: String(i.size || '').trim(),
        quantity: Math.max(0, Math.round(Number(i.quantity) || 0))
      }))
      .filter(i => i.article.length > 0 && i.size.length > 0);

    const totalNewQty = cleanItems.reduce((s, i) => s + i.quantity, 0);
    if (!data.date || totalNewQty <= 0) {
      throw new Error('Enter a valid date and at least one returned quantity greater than 0.');
    }

    const now = new Date().toISOString();
    const rtNo = data.returnNo.trim() || existingRows[0].returnNo || existingRows[0].gatePassNo || 'RT-01';
    const customerName = data.customerName.trim() || order.customerName;
    const existingById = new Map(existingRows.map(r => [r.id, r]));
    const updatedRows: DeliveryHistoryEntry[] = [];
    const addedRows: DeliveryHistoryEntry[] = [];
    const removedRows: DeliveryHistoryEntry[] = [];
    const matchedIds = new Set<string>();
    const stockDeltaMap = new Map<string, { article: string; size: string; delta: number }>();
    const articleDeltaMap = new Map<string, { article: string; delta: number }>();

    const trackDelta = (article: string, size: string, returnDelta: number) => {
      if (returnDelta === 0) return;
      const stkId = toStockManagementDocId(article, size, activeCompanyIdRef.current);
      const cur = stockDeltaMap.get(stkId) || { article, size, delta: 0 };
      cur.delta += returnDelta;
      stockDeltaMap.set(stkId, cur);
      const artId = toStockArticleDocId(article, activeCompanyIdRef.current);
      const aCur = articleDeltaMap.get(artId) || { article, delta: 0 };
      aCur.delta += returnDelta;
      articleDeltaMap.set(artId, aCur);
    };

    cleanItems.forEach((itm, idx) => {
      const matched =
        (itm.id ? existingById.get(itm.id) : undefined) ||
        existingRows.find(
          r =>
            !matchedIds.has(r.id) &&
            r.article.trim().toLowerCase() === itm.article.toLowerCase() &&
            r.size.trim().toLowerCase() === itm.size.toLowerCase()
        );
      if (matched) {
        matchedIds.add(matched.id);
        const oldQ = Math.abs(Number(matched.quantity) || 0);
        if (itm.quantity === 0) {
          removedRows.push(matched);
          trackDelta(matched.article, matched.size, -oldQ);
        } else {
          updatedRows.push({
            ...matched,
            date: data.date,
            deliveryDate: data.date,
            gatePassNo: rtNo,
            returnNo: rtNo,
            returnReason: data.returnReason,
            returnNote: data.returnNote?.trim() || '',
            vehicleNo: data.vehicleNo?.trim() || '',
            driverName: data.driverName?.trim() || '',
            customerName,
            partyName: customerName,
            quantity: itm.quantity,
            notes: `Return Inward Add: +${itm.quantity} Pairs · Reason: ${data.returnReason}${data.returnNote ? ` · ${data.returnNote}` : ''}`
          });
          trackDelta(itm.article, itm.size, itm.quantity - oldQ);
        }
      } else if (itm.quantity > 0) {
        const newId = uniqueId(`ret-edit-${idx}`);
        const stockItemId = toStockManagementDocId(itm.article, itm.size, activeCompanyIdRef.current);
        addedRows.push({
          id: newId,
          deliveryGroupId: existingRows[0].deliveryGroupId || uniqueId('rtgrp'),
          orderId: order.id,
          customerOrderId: order.id,
          orderNo: order.orderNo,
          linkedStockId: stockItemId,
          stockId: stockItemId,
          date: data.date,
          deliveryDate: data.date,
          billNo: '-',
          gatePassNo: rtNo,
          returnNo: rtNo,
          entryType: 'return_inward',
          returnReason: data.returnReason,
          returnNote: data.returnNote?.trim() || '',
          customerName,
          partyName: customerName,
          article: itm.article,
          size: itm.size,
          quantity: itm.quantity,
          rate: 0,
          amount: 0,
          vehicleNo: data.vehicleNo?.trim() || '',
          driverName: data.driverName?.trim() || '',
          notes: `Return Inward Add: +${itm.quantity} Pairs · Reason: ${data.returnReason}${data.returnNote ? ` · ${data.returnNote}` : ''}`,
          createdAt: now
        });
        trackDelta(itm.article, itm.size, itm.quantity);
      }
    });

    existingRows.forEach(r => {
      if (!matchedIds.has(r.id)) {
        removedRows.push(r);
        trackDelta(r.article, r.size, -Math.abs(Number(r.quantity) || 0));
      }
    });

    const removedIds = new Set(removedRows.map(r => r.id));
    if (removedIds.size > 0) await markDeliveriesDeleted(Array.from(removedIds));
    const updMap = new Map(updatedRows.map(r => [r.id, r]));
    const nextDeliveries = [
      ...addedRows,
      ...deliveryHistory.filter(d => !removedIds.has(d.id)).map(d => updMap.get(d.id) || d)
    ];

    const derived = getOrderDerivedMetrics({
      order,
      deliveryHistory: nextDeliveries,
      orderDispatchHistory,
      deletedDeliveryIds: deletedDeliveryIdsRef.current,
      cuttingEntries,
      cuttingTransactions,
      cuttings,
      deletedCuttingIds: deletedCuttingIdsRef.current,
      extraCuttingTransfers,
      exportBills
    });
    const nextStatus: CustomerOrder['status'] =
      derived.remainingToDeliver <= 0 ? 'Completed' : derived.delivered > 0 ? 'Partial-Billed' : 'Pending';

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      updatedRows.forEach(r => ops.push(b => b.set(doc(db!, 'stock_delivery_history', r.id), stripUndefined(r), { merge: true })));
      addedRows.forEach(r => ops.push(b => b.set(doc(db!, 'stock_delivery_history', r.id), stripUndefined(r))));
      removedRows.forEach(r => ops.push(b => b.delete(doc(db!, 'stock_delivery_history', r.id))));
      stockDeltaMap.forEach((agg, stkId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'stock_management', stkId),
            {
              id: stkId,
              article: agg.article,
              articleName: agg.article,
              size: agg.size,
              totalDelivered: increment(-agg.delta),
              balance: increment(agg.delta),
              updatedAt: now
            },
            { merge: true }
          )
        );
      });
      articleDeltaMap.forEach((agg, artId) => {
        ops.push(b =>
          b.set(
            doc(db!, 'article_stock', artId),
            {
              id: artId,
              articleName: agg.article,
              totalDelivered: increment(-agg.delta),
              totalAvailable: increment(agg.delta),
              lastUpdated: now
            },
            { merge: true }
          )
        );
      });
      ops.push(b =>
        b.set(
          doc(db!, 'customer_orders', order.id),
          {
            totalDelivered: derived.delivered,
            remaining: Math.max(0, derived.remainingToDeliver),
            status: nextStatus,
            updatedAt: now
          },
          { merge: true }
        )
      );
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setDeliveryHistory(nextDeliveries);
    setOrders(prev =>
      prev.map(o =>
        o.id === order.id
          ? {
              ...o,
              totalDelivered: derived.delivered,
              remaining: Math.max(0, derived.remainingToDeliver),
              status: nextStatus,
              updatedAt: now
            }
          : o
      )
    );
    showToast(`Return Inward ${rtNo} updated (${totalNewQty.toLocaleString()} Pairs).`, 'success');
    return { returnNo: rtNo, totalPairs: totalNewQty };
  };

  const deleteReturnInward = async (
    ids: string[],
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ): Promise<void> => {
    assertCanDelete();
    await deleteBulkDeliveryPass(ids, undefined, opts);
  };

  const deleteBulkDeliveryPass = async (
    deliveryIds: string[],
    orderId?: string,
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ): Promise<void> => {
    assertCanDelete();
    const cleanIds = Array.from(new Set(deliveryIds.filter(Boolean)));
    if (cleanIds.length === 0) return;

    const targets = deliveryHistory.filter(d => cleanIds.includes(d.id));
    if (!opts?.skipRecycleBin && targets.length > 0) {
      const isReturnPass = targets.every(t => t.entryType === 'return_inward');
      const gpLabel = targets[0]?.returnNo || targets[0]?.gatePassNo || targets[0]?.billNo || cleanIds[0];
      const totalPairs = targets.reduce((s, d) => s + (Number(d.quantity) || 0), 0);
      await archiveToRecycleBin({
        whatWasDeleted: `${isReturnPass ? 'Return Inward' : 'Gate Pass'}: ${gpLabel} (${totalPairs.toLocaleString()} Pairs · ${targets[0]?.customerName || 'Order'})`,
        module: 'Customer Orders / Stock Out',
        itemType: 'delivery_pass',
        deletedBy: currentUser?.fullName || 'Admin',
        reason: opts?.reason,
        originalData: targets,
        relatedRecords: {
          orderDispatchHistory: orderDispatchHistory.filter(h =>
            targets.some(t => t.dispatchHistoryId === h.id || t.id === h.id)
          )
        }
      });
    }

    await markDeliveriesDeleted(cleanIds);
    const stockRestores = new Map<string, { qty: number; ids: Set<string> }>();
    const articleRestores = new Map<string, { qty: number; ids: Set<string> }>();
    const orderRestores = new Map<string, number>();
    const dispatchIdsToRemove = new Set<string>(cleanIds);

    targets.forEach(t => {
      // For delivery: deleting adds +qty back to stock and subtracts qty from order totalDelivered.
      // For return_inward: deleting subtracts -qty from stock and adds +qty back to order net delivered.
      const sign = t.entryType === 'return_inward' ? -1 : 1;
      const qty = sign * (Math.abs(Number(t.quantity) || 0));
      const art = (t.article || '').trim();
      const sz = (t.size || 'Standard').trim();
      const stkId = t.linkedStockId || (art ? toStockManagementDocId(art, sz, activeCompanyIdRef.current) : '');
      if (stkId) {
        const cur = stockRestores.get(stkId) || { qty: 0, ids: new Set<string>() };
        cur.qty += qty;
        cur.ids.add(t.id);
        stockRestores.set(stkId, cur);
      }
      if (art) {
        const artId = toStockArticleDocId(art, activeCompanyIdRef.current);
        const curArt = articleRestores.get(artId) || { qty: 0, ids: new Set<string>() };
        curArt.qty += qty;
        curArt.ids.add(t.id);
        articleRestores.set(artId, curArt);
      }
      const oId = t.orderId || t.customerOrderId || orderId || '';
      if (oId && qty !== 0) {
        orderRestores.set(oId, (orderRestores.get(oId) || 0) + qty);
      }
      if (t.dispatchHistoryId) dispatchIdsToRemove.add(t.dispatchHistoryId);
    });

    const now = new Date().toISOString();

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      targets.forEach(t => {
        ops.push(b => b.delete(doc(db!, 'stock_delivery_history', t.id)));
        if (t.dispatchHistoryId) {
          ops.push(b => b.delete(doc(db!, 'order_dispatch_history', t.dispatchHistoryId!)));
        }
        const oId = t.orderId || t.customerOrderId || orderId;
        if (t.orderHistoryId && oId) {
          ops.push(b => b.delete(doc(db!, 'customer_orders', oId, 'order_history', t.orderHistoryId!)));
        }
      });

      for (const [stkId, agg] of stockRestores.entries()) {
        const existingStk = stockManagement.find(s => s.id === stkId);
        if (existingStk) {
          ops.push(b =>
            b.update(doc(db!, 'stock_management', stkId), {
              totalDelivered: increment(-agg.qty),
              balance: increment(agg.qty),
              deliveryIds: (existingStk.deliveryIds || []).filter(did => !agg.ids.has(did)),
              updatedAt: now
            })
          );
        }
      }

      for (const [artId, agg] of articleRestores.entries()) {
        const existingArt = articleStock.find(a => a.id === artId || toStockArticleDocId(a.articleName, activeCompanyIdRef.current) === artId);
        if (existingArt) {
          ops.push(b =>
            b.update(doc(db!, 'article_stock', existingArt.id), {
              totalAvailable: increment(agg.qty),
              totalDelivered: increment(-agg.qty),
              deliveryHistory: (existingArt.deliveryHistory || []).filter(h => !h.deliveryId || !agg.ids.has(h.deliveryId))
            })
          );
        }
      }

      for (const [oId, qty] of orderRestores.entries()) {
        const ord = orders.find(o => o.id === oId);
        if (ord) {
          ops.push(b =>
            b.update(doc(db!, 'customer_orders', oId), {
              dispatchedPairs: increment(-qty),
              totalDelivered: increment(-qty),
              updatedAt: now
            })
          );
        }
      }

      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    const delIdSet = new Set(cleanIds);
    setDeliveryHistory(prev => prev.filter(d => !delIdSet.has(d.id)));
    setOrderDispatchHistory(prev => prev.filter(h => !dispatchIdsToRemove.has(h.id)));
    setStockManagement(prev =>
      prev.map(s => {
        const agg = stockRestores.get(s.id);
        if (!agg) return s;
        return {
          ...s,
          totalDelivered: Math.max(0, (s.totalDelivered || 0) - agg.qty),
          balance: (s.balance || 0) + agg.qty,
          deliveryIds: (s.deliveryIds || []).filter(did => !agg.ids.has(did)),
          updatedAt: now
        };
      })
    );
    setArticleStock(prev =>
      prev.map(art => {
        const artId = toStockArticleDocId(art.articleName, activeCompanyIdRef.current);
        const agg = articleRestores.get(artId);
        if (!agg) return art;
        return {
          ...art,
          totalAvailable: (Number(art.totalAvailable) || 0) + agg.qty,
          totalDelivered: Math.max(0, (Number(art.totalDelivered) || 0) - agg.qty),
          deliveryHistory: (art.deliveryHistory || []).filter(h => !h.deliveryId || !agg.ids.has(h.deliveryId))
        };
      })
    );
    setOrders(prev =>
      prev.map(o => {
        const qty = orderRestores.get(o.id);
        if (!qty) return o;
        const nextDelivered = Math.max(0, (o.totalDelivered || 0) - qty);
        const totalOrderPairs = o.totalPairs || o.totalQty || 0;
        const nextStatus: CustomerOrder['status'] =
          nextDelivered <= 0 ? 'Pending' : (nextDelivered < totalOrderPairs ? 'Partial-Billed' : o.status);
        return {
          ...o,
          totalDelivered: nextDelivered,
          remaining: Math.max(0, totalOrderPairs - nextDelivered),
          status: nextStatus,
          updatedAt: now
        };
      })
    );

    const isOnlyReturnDeleted = targets.length > 0 && targets.every(t => t.entryType === 'return_inward');
    if (!isOnlyReturnDeleted) {
      const remainingDeliveries = deliveryHistory.filter(d => !delIdSet.has(d.id));
      const affectedOrderIdsForBills = new Set<string>(Array.from(orderRestores.keys()));
      if (orderId) affectedOrderIdsForBills.add(orderId);
      const billsToCancelIds: string[] = [];
      exportBills.forEach(b => {
        if (b.isCancelled) return;
        const bOrderId = b.orderId || '';
        const hasLinkedDel = (b.linkedDeliveryIds || []).some(lid => delIdSet.has(lid));
        const allLinkedDelRemoved =
          (b.linkedDeliveryIds || []).length > 0 &&
          (b.linkedDeliveryIds || []).every(lid => delIdSet.has(lid));
        if (bOrderId && affectedOrderIdsForBills.has(bOrderId)) {
          const remDelForOrd = remainingDeliveries
            .filter(d => d.entryType !== 'return_inward' && (d.orderId === bOrderId || d.customerOrderId === bOrderId))
            .reduce((s, d) => s + (Number(d.quantity) || 0), 0);
          if (remDelForOrd <= 0 || allLinkedDelRemoved) {
            billsToCancelIds.push(b.id);
          }
        } else if (hasLinkedDel && allLinkedDelRemoved) {
          billsToCancelIds.push(b.id);
        }
      });
      if (billsToCancelIds.length > 0) {
        await cancelExportBillsInternal(billsToCancelIds, 'Delivery Deleted by User - Entered By Mistake');
      }
    }
  };

  const addStockReceipt = async (data: {
    article: string;
    size: string;
    quantity: number;
    date: string;
    totalBalance?: number;
    source?: string;
  }): Promise<void> => {
    const articleName = data.article.trim();
    const size = data.size.trim() || 'Unspecified';
    if (!articleName || !data.date || !Number.isFinite(data.quantity) || data.quantity <= 0) {
      throw new Error('Enter an article, date, and a valid positive pair quantity.');
    }
    if (!db) throw new Error('Firestore is not available. The stock receipt was not saved.');

    await unmarkDeletedArticle(articleName);

    const articleRef = doc(db, 'article_stock', toStockArticleDocId(articleName, activeCompanyIdRef.current));
    const stockRef = doc(db, 'stock_management', toStockManagementDocId(articleName, size, activeCompanyIdRef.current));
    const receiveRef = doc(collection(db, 'cuttingEntries'));
    const now = new Date().toISOString();
    await runTransaction(db, async transaction => {
      const [articleSnapshot, stockSnapshot] = await Promise.all([
        transaction.get(articleRef),
        transaction.get(stockRef)
      ]);
      const articleData = articleSnapshot.exists() ? articleSnapshot.data() : {};
      transaction.set(articleRef, {
        articleName,
        totalReceived: increment(data.quantity),
        totalAvailable: increment(data.quantity),
        totalDelivered: increment(0),
        cuttingHistory: arrayUnion({
          date: data.date,
          pairs: data.quantity,
          receiveId: receiveRef.id,
          totalBalance: Number(data.totalBalance) || 0,
          source: data.source || 'Nasim'
        }),
        lastUpdated: serverTimestamp(),
        updatedAt: now
      }, { merge: true });
      transaction.set(stockRef, {
        article: articleName,
        articleName,
        size,
        qty: increment(data.quantity),
        totalStock: increment(data.quantity),
        totalCuttingReceived: increment(data.quantity),
        totalDelivered: increment(0),
        balance: increment(data.quantity),
        rate: Number(stockSnapshot.data()?.rate) || 0,
        receiveIds: arrayUnion(receiveRef.id),
        updatedAt: now
      }, { merge: true });
    });
  };

  const updateStockDelivery = async (
    id: string,
    updates: Partial<DeliveryHistoryEntry>
  ): Promise<void> => {
    const current = deliveryHistory.find(entry => entry.id === id);
    if (!current) throw new Error('The stock delivery no longer exists.');
    if (!db) throw new Error('Firestore is not available. The delivery was not updated.');

    const qty = updates.quantity !== undefined ? updates.quantity : current.quantity;
    const dateVal = updates.date || current.date;
    const custName = updates.customerName !== undefined ? updates.customerName : current.customerName;

    const stockRef = current.linkedStockId ? doc(db, 'stock_management', current.linkedStockId) : null;
    const articleRef = doc(db, 'article_stock', toStockArticleDocId(current.article, activeCompanyIdRef.current));
    const deliveryRef = doc(db, 'stock_delivery_history', id);
    const dispatchHistoryRef = current.dispatchHistoryId
      ? doc(db, 'order_dispatch_history', current.dispatchHistoryId)
      : null;
    const orderHistoryRef = current.orderHistoryId && current.orderId
      ? doc(db, 'customer_orders', current.orderId, 'order_history', current.orderHistoryId)
      : null;
    const now = new Date().toISOString();

    const rateVal = updates.rate !== undefined ? Number(updates.rate) : current.rate;
    const amountVal = updates.amount !== undefined ? Number(updates.amount) : (qty * (rateVal || 0));

    const updatedDelivery: DeliveryHistoryEntry = {
      ...current,
      ...updates,
      id,
      date: dateVal,
      deliveryDate: dateVal,
      quantity: qty,
      customerName: custName,
      partyName: custName,
      vehicleNo: updates.vehicleNo !== undefined ? updates.vehicleNo : (current.vehicleNo || ''),
      driverName: updates.driverName !== undefined ? updates.driverName : (current.driverName || ''),
      biltyNo: updates.biltyNo !== undefined ? updates.biltyNo : (current.biltyNo || ''),
      billNo: updates.billNo !== undefined ? updates.billNo : (current.billNo || ''),
      gatePassNo: updates.gatePassNo !== undefined ? updates.gatePassNo : (current.gatePassNo || ''),
      rate: rateVal,
      amount: amountVal
    };

    const oldQuantity = Number(current.quantity) || 0;
    const qtyDelta = qty - oldQuantity;

    if (stockRef) {
      await updateDoc(stockRef, {
        totalDelivered: increment(qtyDelta),
        balance: increment(-qtyDelta),
        updatedAt: now
      }).catch(e => console.warn('stock_management update:', e));
    }

    await updateDoc(articleRef, {
      totalAvailable: increment(-qtyDelta),
      totalDelivered: increment(qtyDelta)
    }).catch(e => console.warn('article_stock update:', e));

    await updateDoc(deliveryRef, updatedDelivery as any).catch(e => console.warn('delivery update:', e));

    if (dispatchHistoryRef) {
      await updateDoc(dispatchHistoryRef, {
        date: dateVal,
        quantity: qty,
        customerName: custName
      }).catch(() => {});
    }

    if (orderHistoryRef) {
      await updateDoc(orderHistoryRef, {
        date: dateVal,
        quantity: qty,
        customerName: custName
      }).catch(() => {});
    }

    if (current.orderId && qtyDelta !== 0) {
      await updateDoc(doc(db, 'customer_orders', current.orderId), {
        dispatchedPairs: increment(qtyDelta),
        updatedAt: now
      }).catch(e => console.warn('customer_orders dispatch update:', e));
    }

    const nextUpdatedDeliveries = deliveryHistory.map(d => d.id === id ? updatedDelivery : d);
    setDeliveryHistory(nextUpdatedDeliveries);

    if (current.orderId && qty <= 0) {
      const remForOrd = nextUpdatedDeliveries
        .filter(d => d.orderId === current.orderId || d.customerOrderId === current.orderId)
        .reduce((s, d) => s + (Number(d.quantity) || 0), 0);
      if (remForOrd <= 0) {
        const billsToCancelIds = exportBills
          .filter(b => !b.isCancelled && b.orderId === current.orderId)
          .map(b => b.id);
        if (billsToCancelIds.length > 0) {
          await cancelExportBillsInternal(billsToCancelIds, 'Delivery Deleted by User - Delivered by Mistake');
        }
      }
    }
  };

  const deleteStockInEntry = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    let directArtLabel = '';
    if (!opts?.skipRecycleBin) {
      const targetEntry =
        cuttingEntries.find(e => e.id === id) ||
        cuttingTransactions.find(t => t.id === id);
      let artStockEntry: any = null;
      if (!targetEntry) {
        articleStock.forEach(a => {
          const hit = (a.cuttingHistory || []).find((h, idx) => h.receiveId === id || `art-hist-${idx}-${h.date}` === id);
          if (hit) {
            artStockEntry = { ...hit, articleName: a.articleName };
            directArtLabel = a.articleName || '';
          }
        });
      }
      const snapObj = targetEntry || artStockEntry;
      if (snapObj) {
        const artLabel = snapObj.articleTitle || snapObj.article || snapObj.articleName || 'Article';
        const qLabel = snapObj.pairs ?? snapObj.qty ?? 0;
        await archiveToRecycleBin({
          whatWasDeleted: `Stock IN Entry: ${qLabel} pairs ${artLabel} (${snapObj.cutterName || snapObj.source || 'Stock'})`,
          module: 'Stock Management',
          itemType: 'stock_in',
          deletedBy: 'Admin',
          reason: opts?.reason,
          originalData: snapObj
        });
      }
    }

    await markCuttingIdsDeleted([id]);
    // 1. Delete or unlink from cuttingEntries / cutting_transactions / stock / orders / khata
    await deleteCuttingEntry(id, { skipRecycleBin: true });

    // 2. Remove any leftover entry from article_stock / stock_ledger if it came only from direct stock receipt
    let cleanedDirectArt = false;
    if (db) {
      try {
        const articleDocs = await getDocs(collection(db, 'article_stock'));
        for (const snap of articleDocs.docs) {
          const data = snap.data();
          const history = data.cuttingHistory || [];
          const idx = history.findIndex((h: any, i: number) => h.receiveId === id || `art-hist-${i}-${h.date}` === id || h.id === id);
          if (idx >= 0) {
            cleanedDirectArt = true;
            if (!directArtLabel) directArtLabel = String(data.articleName || '');
            const removedItem = history[idx];
            const removedQty = Math.abs(Number(removedItem?.pairs) || 0);
            const updatedHistory = history.filter((_: any, i: number) => i !== idx);
            const nextReceived = Math.max(0, (Number(data.totalReceived) || 0) - removedQty);
            const nextAvailable = Math.max(0, nextReceived - (Number(data.totalDelivered) || 0));
            await updateDoc(doc(db, 'article_stock', snap.id), {
              cuttingHistory: updatedHistory,
              totalReceived: nextReceived,
              totalAvailable: nextAvailable
            });
          }
        }
        await deleteDoc(doc(db, 'stock_ledger', id)).catch(() => {});
        await deleteDoc(doc(db, 'stock_ledger', `stk-${id}`)).catch(() => {});
      } catch (err) {
        console.warn('Could not clean up article_stock cuttingHistory:', err);
      }
    }

    // 3. Update local states
    setCuttingEntries(prev => prev.filter(e => e.id !== id));
    setCuttingTransactions(prev => prev.filter(t => t.id !== id));
    setStockLedger(prev => prev.filter(l => l.id !== id && l.id !== `stk-${id}` && l.referenceId !== id));
    setArticleStock(prev => prev.map(stock => {
      const hasMatch = (stock.cuttingHistory || []).some((h, i) => h.receiveId === id || `art-hist-${i}-${h.date}` === id || (h as any).id === id);
      if (!hasMatch) return stock;
      const removedQty = (stock.cuttingHistory || [])
        .filter((h, i) => h.receiveId === id || `art-hist-${i}-${h.date}` === id || (h as any).id === id)
        .reduce((s, h) => s + Math.abs(Number(h.pairs) || 0), 0);
      const nextRec = Math.max(0, (Number(stock.totalReceived) || 0) - removedQty);
      const nextAvail = Math.max(0, nextRec - (Number(stock.totalDelivered) || 0));
      return {
        ...stock,
        totalReceived: nextRec,
        totalAvailable: nextAvail,
        cuttingHistory: (stock.cuttingHistory || []).filter((h, i) => h.receiveId !== id && `art-hist-${i}-${h.date}` !== id && (h as any).id !== id)
      };
    }));
    if (cleanedDirectArt && directArtLabel) {
      await resyncStockFromHistory([directArtLabel], { silent: true });
    }
  };

  const updateArticleName = async (oldName: string, newName: string): Promise<void> => {
    const oldNorm = oldName.trim().toLowerCase();
    const newTrimmed = newName.trim();
    if (!newTrimmed || oldNorm === newTrimmed.toLowerCase()) return;
    if (!db) throw new Error('Firestore is not available.');

    const batch = writeBatch(db);

    // Update articlesMaster
    articlesMaster.forEach(art => {
      if (art.articleName.trim().toLowerCase() === oldNorm) {
        batch.update(doc(db, 'articles_master', art.id), { articleName: newTrimmed });
      }
    });

    // Update cuttingEntries
    cuttingEntries.forEach(entry => {
      const art = (entry.articleTitle || entry.article || '').trim().toLowerCase();
      if (art === oldNorm) {
        batch.update(doc(db, 'cuttingEntries', entry.id), { article: newTrimmed, articleTitle: newTrimmed });
      }
    });

    // Update stockManagement
    stockManagement.forEach(stk => {
      const art = (stk.article || stk.articleName || '').trim().toLowerCase();
      if (art === oldNorm) {
        batch.update(doc(db, 'stock_management', stk.id), { article: newTrimmed, articleName: newTrimmed });
      }
    });

    // Update deliveryHistory
    deliveryHistory.forEach(del => {
      const art = (del.article || '').trim().toLowerCase();
      if (art === oldNorm) {
        batch.update(doc(db, 'stock_delivery_history', del.id), { article: newTrimmed });
      }
    });

    await batch.commit();

    // Update local state
    setArticlesMaster(prev => prev.map(a => a.articleName.trim().toLowerCase() === oldNorm ? { ...a, articleName: newTrimmed } : a));
    setCuttingEntries(prev => prev.map(e => (e.articleTitle || e.article || '').trim().toLowerCase() === oldNorm ? { ...e, article: newTrimmed, articleTitle: newTrimmed } : e));
    setCuttingTransactions(prev => prev.map(t => (t.articleTitle || t.article || '').trim().toLowerCase() === oldNorm ? { ...t, article: newTrimmed, articleTitle: newTrimmed } : t));
    setStockManagement(prev => prev.map(s => (s.article || s.articleName || '').trim().toLowerCase() === oldNorm ? { ...s, article: newTrimmed, articleName: newTrimmed } : s));
    setDeliveryHistory(prev => prev.map(d => (d.article || '').trim().toLowerCase() === oldNorm ? { ...d, article: newTrimmed } : d));
  };

  const deleteWholeArticle = async (articleName: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const rawTrimmed = articleName.trim();
    const norm = rawTrimmed.toLowerCase();
    if (!norm) return;

    if (!opts?.skipRecycleBin) {
      await archiveToRecycleBin({
        whatWasDeleted: `Article: ${rawTrimmed}`,
        module: 'Stock Management',
        itemType: 'article',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: { articleName: rawTrimmed },
        relatedRecords: {
          articlesMaster: articlesMaster.filter(a => a.articleName.trim().toLowerCase() === norm),
          products: products.filter(p => (p.gloveName || '').trim().toLowerCase() === norm),
          stockManagement: stockManagement.filter(s => (s.article || s.articleName || '').trim().toLowerCase() === norm),
          articleStock: articleStock.filter(a => (a.articleName || '').trim().toLowerCase() === norm),
          stockLedger: stockLedger.filter(l => (l.productName || '').trim().toLowerCase() === norm)
        }
      });
    }

    // 1. Add to deleted_products blocklist IMMEDIATELY in memory, LocalStorage, and Firestore (slash-safe ID)
    const cid = activeCompanyIdRef.current;
    const safeDocId = toDeletedProductDocId(norm);
    const blockItem: DeletedProductItem = {
      id: toCompanyScopedDocId(safeDocId, cid),
      name: norm,
      displayName: rawTrimmed,
      companyId: cid,
      deletedAt: new Date().toISOString()
    };

    const nextSet = new Set(deletedProductNamesRef.current);
    nextSet.add(norm);
    deletedProductNamesRef.current = nextSet;

    setDeletedProductsList(prev => (prev.some(d => d.name === norm) ? prev : [blockItem, ...prev]));

    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DEMO_SEEDED_STORAGE_KEY, 'true');
    }

    if (db) {
      try {
        await setDoc(doc(db, 'deleted_products', safeDocId), blockItem);
      } catch (err) {
        console.error('Error adding to deleted_products in Firestore:', err);
      }
    }

    // 2. Perform backend deletions across all stock & article collections
    if (db) {
      const deletePromises: Promise<any>[] = [];

      // A. stock_management
      try {
        const snap = await getDocs(collection(db, 'stock_management'));
        snap.docs.forEach(d => {
          const data = d.data();
          const art = String(data.article || data.articleName || '').trim().toLowerCase();
          if (art === norm || d.id.toLowerCase().startsWith(`${toStockArticleDocId(norm, activeCompanyIdRef.current).toLowerCase()}__`)) {
            deletePromises.push(deleteDoc(doc(db, 'stock_management', d.id)));
          }
        });
      } catch (err) {
        console.error('Error fetching stock_management for deletion:', err);
      }

      // B. article_stock
      try {
        const normDocId = toStockArticleDocId(rawTrimmed, activeCompanyIdRef.current);
        deletePromises.push(deleteDoc(doc(db, 'article_stock', normDocId)));
        const snap = await getDocs(collection(db, 'article_stock'));
        snap.docs.forEach(d => {
          const data = d.data();
          const art = String(data.articleName || '').trim().toLowerCase();
          if (art === norm || d.id.toLowerCase() === normDocId.toLowerCase()) {
            deletePromises.push(deleteDoc(doc(db, 'article_stock', d.id)));
          }
        });
      } catch (err) {
        console.error('Error fetching article_stock for deletion:', err);
      }

      // C. articles_master
      try {
        const snap = await getDocs(collection(db, 'articles_master'));
        snap.docs.forEach(d => {
          const data = d.data();
          const art = String(data.articleName || data.name || '').trim().toLowerCase();
          if (art === norm) {
            deletePromises.push(deleteDoc(doc(db, 'articles_master', d.id)));
          }
        });
      } catch (err) {
        console.error('Error fetching articles_master for deletion:', err);
      }

      // D. legacy articles & article_master
      try {
        const snap1 = await getDocs(collection(db, 'articles'));
        snap1.docs.forEach(d => {
          const data = d.data();
          const art = String(data.articleName || data.name || '').trim().toLowerCase();
          if (art === norm) {
            deletePromises.push(deleteDoc(doc(db, 'articles', d.id)));
          }
        });
      } catch (err) { /* ignore */ }

      try {
        const snap2 = await getDocs(collection(db, 'article_master'));
        snap2.docs.forEach(d => {
          const data = d.data();
          const art = String(data.articleName || data.article_name || data.name || '').trim().toLowerCase();
          if (art === norm) {
            deletePromises.push(deleteDoc(doc(db, 'article_master', d.id)));
          }
        });
      } catch (err) { /* ignore */ }

      // E. products
      try {
        const snapProds = await getDocs(collection(db, 'products'));
        snapProds.docs.forEach(d => {
          const data = d.data();
          const art = String(data.gloveName || '').trim().toLowerCase();
          if (art === norm) {
            deletePromises.push(deleteDoc(doc(db, 'products', d.id)));
          }
        });
      } catch (err) { /* ignore */ }

      // F. stock_ledger
      try {
        const snapLedger = await getDocs(collection(db, 'stock_ledger'));
        snapLedger.docs.forEach(d => {
          const data = d.data();
          const art = String(data.productName || '').trim().toLowerCase();
          if (art === norm) {
            deletePromises.push(deleteDoc(doc(db, 'stock_ledger', d.id)));
          }
        });
      } catch (err) { /* ignore */ }

      // Wait for all deletions to settle
      await Promise.allSettled(deletePromises);
    }

    // 3. Update all local React states immediately
    setArticlesMaster(prev => prev.filter(a => a.articleName.trim().toLowerCase() !== norm));
    setArticleCatalog(prev => prev.filter(a => a.articleName.trim().toLowerCase() !== norm));
    setLegacyArticleMaster(prev => prev.filter(a => a.articleName.trim().toLowerCase() !== norm));
    setArticleStock(prev => prev.filter(a => (a.articleName || '').trim().toLowerCase() !== norm));
    setStockManagement(prev => prev.filter(s => (s.article || s.articleName || '').trim().toLowerCase() !== norm));
    setProducts(prev => prev.filter(p => (p.gloveName || '').trim().toLowerCase() !== norm));
    setStockLedger(prev => prev.filter(l => (l.productName || '').trim().toLowerCase() !== norm));

    showToast('Article Deleted Permanently');
  };

  const restoreArticle = async (articleName: string): Promise<void> => {
    const rawTrimmed = articleName.trim();
    const norm = rawTrimmed.toLowerCase();
    if (!norm) return;

    await unmarkDeletedArticle(rawTrimmed);

    // Recreate clean entry in articles_master and products with 0 stock, then re-sync historical cutting/delivery links
    try {
      if (db) {
        const articleRef = await addDoc(collection(db, 'articles_master'), {
          articleName: rawTrimmed,
          sizes: [],
          createdAt: new Date().toISOString()
        });
        await updateDoc(articleRef, { id: articleRef.id });

        const prodRef = await addDoc(collection(db, 'products'), {
          gloveName: rawTrimmed,
          size: 'L',
          color: 'Yellow',
          leatherType: 'Goatskin Leather',
          purchasePrice: 280,
          salePrice: 420,
          lowStockLimit: 40,
          currentStock: 0,
          createdAt: new Date().toISOString()
        });
        await updateDoc(prodRef, { id: prodRef.id });
      } else {
        setArticlesMaster(prev => [...prev, {
          id: `local_${Date.now()}`,
          articleName: rawTrimmed,
          sizes: [],
          createdAt: new Date().toISOString()
        }].sort((a, b) => a.articleName.localeCompare(b.articleName)));
      }
      await resyncStockFromHistory([rawTrimmed], { silent: true });
    } catch (err) {
      console.error('Error restoring article master entry:', err);
    }

    showToast(`Article "${rawTrimmed}" restored and re-synced with history.`);
  };

  const resyncStockFromHistory = async (
    articleNames?: string[],
    options?: { silent?: boolean }
  ): Promise<number> => {
    const targetNorms = new Set<string>(
      (articleNames || []).map(n => String(n || '').trim().toLowerCase()).filter(Boolean)
    );
    const hasFilter = targetNorms.size > 0;
    const now = new Date().toISOString();

    if (hasFilter && articleNames) {
      for (const name of articleNames) {
        if (name.trim()) {
          await unmarkDeletedArticle(name.trim());
        }
      }
    }

    const activeCuttingMap = new Map<string, {
      id: string;
      article: string;
      size: string;
      date: string;
      pairs: number;
      type: 'RECEIVE' | 'RETURN' | 'GIVE';
      source: string;
      customerName: string;
      orderNo: string;
      orderId: string;
    }>();

    cuttingEntries.forEach(e => {
      if (e.isDeleted || deletedCuttingIdsRef.current.has(e.id) || e.isExtraTransferCredit || (e as any).hideInStock) return;
      const art = (e.articleTitle || e.article || '').trim();
      if (!art) return;
      const norm = art.toLowerCase();
      if (hasFilter ? !targetNorms.has(norm) : deletedProductNames.has(norm)) return;
      activeCuttingMap.set(e.id, {
        id: e.id,
        article: art,
        size: (e.sizeName || e.size || 'Standard').trim() || 'Standard',
        date: e.date || now.slice(0, 10),
        pairs: Math.abs(Number(e.pairs ?? e.totalQty ?? e.quantity ?? 0)),
        type: e.type,
        source: e.cutterName || 'Cutting Master',
        customerName: e.customerName || 'Direct Stock IN - No Order',
        orderNo: e.orderNo || '',
        orderId: e.orderId || ''
      });
    });

    cuttingTransactions.forEach(tx => {
      if (tx.isDeleted || deletedCuttingIdsRef.current.has(tx.id) || tx.isExtraTransferCredit || (tx as any).hideInStock || activeCuttingMap.has(tx.id)) return;
      const art = (tx.articleTitle || tx.article || '').trim();
      if (!art) return;
      const norm = art.toLowerCase();
      if (hasFilter ? !targetNorms.has(norm) : deletedProductNames.has(norm)) return;
      activeCuttingMap.set(tx.id, {
        id: tx.id,
        article: art,
        size: (tx.sizeName || tx.size || 'Standard').trim() || 'Standard',
        date: tx.date || now.slice(0, 10),
        pairs: Math.abs(Number(tx.totalQty ?? tx.qty ?? 0)),
        type: tx.type,
        source: tx.cutterName || 'Cutting Master',
        customerName: tx.customerName || 'Direct Stock IN - No Order',
        orderNo: tx.orderNo || '',
        orderId: tx.orderId || ''
      });
    });

    const articleDisplayNames = new Map<string, string>();
    const sizeAgg = new Map<string, {
      id: string;
      article: string;
      size: string;
      inQty: number;
      outQty: number;
      receiveIds: string[];
      deliveryIds: string[];
    }>();
    const articleAgg = new Map<string, {
      id: string;
      articleName: string;
      inQty: number;
      outQty: number;
      cuttingHistory: any[];
      deliveryHistory: any[];
    }>();

    const ensureArticleAgg = (artName: string) => {
      const norm = artName.trim().toLowerCase();
      const display = articleDisplayNames.get(norm) || artName.trim();
      articleDisplayNames.set(norm, display);
      const artId = toStockArticleDocId(display, activeCompanyIdRef.current);
      if (!articleAgg.has(norm)) {
        articleAgg.set(norm, {
          id: artId,
          articleName: display,
          inQty: 0,
          outQty: 0,
          cuttingHistory: [],
          deliveryHistory: []
        });
      }
      return articleAgg.get(norm)!;
    };

    const ensureSizeAgg = (artName: string, sizeName: string) => {
      const norm = artName.trim().toLowerCase();
      const display = articleDisplayNames.get(norm) || artName.trim();
      articleDisplayNames.set(norm, display);
      const cleanSize = sizeName.trim() || 'Standard';
      const key = `${norm}__${cleanSize.toLowerCase()}`;
      if (!sizeAgg.has(key)) {
        sizeAgg.set(key, {
          id: toStockManagementDocId(display, cleanSize, activeCompanyIdRef.current),
          article: display,
          size: cleanSize,
          inQty: 0,
          outQty: 0,
          receiveIds: [],
          deliveryIds: []
        });
      }
      return sizeAgg.get(key)!;
    };

    articlesMaster.forEach(a => {
      const norm = a.articleName.trim().toLowerCase();
      if (!norm) return;
      if (hasFilter ? targetNorms.has(norm) : !deletedProductNames.has(norm)) {
        ensureArticleAgg(a.articleName);
      }
    });

    activeCuttingMap.forEach(entry => {
      if (entry.type !== 'RECEIVE' && entry.type !== 'RETURN') return;
      const artRec = ensureArticleAgg(entry.article);
      const sizeRec = ensureSizeAgg(entry.article, entry.size);
      if (entry.type === 'RECEIVE') {
        artRec.inQty += entry.pairs;
        sizeRec.inQty += entry.pairs;
        sizeRec.receiveIds.push(entry.id);
        artRec.cuttingHistory.push({
          date: entry.date,
          pairs: entry.pairs,
          receiveId: entry.id,
          source: entry.source,
          customerName: entry.customerName,
          orderNo: entry.orderNo,
          orderId: entry.orderId,
          size: entry.size
        });
      } else {
        artRec.inQty -= entry.pairs;
        sizeRec.inQty -= entry.pairs;
        artRec.cuttingHistory.push({
          date: entry.date,
          pairs: -entry.pairs,
          receiveId: entry.id,
          source: `${entry.source} (Return)`,
          customerName: entry.customerName,
          orderNo: entry.orderNo,
          orderId: entry.orderId,
          size: entry.size
        });
      }
    });

    stockLedger.forEach(item => {
      const ledgerAny = item as any;
      if (ledgerAny.isDeleted) return;
      const isIn = item.type === 'in' || ledgerAny.entryType === 'Stock In';
      if (!isIn) return;
      const refId = String(item.referenceId || '');
      const strippedId = item.id.replace(/^stk-/, '');
      if (
        deletedCuttingIdsRef.current.has(item.id) ||
        deletedCuttingIdsRef.current.has(strippedId) ||
        (refId && (activeCuttingMap.has(refId) || deletedCuttingIdsRef.current.has(refId) || refId.startsWith('CUT-')))
      ) {
        return;
      }
      const art = (item.productName || ledgerAny.article || '').trim();
      if (!art) return;
      const norm = art.toLowerCase();
      if (hasFilter ? !targetNorms.has(norm) : deletedProductNames.has(norm)) return;
      const qty = Math.abs(Number(item.qty ?? ledgerAny.quantity) || 0);
      if (qty <= 0) return;
      const size = (ledgerAny.size || 'Standard').trim() || 'Standard';
      const artRec = ensureArticleAgg(art);
      const sizeRec = ensureSizeAgg(art, size);
      artRec.inQty += qty;
      sizeRec.inQty += qty;
      sizeRec.receiveIds.push(item.id);
      artRec.cuttingHistory.push({
        date: item.date || now.slice(0, 10),
        pairs: qty,
        receiveId: item.id,
        source: item.notes || ledgerAny.remarks || 'Direct Stock Entry',
        customerName: 'Direct Stock IN - No Order',
        orderNo: '',
        orderId: '',
        size
      });
    });

    deliveryHistory.forEach(del => {
      if (deletedDeliveryIdsRef.current.has(del.id)) return;
      if (del.orderId && deletedOrderIdsRef.current.has(del.orderId)) return;
      if (del.customerOrderId && deletedOrderIdsRef.current.has(del.customerOrderId)) return;
      const art = (del.article || '').trim();
      if (!art) return;
      const norm = art.toLowerCase();
      if (hasFilter ? !targetNorms.has(norm) : deletedProductNames.has(norm)) return;
      const qty = Math.abs(Number(del.quantity) || 0);
      if (qty <= 0) return;
      const size = (del.size || 'Standard').trim() || 'Standard';
      const artRec = ensureArticleAgg(art);
      const sizeRec = ensureSizeAgg(art, size);
      artRec.outQty += qty;
      sizeRec.outQty += qty;
      sizeRec.deliveryIds.push(del.id);
      artRec.deliveryHistory.push({
        date: del.date || del.deliveryDate || now.slice(0, 10),
        orderNo: del.orderNo || '',
        customerName: del.customerName || del.partyName || 'Customer',
        pairs: qty,
        remainingAfter: artRec.inQty - artRec.outQty,
        deliveryId: del.id,
        deliveryGroupId: del.deliveryGroupId,
        size,
        billNo: del.billNo || '',
        gatePassNo: del.gatePassNo || '',
        rate: Number(del.rate) || 0,
        amount: Number(del.amount) || 0
      });
    });

    const rebuiltStockItems: FactoryStockItem[] = [];
    sizeAgg.forEach(s => {
      const safeIn = Math.max(0, s.inQty);
      const avail = safeIn - s.outQty;
      const existingRate =
        stockManagement.find(
          sm =>
            (sm.article || sm.articleName || '').trim().toLowerCase() === s.article.toLowerCase() &&
            (sm.size || 'Standard').trim().toLowerCase() === s.size.toLowerCase()
        )?.rate ?? 0;
      rebuiltStockItems.push({
        id: s.id,
        article: s.article,
        articleName: s.article,
        size: s.size,
        qty: avail,
        totalStock: safeIn,
        totalCuttingReceived: safeIn,
        totalDelivered: s.outQty,
        balance: avail,
        rate: existingRate,
        receiveIds: s.receiveIds,
        deliveryIds: s.deliveryIds,
        updatedAt: now
      });
    });

    const rebuiltArticleStock: ArticleStockItem[] = [];
    articleAgg.forEach(a => {
      const safeIn = Math.max(0, a.inQty);
      const avail = safeIn - a.outQty;
      rebuiltArticleStock.push({
        id: a.id,
        articleName: a.articleName,
        totalReceived: safeIn,
        totalDelivered: a.outQty,
        totalAvailable: avail,
        cuttingHistory: a.cuttingHistory,
        deliveryHistory: a.deliveryHistory,
        lastUpdated: now
      });
    });

    const touchedNorms = new Set(Array.from(articleAgg.keys()));
    if (hasFilter) {
      targetNorms.forEach(n => touchedNorms.add(n));
    }

    const activeCuttingEntriesList = Array.from(activeCuttingMap.values());
    const recomputeOrderFromLive = (ord: CustomerOrder) => {
      const ordNormCust = (ord.customerName || '').trim().toLowerCase();
      const ordNoNorm = (ord.orderNo || '').trim().toLowerCase();
      const ordCutList = activeCuttingEntriesList.filter(c =>
        (c.orderId && c.orderId === ord.id) ||
        (!c.orderId && ordNoNorm && (c.orderNo || '').trim().toLowerCase() === ordNoNorm && (!c.customerName || !ordNormCust || c.customerName.trim().toLowerCase() === ordNormCust))
      );
      const updatedItems = (ord.items || []).map(itm => {
        const itmArt = (itm.title || itm.gloveType || itm.article || '').trim().toLowerCase();
        const givenSum = ordCutList
          .filter(r => r.type === 'GIVE' && r.article.trim().toLowerCase() === itmArt)
          .reduce((s, r) => s + r.pairs, 0);
        const recSum = Math.max(
          0,
          ordCutList
            .filter(r => (r.type === 'RECEIVE' || r.type === 'RETURN') && r.article.trim().toLowerCase() === itmArt)
            .reduce((s, r) => (r.type === 'RETURN' ? s - r.pairs : s + r.pairs), 0)
        );
        return { ...itm, cuttingGivenQty: givenSum, stockReceivedQty: recSum };
      });
      const deliveredSum = deliveryHistory
        .filter(d =>
          !deletedDeliveryIdsRef.current.has(d.id) &&
          (d.orderId === ord.id ||
          d.customerOrderId === ord.id ||
          (!d.orderId && !d.customerOrderId && ord.orderNo && d.orderNo === ord.orderNo && (d.customerName || d.partyName || '').trim().toLowerCase() === ordNormCust))
        )
        .reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);
      const totalOrdPairs = ord.totalPairs || ord.totalQty || 0;
      const nextRem = Math.max(0, totalOrdPairs - deliveredSum);
      const totG = updatedItems.reduce((s, it) => s + (Number(it.cuttingGivenQty) || 0), 0);
      const totR = updatedItems.reduce((s, it) => s + (Number(it.stockReceivedQty) || 0), 0);
      const nextStatus: CustomerOrder['status'] =
        totG === 0 && totR === 0 && deliveredSum === 0 && ['Cutting-Given', 'In-Production', 'Stock-Ready', 'Completed'].includes(ord.status)
          ? 'Pending'
          : ord.status;
      return { updatedItems, deliveredSum, nextRem, nextStatus };
    };

    if (db) {
      const existingStockSnap = await getDocs(collection(db, 'stock_management'));
      const rebuiltStockIdSet = new Set(rebuiltStockItems.map(s => s.id));
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      existingStockSnap.docs.forEach(d => {
        const data = d.data();
        const artNorm = String(data.article || data.articleName || '').trim().toLowerCase();
        const matchesScope = hasFilter ? targetNorms.has(artNorm) : (touchedNorms.has(artNorm) || !deletedProductNames.has(artNorm));
        if (matchesScope && !rebuiltStockIdSet.has(d.id)) {
          ops.push(b => b.delete(doc(db!, 'stock_management', d.id)));
        }
      });
      rebuiltStockItems.forEach(item => {
        ops.push(b => b.set(doc(db!, 'stock_management', item.id), stripUndefined(item)));
      });
      rebuiltArticleStock.forEach(item => {
        ops.push(b => b.set(doc(db!, 'article_stock', item.id), stripUndefined(item)));
      });
      // Reconcile customer_orders totals & items from live cutting/deliveries
      orders.forEach(ord => {
        if (deletedOrderIdsRef.current.has(ord.id)) return;
        const orderHasTargetArticle = !hasFilter || (ord.items || []).some(itm => {
          const t = (itm.title || itm.gloveType || itm.article || '').trim().toLowerCase();
          return touchedNorms.has(t);
        });
        if (!orderHasTargetArticle) return;
        const { updatedItems, deliveredSum, nextRem, nextStatus } = recomputeOrderFromLive(ord);
        ops.push(b => b.set(doc(db!, 'customer_orders', ord.id), stripUndefined({
          items: updatedItems,
          totalDelivered: deliveredSum,
          remaining: nextRem,
          status: nextStatus,
          updatedAt: now
        }), { merge: true }));
      });

      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    setStockManagement(prev => {
      const kept = prev.filter(s => !touchedNorms.has((s.article || s.articleName || '').trim().toLowerCase()));
      return [...kept, ...rebuiltStockItems];
    });
    setArticleStock(prev => {
      const kept = prev.filter(a => !touchedNorms.has((a.articleName || '').trim().toLowerCase()));
      return [...kept, ...rebuiltArticleStock];
    });
    setOrders(prev => prev.map(ord => {
      if (deletedOrderIdsRef.current.has(ord.id)) return ord;
      const { updatedItems, deliveredSum, nextRem, nextStatus } = recomputeOrderFromLive(ord);
      return {
        ...ord,
        items: updatedItems,
        totalDelivered: deliveredSum,
        remaining: nextRem,
        status: nextStatus
      };
    }));

    if (!options?.silent) {
      showToast('Full Detail Updated Successfully - Stock Now Shows Correct Qty');
    }
    return rebuiltArticleStock.length;
  };

  const deleteStockDelivery = async (
    id: string,
    fallbackMeta?: { article?: string; quantity?: number; orderId?: string },
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ): Promise<void> => {
    assertCanDelete();
    const current = deliveryHistory.find(entry => entry.id === id);
    if (current?.entryType === 'return_inward') {
      await deleteBulkDeliveryPass([id], current.orderId || fallbackMeta?.orderId, opts);
      return;
    }

    if (!opts?.skipRecycleBin) {
      const snapLabelArt = current?.article || fallbackMeta?.article || 'Article';
      const snapQty = Number(current?.quantity ?? fallbackMeta?.quantity ?? 0) || 0;
      const snapCust = current?.customerName || 'Delivery';
      await archiveToRecycleBin({
        whatWasDeleted: `Stock Delivery (OUT): ${snapQty} pairs ${snapLabelArt} (${snapCust})`,
        module: 'Stock Management',
        itemType: 'stock_out',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: current || { id, ...fallbackMeta }
      });
    }

    // Always record ID in blocklist so deleted/orphaned rows never reappear after Ctrl+R
    await markDeliveriesDeleted([id]);

    // Resolve article/size/quantity either from deliveryHistory, articleStock.deliveryHistory, or fallbackMeta
    let articleName = (current?.article || fallbackMeta?.article || '').trim();
    let sizeName = (current?.size || 'Standard').trim();
    let quantity = Number(current?.quantity ?? fallbackMeta?.quantity ?? 0) || 0;
    const orderId = current?.orderId || fallbackMeta?.orderId || '';
    const dispatchHistoryId = current?.dispatchHistoryId;
    const orderHistoryId = current?.orderHistoryId;

    if (!current && articleStock.length > 0) {
      for (const artItem of articleStock) {
        const matchedHist = (artItem.deliveryHistory || []).find((h, idx) =>
          h.deliveryId === id || `art-del-${idx}-${h.date}` === id
        );
        if (matchedHist) {
          articleName = articleName || artItem.articleName;
          quantity = quantity || Number(matchedHist.pairs) || 0;
          break;
        }
      }
    }

    const linkedStockId = current?.linkedStockId || (
      articleName ? toStockManagementDocId(articleName, sizeName, activeCompanyIdRef.current) : ''
    );
    const now = new Date().toISOString();

    if (db) {
      try {
        const stockRef = linkedStockId ? doc(db, 'stock_management', linkedStockId) : null;
        const articleRef = articleName ? doc(db, 'article_stock', toStockArticleDocId(articleName, activeCompanyIdRef.current)) : null;
        const deliveryRef = doc(db, 'stock_delivery_history', id);
        const orderRef = orderId ? doc(db, 'customer_orders', orderId) : null;

        await runTransaction(db, async transaction => {
          // Execute ALL reads BEFORE any writes, and check exists() before updating!
          const [stockSnapshot, articleSnapshot, orderSnapshot] = await Promise.all([
            stockRef ? transaction.get(stockRef) : Promise.resolve(null),
            articleRef ? transaction.get(articleRef) : Promise.resolve(null),
            orderRef ? transaction.get(orderRef) : Promise.resolve(null)
          ]);

          if (stockSnapshot && stockSnapshot.exists() && stockRef) {
            const stockData = stockSnapshot.data();
            transaction.update(stockRef, {
              totalDelivered: increment(-quantity),
              balance: increment(quantity),
              deliveryIds: (Array.isArray(stockData.deliveryIds) ? stockData.deliveryIds : [])
                .filter((deliveryId: string) => deliveryId !== id),
              updatedAt: now
            });
          }

          if (articleSnapshot && articleSnapshot.exists() && articleRef) {
            const articleData = articleSnapshot.data();
            transaction.update(articleRef, {
              totalAvailable: increment(quantity),
              totalDelivered: increment(-quantity),
              deliveryHistory: (Array.isArray(articleData.deliveryHistory) ? articleData.deliveryHistory : [])
                .filter((entry: { deliveryId?: string; date?: string }, idx: number) =>
                  entry.deliveryId !== id && `art-del-${idx}-${entry.date}` !== id
                )
            });
          }

          transaction.delete(deliveryRef);

          if (dispatchHistoryId) {
            transaction.delete(doc(db!, 'order_dispatch_history', dispatchHistoryId));
          }
          if (orderHistoryId && orderId) {
            transaction.delete(doc(db!, 'customer_orders', orderId, 'order_history', orderHistoryId));
          }
          // CRITICAL: Only update parent customer order if it STILL exists (handles orphaned deliveries!)
          if (orderSnapshot && orderSnapshot.exists() && orderRef && quantity > 0) {
            transaction.update(orderRef, {
              dispatchedPairs: increment(-quantity),
              totalDelivered: increment(-quantity),
              updatedAt: now
            });
          }
        });

        // Also clean up any stray article_stock/stock_ledger references if articleName wasn't exact
        const [stockLedgerSnap, dispatchSnap] = await Promise.all([
          getDocs(collection(db, 'stock_ledger')),
          getDocs(collection(db, 'order_dispatch_history'))
        ]);
        const extraBatch = writeBatch(db);
        let hasExtraDeletes = false;
        stockLedgerSnap.docs.forEach(sl => {
          if (sl.data()?.referenceId === id || sl.id === id) {
            extraBatch.delete(doc(db!, 'stock_ledger', sl.id));
            hasExtraDeletes = true;
          }
        });
        dispatchSnap.docs.forEach(dh => {
          if (dh.id === id || dh.id === dispatchHistoryId) {
            extraBatch.delete(doc(db!, 'order_dispatch_history', dh.id));
            hasExtraDeletes = true;
          }
        });
        if (hasExtraDeletes) await extraBatch.commit();
      } catch (err) {
        console.error('Firestore deleteStockDelivery transaction notice:', err);
      }
    }

    const nextDeliveries = deliveryHistory.filter(d => d.id !== id);
    setDeliveryHistory(nextDeliveries);

    if (dispatchHistoryId) {
      const nextDispatch = orderDispatchHistory.filter(h => h.id !== dispatchHistoryId && h.id !== id);
      setOrderDispatchHistory(nextDispatch);
    }

    setArticleStock(prev => prev.map(art => {
      const hasMatch = (art.deliveryHistory || []).some((h, idx) =>
        h.deliveryId === id || `art-del-${idx}-${h.date}` === id
      );
      if (!hasMatch) return art;
      const filteredHist = (art.deliveryHistory || []).filter((h, idx) =>
        h.deliveryId !== id && `art-del-${idx}-${h.date}` !== id
      );
      return {
        ...art,
        totalAvailable: (Number(art.totalAvailable) || 0) + quantity,
        totalDelivered: Math.max(0, (Number(art.totalDelivered) || 0) - quantity),
        deliveryHistory: filteredHist
      };
    }));

    setStockManagement(prev => prev.map(s => {
      if (s.id !== linkedStockId && !(s.deliveryIds || []).includes(id)) return s;
      return {
        ...s,
        totalDelivered: Math.max(0, (Number(s.totalDelivered) || 0) - quantity),
        balance: (Number(s.balance) || 0) + quantity,
        deliveryIds: (s.deliveryIds || []).filter(dId => dId !== id)
      };
    }));

    console.log(`Deleted Stock Out delivery ID: ${id}, returned ${quantity} pairs for ${articleName || 'article'}`);
    showToast('Delivery moved to Recycle Bin, Stock returned', 'success');

    // Auto-cancel active bills if remaining delivered qty for this order becomes 0 (or bill's linkedDeliveryIds are all removed)
    const billsToCancelIds: string[] = [];
    exportBills.forEach(b => {
      if (b.isCancelled) return;
      const bOrderId = b.orderId || '';
      const hasLinked = (b.linkedDeliveryIds || []).includes(id);
      const remainingLinked = (b.linkedDeliveryIds || []).filter(lid => lid !== id);
      if (orderId && bOrderId === orderId) {
        const remForOrd = nextDeliveries
          .filter(d => d.orderId === orderId || d.customerOrderId === orderId)
          .reduce((s, d) => s + (Number(d.quantity) || 0), 0);
        if (remForOrd <= 0 || (hasLinked && remainingLinked.length === 0)) {
          billsToCancelIds.push(b.id);
        }
      } else if (hasLinked && remainingLinked.length === 0) {
        billsToCancelIds.push(b.id);
      }
    });
    if (billsToCancelIds.length > 0) {
      await cancelExportBillsInternal(billsToCancelIds, 'Delivery Deleted by User - Delivered by Mistake');
    }
  };

  const clearAllStockOutData = async (opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const allDelIds = new Set<string>(deliveryHistory.map(d => d.id));
    articleStock.forEach(a => {
      (a.deliveryHistory || []).forEach(h => { if (h.deliveryId) allDelIds.add(h.deliveryId); });
    });

    if (!opts?.skipRecycleBin && (deliveryHistory.length > 0 || orderDispatchHistory.some(h => h.actionType === 'dispatched_to_customer'))) {
      await archiveToRecycleBin({
        whatWasDeleted: `Clear All Stock OUT (${deliveryHistory.length} Deliveries)`,
        module: 'Stock Management',
        itemType: 'clear_stock_out',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: { count: deliveryHistory.length },
        relatedRecords: {
          deliveryHistory,
          orderDispatchHistory: orderDispatchHistory.filter(h => h.actionType === 'dispatched_to_customer'),
          stockLedger: stockLedger.filter(s => s.type === 'sale' || s.type === 'out' || allDelIds.has(s.referenceId || ''))
        }
      });
    }

    if (db) {
      try {
        const [deliveriesSnap, dispatchSnap, stockMgmtSnap, articleStockSnap, ordersSnap, stockLedgerSnap] = await Promise.all([
          getDocs(collection(db, 'stock_delivery_history')),
          getDocs(collection(db, 'order_dispatch_history')),
          getDocs(collection(db, 'stock_management')),
          getDocs(collection(db, 'article_stock')),
          getDocs(collection(db, 'customer_orders')),
          getDocs(collection(db, 'stock_ledger'))
        ]);

        deliveriesSnap.docs.forEach(d => allDelIds.add(d.id));
        await markDeliveriesDeleted(allDelIds);

        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        const now = new Date().toISOString();

        deliveriesSnap.docs.forEach(d => {
          ops.push(b => b.delete(doc(db!, 'stock_delivery_history', d.id)));
        });

        dispatchSnap.docs.forEach(d => {
          if (d.data()?.actionType === 'dispatched_to_customer') {
            ops.push(b => b.delete(doc(db!, 'order_dispatch_history', d.id)));
          }
        });

        stockLedgerSnap.docs.forEach(d => {
          const data = d.data();
          if (data?.type === 'sale' || data?.type === 'out' || allDelIds.has(String(data?.referenceId || ''))) {
            ops.push(b => b.delete(doc(db!, 'stock_ledger', d.id)));
          }
        });

        articleStockSnap.docs.forEach(d => {
          const data = d.data();
          const totalReceived = Number(data.totalReceived) || 0;
          ops.push(b => b.update(doc(db!, 'article_stock', d.id), {
            deliveryHistory: [],
            totalDelivered: 0,
            totalAvailable: totalReceived,
            lastUpdated: now
          }));
        });

        stockMgmtSnap.docs.forEach(d => {
          const data = d.data();
          const baseStock = Number(data.totalCuttingReceived ?? data.qty ?? data.totalStock ?? 0) || 0;
          ops.push(b => b.update(doc(db!, 'stock_management', d.id), {
            deliveryIds: [],
            totalDelivered: 0,
            balance: baseStock,
            updatedAt: now
          }));
        });

        for (const oDoc of ordersSnap.docs) {
          ops.push(b => b.update(doc(db!, 'customer_orders', oDoc.id), {
            dispatchedPairs: 0,
            totalDelivered: 0,
            updatedAt: now
          }));
          const subSnap = await getDocs(collection(db, 'customer_orders', oDoc.id, 'order_history'));
          subSnap.docs.forEach(sub => {
            if (sub.data()?.actionType === 'dispatched_to_customer') {
              ops.push(b => b.delete(doc(db!, 'customer_orders', oDoc.id, 'order_history', sub.id)));
            }
          });
        }

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      } catch (err) {
        console.error('Error clearing all stock out data:', err);
      }
    } else {
      await markDeliveriesDeleted(allDelIds);
    }

    const remainingDispatch = orderDispatchHistory.filter(h => h.actionType !== 'dispatched_to_customer');
    const remainingLedger = stockLedger.filter(s => s.type !== 'sale' && s.type !== 'out' && !allDelIds.has(s.referenceId || ''));

    setDeliveryHistory([]);
    setOrderDispatchHistory(remainingDispatch);
    setStockLedger(remainingLedger);
    setArticleStock(prev => prev.map(a => ({
      ...a,
      deliveryHistory: [],
      totalDelivered: 0,
      totalAvailable: Number(a.totalReceived) || 0
    })));
    setStockManagement(prev => prev.map(s => ({
      ...s,
      deliveryIds: [],
      totalDelivered: 0,
      balance: Number(s.totalCuttingReceived ?? s.qty ?? s.totalStock ?? 0) || 0
    })));
    setOrders(prev => prev.map(o => ({ ...o, totalDelivered: 0 })));

    const deliveryLinkedBillIds = exportBills
      .filter(b => !b.isCancelled && (Boolean(b.orderId) || (b.linkedDeliveryIds && b.linkedDeliveryIds.length > 0)))
      .map(b => b.id);
    if (deliveryLinkedBillIds.length > 0) {
      await cancelExportBillsInternal(deliveryLinkedBillIds, 'Delivery Deleted by User - Delivered by Mistake', { silent: true });
    }

    console.log(`Cleared all Stock Out data (${allDelIds.size} records removed).`);
    showToast('All Stock Out data cleared.', 'info');
  };

  const deleteFactoryStock = async (id: string): Promise<void> => {
    assertCanDelete();
    const stock = stockManagement.find(item => item.id === id);
    if (!stock) throw new Error('The stock record no longer exists.');
    if (!db) throw new Error('Firestore is not available. The stock record was not deleted.');

    const articleRef = doc(db, 'article_stock', toStockArticleDocId(stock.article, activeCompanyIdRef.current));
    const stockRef = doc(db, 'stock_management', id);
    const relatedDeliveries = deliveryHistory.filter(entry => entry.linkedStockId === id);
    const now = new Date().toISOString();
    await runTransaction(db, async transaction => {
      const articleSnapshot = await transaction.get(articleRef);
      if (!articleSnapshot.exists()) throw new Error('The article stock record is unavailable.');
      const articleData = articleSnapshot.data();
      const receiveIds = new Set(stock.receiveIds || []);
      const deliveryIds = new Set(stock.deliveryIds || relatedDeliveries.map(entry => entry.id));
      transaction.update(articleRef, {
        totalReceived: increment(-stock.totalCuttingReceived),
        totalAvailable: increment(-stock.balance),
        totalDelivered: increment(-stock.totalDelivered),
        cuttingHistory: (Array.isArray(articleData.cuttingHistory) ? articleData.cuttingHistory : [])
          .filter((entry: { receiveId?: string }) => !entry.receiveId || !receiveIds.has(entry.receiveId)),
        deliveryHistory: (Array.isArray(articleData.deliveryHistory) ? articleData.deliveryHistory : [])
          .filter((entry: { deliveryId?: string }) => !entry.deliveryId || !deliveryIds.has(entry.deliveryId))
      });
      transaction.delete(stockRef);
      relatedDeliveries.forEach(delivery => {
        transaction.delete(doc(db, 'stock_delivery_history', delivery.id));
        if (delivery.dispatchHistoryId) {
          transaction.delete(doc(db, 'order_dispatch_history', delivery.dispatchHistoryId));
        }
        if (delivery.orderHistoryId && delivery.orderId) {
          transaction.delete(doc(db, 'customer_orders', delivery.orderId, 'order_history', delivery.orderHistoryId));
        }
      });
    });
  };

  const getCuttingLedgerByCutter = (cutterId: string): CuttingEntry[] => {
    if (!cutterId) {
      console.log('Cutting ledger data for cutter:', cutterId, []);
      return [];
    }
    try {
      const entries = (cuttingEntries || []).filter(entry =>
        entry && entry.cutterId === cutterId && !entry.isDeleted && !deletedCuttingIdSet.has(entry.id)
      );
      const savedIds = new Set(entries.map(entry => entry.id));
      const legacyEntries = (cuttingTransactions || [])
        .filter(tx => tx && tx.cutterId === cutterId && !tx.isDeleted && !deletedCuttingIdSet.has(tx.id) && !savedIds.has(tx.id))
        .map(tx => ({
          id: tx.id,
          cutterId: tx.cutterId,
          cutterName: tx.cutterName,
          type: tx.type,
          date: tx.date,
          customerName: tx.customerName || '',
          article: tx.article,
          articleTitle: tx.articleTitle || tx.article,
          size: tx.size || '',
          sizeName: tx.sizeName || tx.size || '',
          average: tx.average || '',
          remarks: tx.remarks || tx.notes || '',
          pairs: tx.qty,
          totalQty: tx.totalQty || tx.qty,
          rate: tx.rate || 0,
          lotTotal: tx.totalBalance || tx.lotTotal || tx.qty * (tx.rate || 0),
          totalBalance: tx.totalBalance || tx.lotTotal || tx.qty * (tx.rate || 0),
          orderId: tx.orderId || '',
          orderNo: tx.orderNo || '',
          isDirectStock: Boolean(tx.isDirectStock),
          customerOrder: tx.customerOrder || tx.orderNo || 'Direct Cutting',
          runningBalance: 0,
          billNo: tx.billNo || '',
          isExtraCutting: Boolean(tx.isExtraCutting),
          extraCuttingQty: tx.extraCuttingQty !== undefined ? Number(tx.extraCuttingQty) : (tx.isExtraCutting ? -Math.abs(tx.qty) : 0),
          createdAt: tx.createdAt
        } satisfies CuttingEntry));

      const combined = [...entries, ...legacyEntries].sort((a, b) =>
        safeStringCompare(a.date, b.date) ||
        safeStringCompare(a.createdAt, b.createdAt) ||
        safeStringCompare(a.id, b.id)
      );

      let runningBalance = 0;
      const result = combined.map(entry => {
        const isRet = entry.type === 'RETURN';
        const rawP = entry.pairs !== undefined && entry.pairs !== null
          ? Number(entry.pairs)
          : entry.totalQty !== undefined && entry.totalQty !== null
            ? Number(entry.totalQty)
            : Number((entry as any).quantity ?? 0);
        const absPairs = Math.abs(Number.isFinite(rawP) ? rawP : 0);
        const pairs = isRet ? -absPairs : absPairs;
        const rate = Number(entry.rate) || 0;
        const rawLot = entry.totalBalance !== undefined && entry.totalBalance !== null
          ? Number(entry.totalBalance)
          : entry.lotTotal !== undefined && entry.lotTotal !== null
            ? Number(entry.lotTotal)
            : absPairs * rate;
        const absLot = Math.abs(Number.isFinite(rawLot) ? rawLot : 0);
        const lotTotal = isRet ? -absLot : absLot;
        runningBalance += lotTotal;
        return { ...entry, pairs, rate, lotTotal, totalBalance: lotTotal, runningBalance };
      });

      return result || [];
    } catch (err) {
      console.error('Error in getCuttingLedgerByCutter:', err);
      return [];
    }
  };

  const getStockInHistory = (articleName: string): StockInHistoryItem[] => {
    if (!articleName) return [];
    const target = articleName.trim().toLowerCase();
    const items: StockInHistoryItem[] = [];
    const seenIds = new Set<string>();

    const formatCustomerLabel = (rawCustomer?: string, orderNo?: string, isCompanyFromDel?: boolean): string => {
      if (isCompanyFromDel) return 'Factory Stock - Not Linked to Any Customer Order';
      const cleaned = (rawCustomer || '').trim();
      const lower = cleaned.toLowerCase();
      if (!orderNo || orderNo === '-') {
        if (!cleaned || lower === 'stock - no order' || lower === 'direct' || lower === 'direct stock (no order)') {
          return 'Direct Stock IN - No Order';
        }
      }
      return cleaned || 'Direct Stock IN - No Order';
    };

    // 1. From cuttingEntries (Single Source of Truth - deduplicated by cuttingId)
    (cuttingEntries || []).forEach(entry => {
      if (entry.isDeleted || entry.isExtraTransferCredit || entry.hideInStock || deletedCuttingIdSet.has(entry.id)) return;
      if (entry.orderId && deletedOrderIdSet.has(entry.orderId)) return;
      const art = (entry.article || entry.articleTitle || '').trim().toLowerCase();
      const rawPairs = Number(entry.pairs ?? entry.totalQty ?? 0);
      const isReturn = entry.type === 'RETURN';
      if (art === target && (isReturn ? Math.abs(rawPairs) > 0 : rawPairs > 0) && (entry.type === 'RECEIVE' || entry.type === 'RETURN' || !entry.type)) {
        if (!seenIds.has(entry.id)) {
          seenIds.add(entry.id);
          const { timeFormatted, fullFormatted } = formatStockInDateTime(entry.date, entry.createdAt);
          const displayCutter = entry.deletedCutterDisplay || entry.cutterName || 'Cutting Master';
          const cutter = isReturn ? `Return to Cutting Master (${displayCutter})` : `From Cutting Master (${displayCutter})`;
          const linkedOrder = entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined;
          const resolvedOrderNo = entry.isCompanyStockFromCutterDelete ? '-' : (entry.orderNo?.trim() || linkedOrder?.orderNo || '-');
          const resolvedCustomer = formatCustomerLabel(
            entry.customerName?.trim() || linkedOrder?.customerName,
            resolvedOrderNo,
            Boolean(entry.isCompanyStockFromCutterDelete)
          );
          items.push({
            id: entry.id,
            date: entry.date,
            time: timeFormatted,
            formattedDateTime: fullFormatted,
            source: cutter,
            cutterName: displayCutter,
            customerName: resolvedCustomer,
            orderNo: resolvedOrderNo,
            orderId: entry.isCompanyStockFromCutterDelete ? '' : (entry.orderId || ''),
            article: entry.articleTitle || entry.article || articleName,
            quantity: isReturn ? -Math.abs(rawPairs) : Math.abs(rawPairs),
            rate: Number(entry.rate) || 0,
            size: entry.sizeName || entry.size || 'Standard',
            billNo: entry.billNo || '',
            notes: entry.remarks || '',
            hideInOrder: entry.hideInOrder,
            hideInStock: entry.hideInStock,
            deletedCutterDisplay: entry.deletedCutterDisplay,
            isCompanyStockFromCutterDelete: entry.isCompanyStockFromCutterDelete,
            rawEntry: entry
          });
        }
      }
    });

    // 2. From legacy cutting transactions (only if id not already seen)
    (cuttingTransactions || []).forEach(tx => {
      if (tx.isDeleted || tx.isExtraTransferCredit || tx.hideInStock || deletedCuttingIdSet.has(tx.id)) return;
      if (tx.orderId && deletedOrderIdSet.has(tx.orderId)) return;
      const art = (tx.article || tx.articleTitle || '').trim().toLowerCase();
      const qtyVal = Number(tx.qty ?? tx.totalQty ?? 0);
      const isReturn = tx.type === 'RETURN';
      if (art === target && (tx.type === 'RECEIVE' || tx.type === 'RETURN') && (isReturn ? Math.abs(qtyVal) > 0 : qtyVal > 0)) {
        if (!seenIds.has(tx.id)) {
          seenIds.add(tx.id);
          const { timeFormatted, fullFormatted } = formatStockInDateTime(tx.date, tx.createdAt);
          const displayCutter = tx.deletedCutterDisplay || tx.cutterName || 'Cutting Master';
          const cutter = isReturn ? `Return to Cutting Master (${displayCutter})` : `From Cutting Master (${displayCutter})`;
          const linkedOrder = tx.orderId ? orders.find(o => o.id === tx.orderId) : undefined;
          const resolvedOrderNo = tx.isCompanyStockFromCutterDelete ? '-' : (tx.orderNo?.trim() || linkedOrder?.orderNo || '-');
          const resolvedCustomer = formatCustomerLabel(
            tx.customerName?.trim() || linkedOrder?.customerName,
            resolvedOrderNo,
            Boolean(tx.isCompanyStockFromCutterDelete)
          );
          items.push({
            id: tx.id,
            date: tx.date,
            time: timeFormatted,
            formattedDateTime: fullFormatted,
            source: cutter,
            cutterName: displayCutter,
            customerName: resolvedCustomer,
            orderNo: resolvedOrderNo,
            orderId: tx.isCompanyStockFromCutterDelete ? '' : (tx.orderId || ''),
            article: tx.articleTitle || tx.article || articleName,
            quantity: isReturn ? -Math.abs(qtyVal) : Math.abs(qtyVal),
            rate: Number(tx.rate) || 0,
            size: tx.sizeName || tx.size || 'Standard',
            billNo: tx.billNo || '',
            notes: tx.remarks || tx.notes || '',
            hideInOrder: tx.hideInOrder,
            hideInStock: tx.hideInStock,
            deletedCutterDisplay: tx.deletedCutterDisplay,
            isCompanyStockFromCutterDelete: tx.isCompanyStockFromCutterDelete,
            rawEntry: tx
          });
        }
      }
    });

    // 3. From articleStock.cuttingHistory ONLY for genuine direct manual stock receipts (never resurrect deleted cutting entries)
    (articleStock || []).forEach(stock => {
      if ((stock.articleName || '').trim().toLowerCase() === target) {
        (stock.cuttingHistory || []).forEach((hist, index) => {
          const recId = hist.receiveId || `art-hist-${index}-${hist.date}`;
          if (deletedCuttingIdSet.has(recId)) return;
          const isCuttingBacked =
            recId.startsWith('CUT-') ||
            recId.startsWith('trf-cut-') ||
            recId.startsWith('cut-') ||
            Boolean(hist.orderId || hist.orderNo || hist.returnReferenceId);
          if (isCuttingBacked) return;
          const hiddenInEntries = cuttingEntries.some(e => e.id === recId && e.hideInStock);
          if (hiddenInEntries) return;
          if (!seenIds.has(recId) && Number(hist.pairs || 0) > 0) {
            seenIds.add(recId);
            const { timeFormatted, fullFormatted } = formatStockInDateTime(hist.date);
            const sourceName = hist.source?.toLowerCase().includes('cutting')
              ? hist.source
              : `From Cutting Master (${hist.source || 'General'})`;
            const rawCutter = hist.cutterName || hist.source || 'Stock Entry';
            const cleanCutter = rawCutter.replace(/^From Cutting Master\s*\(/i, '').replace(/\)$/, '').trim() || 'Stock Entry';
            const linkedOrder = hist.orderId ? orders.find(o => o.id === hist.orderId) : undefined;
            const resolvedOrderNo = hist.orderNo?.trim() || linkedOrder?.orderNo || '-';
            items.push({
              id: recId,
              date: hist.date,
              time: timeFormatted,
              formattedDateTime: fullFormatted,
              source: sourceName,
              cutterName: cleanCutter,
              customerName: formatCustomerLabel(hist.customerName?.trim() || linkedOrder?.customerName, resolvedOrderNo, false),
              orderNo: resolvedOrderNo,
              orderId: hist.orderId || '',
              article: hist.article || stock.articleName || articleName,
              quantity: Math.abs(Number(hist.pairs || 0)),
              rate: 0,
              size: hist.size || 'Standard',
              rawEntry: hist
            });
          }
        });
      }
    });

    // Sort newest date on top
    return items.sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.id, a.id));
  };

  const getStockOutHistory = (articleName: string): StockOutHistoryItem[] => {
    if (!articleName) return [];
    const target = articleName.trim().toLowerCase();
    const items: StockOutHistoryItem[] = [];
    const seenIds = new Set<string>();

    // 1. From deliveryHistory
    (deliveryHistory || []).forEach(entry => {
      if (deletedDeliveryIdSet.has(entry.id)) return;
      if (entry.orderId && deletedOrderIdSet.has(entry.orderId)) return;
      if (entry.customerOrderId && deletedOrderIdSet.has(entry.customerOrderId)) return;
      const art = (entry.article || '').trim().toLowerCase();
      if (art === target) {
        if (!seenIds.has(entry.id)) {
          seenIds.add(entry.id);
          const orderLabel = entry.isExtraSale
            ? `Extra Cutting Sold - ${entry.customerName || 'Customer'}`
            : entry.orderNo
              ? `Order #${entry.orderNo}${entry.customerName ? ` - ${entry.customerName}` : ''}`
              : (entry.customerName || 'Direct Delivery');
          items.push({
            id: entry.id,
            date: entry.date,
            orderName: orderLabel,
            orderNo: entry.orderNo || '',
            customerName: entry.customerName || '',
            quantity: Math.abs(Number(entry.quantity || 0)),
            destination: entry.isExtraSale
              ? `Extra Stock Sold to ${entry.customerName || 'Customer'}`
              : (entry.customerName ? `Delivered to ${entry.customerName}` : 'Customer Dispatched'),
            size: entry.size || 'Standard',
            notes: entry.notes,
            isExtraSale: entry.isExtraSale,
            isExtraDeliveryConfirmed: entry.isExtraDeliveryConfirmed,
            extraDeliveredQty: entry.extraDeliveredQty,
            rawEntry: entry
          });
        }
      }
    });

    // 2. From extraCuttingSales (fallback if not yet in deliveryHistory)
    (extraCuttingSales || []).forEach(sale => {
      const delId = sale.deliveryId || sale.id;
      if (deletedDeliveryIdSet.has(delId) || seenIds.has(delId)) return;
      if (sale.article.trim().toLowerCase() === target) {
        seenIds.add(delId);
        items.push({
          id: delId,
          date: sale.date,
          orderName: `Extra Cutting Sold (${sale.sourceOrderNo}) - ${sale.customerName}`,
          orderNo: '',
          customerName: sale.customerName,
          quantity: Math.abs(Number(sale.qty) || 0),
          destination: `Extra Stock Sold to ${sale.customerName}`,
          size: sale.size || 'Standard',
          notes: `Sold from Extra Cutting Stock (${sale.sourceOrderNo})`,
          isExtraSale: true,
          rawEntry: sale
        });
      }
    });

    // 3. From articleStock.deliveryHistory
    (articleStock || []).forEach(stock => {
      if ((stock.articleName || '').trim().toLowerCase() === target) {
        (stock.deliveryHistory || []).forEach((hist, index) => {
          const delId = hist.deliveryId || `art-del-${index}-${hist.date}`;
          if (deletedDeliveryIdSet.has(delId)) return;
          if ((hist as any).orderId && deletedOrderIdSet.has((hist as any).orderId)) return;
          if (!seenIds.has(delId)) {
            seenIds.add(delId);
            const orderLabel = hist.orderNo
              ? `Order #${hist.orderNo}${hist.customerName ? ` - ${hist.customerName}` : ''}`
              : (hist.customerName || 'Direct Delivery');
            items.push({
              id: delId,
              date: hist.date,
              orderName: orderLabel,
              orderNo: hist.orderNo || '',
              customerName: hist.customerName || '',
              quantity: Math.abs(Number(hist.pairs || 0)),
              destination: hist.customerName ? `Delivered to ${hist.customerName}` : 'Customer Dispatched',
              size: (hist as any).size || 'Standard',
              rawEntry: hist
            });
          }
        });
      }
    });

    // Sort newest date on top
    return items.sort((a, b) => safeStringCompare(b.date, a.date) || safeStringCompare(b.id, a.id));
  };

  const getDistinctArticles = (): DistinctArticleStock[] => {
    interface ArticleTracker {
      displayName: string;
      sizes: Set<string>;
      sampleRate: number;
      lastUsedDate: string;
      lastOrderNo: string;
      lastCustomerName: string;
      lastUsedSource: string;
    }

    const articleMap = new Map<string, ArticleTracker>();

    const cleanArticleCandidate = (rawName?: string): string => {
      if (!rawName) return '';
      const trimmed = String(rawName).trim();
      if (!trimmed) return '';
      // Skip comma-joined legacy display strings or UI placeholders
      if (trimmed.includes(',') || /^size matrix$/i.test(trimmed)) return '';
      return trimmed;
    };

    const recordArticle = (
      rawName?: string,
      rawSize?: string,
      rate?: number,
      usage?: { date?: string; orderNo?: string; customerName?: string; source?: string },
      bypassDeletedCheck = false
    ) => {
      const clean = cleanArticleCandidate(rawName);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!bypassDeletedCheck && deletedProductNames.has(key)) return;
      if (!articleMap.has(key)) {
        articleMap.set(key, {
          displayName: clean,
          sizes: new Set(),
          sampleRate: rate || 0,
          lastUsedDate: '',
          lastOrderNo: '',
          lastCustomerName: '',
          lastUsedSource: ''
        });
      }
      const entry = articleMap.get(key)!;
      if (rawSize && String(rawSize).trim()) {
        splitCanonicalSizes(rawSize).forEach(sz => entry.sizes.add(sz));
      }
      if (rate && !entry.sampleRate) entry.sampleRate = rate;

      if (usage && (usage.orderNo || usage.customerName || usage.date)) {
        const candidateDate = String(usage.date || '');
        const hasMoreDetails = Boolean(usage.orderNo || usage.customerName);
        const existingHasDetails = Boolean(entry.lastOrderNo || entry.lastCustomerName);
        if (
          (candidateDate && candidateDate > entry.lastUsedDate && (hasMoreDetails || !existingHasDetails)) ||
          (!entry.lastUsedDate && hasMoreDetails) ||
          (candidateDate === entry.lastUsedDate && hasMoreDetails && !existingHasDetails)
        ) {
          entry.lastUsedDate = candidateDate || entry.lastUsedDate;
          if (usage.orderNo) entry.lastOrderNo = usage.orderNo;
          if (usage.customerName) entry.lastCustomerName = usage.customerName;
          if (usage.source) entry.lastUsedSource = usage.source;
        }
      }
    };

    // Build Article Master Directory from ALL sources ever used/created (never filtering out stock === 0)
    // 1. Master catalogs & Products
    [...(articlesMaster || []), ...(articleCatalog || []), ...(legacyArticleMaster || [])].forEach(a => {
      recordArticle(a.articleName, undefined, undefined, { date: a.createdAt, source: 'Master Catalog' });
    });
    (products || []).forEach(p => {
      recordArticle(p.gloveName, p.size, Number(p.salePrice || p.purchasePrice) || 0, {
        date: p.updatedAt || p.createdAt,
        source: 'Product Catalog'
      });
    });

    // 2. Customer Orders (all items + cuttingArticleSizes)
    (orders || []).forEach(order => {
      if (deletedOrderIdSet.has(order.id)) return;
      const ordDate = order.orderDate || order.createdAt || '';
      (order.items || []).forEach(item => {
        const art = item.title || item.gloveType || item.article;
        if (item.customSizes && item.customSizes.length > 0) {
          item.customSizes.forEach(cs => {
            recordArticle(art, cs.size, Number(item.rate) || 0, {
              date: ordDate,
              orderNo: order.orderNo || '',
              customerName: order.customerName || '',
              source: 'Customer Order'
            });
          });
        } else {
          recordArticle(art, item.size, Number(item.rate) || 0, {
            date: ordDate,
            orderNo: order.orderNo || '',
            customerName: order.customerName || '',
            source: 'Customer Order'
          });
        }
      });
      (order.cuttingArticleSizes || []).forEach(cas => {
        recordArticle(cas.article, cas.size, undefined, {
          date: ordDate,
          orderNo: order.orderNo || '',
          customerName: order.customerName || '',
          source: 'Customer Order'
        });
      });
    });

    // 3. Finished Goods Stock & Article Stock (including zero-balance and delivery history entries)
    (stockManagement || []).forEach(s => {
      const art = s.articleName || s.article;
      recordArticle(art, s.size, Number(s.rate) || 0, {
        date: s.updatedAt,
        source: 'Stock Management'
      });
    });
    (articleStock || []).forEach(a => {
      recordArticle(a.articleName);
      (a.cuttingHistory || []).forEach(h => {
        if (h.receiveId && deletedCuttingIdSet.has(h.receiveId)) return;
        const linkedOrd = h.orderId ? orders.find(o => o.id === h.orderId) : undefined;
        recordArticle(h.article || a.articleName, h.size, undefined, {
          date: h.date,
          orderNo: h.orderNo || linkedOrd?.orderNo || '',
          customerName: h.customerName || linkedOrd?.customerName || '',
          source: 'Stock Receipt'
        });
      });
      (a.deliveryHistory || []).forEach(h => {
        if (h.deliveryId && deletedDeliveryIdSet.has(h.deliveryId)) return;
        recordArticle(a.articleName, undefined, undefined, {
          date: h.date,
          orderNo: h.orderNo || '',
          customerName: h.customerName || '',
          source: 'Stock Out'
        });
      });
    });

    // 4. Cutting Entries, Cutting Transactions & Cuttings (ALL types & quantities, including 0)
    (cuttingEntries || []).forEach(e => {
      if (e.isDeleted || e.isExtraTransferCredit || deletedCuttingIdSet.has(e.id)) return;
      if (e.orderId && deletedOrderIdSet.has(e.orderId)) return;
      const linkedOrd = e.orderId ? orders.find(o => o.id === e.orderId) : undefined;
      recordArticle(e.articleTitle || e.article, e.sizeName || e.size, Number(e.rate) || 0, {
        date: e.date || e.createdAt,
        orderNo: e.orderNo || linkedOrd?.orderNo || '',
        customerName: e.customerName || linkedOrd?.customerName || '',
        source: `Cutting (${e.type || 'ENTRY'})`
      });
    });
    (cuttingTransactions || []).forEach(tx => {
      if (tx.isDeleted || tx.isExtraTransferCredit || deletedCuttingIdSet.has(tx.id)) return;
      if (tx.orderId && deletedOrderIdSet.has(tx.orderId)) return;
      const linkedOrd = tx.orderId ? orders.find(o => o.id === tx.orderId) : undefined;
      recordArticle(tx.articleTitle || tx.article, tx.sizeName || tx.size, Number(tx.rate) || 0, {
        date: tx.date || tx.createdAt,
        orderNo: tx.orderNo || linkedOrd?.orderNo || '',
        customerName: tx.customerName || linkedOrd?.customerName || '',
        source: `Cutting (${tx.type || 'TX'})`
      });
    });
    (cuttings || []).forEach(c => {
      if (deletedCuttingIdSet.has(c.id)) return;
      if (c.orderId && deletedOrderIdSet.has(c.orderId)) return;
      const linkedOrd = c.orderId ? orders.find(o => o.id === c.orderId) : undefined;
      recordArticle(c.gloveType, c.size, Number(c.rate) || 0, {
        date: c.receivedDate || c.date || c.createdAt,
        orderNo: c.orderNo || linkedOrd?.orderNo || '',
        customerName: linkedOrd?.customerName || '',
        source: 'Cutting'
      });
    });

    // 5. Stitching Orders & Stitching History
    (stitchingOrders || []).forEach(s => {
      if (s.orderId && deletedOrderIdSet.has(s.orderId)) return;
      const linkedOrd = s.orderId ? orders.find(o => o.id === s.orderId) : undefined;
      recordArticle(s.article, s.size, Number(s.rate) || 0, {
        date: s.issueDate || s.createdAt,
        orderNo: s.orderNo || linkedOrd?.orderNo || '',
        customerName: s.customerName || linkedOrd?.customerName || '',
        source: 'Stitching'
      });
    });
    (stitchingHistory || []).forEach(h => {
      recordArticle(h.article, undefined, Number((h as { rate?: number }).rate) || 0, {
        date: h.date || h.createdAt,
        orderNo: h.orderNo || '',
        customerName: h.customerName || '',
        source: 'Stitching History'
      });
    });

    // 6. Stock Ledger & Stock Out Deliveries
    (stockLedger || []).forEach(l => {
      if (l.orderId && deletedOrderIdSet.has(l.orderId)) return;
      if (l.referenceId && deletedCuttingIdSet.has(l.referenceId)) return;
      const linkedOrd = l.orderId ? orders.find(o => o.id === l.orderId) : undefined;
      recordArticle(l.productName, undefined, undefined, {
        date: l.date || l.createdAt,
        orderNo: l.orderNo || linkedOrd?.orderNo || '',
        customerName: linkedOrd?.customerName || '',
        source: l.type === 'out' ? 'Stock Out' : 'Stock In'
      });
    });
    (deliveryHistory || []).forEach(d => {
      if (deletedDeliveryIdSet.has(d.id)) return;
      if (d.orderId && deletedOrderIdSet.has(d.orderId)) return;
      if (d.customerOrderId && deletedOrderIdSet.has(d.customerOrderId)) return;
      const linkedOrd = (d.orderId || d.customerOrderId)
        ? orders.find(o => o.id === (d.orderId || d.customerOrderId))
        : undefined;
      recordArticle(d.article, d.size, Number(d.rate) || 0, {
        date: d.deliveryDate || d.date || d.createdAt,
        orderNo: d.orderNo || linkedOrd?.orderNo || '',
        customerName: d.customerName || d.partyName || linkedOrd?.customerName || '',
        source: 'Stock Out Delivery'
      });
    });

    const result: DistinctArticleStock[] = [];

    articleMap.forEach(({ displayName, sizes, sampleRate, lastOrderNo, lastCustomerName, lastUsedSource }) => {
      const inHistory = getStockInHistory(displayName);
      const outHistory = getStockOutHistory(displayName);

      const totalIn = Math.max(0, inHistory.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0));
      const totalOut = outHistory.reduce((sum, item) => sum + Math.abs(Number(item.quantity) || 0), 0);
      const availableStock = totalIn - totalOut;

      let unitRate = sampleRate || 0;
      if (!unitRate) {
        const matchingStock = stockManagement.find(s => (s.article || s.articleName || '').trim().toLowerCase() === displayName.toLowerCase());
        if (matchingStock && matchingStock.rate) unitRate = Number(matchingStock.rate);
      }
      if (!unitRate) {
        const matchingProduct = products.find(p => p.gloveName.trim().toLowerCase() === displayName.toLowerCase());
        if (matchingProduct) unitRate = matchingProduct.salePrice || matchingProduct.purchasePrice || 0;
      }
      if (!unitRate) unitRate = 450;

      const stockValue = availableStock * unitRate;

      const latestOutOrderNo = outHistory[0]?.orderNo || '';
      const latestOutCustomer = outHistory[0]?.customerName || '';
      const latestInOrderNo = inHistory[0]?.orderNo && inHistory[0]?.orderNo !== '-' ? inHistory[0]?.orderNo : '';
      const latestInCustomer = inHistory[0]?.customerName && !inHistory[0]?.customerName.toLowerCase().includes('stock')
        ? inHistory[0]?.customerName
        : '';

      result.push({
        articleName: displayName,
        totalIn,
        totalOut,
        availableStock,
        unitRate,
        stockValue,
        sizes: Array.from(sizes).filter(Boolean),
        lastReceivedDate: inHistory[0]?.date,
        lastDeliveredDate: outHistory[0]?.date,
        lastOrderNo: lastOrderNo || latestOutOrderNo || latestInOrderNo || undefined,
        lastCustomerName: lastCustomerName || latestOutCustomer || latestInCustomer || undefined,
        lastUsedSource: lastUsedSource || undefined
      });
    });

    // Strict alphabetical sort (A-Z) with zero-balance articles kept inline
    return result.sort((a, b) => a.articleName.localeCompare(b.articleName, undefined, { sensitivity: 'base' }));
  };

  const formatSizeDisplay = (raw?: string): string => {
    const cleaned = String(raw || '').trim().replace(/^size\s+/i, '').trim();
    return cleaned || 'Standard';
  };

  const splitCanonicalSizes = (raw?: string): string[] => {
    const rawStr = String(raw || '').trim();
    if (!rawStr) return ['Standard'];
    const parts = rawStr
      .split(/[,/&]+/)
      .map(part => formatSizeDisplay(part))
      .filter(Boolean);
    if (parts.length === 0) return ['Standard'];
    const seen = new Set<string>();
    const unique: string[] = [];
    parts.forEach(p => {
      const k = p.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        unique.push(p);
      }
    });
    return unique;
  };

  const resolvePrimarySize = (raw?: string): string => {
    const parts = splitCanonicalSizes(raw);
    return parts[0] || 'Standard';
  };

  const normalizeSizeKey = (raw?: string): string => {
    return resolvePrimarySize(raw).toLowerCase();
  };

  const getArticleSizeBreakdown = (articleName: string): ArticleSizeStockSummary[] => {
    if (!articleName) return [];
    const targetArtNorm = articleName.trim().toLowerCase();
    const inHistory = getStockInHistory(articleName);
    const outHistory = getStockOutHistory(articleName);

    const sizeMap = new Map<string, { display: string; totalIn: number; totalOut: number }>();

    const ensureSize = (rawSize?: string) => {
      const display = resolvePrimarySize(rawSize);
      const key = display.toLowerCase();
      if (!sizeMap.has(key)) {
        sizeMap.set(key, { display, totalIn: 0, totalOut: 0 });
      }
      return sizeMap.get(key)!;
    };

    // 1. Collect sizes from orders (items & cuttingArticleSizes)
    (orders || []).forEach(ord => {
      if (deletedOrderIdSet.has(ord.id)) return;
      (ord.items || []).forEach(itm => {
        const itmArt = (itm.title || itm.gloveType || itm.article || '').trim().toLowerCase();
        if (itmArt !== targetArtNorm) return;
        extractOrderItemSizesNormalized(itm).forEach(cs => {
          splitCanonicalSizes(cs.size).forEach(sz => ensureSize(sz));
        });
      });
      (ord.cuttingArticleSizes || []).forEach(cas => {
        if ((cas.article || '').trim().toLowerCase() === targetArtNorm) {
          splitCanonicalSizes(cas.size).forEach(sz => ensureSize(sz));
        }
      });
    });

    // 2. Collect sizes from master & stock_management & products
    articlesMaster.forEach(a => {
      if (a.articleName.trim().toLowerCase() === targetArtNorm) {
        (a.sizes || []).forEach(s => {
          if (s.sizeName) splitCanonicalSizes(s.sizeName).forEach(sz => ensureSize(sz));
        });
      }
    });
    stockManagement.forEach(s => {
      if ((s.article || s.articleName || '').trim().toLowerCase() === targetArtNorm && s.size) {
        splitCanonicalSizes(s.size).forEach(sz => ensureSize(sz));
      }
    });
    products.forEach(p => {
      if ((p.gloveName || '').trim().toLowerCase() === targetArtNorm && p.size) {
        splitCanonicalSizes(p.size).forEach(sz => ensureSize(sz));
      }
    });

    // 3. Accumulate IN & OUT strictly from history (Single Source of Truth)
    inHistory.forEach(item => {
      const rec = ensureSize(item.size);
      rec.totalIn += Number(item.quantity) || 0;
    });
    outHistory.forEach(item => {
      const rec = ensureSize(item.size);
      rec.totalOut += Math.abs(Number(item.quantity) || 0);
    });

    return Array.from(sizeMap.values())
      .map(v => {
        const safeIn = Math.max(0, v.totalIn);
        return {
          articleName: articleName.trim(),
          size: v.display,
          totalIn: safeIn,
          totalOut: v.totalOut,
          balance: safeIn - v.totalOut
        };
      })
      .sort((a, b) => a.size.localeCompare(b.size, undefined, { numeric: true, sensitivity: 'base' }));
  };

  const getSizeDetailHistory = (
    articleName: string,
    sizeName: string
  ): {
    totalIn: number;
    totalOut: number;
    balance: number;
    inEntries: SizeLedgerEntry[];
    outEntries: SizeLedgerEntry[];
  } => {
    const targetArtNorm = articleName.trim().toLowerCase();
    const targetSizeKey = normalizeSizeKey(sizeName);
    const inItems = getStockInHistory(articleName).filter(i => normalizeSizeKey(i.size) === targetSizeKey);
    const outItems = getStockOutHistory(articleName).filter(o => normalizeSizeKey(o.size) === targetSizeKey);

    const chronological: Array<SizeLedgerEntry & { sortKey: string; balanceDelta: number }> = [];

    inItems.forEach(i => {
      const hasOrder = Boolean(i.orderNo && i.orderNo !== '-');
      const isDirectNoOrder = !hasOrder && !i.isCompanyStockFromCutterDelete;
      const rawQty = Number(i.quantity) || 0;
      const isReturn = rawQty < 0 || (i.rawEntry as any)?.type === 'RETURN';
      const qtyVal = Math.abs(rawQty);
      chronological.push({
        id: i.id,
        direction: isReturn ? 'OUT' : 'IN',
        entryCategory: isReturn ? 'STOCK_OUT' : (hasOrder ? 'RECEIVE' : 'STOCK_IN'),
        date: i.date || '',
        typeLabel: isReturn
          ? 'CUTTING RETURN'
          : i.isCompanyStockFromCutterDelete
            ? 'Factory Stock'
            : (hasOrder ? 'RECEIVE' : 'STOCK IN'),
        orderNo: i.orderNo || '-',
        orderId: i.orderId,
        customerName: i.customerName || 'Direct Stock IN - No Order',
        cutterOrSender: i.deletedCutterDisplay || i.cutterName || i.source || 'Cutting Master',
        qty: qtyVal,
        balanceAfter: 0,
        balanceDelta: isReturn ? -qtyVal : qtyVal,
        notes: i.notes,
        isDirectNoOrder,
        isCompanyStockFromCutterDelete: i.isCompanyStockFromCutterDelete,
        deletedCutterDisplay: i.deletedCutterDisplay,
        rawEntry: i.rawEntry || i,
        sortKey: `${i.date || ''}__0__${i.id}`
      });
    });

    // Include Extra Cutting Transfers as audit rows without disturbing physical stock balance
    (extraCuttingTransfers || []).forEach(tr => {
      if ((tr.article || '').trim().toLowerCase() !== targetArtNorm) return;
      if (normalizeSizeKey(tr.size) !== targetSizeKey) return;
      const qtyVal = Math.abs(Number(tr.qty) || 0);
      if (qtyVal <= 0) return;
      chronological.push({
        id: `xtr-${tr.id}`,
        direction: 'IN',
        entryCategory: 'EXTRA_TRANSFER',
        date: tr.date || '',
        typeLabel: 'EXTRA TRANSFER',
        orderNo: `${tr.sourceOrderNo} → ${tr.targetOrderNo}`,
        orderId: tr.targetOrderId,
        customerName: `${tr.sourceCustomerName} → ${tr.targetCustomerName}`,
        cutterOrSender: `Ref: ${tr.sourceOrderNo} to ${tr.targetOrderNo}`,
        qty: qtyVal,
        balanceAfter: 0,
        balanceDelta: 0,
        notes: tr.logMessage,
        rawEntry: tr,
        sortKey: `${tr.date || ''}__05__${tr.id}`
      });
    });

    outItems.forEach(o => {
      const qtyVal = Math.abs(Number(o.quantity) || 0);
      chronological.push({
        id: o.id,
        direction: 'OUT',
        entryCategory: 'STOCK_OUT',
        date: o.date || '',
        typeLabel: o.isExtraSale
          ? 'STOCK OUT (Extra Sold)'
          : (o.isExtraDeliveryConfirmed ? 'STOCK OUT (Extra)' : 'STOCK OUT'),
        orderNo: o.orderNo || '-',
        orderId: (o.rawEntry as any)?.orderId,
        customerName: o.customerName || 'Direct Delivery',
        cutterOrSender: (o.rawEntry as any)?.gatePassNo || (o.rawEntry as any)?.billNo || '-',
        qty: qtyVal,
        balanceAfter: 0,
        balanceDelta: -qtyVal,
        notes: o.notes,
        rawEntry: o.rawEntry || o,
        sortKey: `${o.date || ''}__1__${o.id}`
      });
    });

    chronological.sort((a, b) => safeStringCompare(a.sortKey, b.sortKey));
    let running = 0;
    chronological.forEach(row => {
      running += row.balanceDelta;
      row.balanceAfter = running;
    });

    const totalIn = Math.max(0, inItems.reduce((s, i) => s + (Number(i.quantity) || 0), 0));
    const totalOut = outItems.reduce((s, o) => s + Math.abs(Number(o.quantity) || 0), 0);

    const reversed = [...chronological].reverse();
    return {
      totalIn,
      totalOut,
      balance: totalIn - totalOut,
      inEntries: reversed.filter(r => r.direction === 'IN'),
      outEntries: reversed.filter(r => r.direction === 'OUT')
    };
  };

  const restoreFromRecycleBin = async (id: string): Promise<void> => {
    const item = recycleBin.find(r => r.id === id);
    if (!item) throw new Error('Recycle Bin item not found.');
    const now = new Date().toISOString();
    const rel = item.relatedRecords || {};
    const orig = item.originalData;

    const batchWriteDocs = async (colName: string, docs: any[]) => {
      if (!db || !Array.isArray(docs) || docs.length === 0) return;
      for (let i = 0; i < docs.length; i += 450) {
        const b = writeBatch(db);
        docs.slice(i, i + 450).forEach(d => {
          if (d?.id) b.set(doc(db!, colName, d.id), stripUndefined(d), { merge: true });
        });
        await b.commit();
      }
    };

    try {
      switch (item.itemType) {
        case 'party': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'parties', orig.id), stripUndefined(orig), { merge: true });
            setParties(prev => [orig, ...prev.filter(p => p.id !== orig.id)]);
          }
          const relOrders: CustomerOrder[] = Array.isArray(rel.orders) ? rel.orders : [];
          if (relOrders.length > 0) {
            await unmarkOrdersDeleted(relOrders.map(o => o.id));
            await batchWriteDocs('customer_orders', relOrders);
            setOrders(prev => [...relOrders, ...prev.filter(o => !relOrders.some(ro => ro.id === o.id))]);
          }
          if (Array.isArray(rel.partyTransactions) && rel.partyTransactions.length > 0) {
            await batchWriteDocs('party_transactions', rel.partyTransactions);
            setPartyTransactions(prev => [...rel.partyTransactions, ...prev.filter(t => !rel.partyTransactions.some((rt: any) => rt.id === t.id))]);
          }
          if (Array.isArray(rel.invoices) && rel.invoices.length > 0) {
            await batchWriteDocs('sales_invoices', rel.invoices);
            setInvoices(prev => [...rel.invoices, ...prev.filter(inv => !rel.invoices.some((ri: any) => ri.id === inv.id))]);
          }
          if (Array.isArray(rel.purchases) && rel.purchases.length > 0) {
            await batchWriteDocs('purchases', rel.purchases);
            setPurchases(prev => [...rel.purchases, ...prev.filter(p => !rel.purchases.some((rp: any) => rp.id === p.id))]);
          }
          if (Array.isArray(rel.orderCompanies) && rel.orderCompanies.length > 0) {
            await batchWriteDocs('order_companies', rel.orderCompanies);
            setOrderCompanies(prev => [...rel.orderCompanies, ...prev.filter(c => !rel.orderCompanies.some((rc: any) => rc.id === c.id))]);
          }
          break;
        }
        case 'staff': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'staff', orig.id), stripUndefined(orig), { merge: true });
            setStaff(prev => [orig, ...prev.filter(s => s.id !== orig.id)]);
          }
          if (Array.isArray(rel.staffLedger) && rel.staffLedger.length > 0) {
            await batchWriteDocs('staff_ledger', rel.staffLedger);
            setStaffLedger(prev => [...rel.staffLedger, ...prev]);
          }
          if (Array.isArray(rel.attendance) && rel.attendance.length > 0) {
            await batchWriteDocs('attendance', rel.attendance);
            setAttendance(prev => [...rel.attendance, ...prev]);
          }
          break;
        }
        case 'erp_user': {
          if (orig?.id) {
            const restoredUser: ErpUserAccount = {
              ...orig,
              updatedAt: now
            };
            if (db) {
              await rawSetDoc(rawDoc(db, 'erp_users', orig.id), stripUndefined(restoredUser), { merge: true });
            }
            setRawErpUsers(prev => upsertById(prev, restoredUser));
          }
          break;
        }
        case 'product': {
          if (orig?.gloveName) await unmarkDeletedArticle(orig.gloveName);
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'products', orig.id), stripUndefined(orig), { merge: true });
            setProducts(prev => [orig, ...prev.filter(p => p.id !== orig.id)]);
          }
          break;
        }
        case 'order_size_row': {
          if (orig?.id) {
            const restoredOrder = { ...orig, updatedAt: now };
            if (db) await setDoc(doc(db, 'customer_orders', orig.id), stripUndefined(restoredOrder), { merge: true });
            setOrders(prev => prev.map(o => (o.id === orig.id ? restoredOrder : o)));
          }
          break;
        }
        case 'order': {
          if (orig?.id) {
            await unmarkOrdersDeleted([orig.id]);
            const cutIds = [
              ...(rel.cuttingEntries || []).map((c: any) => c.id),
              ...(rel.cuttingTransactions || []).map((c: any) => c.id),
              ...(rel.cuttings || []).map((c: any) => c.id)
            ].filter(Boolean);
            const delIds = (rel.deliveryHistory || []).map((d: any) => d.id).filter(Boolean);
            await unmarkCuttingIdsDeleted(cutIds);
            await unmarkDeliveriesDeleted(delIds);

            if (db) await setDoc(doc(db, 'customer_orders', orig.id), stripUndefined(orig), { merge: true });
            setOrders(prev => [orig, ...prev.filter(o => o.id !== orig.id)]);
            if (rel.cuttingEntries?.length) {
              await batchWriteDocs('cuttingEntries', rel.cuttingEntries);
              setCuttingEntries(prev => [...rel.cuttingEntries, ...prev.filter(e => !rel.cuttingEntries.some((re: any) => re.id === e.id))]);
            }
            if (rel.cuttingTransactions?.length) {
              await batchWriteDocs('cutting_transactions', rel.cuttingTransactions);
              setCuttingTransactions(prev => [...rel.cuttingTransactions, ...prev.filter(t => !rel.cuttingTransactions.some((rt: any) => rt.id === t.id))]);
            }
            if (rel.cuttings?.length) {
              await batchWriteDocs('cuttings', rel.cuttings);
              setCuttings(prev => [...rel.cuttings, ...prev.filter(c => !rel.cuttings.some((rc: any) => rc.id === c.id))]);
            }
            if (rel.deliveryHistory?.length) {
              await batchWriteDocs('stock_delivery_history', rel.deliveryHistory);
              setDeliveryHistory(prev => [...rel.deliveryHistory, ...prev.filter(d => !rel.deliveryHistory.some((rd: any) => rd.id === d.id))]);
            }
            if (rel.orderDispatchHistory?.length) {
              await batchWriteDocs('order_dispatch_history', rel.orderDispatchHistory);
              setOrderDispatchHistory(prev => [...rel.orderDispatchHistory, ...prev.filter(h => !rel.orderDispatchHistory.some((rh: any) => rh.id === h.id))]);
            }
            if (rel.stitchingOrders?.length) {
              await batchWriteDocs('stitching_orders', rel.stitchingOrders);
              setStitchingOrders(prev => [...rel.stitchingOrders, ...prev.filter(s => !rel.stitchingOrders.some((rs: any) => rs.id === s.id))]);
            }
            if (rel.stitchingHistory?.length) {
              await batchWriteDocs('stitching_history', rel.stitchingHistory);
              setStitchingHistory(prev => [...rel.stitchingHistory, ...prev.filter(h => !rel.stitchingHistory.some((rh: any) => rh.id === h.id))]);
            }
            if (rel.stitcherKhataTransactions?.length) {
              await batchWriteDocs('stitcher_khata_transactions', rel.stitcherKhataTransactions);
              setStitcherKhataTransactions(prev => [...rel.stitcherKhataTransactions, ...prev.filter(k => !rel.stitcherKhataTransactions.some((rk: any) => rk.id === k.id))]);
            }
            if (rel.stockLedger?.length) {
              await batchWriteDocs('stock_ledger', rel.stockLedger);
              setStockLedger(prev => [...rel.stockLedger, ...prev.filter(s => !rel.stockLedger.some((rs: any) => rs.id === s.id))]);
            }
            await resyncStockFromHistory(undefined, { silent: true });
          }
          break;
        }
        case 'order_company': {
          const compNorm = String(orig?.normalizedName || orig?.name || '').trim().toLowerCase();
          if (compNorm && db) {
            await deleteDoc(doc(db, 'deleted_order_companies', encodeURIComponent(compNorm))).catch(() => {});
          }
          setDeletedCompanyNorms(prev => prev.filter(n => n !== compNorm));
          if (Array.isArray(rel.orderCompanies) && rel.orderCompanies.length > 0) {
            await batchWriteDocs('order_companies', rel.orderCompanies);
            setOrderCompanies(prev => [...rel.orderCompanies, ...prev]);
          }
          if (Array.isArray(rel.parties) && rel.parties.length > 0) {
            await batchWriteDocs('parties', rel.parties);
            setParties(prev => [...rel.parties, ...prev]);
          }
          if (Array.isArray(rel.orders) && rel.orders.length > 0) {
            await unmarkOrdersDeleted(rel.orders.map((o: any) => o.id));
            await batchWriteDocs('customer_orders', rel.orders);
            setOrders(prev => [...rel.orders, ...prev]);
          }
          break;
        }
        case 'article': {
          const artName = orig?.articleName || '';
          if (artName) await unmarkDeletedArticle(artName);
          if (rel.articlesMaster?.length) {
            await batchWriteDocs('articles_master', rel.articlesMaster);
            setArticlesMaster(prev => [...rel.articlesMaster, ...prev]);
          }
          if (rel.products?.length) {
            await batchWriteDocs('products', rel.products);
            setProducts(prev => [...rel.products, ...prev]);
          }
          if (rel.stockManagement?.length) {
            await batchWriteDocs('stock_management', rel.stockManagement);
            setStockManagement(prev => [...rel.stockManagement, ...prev]);
          }
          if (rel.articleStock?.length) {
            await batchWriteDocs('article_stock', rel.articleStock);
            setArticleStock(prev => [...rel.articleStock, ...prev]);
          }
          if (rel.stockLedger?.length) {
            await batchWriteDocs('stock_ledger', rel.stockLedger);
            setStockLedger(prev => [...rel.stockLedger, ...prev]);
          }
          if (artName) await resyncStockFromHistory([artName], { silent: true });
          break;
        }
        case 'cutting_entry':
        case 'cutting_return':
        case 'stock_in': {
          if (orig?.id) {
            await unmarkCuttingIdsDeleted([orig.id]);
            if (orig.cutterId || orig.pairs !== undefined) {
              if (db) await setDoc(doc(db, 'cuttingEntries', orig.id), stripUndefined({ ...orig, isDeleted: false }), { merge: true });
              setCuttingEntries(prev => [orig, ...prev.filter(e => e.id !== orig.id)]);
            }
            await resyncStockFromHistory(orig.article || orig.articleTitle || orig.articleName ? [orig.article || orig.articleTitle || orig.articleName] : undefined, { silent: true });
          }
          break;
        }
        case 'stock_out':
        case 'delivery_pass': {
          const dels: DeliveryHistoryEntry[] = Array.isArray(orig) ? orig : (orig?.id ? [orig] : []);
          if (dels.length > 0) {
            await unmarkDeliveriesDeleted(dels.map(d => d.id));
            await batchWriteDocs('stock_delivery_history', dels);
            setDeliveryHistory(prev => [...dels, ...prev.filter(d => !dels.some(rd => rd.id === d.id))]);
            if (rel.orderDispatchHistory?.length) {
              await batchWriteDocs('order_dispatch_history', rel.orderDispatchHistory);
              setOrderDispatchHistory(prev => [...rel.orderDispatchHistory, ...prev]);
            }
            const touchedArts = Array.from(new Set(dels.map(d => d.article).filter(Boolean)));
            await resyncStockFromHistory(touchedArts.length ? touchedArts : undefined, { silent: true });
          }
          break;
        }
        case 'clear_stock_out': {
          const dels: DeliveryHistoryEntry[] = rel.deliveryHistory || [];
          await unmarkDeliveriesDeleted(dels.map(d => d.id));
          await batchWriteDocs('stock_delivery_history', dels);
          setDeliveryHistory(prev => [...dels, ...prev]);
          if (rel.orderDispatchHistory?.length) {
            await batchWriteDocs('order_dispatch_history', rel.orderDispatchHistory);
            setOrderDispatchHistory(prev => [...rel.orderDispatchHistory, ...prev]);
          }
          if (rel.stockLedger?.length) {
            await batchWriteDocs('stock_ledger', rel.stockLedger);
            setStockLedger(prev => [...rel.stockLedger, ...prev]);
          }
          await resyncStockFromHistory(undefined, { silent: true });
          break;
        }
        case 'cutter': {
          const cutterObj: Cutter | undefined = orig?.cutter;
          if (cutterObj?.id) {
            if (db) await setDoc(doc(db, 'cutters', cutterObj.id), stripUndefined(cutterObj), { merge: true });
            setCutters(prev => {
              const filtered = prev.filter(c => c.id !== cutterObj.id);
              return [...filtered, cutterObj];
            });
          }
          const rEntries: CuttingEntry[] = (rel.cuttingEntries || []).map((e: any) => ({
            ...e,
            hideInOrder: false,
            hideInStock: false,
            isCompanyStockFromCutterDelete: false,
            deletedCutterDisplay: undefined,
            isDeleted: false
          }));
          const rTxs: CuttingTransaction[] = (rel.cuttingTransactions || []).map((t: any) => ({
            ...t,
            hideInOrder: false,
            hideInStock: false,
            isCompanyStockFromCutterDelete: false,
            deletedCutterDisplay: undefined,
            isDeleted: false
          }));
          const allCutIds = [...rEntries.map(e => e.id), ...rTxs.map(t => t.id), ...(rel.cuttings || []).map((c: any) => c.id)].filter(Boolean);
          await unmarkCuttingIdsDeleted(allCutIds);
          if (rEntries.length > 0) {
            if (db) {
              for (let i = 0; i < rEntries.length; i += 450) {
                const b = writeBatch(db);
                rEntries.slice(i, i + 450).forEach(e => {
                  b.set(doc(db!, 'cuttingEntries', e.id), stripUndefined({
                    ...e,
                    deletedCutterDisplay: deleteField(),
                    hideInOrder: false,
                    hideInStock: false,
                    isCompanyStockFromCutterDelete: false
                  }), { merge: true });
                });
                await b.commit();
              }
            }
            setCuttingEntries(prev => [...rEntries, ...prev.filter(e => !rEntries.some(re => re.id === e.id))]);
          }
          if (rTxs.length > 0) {
            if (db) {
              for (let i = 0; i < rTxs.length; i += 450) {
                const b = writeBatch(db);
                rTxs.slice(i, i + 450).forEach(t => {
                  b.set(doc(db!, 'cutting_transactions', t.id), stripUndefined({
                    ...t,
                    deletedCutterDisplay: deleteField(),
                    hideInOrder: false,
                    hideInStock: false,
                    isCompanyStockFromCutterDelete: false
                  }), { merge: true });
                });
                await b.commit();
              }
            }
            setCuttingTransactions(prev => [...rTxs, ...prev.filter(t => !rTxs.some(rt => rt.id === t.id))]);
          }
          if (rel.cuttings?.length) {
            await batchWriteDocs('cuttings', rel.cuttings);
            setCuttings(prev => [...rel.cuttings, ...prev]);
          }
          if (rel.nasimPayments?.length) {
            await batchWriteDocs('nasim_ledger_payments', rel.nasimPayments);
          }
          await resyncStockFromHistory(undefined, { silent: true });
          break;
        }
        case 'nasim_payment': {
          if (orig?.id && db) {
            await setDoc(doc(db, 'nasim_ledger_payments', orig.id), stripUndefined(orig), { merge: true });
          }
          break;
        }
        case 'stitcher': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'stitchers', orig.id), stripUndefined(orig), { merge: true });
            setStitchers(prev => [orig, ...prev.filter(s => s.id !== orig.id)]);
          }
          break;
        }
        case 'stitching_history': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'stitching_history', orig.id), stripUndefined(orig), { merge: true });
            setStitchingHistory(prev => [orig, ...prev.filter(h => h.id !== orig.id)]);
          }
          if (rel.stitchingOrders?.length) {
            await batchWriteDocs('stitching_orders', rel.stitchingOrders);
            setStitchingOrders(prev => [...rel.stitchingOrders, ...prev.filter(so => !rel.stitchingOrders.some((rso: any) => rso.id === so.id))]);
          }
          if (rel.stitcherKhataTransactions?.length) {
            await batchWriteDocs('stitcher_khata_transactions', rel.stitcherKhataTransactions);
            setStitcherKhataTransactions(prev => [...rel.stitcherKhataTransactions, ...prev.filter(k => !rel.stitcherKhataTransactions.some((rk: any) => rk.id === k.id))]);
          }
          break;
        }
        case 'stitcher_khata': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'stitcher_khata_transactions', orig.id), stripUndefined(orig), { merge: true });
            setStitcherKhataTransactions(prev => [orig, ...prev.filter(k => k.id !== orig.id)]);
          }
          if (rel.stitchingOrders?.length) {
            await batchWriteDocs('stitching_orders', rel.stitchingOrders);
            setStitchingOrders(prev => prev.map(so => rel.stitchingOrders.find((rso: any) => rso.id === so.id) || so));
          }
          break;
        }
        case 'expense': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'expenses', orig.id), stripUndefined(orig), { merge: true });
            setExpenses(prev => [orig, ...prev.filter(e => e.id !== orig.id)]);
          }
          if (rel.cashbook?.length) {
            await batchWriteDocs('cashbook', rel.cashbook);
            setCashbook(prev => [...rel.cashbook, ...prev]);
          }
          break;
        }
        case 'cashbook': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'cashbook', orig.id), stripUndefined(orig), { merge: true });
            setCashbook(prev => [orig, ...prev.filter(c => c.id !== orig.id)]);
          }
          break;
        }
        case 'stitching_cashbook': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'stitching_cashbook', orig.id), stripUndefined(orig), { merge: true });
          }
          break;
        }
        case 'purchase': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'purchases', orig.id), stripUndefined(orig), { merge: true });
            setPurchases(prev => [orig, ...prev.filter(p => p.id !== orig.id)]);
            const matNorm = (orig.material || '').trim().toLowerCase();
            setRawMaterials(prev =>
              prev.map(r => {
                if ((r.material || '').trim().toLowerCase() !== matNorm) return r;
                const nextRm = {
                  ...r,
                  currentStock: (r.currentStock || 0) + (orig.qty || 0),
                  updatedAt: now
                };
                void syncFirestoreDoc('raw_materials', r.id, nextRm);
                return nextRm;
              })
            );
          }
          if (rel.cashbook?.length) {
            await batchWriteDocs('cashbook', rel.cashbook);
            setCashbook(prev => [...rel.cashbook, ...prev.filter(c => !rel.cashbook.some((rc: any) => rc.id === c.id))]);
          }
          if (rel.partyTransactions?.length) {
            await batchWriteDocs('party_transactions', rel.partyTransactions);
            setPartyTransactions(prev => [...rel.partyTransactions, ...prev.filter(pt => !rel.partyTransactions.some((rpt: any) => rpt.id === pt.id))]);
          }
          break;
        }
        case 'purchase_order': {
          if (orig?.id) {
            if (db) await setDoc(doc(db, 'purchase_orders', orig.id), stripUndefined({ ...orig, isDeleted: false }), { merge: true });
            setPurchaseOrders(prev => [orig, ...prev.filter(p => p.id !== orig.id)]);
          }
          break;
        }
      }

      // Remove restored item from Recycle Bin
      setRecycleBin(prev => {
        const next = prev.filter(r => r.id !== id);
        writeRecycleBinToStorage(next);
        return next;
      });
      if (db) {
        await deleteDoc(doc(db, 'recycle_bin', id)).catch(() => {});
      }
      showToast('Restored from Recycle Bin successfully!');
    } catch (err) {
      console.error('Error restoring item from Recycle Bin:', err);
      showToast('Failed to restore item from Recycle Bin.', 'error');
      throw err;
    }
  };

  const getCompanyStats = (): CompanyOrderStats[] => {
    const nameMap = new Map<string, string>();

    orders.forEach(o => {
      const name = (o.customerName || '').trim();
      if (name) nameMap.set(name.toLowerCase(), name);
    });

    parties.filter(p => p.type === 'customer').forEach(p => {
      const name = (p.name || '').trim();
      const norm = name.toLowerCase();
      if (name && !nameMap.has(norm) && !deletedCompanyNormsRef.current.has(norm)) {
        nameMap.set(norm, name);
      }
    });

    orderCompanies.forEach(c => {
      const name = (c.name || '').trim();
      if (name && !nameMap.has(name.toLowerCase())) nameMap.set(name.toLowerCase(), name);
    });

    const companyRecordsByNorm = new Map<string, OrderCompany>();
    orderCompanies.forEach(c => {
      const norm = (c.normalizedName || c.name || '').trim().toLowerCase();
      if (norm) companyRecordsByNorm.set(norm, c);
    });

    const partiesByNorm = new Map<string, Party>();
    parties.filter(p => p.type === 'customer').forEach(p => {
      const norm = (p.name || '').trim().toLowerCase();
      if (norm) partiesByNorm.set(norm, p);
    });

    const result: CompanyOrderStats[] = Array.from(nameMap.entries()).map(([norm, displayName]) => {
      const existingComp = companyRecordsByNorm.get(norm);
      const party = partiesByNorm.get(norm);

      const comp: OrderCompany = existingComp || {
        id: `comp-${norm}`,
        name: displayName,
        normalizedName: norm,
        contactPerson: party?.name || displayName,
        phone: party?.phone || '',
        address: party?.address || '',
        notes: '',
        status: 'active',
        isCompleted: false,
        createdAt: new Date().toISOString()
      };

      const allOrders = orders
        .filter(o => !deletedOrderIdSet.has(o.id) && (o.customerName || '').trim().toLowerCase() === norm)
        .sort((a, b) => safeStringCompare(b.orderDate || b.createdAt, a.orderDate || a.createdAt));

      const activeOrders = allOrders.filter(o => o.status !== 'Completed');
      const completedOrders = allOrders.filter(o => o.status === 'Completed');

      const totalPairsLifetime = allOrders.reduce((sum, o) => {
        return sum + (Number(o.originalTotalPairs) || Number(o.totalPairs) || Number(o.totalQty) || 0);
      }, 0);

      // Single Source of Truth: sum deduplicated Net Delivered per company order (with Return Inward subtracted)
      const totalDeliveredPairs = allOrders.reduce((sum, o) => {
        return (
          sum +
          getDeliveredQty({
            order: o,
            deliveryHistory,
            orderDispatchHistory,
            deletedDeliveryIds: deletedDeliveryIdSet
          })
        );
      }, 0);
      const totalRemainingPairs = Math.max(0, totalPairsLifetime - totalDeliveredPairs);
      const lastOrderDate = allOrders[0]?.orderDate || allOrders[0]?.createdAt || '';
      const isCompleted = comp.isCompleted === true || (allOrders.length > 0 && activeOrders.length === 0 && totalRemainingPairs === 0);

      return {
        company: comp,
        name: comp.name || displayName,
        normalizedName: norm,
        totalOrdersCount: allOrders.length,
        activeOrdersCount: activeOrders.length,
        completedOrdersCount: completedOrders.length,
        totalPairsLifetime,
        totalDeliveredPairs,
        totalRemainingPairs,
        lastOrderDate,
        isCompleted,
        activeOrders,
        completedOrders,
        allOrders
      };
    });

    return result.sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
      return safeStringCompare(b.lastOrderDate, a.lastOrderDate) || a.name.localeCompare(b.name);
    });
  };

  const upsertOrderCompany = async (company: Partial<OrderCompany> & { name: string }): Promise<void> => {
    const rawName = company.name.trim();
    const norm = rawName.toLowerCase();
    if (!norm) return;

    const existing = orderCompanies.find(c => (c.normalizedName || c.name || '').trim().toLowerCase() === norm);
    const id = existing?.id || company.id || `comp-${norm}`;

    const updated: OrderCompany = {
      ...(existing || {}),
      ...company,
      id,
      name: rawName,
      normalizedName: norm,
      createdAt: existing?.createdAt || company.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (db) {
      try {
        await setDoc(doc(db, 'order_companies', id), updated);
        if (deletedCompanyNormsRef.current.has(norm)) {
          await deleteDoc(doc(db, 'deleted_order_companies', encodeURIComponent(norm))).catch(() => {});
        }
      } catch (err) {
        console.error('Error saving order_company to Firestore:', err);
      }
    }

    setDeletedCompanyNorms(prev => prev.filter(n => n !== norm));
    setOrderCompanies(prev => {
      const idx = prev.findIndex(c => (c.normalizedName || c.name || '').trim().toLowerCase() === norm);
      let list = [...prev];
      if (idx >= 0) {
        list[idx] = updated;
      } else {
        list.push(updated);
      }
      return list;
    });

    showToast(`Customer "${rawName}" saved.`);
  };

  const updateCompanyAndSyncOrders = async (oldName: string, updates: Partial<OrderCompany>): Promise<void> => {
    const oldNorm = oldName.trim().toLowerCase();
    const newName = (updates.name || oldName).trim();
    const newNorm = newName.toLowerCase();

    await upsertOrderCompany({
      ...updates,
      name: newName,
      normalizedName: newNorm
    });

    if (newNorm !== oldNorm) {
      const matchingOrders = orders.filter(o => (o.customerName || '').trim().toLowerCase() === oldNorm);
      if (db && matchingOrders.length > 0) {
        try {
          const batch = writeBatch(db);
          matchingOrders.forEach(o => {
            batch.update(doc(db, 'customer_orders', o.id), { customerName: newName, updatedAt: new Date().toISOString() });
          });
          await batch.commit();
        } catch (err) {
          console.error('Error syncing order company names to Firestore:', err);
        }
      }

      setOrders(prev => prev.map(o => {
        if ((o.customerName || '').trim().toLowerCase() === oldNorm) {
          return { ...o, customerName: newName, updatedAt: new Date().toISOString() };
        }
        return o;
      }));

      setDeliveryHistory(prev => prev.map(d => {
        if ((d.customerName || '').trim().toLowerCase() === oldNorm) {
          return { ...d, customerName: newName };
        }
        return d;
      }));
    }

    showToast(`Customer details updated.`);
  };

  const toggleCompanyComplete = async (companyName: string, isCompleted: boolean): Promise<void> => {
    const norm = companyName.trim().toLowerCase();
    const existing = orderCompanies.find(c => (c.normalizedName || c.name || '').trim().toLowerCase() === norm);
    const id = existing?.id || `comp-${norm}`;

    const updated: OrderCompany = {
      ...(existing || {
        id,
        name: companyName,
        normalizedName: norm,
        createdAt: new Date().toISOString()
      }),
      isCompleted,
      status: isCompleted ? 'completed' : 'active',
      updatedAt: new Date().toISOString()
    };

    if (db) {
      try {
        await setDoc(doc(db, 'order_companies', id), updated);
      } catch (err) {
        console.error('Error toggling company completion in Firestore:', err);
      }
    }

    setOrderCompanies(prev => {
      const idx = prev.findIndex(c => (c.normalizedName || c.name || '').trim().toLowerCase() === norm);
      let list = [...prev];
      if (idx >= 0) {
        list[idx] = updated;
      } else {
        list.push(updated);
      }
      return list;
    });

    showToast(isCompleted ? `Marked "${companyName}" as Completed.` : `Restored "${companyName}" to Active.`);
  };

  const deleteOrderCompany = async (
    companyName: string,
    deleteOrders: boolean,
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ): Promise<void> => {
    assertCanDelete();
    const norm = companyName.trim().toLowerCase();
    if (!norm) return;

    if (!opts?.skipRecycleBin) {
      const matchingOrdersSnapshot = deleteOrders
        ? orders.filter(o => (o.customerName || '').trim().toLowerCase() === norm)
        : [];
      const matchingCompsSnapshot = orderCompanies.filter(
        c => (c.normalizedName || c.name || '').trim().toLowerCase() === norm
      );
      const matchingPartiesSnapshot = parties.filter(
        p => p.type === 'customer' && (p.name || '').trim().toLowerCase() === norm
      );
      await archiveToRecycleBin({
        whatWasDeleted: `Customer: ${companyName.trim()}${deleteOrders ? ` (+ ${matchingOrdersSnapshot.length} orders)` : ''}`,
        module: 'Customer Orders',
        itemType: 'order_company',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: { name: companyName.trim(), normalizedName: norm },
        relatedRecords: {
          orderCompanies: matchingCompsSnapshot,
          parties: matchingPartiesSnapshot,
          orders: matchingOrdersSnapshot
        }
      });
    }

    // 1. If confirmed to delete orders too, permanently cascade-delete all orders for this company
    if (deleteOrders) {
      const matchingOrderIds = new Set<string>(
        orders
          .filter(o => (o.customerName || '').trim().toLowerCase() === norm)
          .map(o => o.id)
      );
      if (db) {
        try {
          const ordSnap = await getDocs(collection(db, 'customer_orders'));
          ordSnap.docs.forEach(d => {
            const cName = String(d.data()?.customerName || '').trim().toLowerCase();
            if (cName === norm) matchingOrderIds.add(d.id);
          });
        } catch (err) {
          console.error('Error querying orders for company delete:', err);
        }
      }
      for (const ordId of matchingOrderIds) {
        await deleteCustomerOrder(ordId, { skipRecycleBin: true });
      }
    }

    // 2. Permanently delete company document(s) from Firestore order_companies
    const deletedCompIds = new Set<string>();
    const deletedPartyIds = new Set<string>();
    let needsCompanyBlocklist = false;

    if (db) {
      try {
        const [compSnap, partySnap, ptxSnap, invSnap, purSnap] = await Promise.all([
          getDocs(collection(db, 'order_companies')),
          getDocs(collection(db, 'parties')),
          getDocs(collection(db, 'party_transactions')),
          getDocs(collection(db, 'sales_invoices')),
          getDocs(collection(db, 'purchases'))
        ]);

        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

        compSnap.docs.forEach(d => {
          const data = d.data();
          const cNorm = String(data.normalizedName || data.name || '').trim().toLowerCase();
          if (cNorm === norm || d.id === `comp-${norm}`) {
            deletedCompIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'order_companies', d.id)));
          }
        });

        // If a matching customer party exists with zero financial ledger entries, permanently delete it too
        // so test companies cannot reappear on reload; otherwise exclude it from By Companies directory.
        partySnap.docs.forEach(pDoc => {
          const pData = pDoc.data();
          const pNorm = String(pData.name || '').trim().toLowerCase();
          if (pData.type === 'customer' && pNorm === norm) {
            const hasPtx = ptxSnap.docs.some(d => d.data()?.partyId === pDoc.id || String(d.data()?.partyName || '').trim().toLowerCase() === norm);
            const hasInv = invSnap.docs.some(d => d.data()?.customerId === pDoc.id || String(d.data()?.customerName || '').trim().toLowerCase() === norm);
            const hasPur = purSnap.docs.some(d => d.data()?.supplierId === pDoc.id || String(d.data()?.supplierName || '').trim().toLowerCase() === norm);
            if (!hasPtx && !hasInv && !hasPur) {
              deletedPartyIds.add(pDoc.id);
              ops.push(b => b.delete(doc(db!, 'parties', pDoc.id)));
            } else {
              needsCompanyBlocklist = true;
            }
          }
        });

        if (needsCompanyBlocklist) {
          const blockDocId = encodeURIComponent(norm);
          ops.push(b => b.set(doc(db!, 'deleted_order_companies', blockDocId), {
            normalizedName: norm,
            name: companyName.trim(),
            deletedAt: new Date().toISOString()
          }));
        }

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      } catch (err) {
        console.error('Error permanently deleting company from Firestore:', err);
        throw err;
      }
    }

    // 3. Immediate local state updates (instant UI + KPI refresh without page reload)
    setOrderCompanies(prev =>
      prev.filter(c => {
        const cNorm = (c.normalizedName || c.name || '').trim().toLowerCase();
        return cNorm !== norm && !deletedCompIds.has(c.id);
      })
    );
    if (deletedPartyIds.size > 0) {
      setParties(prev => prev.filter(p => !deletedPartyIds.has(p.id)));
    }
    if (needsCompanyBlocklist) {
      deletedCompanyNormsRef.current = new Set([...deletedCompanyNormsRef.current, norm]);
      setDeletedCompanyNorms(prev => (prev.includes(norm) ? prev : [...prev, norm]));
    }

    showToast(`Customer "${companyName.trim()}" deleted permanently.`);
  };

  const deleteCuttingTransaction = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    await deleteCuttingEntry(id, opts);
    showToast('Transaction moved to Recycle Bin', 'info');
  };

  const clearCuttingData = async (): Promise<void> => {
    assertCanDelete();
    if (db) {
      try {
        const collections = ['cutters', 'cutting_transactions', 'cuttingEntries', 'cutting_return_totals', 'cuttings', 'nasim_ledger_payments'];
        const snaps = await Promise.all(collections.map(col => getDocs(collection(db!, col))));
        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        snaps.forEach((snap, idx) => {
          const colName = collections[idx];
          snap.docs.forEach(d => {
            ops.push(b => b.delete(doc(db!, colName, d.id)));
          });
        });
        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      } catch (e) {
        console.error('Error clearing cutting data:', e);
        throw e;
      }
    }
    setCutters([]);
    setCuttingTransactions([]);
    setCuttingEntries([]);
    setCuttings([]);
    showToast('All cutting management records permanently deleted');
  };

  const addStitcher = async (data: { name: string; phone?: string; city?: string; perPairRate?: number; stitcherType?: Stitcher['stitcherType']; isActive?: boolean }): Promise<Stitcher> => {
    const now = new Date().toISOString();
    const id = `stitcher-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const stitcher: Stitcher = {
      id,
      name: data.name.trim(),
      phone: data.phone?.trim() || '',
      city: data.city?.trim() || '',
      perPairRate: Number(data.perPairRate) || 0,
      stitcherType: data.stitcherType || 'factory_worker',
      isActive: data.isActive !== false,
      createdAt: now,
      updatedAt: now
    };
    if (!stitcher.name) throw new Error('Enter a stitcher name.');
    if (db) await setDoc(doc(db, 'stitchers', id), stitcher);
    const next = [stitcher, ...stitchers];
    setStitchers(next);
    return stitcher;
  };

  const updateStitcher = async (id: string, updates: { name: string; phone?: string; city?: string; perPairRate?: number; stitcherType?: Stitcher['stitcherType']; isActive?: boolean }): Promise<void> => {
    const current = stitchers.find(item => item.id === id);
    if (!current) throw new Error('Stitcher no longer exists.');
    const updated: Stitcher = {
      ...current,
      name: updates.name.trim(),
      phone: updates.phone?.trim() || '',
      city: updates.city?.trim() || '',
      perPairRate: Number(updates.perPairRate) || 0,
      stitcherType: updates.stitcherType || current.stitcherType || 'factory_worker',
      isActive: updates.isActive ?? current.isActive,
      updatedAt: new Date().toISOString()
    };
    if (!updated.name) throw new Error('Enter a stitcher name.');
    if (db) await updateDoc(doc(db, 'stitchers', id), updated);
    const next = stitchers.map(item => item.id === id ? updated : item);
    setStitchers(next);
    const nextOrders = stitchingOrders.map(order => order.stitcherId === id
      ? { ...order, stitcherName: updated.name, stitcherPhone: updated.phone, updatedAt: updated.updatedAt }
      : order);
    setStitchingOrders(nextOrders);
  };

  const deleteStitcher = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const targetStitcher = stitchers.find(item => item.id === id);
    if (!targetStitcher) throw new Error('Stitcher no longer exists.');
    if (!opts?.skipRecycleBin) {
      await archiveToRecycleBin({
        whatWasDeleted: `Stitcher: ${targetStitcher.name}`,
        module: 'Stitching Management',
        itemType: 'stitcher',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: targetStitcher
      });
    }
    if (db) await deleteDoc(doc(db, 'stitchers', id));
    const next = stitchers.filter(item => item.id !== id);
    setStitchers(next);
  };

  const recentStitchingOpRef = useRef<Map<string, number>>(new Map());
  const isRecentDuplicateStitchingOp = (fingerprint: string, windowMs = 4000): boolean => {
    const nowMs = Date.now();
    const prevMs = recentStitchingOpRef.current.get(fingerprint);
    if (prevMs && nowMs - prevMs < windowMs) return true;
    recentStitchingOpRef.current.set(fingerprint, nowMs);
    if (recentStitchingOpRef.current.size > 100) {
      for (const [k, ts] of recentStitchingOpRef.current.entries()) {
        if (nowMs - ts > 10000) recentStitchingOpRef.current.delete(k);
      }
    }
    return false;
  };
  const withFirestoreTimeout = async <T,>(promise: Promise<T>, ms = 5000): Promise<T | undefined> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<undefined>(resolve => {
          timer = setTimeout(() => resolve(undefined), ms);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const createStitchingOrder = async (
    data: Omit<StitchingOrder, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<StitchingOrder> => {
    const order = data.orderId ? orders.find(item => item.id === data.orderId) : undefined;
    const stitcher = stitchers.find(item => item.id === data.stitcherId);
    if (!stitcher) throw new Error('Select a valid stitcher.');
    const qty = Number(data.qty) || 0;
    const rate = Math.max(0, Number(data.rate) || 0);
    const advancePaid = Math.max(0, Number(data.advancePaid) || 0);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Quantity must be greater than zero.');
    }
    if (advancePaid > 0 && rate > 0 && advancePaid > qty * rate) {
      throw new Error('Advance paid cannot exceed the stitching total.');
    }
    const now = new Date().toISOString();
    const id = `stitch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const resolvedOrderNo = order?.orderNo || (data.orderNo || '').trim() || 'Direct / Stock';
    const resolvedCustomer = order?.customerName || (data.customerName || '').trim() || 'Direct / Stock';
    const resolvedArticle = (data.article || '').trim() || 'General';
    const resolvedSize = (data.size || '').trim();
    const totalAmount = qty * rate;
    const stitchingOrder: StitchingOrder = {
      ...data,
      id,
      groupId: data.groupId || '',
      orderId: order?.id || data.orderId || '',
      orderNo: resolvedOrderNo,
      orderItemId: data.orderItemId || '',
      article: resolvedArticle,
      customerName: resolvedCustomer,
      stitcherId: stitcher.id,
      stitcherName: stitcher.name,
      stitcherPhone: stitcher.phone || '',
      size: resolvedSize,
      qty,
      rate,
      advancePaid,
      totalAmount,
      remainingBalance: Math.max(0, totalAmount - advancePaid),
      createdAt: now,
      updatedAt: now
    };
    const workTx: StitcherKhataTransaction = {
      id: `${id}-work`,
      stitcherId: stitcher.id,
      stitcherName: stitcher.name,
      orderId: order?.id || '',
      stitchingOrderId: id,
      type: 'WORK',
      date: data.issueDate,
      amount: totalAmount,
      qty,
      rate,
      description: `Stitching issued: ${resolvedArticle}${resolvedOrderNo !== 'Direct / Stock' ? ` (${resolvedOrderNo})` : ''}`,
      createdAt: now
    };
    const historyEntry: StitchingHistoryEntry = {
      id: `${id}-issue`,
      groupId: data.groupId || '',
      stitchingOrderId: id,
      orderId: order?.id || '',
      orderNo: resolvedOrderNo,
      stitcherId: stitcher.id,
      stitcherName: stitcher.name,
      customerName: resolvedCustomer,
      article: resolvedArticle,
      size: resolvedSize,
      type: 'ISSUE',
      date: data.issueDate,
      quantity: qty,
      rate,
      amount: totalAmount,
      remarks: data.remarks?.trim() || '',
      createdAt: now
    };
    const transactions = [workTx];
    if (advancePaid > 0) {
      transactions.push({
        id: `${id}-advance`,
        stitcherId: stitcher.id,
        stitcherName: stitcher.name,
        orderId: order?.id || '',
        stitchingOrderId: id,
        type: 'ADVANCE',
        date: data.issueDate,
        amount: advancePaid,
        description: `Advance paid${resolvedOrderNo !== 'Direct / Stock' ? ` for ${resolvedOrderNo}` : ''}`,
        createdAt: now
      });
    }
    setStitchingOrders(prev => [stitchingOrder, ...prev]);
    setStitcherKhataTransactions(prev => [...transactions, ...prev]);
    setStitchingHistory(prev => [historyEntry, ...prev]);
    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stitching_orders', id), stripUndefined(stitchingOrder));
      batch.set(doc(db, 'stitching_history', historyEntry.id), stripUndefined(historyEntry));
      transactions.forEach(tx => batch.set(doc(db, 'stitcher_khata_transactions', tx.id), stripUndefined(tx)));
      await withFirestoreTimeout(batch.commit());
    }
    return stitchingOrder;
  };

  const updateStitchingOrderStatus = async (id: string, status: StitchingOrderStatus): Promise<void> => {
    const existing = stitchingOrders.find(item => item.id === id);
    if (!existing) throw new Error('Stitching order not found.');
    if (existing.status === status) return;
    const now = new Date().toISOString();
    const updated = { ...existing, status, updatedAt: now };
    const historyEntry: StitchingHistoryEntry = {
      id: `stitch-history-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stitchingOrderId: existing.id,
      orderId: existing.orderId,
      orderNo: existing.orderNo,
      stitcherId: existing.stitcherId,
      stitcherName: existing.stitcherName,
      customerName: existing.customerName,
      article: existing.article,
      size: existing.size || '',
      type: 'STATUS',
      date: now.slice(0, 10),
      quantity: existing.receivedQuantity || existing.qty,
      rate: existing.rate,
      amount: existing.totalAmount,
      status,
      remarks: `Status changed to ${status}`,
      createdAt: now
    };
    setStitchingOrders(prev => prev.map(item => item.id === id ? updated : item));
    setStitchingHistory(prev => [historyEntry, ...prev]);
    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stitching_orders', id), stripUndefined(updated), { merge: true });
      batch.set(doc(db, 'stitching_history', historyEntry.id), stripUndefined(historyEntry));
      await withFirestoreTimeout(batch.commit());
    }
  };

  const receiveStitchingOrder = async (data: {
    stitchingOrderId?: string;
    stitcherId?: string;
    orderId?: string;
    groupId?: string;
    article?: string;
    size?: string;
    date: string;
    receivedQuantity: number;
    lossQuantity?: number;
    rate?: number;
    remarks?: string;
  }): Promise<StitchingHistoryEntry> => {
    const current = data.stitchingOrderId
      ? stitchingOrders.find(item => item.id === data.stitchingOrderId)
      : undefined;
    const stitcher = stitchers.find(item => item.id === (data.stitcherId || current?.stitcherId));
    if (!stitcher) throw new Error('Select a valid stitcher.');
    const receivedQty = Number(data.receivedQuantity) || 0;
    const lossQty = Math.max(0, Number(data.lossQuantity) || 0);
    if (!Number.isFinite(receivedQty) || receivedQty <= 0) {
      throw new Error('Received quantity must be greater than zero.');
    }
    const resolvedArticle = (data.article || '').trim() || current?.article || 'General';
    const resolvedSize = (data.size || '').trim() || current?.size || '';
    const opKey = `REC|${stitcher.id}|${data.date}|${resolvedArticle}|${resolvedSize}|${receivedQty}|${data.groupId || ''}`;
    if (isRecentDuplicateStitchingOp(opKey)) {
      throw new Error('Duplicate receive prevented. Entry already saved.');
    }
    const linkedCustomerOrder = data.orderId
      ? orders.find(o => o.id === data.orderId)
      : current?.orderId
        ? orders.find(o => o.id === current.orderId)
        : undefined;
    const rate = data.rate !== undefined && Number.isFinite(Number(data.rate))
      ? Math.max(0, Number(data.rate))
      : Math.max(0, Number(current?.rate) || 0);
    const now = new Date().toISOString();
    const resolvedOrderNo = linkedCustomerOrder?.orderNo || current?.orderNo || 'Direct / Stock';
    const resolvedCustomer = linkedCustomerOrder?.customerName || current?.customerName || 'Direct / Stock';

    let updatedOrder: StitchingOrder | undefined;
    if (current) {
      const nextReceived = (current.receivedQuantity || 0) + receivedQty;
      const nextLoss = (current.lossQuantity || 0) + lossQty;
      updatedOrder = {
        ...current,
        receivedQuantity: nextReceived,
        lossQuantity: nextLoss,
        receivedDate: data.date,
        status: nextReceived + nextLoss >= current.qty ? 'Received' : 'In Progress',
        remarks: [current.remarks, data.remarks?.trim()].filter(Boolean).join(' | '),
        updatedAt: now
      };
    }

    const historyEntry: StitchingHistoryEntry = {
      id: `stitch-history-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      groupId: data.groupId || '',
      stitchingOrderId: current?.id || '',
      orderId: linkedCustomerOrder?.id || current?.orderId || '',
      orderNo: resolvedOrderNo,
      stitcherId: stitcher.id,
      stitcherName: stitcher.name,
      customerName: resolvedCustomer,
      article: resolvedArticle,
      size: resolvedSize,
      type: 'RECEIVE',
      date: data.date,
      quantity: receivedQty,
      lossQuantity: lossQty,
      rate,
      amount: receivedQty * rate,
      remarks: data.remarks?.trim() || '',
      createdAt: now
    };
    if (updatedOrder) {
      setStitchingOrders(prev => prev.map(item => item.id === updatedOrder!.id ? updatedOrder! : item));
    }
    setStitchingHistory(prev => [historyEntry, ...prev]);
    if (db) {
      const batch = writeBatch(db);
      if (updatedOrder) {
        batch.set(doc(db, 'stitching_orders', updatedOrder.id), stripUndefined({
          receivedQuantity: updatedOrder.receivedQuantity,
          lossQuantity: updatedOrder.lossQuantity,
          receivedDate: updatedOrder.receivedDate,
          status: updatedOrder.status,
          remarks: updatedOrder.remarks || '',
          updatedAt: now
        }), { merge: true });
      }
      batch.set(doc(db, 'stitching_history', historyEntry.id), stripUndefined(historyEntry));
      await withFirestoreTimeout(batch.commit());
    }
    return historyEntry;
  };

  const returnStitchingOrder = async (data: {
    stitcherId: string;
    linkedReceiveId?: string;
    groupId?: string;
    date: string;
    quantity: number;
    rate?: number;
    article?: string;
    size?: string;
    returnReason?: string;
    remarks?: string;
  }): Promise<StitchingHistoryEntry> => {
    const stitcher = stitchers.find(item => item.id === data.stitcherId);
    if (!stitcher) throw new Error('Select a valid stitcher.');
    const qty = Number(data.quantity) || 0;
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Return quantity must be greater than zero.');
    }
    const linkedReceive = data.linkedReceiveId
      ? stitchingHistory.find(entry => entry.id === data.linkedReceiveId && entry.type === 'RECEIVE')
      : undefined;
    const resolvedArticle = (data.article || '').trim() || linkedReceive?.article || 'General';
    const resolvedSize = (data.size || '').trim() || linkedReceive?.size || '';
    const opKey = `RET|${stitcher.id}|${data.date}|${resolvedArticle}|${resolvedSize}|${qty}|${linkedReceive?.id || ''}|${data.groupId || ''}`;
    if (isRecentDuplicateStitchingOp(opKey)) {
      throw new Error('Duplicate return prevented. Return already saved.');
    }
    if (linkedReceive) {
      const alreadyReturned = stitchingHistory
        .filter(entry => entry.type === 'RETURN' && entry.linkedReceiveId === linkedReceive.id)
        .reduce((sum, entry) => sum + (Number(entry.quantity) || 0), 0);
      const available = Math.max(0, (Number(linkedReceive.quantity) || 0) - alreadyReturned);
      if (qty > available) {
        throw new Error(`Cannot return more than ${available} pairs remaining on that Receive entry.`);
      }
    }
    const rate = data.rate !== undefined && Number.isFinite(Number(data.rate))
      ? Math.max(0, Number(data.rate))
      : 0;
    const now = new Date().toISOString();
    const linkedOrder = linkedReceive?.stitchingOrderId
      ? stitchingOrders.find(item => item.id === linkedReceive.stitchingOrderId)
      : undefined;

    const historyEntry: StitchingHistoryEntry = {
      id: `stitch-return-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      groupId: data.groupId || '',
      stitchingOrderId: linkedReceive?.stitchingOrderId || '',
      orderId: linkedReceive?.orderId || '',
      orderNo: linkedReceive?.orderNo || 'Direct / Stock',
      stitcherId: stitcher.id,
      stitcherName: stitcher.name,
      customerName: linkedReceive?.customerName || 'Direct / Stock',
      article: resolvedArticle,
      size: resolvedSize,
      type: 'RETURN',
      date: data.date,
      quantity: qty,
      rate,
      amount: qty * rate,
      linkedReceiveId: linkedReceive?.id || '',
      linkedReceiveLabel: linkedReceive
        ? `Receive ${linkedReceive.quantity} pairs · ${linkedReceive.article || 'General'} · ${linkedReceive.date}`
        : '',
      returnReason: (data.returnReason || 'Damage').trim(),
      remarks: data.remarks?.trim() || '',
      createdAt: now
    };

    const updatedOrder = linkedOrder
      ? {
          ...linkedOrder,
          returnedQuantity: (linkedOrder.returnedQuantity || 0) + qty,
          updatedAt: now
        }
      : undefined;

    if (updatedOrder) {
      setStitchingOrders(prev => prev.map(item => item.id === updatedOrder.id ? updatedOrder : item));
    }
    setStitchingHistory(prev => [historyEntry, ...prev]);
    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stitching_history', historyEntry.id), stripUndefined(historyEntry));
      if (updatedOrder) {
        batch.set(doc(db, 'stitching_orders', updatedOrder.id), stripUndefined({
          returnedQuantity: updatedOrder.returnedQuantity,
          updatedAt: now
        }), { merge: true });
      }
      await withFirestoreTimeout(batch.commit());
    }
    return historyEntry;
  };

  const updateStitchingHistoryEntry = async (
    id: string,
    updates: Pick<StitchingHistoryEntry, 'date' | 'quantity' | 'rate' | 'article' | 'remarks'> & { size?: string; returnReason?: string }
  ): Promise<void> => {
    const current = stitchingHistory.find(entry => entry.id === id);
    if (!current) throw new Error('Stitching ledger entry no longer exists.');
    if (current.type === 'STATUS') throw new Error('Status audit entries cannot be edited.');
    const qty = Number(updates.quantity) || 0;
    const rate = Math.max(0, Number(updates.rate) || 0);
    if (!updates.date || !Number.isFinite(qty) || qty <= 0) {
      throw new Error('Enter a valid date and quantity greater than zero.');
    }
    const order = current.stitchingOrderId
      ? stitchingOrders.find(item => item.id === current.stitchingOrderId)
      : undefined;

    const now = new Date().toISOString();
    const resolvedArticle = (updates.article || '').trim() || current.article || 'General';
    const updatedEntry: StitchingHistoryEntry = {
      ...current,
      date: updates.date,
      quantity: qty,
      rate,
      article: resolvedArticle,
      size: updates.size !== undefined ? updates.size.trim() : current.size,
      returnReason: updates.returnReason !== undefined ? updates.returnReason.trim() : current.returnReason,
      remarks: updates.remarks?.trim() || '',
      amount: qty * rate,
      updatedAt: now
    };
    let updatedOrder: StitchingOrder | undefined;
    let updatedTransactions = stitcherKhataTransactions;

    if (order) {
      if (current.type === 'ISSUE') {
        updatedOrder = {
          ...order,
          issueDate: updates.date,
          article: resolvedArticle,
          size: updatedEntry.size || order.size,
          qty,
          rate,
          totalAmount: qty * rate,
          remainingBalance: Math.max(0, qty * rate - order.advancePaid),
          remarks: updates.remarks?.trim() || '',
          updatedAt: now
        };
        updatedTransactions = stitcherKhataTransactions.map(tx => tx.stitchingOrderId === order.id && tx.type === 'WORK'
          ? { ...tx, date: updates.date, qty, rate, amount: updatedOrder!.totalAmount, description: `Stitching work: ${updatedOrder!.article} (${order.orderNo})` }
          : tx);
      } else if (current.type === 'RECEIVE') {
        const otherReceipts = stitchingHistory
          .filter(entry => entry.stitchingOrderId === order.id && entry.type === 'RECEIVE' && entry.id !== current.id)
          .reduce((sum, entry) => sum + entry.quantity, 0);
        const receivedQuantity = otherReceipts + qty;
        const latestReceipt = [...stitchingHistory.filter(entry => entry.stitchingOrderId === order.id && entry.type === 'RECEIVE' && entry.id !== current.id), updatedEntry]
          .sort((a, b) => safeStringCompare(b.date, a.date))[0];
        updatedOrder = {
          ...order,
          article: resolvedArticle,
          receivedQuantity,
          receivedDate: latestReceipt?.date,
          status: receivedQuantity + (order.lossQuantity || 0) >= order.qty ? 'Received' : order.status === 'Received' ? 'In Progress' : order.status,
          updatedAt: now
        };
      } else if (current.type === 'RETURN') {
        const otherReturns = stitchingHistory
          .filter(entry => entry.stitchingOrderId === order.id && entry.type === 'RETURN' && entry.id !== current.id)
          .reduce((sum, entry) => sum + entry.quantity, 0);
        updatedOrder = {
          ...order,
          returnedQuantity: otherReturns + qty,
          updatedAt: now
        };
      }
    }

    setStitchingHistory(prev => prev.map(entry => entry.id === id ? updatedEntry : entry));
    if (updatedOrder) {
      setStitchingOrders(prev => prev.map(item => item.id === updatedOrder!.id ? updatedOrder! : item));
    }
    setStitcherKhataTransactions(updatedTransactions);

    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stitching_history', id), stripUndefined(updatedEntry), { merge: true });
      if (updatedOrder) batch.set(doc(db, 'stitching_orders', updatedOrder.id), stripUndefined(updatedOrder), { merge: true });
      if (order) {
        updatedTransactions.filter(tx => tx.stitchingOrderId === order.id && tx.type === 'WORK').forEach(tx => {
          batch.set(doc(db, 'stitcher_khata_transactions', tx.id), stripUndefined(tx), { merge: true });
        });
      }
      await withFirestoreTimeout(batch.commit());
    }
  };

  const deleteStitchingHistoryEntry = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const entry = stitchingHistory.find(item => item.id === id);
    const fallbackOrder = !entry ? stitchingOrders.find(item => item.id === id) : undefined;
    if (!entry && !fallbackOrder) throw new Error('Stitching ledger entry no longer exists.');
    if (entry?.type === 'STATUS') throw new Error('Status audit entries cannot be deleted.');

    const order = entry
      ? (entry.stitchingOrderId ? stitchingOrders.find(item => item.id === entry.stitchingOrderId) : undefined)
      : fallbackOrder;

    const now = new Date().toISOString();
    const targetEntryId = entry?.id;
    const nextHistory: StitchingHistoryEntry[] = targetEntryId
      ? stitchingHistory.filter(item => item.id !== targetEntryId)
      : [...stitchingHistory];

    const childHistoryToDetach = order
      ? stitchingHistory.filter(item => item.id !== targetEntryId && item.stitchingOrderId === order.id)
      : [];
    const linkedKhataToDelete = order && (!entry || entry.type === 'ISSUE')
      ? stitcherKhataTransactions.filter(item => item.stitchingOrderId === order.id)
      : [];
    let updatedOrder: StitchingOrder | undefined;

    if (entry && entry.type === 'RECEIVE') {
      if (order) {
        const receivedQuantity = Math.max(0, (order.receivedQuantity || 0) - entry.quantity);
        const lossQuantity = Math.max(0, (order.lossQuantity || 0) - (entry.lossQuantity || 0));
        const remainingReceipts = nextHistory.filter(item => item.stitchingOrderId === order.id && item.type === 'RECEIVE');
        const latestReceipt = remainingReceipts.sort((a, b) => safeStringCompare(b.date, a.date))[0];
        updatedOrder = {
          ...order,
          receivedQuantity,
          lossQuantity,
          receivedDate: latestReceipt?.date,
          status: receivedQuantity + lossQuantity >= order.qty ? 'Received' : 'In Progress',
          updatedAt: now
        };
      }
    } else if (entry && entry.type === 'RETURN') {
      if (order) {
        const returnedQuantity = Math.max(0, (order.returnedQuantity || 0) - entry.quantity);
        updatedOrder = {
          ...order,
          returnedQuantity,
          updatedAt: now
        };
      }
    }

    // Update UI state with functional updaters so sequential bulk deletes never overwrite prior deletions
    setStitchingHistory(prev => {
      let updated = targetEntryId ? prev.filter(item => item.id !== targetEntryId) : [...prev];
      if ((!entry || entry.type === 'ISSUE') && order) {
        updated = updated.map(item =>
          item.stitchingOrderId === order.id ? { ...item, stitchingOrderId: '' } : item
        );
      }
      return updated;
    });
    if ((!entry || entry.type === 'ISSUE') && order) {
      setStitchingOrders(prev => prev.filter(item => item.id !== order.id));
      setStitcherKhataTransactions(prev => prev.filter(item => item.stitchingOrderId !== order.id));
    } else if (updatedOrder) {
      setStitchingOrders(prev => prev.map(item => item.id === updatedOrder!.id ? updatedOrder! : item));
    }

    if (!opts?.skipRecycleBin) {
      const targetSummary = entry
        ? `Stitching ${entry.type}: ${entry.quantity} pairs ${entry.article} (${entry.stitcherName})`
        : `Stitching Order: ${fallbackOrder!.qty} pairs ${fallbackOrder!.article} (${fallbackOrder!.stitcherName})`;
      void withFirestoreTimeout(
        archiveToRecycleBin({
          whatWasDeleted: targetSummary,
          module: 'Stitching Management',
          itemType: 'stitching_history',
          deletedBy: 'Admin',
          reason: opts?.reason,
          originalData: entry || fallbackOrder,
          relatedRecords: order ? {
            stitchingOrders: [order],
            stitcherKhataTransactions: linkedKhataToDelete
          } : undefined
        })
      ).catch(err => console.error('Recycle bin archive warning (stitching):', err));
    }

    if (db) {
      try {
        const batch = writeBatch(db);
        if (targetEntryId) {
          batch.delete(doc(db, 'stitching_history', targetEntryId));
          batch.delete(rawDoc(db, 'stitching_history', targetEntryId));
        }
        if (!entry || entry.type === 'ISSUE') {
          if (order) {
            batch.delete(doc(db, 'stitching_orders', order.id));
            batch.delete(rawDoc(db, 'stitching_orders', order.id));
            linkedKhataToDelete.forEach(item => {
              batch.delete(doc(db!, 'stitcher_khata_transactions', item.id));
              batch.delete(rawDoc(db!, 'stitcher_khata_transactions', item.id));
            });
            childHistoryToDetach.forEach(item => {
              batch.set(doc(db!, 'stitching_history', item.id), { stitchingOrderId: '' }, { merge: true });
            });
          }
        } else if (updatedOrder) {
          batch.set(doc(db, 'stitching_orders', updatedOrder.id), stripUndefined(updatedOrder), { merge: true });
        }
        await withFirestoreTimeout(batch.commit());
      } catch (err) {
        console.error('Firestore stitching delete sync warning:', err);
      }
    }
  };

  const bulkDeleteStitchingHistoryEntries = async (
    ids: string[],
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ): Promise<number> => {
    assertCanDelete();
    const idSet = new Set(ids.filter(Boolean));
    if (idSet.size === 0) return 0;

    const targetEntries = stitchingHistory.filter(item => idSet.has(item.id) && item.type !== 'STATUS');
    const unmatchedOrderIds = new Set(
      ids.filter(id => !stitchingHistory.some(h => h.id === id) && stitchingOrders.some(o => o.id === id))
    );
    const issueOrderIdsToDelete = new Set<string>([
      ...targetEntries.filter(e => e.type === 'ISSUE' && e.stitchingOrderId).map(e => e.stitchingOrderId),
      ...Array.from(unmatchedOrderIds)
    ]);

    const affectedOrders = new Map<string, StitchingOrder>();
    stitchingOrders.forEach(order => {
      if (issueOrderIdsToDelete.has(order.id)) return;
      const relatedDeletes = targetEntries.filter(e => e.stitchingOrderId === order.id);
      if (relatedDeletes.length === 0) return;

      let receivedQuantity = order.receivedQuantity || 0;
      let lossQuantity = order.lossQuantity || 0;
      let returnedQuantity = order.returnedQuantity || 0;
      relatedDeletes.forEach(e => {
        if (e.type === 'RECEIVE') {
          receivedQuantity = Math.max(0, receivedQuantity - e.quantity);
          lossQuantity = Math.max(0, lossQuantity - (e.lossQuantity || 0));
        } else if (e.type === 'RETURN') {
          returnedQuantity = Math.max(0, returnedQuantity - e.quantity);
        }
      });
      const remainingReceipts = stitchingHistory
        .filter(item => !idSet.has(item.id) && item.stitchingOrderId === order.id && item.type === 'RECEIVE')
        .sort((a, b) => safeStringCompare(b.date, a.date));
      affectedOrders.set(order.id, {
        ...order,
        receivedQuantity,
        lossQuantity,
        returnedQuantity,
        receivedDate: remainingReceipts[0]?.date,
        status: receivedQuantity + lossQuantity >= order.qty ? 'Received' : 'In Progress',
        updatedAt: new Date().toISOString()
      });
    });

    const khataIdsToDelete = new Set(
      stitcherKhataTransactions
        .filter(tx => tx.stitchingOrderId && issueOrderIdsToDelete.has(tx.stitchingOrderId))
        .map(tx => tx.id)
    );

    setStitchingHistory(prev =>
      prev
        .filter(item => !idSet.has(item.id))
        .map(item =>
          item.stitchingOrderId && issueOrderIdsToDelete.has(item.stitchingOrderId)
            ? { ...item, stitchingOrderId: '' }
            : item
        )
    );
    setStitchingOrders(prev =>
      prev
        .filter(order => !issueOrderIdsToDelete.has(order.id))
        .map(order => affectedOrders.get(order.id) || order)
    );
    if (khataIdsToDelete.size > 0) {
      setStitcherKhataTransactions(prev => prev.filter(tx => !khataIdsToDelete.has(tx.id)));
    }

    if (!opts?.skipRecycleBin) {
      for (const entry of targetEntries) {
        void withFirestoreTimeout(
          archiveToRecycleBin({
            whatWasDeleted: `Stitching ${entry.type}: ${entry.quantity} pairs ${entry.article} (${entry.stitcherName})`,
            module: 'Stitching Management',
            itemType: 'stitching_history',
            deletedBy: 'Admin',
            reason: opts?.reason,
            originalData: entry
          })
        ).catch(err => console.error('Recycle bin archive warning (stitching bulk):', err));
      }
    }

    if (db) {
      try {
        const batch = writeBatch(db);
        targetEntries.forEach(entry => {
          batch.delete(doc(db!, 'stitching_history', entry.id));
          batch.delete(rawDoc(db!, 'stitching_history', entry.id));
        });
        issueOrderIdsToDelete.forEach(orderId => {
          batch.delete(doc(db!, 'stitching_orders', orderId));
          batch.delete(rawDoc(db!, 'stitching_orders', orderId));
        });
        khataIdsToDelete.forEach(khataId => {
          batch.delete(doc(db!, 'stitcher_khata_transactions', khataId));
          batch.delete(rawDoc(db!, 'stitcher_khata_transactions', khataId));
        });
        stitchingHistory.forEach(item => {
          if (!idSet.has(item.id) && item.stitchingOrderId && issueOrderIdsToDelete.has(item.stitchingOrderId)) {
            batch.set(doc(db!, 'stitching_history', item.id), { stitchingOrderId: '' }, { merge: true });
          }
        });
        affectedOrders.forEach(updatedOrder => {
          batch.set(doc(db!, 'stitching_orders', updatedOrder.id), stripUndefined(updatedOrder), { merge: true });
        });
        await withFirestoreTimeout(batch.commit());
      } catch (err) {
        console.error('Firestore stitching bulk delete sync warning:', err);
      }
    }

    return targetEntries.length + unmatchedOrderIds.size;
  };

  const addStitcherKhataPayment = async (data: {
    stitcherId: string;
    stitchingOrderId?: string;
    type: 'ADVANCE' | 'PAYMENT_RETURN';
    date: string;
    amount: number;
    description: string;
  }): Promise<StitcherKhataTransaction> => {
    const stitcher = stitchers.find(item => item.id === data.stitcherId);
    if (!stitcher) throw new Error('Select a valid stitcher.');
    if (!Number.isFinite(data.amount) || data.amount <= 0) throw new Error('Payment amount must be greater than zero.');
    const now = new Date().toISOString();
    const id = `stitcher-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tx: StitcherKhataTransaction = {
      ...data,
      id,
      stitcherName: stitcher.name,
      amount: Number(data.amount),
      description: data.description.trim() || (data.type === 'ADVANCE' ? 'Advance paid' : 'Payment returned'),
      createdAt: now
    };
    const linkedOrder = data.stitchingOrderId
      ? stitchingOrders.find(item => item.id === data.stitchingOrderId && item.stitcherId === stitcher.id)
      : undefined;
    const updatedOrder = linkedOrder ? (() => {
      const nextAdv = Math.max(0, (linkedOrder.advancePaid || 0) + (data.type === 'ADVANCE' ? tx.amount : -tx.amount));
      return {
        ...linkedOrder,
        advancePaid: nextAdv,
        remainingBalance: Math.max(0, (linkedOrder.totalAmount || 0) - nextAdv),
        updatedAt: now
      };
    })() : undefined;

    const nextTransactions = [tx, ...stitcherKhataTransactions];
    setStitcherKhataTransactions(nextTransactions);
    if (updatedOrder) {
      setStitchingOrders(stitchingOrders.map(item => item.id === updatedOrder.id ? updatedOrder : item));
    }
    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stitcher_khata_transactions', id), stripUndefined(tx));
      if (updatedOrder) {
        batch.set(doc(db, 'stitching_orders', updatedOrder.id), stripUndefined({
          advancePaid: updatedOrder.advancePaid,
          remainingBalance: updatedOrder.remainingBalance,
          updatedAt: now
        }), { merge: true });
      }
      await withFirestoreTimeout(batch.commit());
    }
    return tx;
  };

  const updateStitcherKhataPayment = async (
    id: string,
    updates: Pick<StitcherKhataTransaction, 'type' | 'date' | 'amount' | 'description'>
  ): Promise<void> => {
    const current = stitcherKhataTransactions.find(item => item.id === id);
    if (!current) throw new Error('Stitcher payment entry no longer exists.');
    if (!updates.date || !Number.isFinite(updates.amount) || updates.amount <= 0) {
      throw new Error('Enter a valid date and payment amount greater than zero.');
    }
    const updated: StitcherKhataTransaction = {
      ...current,
      ...updates,
      description: updates.description.trim() || (updates.type === 'ADVANCE' ? 'Advance paid' : 'Payment returned')
    };
    const order = current.stitchingOrderId
      ? stitchingOrders.find(item => item.id === current.stitchingOrderId)
      : undefined;
    let updatedOrder: StitchingOrder | undefined;
    if (order) {
      const previousContribution = current.type === 'ADVANCE' ? current.amount : -current.amount;
      const nextContribution = updates.type === 'ADVANCE' ? updates.amount : -updates.amount;
      const advancePaid = Math.max(0, (order.advancePaid || 0) - previousContribution + nextContribution);
      updatedOrder = {
        ...order,
        advancePaid,
        remainingBalance: Math.max(0, (order.totalAmount || 0) - advancePaid),
        updatedAt: new Date().toISOString()
      };
    }
    setStitcherKhataTransactions(stitcherKhataTransactions.map(item => item.id === id ? updated : item));
    if (updatedOrder) {
      setStitchingOrders(stitchingOrders.map(item => item.id === updatedOrder?.id ? updatedOrder : item));
    }
    if (db) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'stitcher_khata_transactions', id), stripUndefined(updated), { merge: true });
      if (updatedOrder) batch.set(doc(db, 'stitching_orders', updatedOrder.id), stripUndefined(updatedOrder), { merge: true });
      await withFirestoreTimeout(batch.commit());
    }
  };

  const deleteStitcherKhataPayment = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const transaction = stitcherKhataTransactions.find(item => item.id === id);
    if (!transaction || transaction.type === 'WORK') throw new Error('Stitcher payment entry no longer exists.');
    const order = transaction.stitchingOrderId
      ? stitchingOrders.find(item => item.id === transaction.stitchingOrderId)
      : undefined;
    let updatedOrder: StitchingOrder | undefined;
    if (order) {
      const contribution = transaction.type === 'ADVANCE' ? transaction.amount : -transaction.amount;
      const advancePaid = Math.max(0, (order.advancePaid || 0) - contribution);
      updatedOrder = {
        ...order,
        advancePaid,
        remainingBalance: Math.max(0, (order.totalAmount || 0) - advancePaid),
        updatedAt: new Date().toISOString()
      };
    }

    setStitcherKhataTransactions(stitcherKhataTransactions.filter(item => item.id !== id));
    if (updatedOrder) {
      setStitchingOrders(stitchingOrders.map(item => item.id === updatedOrder?.id ? updatedOrder : item));
    }

    if (!opts?.skipRecycleBin) {
      void withFirestoreTimeout(
        archiveToRecycleBin({
          whatWasDeleted: `Stitcher Khata (${transaction.type}): ${transaction.amount} (${transaction.stitcherName})`,
          module: 'Stitching Management',
          itemType: 'stitcher_khata',
          deletedBy: 'Admin',
          reason: opts?.reason,
          originalData: transaction,
          relatedRecords: order ? { stitchingOrders: [order] } : undefined
        })
      ).catch(err => console.error('Recycle bin archive warning (stitcher payment):', err));
    }
    if (db) {
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'stitcher_khata_transactions', id));
        batch.delete(rawDoc(db, 'stitcher_khata_transactions', id));
        if (updatedOrder) batch.set(doc(db, 'stitching_orders', updatedOrder.id), stripUndefined(updatedOrder), { merge: true });
        await withFirestoreTimeout(batch.commit());
      } catch (err) {
        console.error('Firestore stitcher payment delete sync warning:', err);
      }
    }
  };

  // --- 2. CUTTINGS AUTO LOGIC (2 TYPES: Cutting Man vs Cutter Maker) ---
  const createCutting = (data: {
    orderId: string;
    orderItemId: string;
    cuttingType: CuttingType;
    personId: string;
    qty: number;
    rate: number;
    date: string;
    notes?: string;
  }): Cutting => {
    const targetOrder = orders.find(o => o.id === data.orderId);
    const targetItem = targetOrder?.items.find(i => i.id === data.orderItemId);
    if (!targetOrder || !targetItem) {
      throw new Error("Order or item not found");
    }

    const now = new Date().toISOString();
    const id = uniqueId('cut');
    const totalAmount = data.qty * data.rate;

    let personName = '';
    if (data.cuttingType === 'cutting_man') {
      const worker = staff.find(s => s.id === data.personId);
      personName = worker ? `${worker.name} (Factory Worker)` : 'Factory Cutter';

      const slId = uniqueId('sl');
      const slEntry: StaffLedgerEntry = {
        id: slId,
        staffId: data.personId,
        staffName: worker?.name || 'Worker',
        type: 'credit', // Credit means wage payable to worker
        amount: totalAmount,
        qty: data.qty,
        date: data.date,
        description: `Cutting assigned: ${data.qty} pairs ${targetItem.gloveType} (${targetOrder.orderNo})`,
        cuttingId: id,
        createdAt: now
      };
      setStaffLedger(prev => [slEntry, ...prev]);
      void syncFirestoreDoc('staff_ledger', slId, slEntry);

      // Increase worker unpaid balance
      const updatedStaff = staff.map(s => s.id === data.personId ? { ...s, currentBalance: s.currentBalance + totalAmount, updatedAt: now } : s);
      setStaff(updatedStaff);
      const changedWorker = updatedStaff.find(s => s.id === data.personId);
      if (changedWorker) void syncFirestoreDoc('staff', data.personId, changedWorker);
    } else {
      // Outside Contractor / Cutter Maker
      const party = parties.find(p => p.id === data.personId);
      personName = party ? `${party.name} (Outside Cutter Maker)` : 'Outside Maker';

      // AUTO LOGIC: Create doc in party_transactions with credit (payable to cutter maker)
      const ptxId = uniqueId('ptx');
      const ptx: PartyTransaction = {
        id: ptxId,
        partyId: data.personId,
        partyName: party?.name || 'Cutter Maker',
        type: 'credit', // Credit means we owe them
        amount: totalAmount,
        date: data.date,
        description: `Cutting Job: ${data.qty} pairs ${targetItem.gloveType} for ${targetOrder.orderNo}`,
        referenceType: 'cutting',
        referenceId: id,
        createdAt: now
      };
      setPartyTransactions(prev => [ptx, ...prev]);
      void syncFirestoreDoc('party_transactions', ptxId, ptx);

      // Update party currentBalance (decreases because negative = payable we owe)
      const updatedParties = parties.map(p => p.id === data.personId ? { ...p, currentBalance: p.currentBalance - totalAmount, updatedAt: now } : p);
      setParties(updatedParties);
      const changedParty = updatedParties.find(p => p.id === data.personId);
      if (changedParty) void syncFirestoreDoc('parties', data.personId, changedParty);
    }

    const newCutting: Cutting = {
      id,
      orderId: data.orderId,
      orderNo: targetOrder.orderNo,
      orderItemId: data.orderItemId,
      gloveType: targetItem.gloveType,
      size: targetItem.size || 'Size Matrix',
      color: targetItem.color || '',
      date: data.date,
      cuttingType: data.cuttingType,
      personId: data.personId,
      personName,
      qty: data.qty,
      rate: data.rate,
      totalAmount,
      status: 'Given',
      notes: data.notes,
      createdAt: now
    };

    // AUTO: Update customer_orders items cuttingGivenQty += qty
    const nextOrders = orders.map(ord => {
      if (ord.id === data.orderId) {
        const updatedItems = ord.items.map(itm => {
          if (itm.id === data.orderItemId) {
            return {
              ...itm,
              cuttingGivenQty: itm.cuttingGivenQty + data.qty
            };
          }
          return itm;
        });

        let newStatus = ord.status;
        if (ord.status === 'Pending') {
          newStatus = 'Cutting-Given';
        }

        return {
          ...ord,
          status: newStatus,
          items: updatedItems,
          updatedAt: now
        };
      }
      return ord;
    });

    setOrders(nextOrders);
    setCuttings(prev => [newCutting, ...prev]);

    void syncFirestoreDoc('cuttings', id, newCutting);
    const updatedOrder = nextOrders.find(o => o.id === data.orderId);
    if (updatedOrder) void syncFirestoreDoc('customer_orders', data.orderId, updatedOrder);

    showToast(`Cutting of ${data.qty} pairs assigned to ${personName}`);
    return newCutting;
  };

  // When cutting status is marked 'Received':
  // 1. Add qty to products.currentStock (via stock_ledger entry type='cutting_received')
  // 2. Update customer_orders/items stockReceivedQty += qty
  // 3. Update cuttings collection status='Received'
  // 4. Update order status automatically
  const receiveCutting = (cuttingId: string) => {
    const cut = cuttings.find(c => c.id === cuttingId);
    if (!cut || cut.status === 'Received') return;

    const now = new Date().toISOString();
    const today = now.split('T')[0];

    const targetOrder = orders.find(o => o.id === cut.orderId);
    const targetItem = targetOrder?.items.find(i => i.id === cut.orderItemId);
    const productId = (targetItem && targetItem.productId) ? targetItem.productId : (products.find(p => p.gloveName === cut.gloveType)?.id || 'unknown-prod');

    // 1. AUTO: Create stock_ledger entry
    const stockEntry: StockLedgerEntry = {
      id: uniqueId('stk'),
      productId,
      productName: `${cut.gloveType} (${cut.size}/${cut.color})`,
      orderId: cut.orderId,
      orderNo: cut.orderNo,
      type: 'cutting_received',
      qty: cut.qty,
      date: today,
      referenceId: cuttingId,
      notes: `Received from ${cut.personName} for Order #${cut.orderNo}`,
      createdAt: now
    };
    const nextStockLedger = [stockEntry, ...stockLedger];
    setStockLedger(nextStockLedger);
    void syncFirestoreDoc('stock_ledger', stockEntry.id, stockEntry);

    // 2. Recalculate and update product currentStock
    const updatedProducts = products.map(prod => {
      if (prod.id === productId) {
        const newStock = recalculateStockForProduct(productId, nextStockLedger);
        return {
          ...prod,
          currentStock: newStock,
          updatedAt: now
        };
      }
      return prod;
    });
    setProducts(updatedProducts);
    const updatedProd = updatedProducts.find(p => p.id === productId);
    if (updatedProd) void syncFirestoreDoc('products', productId, updatedProd);

    // 3. Update cuttings status to Received
    const nextCuttings = cuttings.map(c => c.id === cuttingId ? { ...c, status: 'Received' as const, receivedDate: today } : c);
    setCuttings(nextCuttings);
    const updatedCut = nextCuttings.find(c => c.id === cuttingId);
    if (updatedCut) void syncFirestoreDoc('cuttings', cuttingId, updatedCut);

    // 4. Update customer_orders items stockReceivedQty += qty & order status
    const nextOrders = orders.map(ord => {
      if (ord.id === cut.orderId) {
        const updatedItems = ord.items.map(itm => {
          if (itm.id === cut.orderItemId) {
            return {
              ...itm,
              stockReceivedQty: itm.stockReceivedQty + cut.qty
            };
          }
          return itm;
        });

        const allStockReady = updatedItems.every(itm => itm.stockReceivedQty >= itm.qty);
        const newStatus: CustomerOrder['status'] = allStockReady ? 'Stock-Ready' : 'In-Production';

        return {
          ...ord,
          status: newStatus,
          items: updatedItems,
          updatedAt: now
        };
      }
      return ord;
    });
    setOrders(nextOrders);
    const updatedOrder = nextOrders.find(o => o.id === cut.orderId);
    if (updatedOrder) void syncFirestoreDoc('customer_orders', cut.orderId, updatedOrder);

    showToast(`Received ${cut.qty} pairs from ${cut.personName}. Stock increased & order updated!`);
  };

  const deleteCutting = async (cuttingId: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    let cut = cuttings.find(c => c.id === cuttingId);
    if (!cut && db) {
      const snap = await getDoc(doc(db, 'cuttings', cuttingId));
      if (snap.exists()) cut = { ...snap.data(), id: snap.id } as Cutting;
    }
    if (!cut) return;

    const hasModernEntry =
      cuttingEntries.some(e => e.id === cuttingId) ||
      cuttingTransactions.some(t => t.id === cuttingId);
    if (hasModernEntry && db) {
      await deleteCuttingEntry(cuttingId, opts);
      showToast('Cutting entry deleted everywhere', 'info');
      return;
    }

    if (!opts?.skipRecycleBin) {
      await archiveToRecycleBin({
        whatWasDeleted: `Legacy Cutting: ${cut.qty} pairs ${cut.gloveType} (${cut.personName})`,
        module: 'Cutting Management',
        itemType: 'cutting_entry',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: cut
      });
    }

    await markCuttingIdsDeleted([cuttingId]);

    const now = new Date().toISOString();
    const removedLedgerIds = new Set<string>();
    const liveStaffBalances = new Map<string, number>();
    const livePartyBalances = new Map<string, number>();
    const removedStaffLedgerIds = new Set<string>();
    const removedPartyTxIds = new Set<string>();
    const removedStockIds = new Set<string>();
    const updatedStockMgmtMap = new Map<string, Partial<FactoryStockItem>>();
    const updatedArticleStockMap = new Map<string, Partial<ArticleStockItem>>();
    const deletedExtraTrfIds = new Set<string>();
    const deletedExtraSaleIds = new Set<string>();

    if (db) {
      try {
        const [slSnap, ptxSnap, ledgerSnap, orderSnap, extraTrfSnap, extraSaleSnap, stockSnap, articleSnap, dispatchSnap, staffSnap, partiesSnap, nasimSnap] = await Promise.all([
          getDocs(collection(db, 'staff_ledger')),
          getDocs(collection(db, 'party_transactions')),
          getDocs(collection(db, 'stock_ledger')),
          cut.orderId ? getDoc(doc(db, 'customer_orders', cut.orderId)) : Promise.resolve(null),
          cut.orderId ? getDocs(collection(db, 'extra_cutting_transfers')) : Promise.resolve(null),
          cut.orderId ? getDocs(collection(db, 'extra_cutting_sales')) : Promise.resolve(null),
          getDocs(collection(db, 'stock_management')),
          getDocs(collection(db, 'article_stock')),
          getDocs(collection(db, 'order_dispatch_history')),
          getDocs(collection(db, 'staff')),
          getDocs(collection(db, 'parties')),
          getDocs(collection(db, 'nasim_ledger_payments'))
        ]);

        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        ops.push(b => b.delete(doc(db!, 'cuttings', cuttingId)));
        ops.push(b => b.delete(doc(db!, 'cuttingEntries', cuttingId)));
        ops.push(b => b.delete(doc(db!, 'cutting_transactions', cuttingId)));

        dispatchSnap.docs.forEach(d => {
          const data = d.data();
          if (d.id === cuttingId || data.cuttingId === cuttingId) {
            ops.push(b => b.delete(doc(db!, 'order_dispatch_history', d.id)));
          }
        });
        if (cut.orderId) {
          ops.push(b => b.delete(doc(db!, 'customer_orders', cut!.orderId, 'order_history', cuttingId)));
        }

        if (cut.status === 'Received') {
          const artId = normalizeStockDocumentId(cut.gloveType || '');
          const szId = normalizeStockDocumentId((cut.size || 'Standard').replace(/^size\s*/i, '').trim() || 'Standard');
          const decQty = Math.abs(Number(cut.qty) || 0);
          stockSnap.docs.forEach(d => {
            const data = d.data();
            const rIds: string[] = Array.isArray(data.receiveIds) ? data.receiveIds : [];
            const dArt = normalizeStockDocumentId(String(data.article || data.articleName || ''));
            const dSz = normalizeStockDocumentId(String((data.size || 'Standard').replace(/^size\s*/i, '').trim() || 'Standard'));
            if (rIds.includes(cuttingId) || (artId && dArt === artId && dSz === szId && Number(data.totalCuttingReceived) > 0)) {
              const nextRIds = rIds.filter(r => r !== cuttingId);
              const nextCutRec = Math.max(0, (Number(data.totalCuttingReceived) || 0) - decQty);
              const nextQty = Math.max(0, (Number(data.qty) || 0) - decQty);
              const nextTotal = Math.max(0, (Number(data.totalStock) || 0) - decQty);
              const nextDel = Number(data.totalDelivered) || 0;
              const nextBal = Math.max(0, nextTotal - nextDel);
              if (nextRIds.length === 0 && nextDel === 0 && nextCutRec === 0) {
                removedStockIds.add(d.id);
                ops.push(b => b.delete(doc(db!, 'stock_management', d.id)));
              } else {
                const patch = { qty: nextQty, totalStock: nextTotal, totalCuttingReceived: nextCutRec, balance: nextBal, receiveIds: nextRIds, updatedAt: now };
                updatedStockMgmtMap.set(d.id, patch);
                ops.push(b => b.update(doc(db!, 'stock_management', d.id), patch));
              }
            }
          });
          const scopedArtId = toStockArticleDocId(cut.gloveType || '', activeCompanyIdRef.current);
          articleSnap.docs.forEach(d => {
            const data = d.data();
            const hist: any[] = Array.isArray(data.cuttingHistory) ? data.cuttingHistory : [];
            if (hist.some(h => h?.receiveId === cuttingId) || (artId && (d.id === scopedArtId || d.id === artId) && Number(data.totalReceived) > 0)) {
              const nextHist = hist.filter(h => h?.receiveId !== cuttingId);
              const nextRec = Math.max(0, (Number(data.totalReceived) || 0) - decQty);
              const nextAvail = Math.max(0, nextRec - (Number(data.totalDelivered) || 0));
              const patch = { totalReceived: nextRec, totalAvailable: nextAvail, cuttingHistory: nextHist };
              updatedArticleStockMap.set(d.id, patch);
              ops.push(b => b.update(doc(db!, 'article_stock', d.id), patch));
            }
          });
        }

        extraTrfSnap?.docs.forEach(d => {
          if (d.data()?.sourceOrderId === cut!.orderId) {
            deletedExtraTrfIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'extra_cutting_transfers', d.id)));
          }
        });
        extraSaleSnap?.docs.forEach(d => {
          if (d.data()?.sourceOrderId === cut!.orderId) {
            deletedExtraSaleIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'extra_cutting_sales', d.id)));
          }
        });

        ledgerSnap.docs.forEach(d => {
          const data = d.data();
          if (data.referenceId === cuttingId || d.id === `stk-${cuttingId}`) {
            removedLedgerIds.add(d.id);
            ops.push(b => b.delete(doc(db!, 'stock_ledger', d.id)));
          }
        });

        nasimSnap.docs.forEach(d => {
          if (String(d.data()?.lotId || '') === cuttingId) {
            ops.push(b => b.delete(doc(db!, 'nasim_ledger_payments', d.id)));
          }
        });

        const touchedStaffIds = new Set<string>();
        slSnap.docs.forEach(d => {
          const data = d.data();
          if (data.cuttingId === cuttingId) {
            removedStaffLedgerIds.add(d.id);
            if (data.staffId) touchedStaffIds.add(String(data.staffId));
            ops.push(b => b.delete(doc(db!, 'staff_ledger', d.id)));
          }
        });

        const touchedPartyIds = new Set<string>();
        ptxSnap.docs.forEach(d => {
          const data = d.data();
          if (data.referenceType === 'cutting' && data.referenceId === cuttingId) {
            removedPartyTxIds.add(d.id);
            if (data.partyId) touchedPartyIds.add(String(data.partyId));
            ops.push(b => b.delete(doc(db!, 'party_transactions', d.id)));
          }
        });

        if (touchedStaffIds.size > 0) {
          const remSl = slSnap.docs.filter(d => !removedStaffLedgerIds.has(d.id)).map(d => d.data());
          staffSnap.docs.forEach(sDoc => {
            if (!touchedStaffIds.has(sDoc.id)) return;
            const liveBal = Math.max(0, remSl
              .filter(sl => sl.staffId === sDoc.id)
              .reduce((sum, sl) => sum + (sl.type === 'credit' ? (Number(sl.amount) || 0) : -(Number(sl.amount) || 0)), 0));
            liveStaffBalances.set(sDoc.id, liveBal);
            ops.push(b => b.set(doc(db!, 'staff', sDoc.id), stripUndefined({ currentBalance: liveBal, updatedAt: now }), { merge: true }));
          });
        }

        if (touchedPartyIds.size > 0) {
          const remPtx = ptxSnap.docs.filter(d => !removedPartyTxIds.has(d.id)).map(d => ({ ...d.data(), id: d.id } as PartyTransaction));
          partiesSnap.docs.forEach(pDoc => {
            if (!touchedPartyIds.has(pDoc.id)) return;
            const liveBal = computePartyBalanceFromLedger({ ...pDoc.data(), id: pDoc.id } as Party, remPtx);
            livePartyBalances.set(pDoc.id, liveBal);
            ops.push(b => b.set(doc(db!, 'parties', pDoc.id), stripUndefined({ currentBalance: liveBal, updatedAt: now }), { merge: true }));
          });
        }

        if (orderSnap && orderSnap.exists()) {
          const ordData = orderSnap.data();
          const remoteItems: OrderItem[] = Array.isArray(ordData.items) ? ordData.items : [];
          const artLower = (cut!.gloveType || '').trim().toLowerCase();
          const updatedItems = remoteItems.map(itm => {
            const matchById = Boolean(cut!.orderItemId && itm.id === cut!.orderItemId);
            const matchByArt = Boolean(artLower && ((itm.title || '').toLowerCase() === artLower || (itm.gloveType || '').toLowerCase() === artLower || (itm.article || '').toLowerCase() === artLower));
            if (matchById || matchByArt) {
              return {
                ...itm,
                cuttingGivenQty: cut!.status === 'Given' ? Math.max(0, (Number(itm.cuttingGivenQty) || 0) - cut!.qty) : (Number(itm.cuttingGivenQty) || 0),
                stockReceivedQty: cut!.status === 'Received'
                  ? Math.max(0, (Number(itm.stockReceivedQty) || 0) - cut!.qty)
                  : (Number(itm.stockReceivedQty) || 0)
              };
            }
            return itm;
          });
          const totalGivenAll = updatedItems.reduce((s, it) => s + (Number(it.cuttingGivenQty) || 0), 0);
          const totalRecAll = updatedItems.reduce((s, it) => s + (Number(it.stockReceivedQty) || 0), 0);
          const totalDelAll = Number(ordData.totalDelivered) || 0;
          const currentStatus = String(ordData.status || 'Pending') as CustomerOrder['status'];
          const nextStatus: CustomerOrder['status'] =
            totalGivenAll === 0 && totalRecAll === 0 && totalDelAll === 0 &&
            ['Cutting-Given', 'In-Production', 'Stock-Ready', 'Completed'].includes(currentStatus)
              ? 'Pending'
              : currentStatus;
          ops.push(b => b.update(doc(db!, 'customer_orders', cut!.orderId), { items: updatedItems, status: nextStatus, updatedAt: now }));
        }

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      } catch (err) {
        console.error('Error permanently deleting cutting in Firestore:', err);
        showToast('Failed to permanently delete cutting entry.', 'error');
        throw err;
      }
    }
    if (deletedExtraTrfIds.size > 0) setExtraCuttingTransfers(prev => prev.filter(t => !deletedExtraTrfIds.has(t.id)));
    if (deletedExtraSaleIds.size > 0) setExtraCuttingSales(prev => prev.filter(s => !deletedExtraSaleIds.has(s.id)));
    setOrderDispatchHistory(prev => prev.filter(h => h.id !== cuttingId && (h as any).cuttingId !== cuttingId));
    if (removedStockIds.size > 0 || updatedStockMgmtMap.size > 0) {
      setStockManagement(prev =>
        prev
          .filter(s => !removedStockIds.has(s.id))
          .map(s => updatedStockMgmtMap.has(s.id) ? { ...s, ...updatedStockMgmtMap.get(s.id)! } : s)
      );
    }
    if (updatedArticleStockMap.size > 0) {
      setArticleStock(prev =>
        prev.map(a => updatedArticleStockMap.has(a.id) ? { ...a, ...updatedArticleStockMap.get(a.id)! } : a)
      );
    }

    const artLowerLocal = (cut.gloveType || '').trim().toLowerCase();
    setOrders(prev => prev.map(ord => {
      if (ord.id !== cut!.orderId) return ord;
      const updatedItems = ord.items.map(itm => {
        const matchById = Boolean(cut!.orderItemId && itm.id === cut!.orderItemId);
        const matchByArt = Boolean(artLowerLocal && ((itm.title || '').toLowerCase() === artLowerLocal || (itm.gloveType || '').toLowerCase() === artLowerLocal || (itm.article || '').toLowerCase() === artLowerLocal));
        if (matchById || matchByArt) {
          return {
            ...itm,
            cuttingGivenQty: cut!.status === 'Given' ? Math.max(0, itm.cuttingGivenQty - cut!.qty) : itm.cuttingGivenQty,
            stockReceivedQty: cut!.status === 'Received'
              ? Math.max(0, itm.stockReceivedQty - cut!.qty)
              : itm.stockReceivedQty
          };
        }
        return itm;
      });
      const totalGivenAll = updatedItems.reduce((s, it) => s + (Number(it.cuttingGivenQty) || 0), 0);
      const totalRecAll = updatedItems.reduce((s, it) => s + (Number(it.stockReceivedQty) || 0), 0);
      const totalDelAll = Number(ord.totalDelivered) || 0;
      const nextStatus: CustomerOrder['status'] =
        totalGivenAll === 0 && totalRecAll === 0 && totalDelAll === 0 &&
        ['Cutting-Given', 'In-Production', 'Stock-Ready', 'Completed'].includes(ord.status)
          ? 'Pending'
          : ord.status;
      return { ...ord, items: updatedItems, status: nextStatus, updatedAt: now };
    }));
    setCuttings(prev => prev.filter(c => c.id !== cuttingId));
    setStockLedger(prev => prev.filter(s => !removedLedgerIds.has(s.id) && s.referenceId !== cuttingId));
    setStaffLedger(prev => prev.filter(sl => !removedStaffLedgerIds.has(sl.id) && sl.cuttingId !== cuttingId));
    setPartyTransactions(prev => prev.filter(pt => !removedPartyTxIds.has(pt.id) && !(pt.referenceType === 'cutting' && pt.referenceId === cuttingId)));
    if (liveStaffBalances.size > 0) {
      setStaff(prev => prev.map(s => liveStaffBalances.has(s.id)
        ? { ...s, currentBalance: liveStaffBalances.get(s.id)!, updatedAt: now }
        : s));
    }
    if (livePartyBalances.size > 0) {
      setParties(prev => prev.map(p => livePartyBalances.has(p.id)
        ? { ...p, currentBalance: livePartyBalances.get(p.id)!, updatedAt: now }
        : p));
    }
    if (cut.gloveType) {
      void resyncStockFromHistory([cut.gloveType], { silent: true });
    }
    showToast('Cutting entry permanently deleted everywhere', 'info');
  };

  // --- 3. SALES INVOICES (Billing with automatic stock deduction and ledger updates) ---
  const createSaleInvoice = (invoiceData: {
    orderId: string;
    customerId: string;
    customerName: string;
    date: string;
    items: Array<{
      productId: string;
      gloveType: string;
      size: string;
      color: string;
      qty: number;
      rate: number;
    }>;
    discount: number;
    paidAmount: number;
    paymentMode: 'cash' | 'bank' | 'credit';
    notes?: string;
  }): SaleInvoice => {
    const targetOrder = orders.find(o => o.id === invoiceData.orderId);
    const now = new Date().toISOString();
    const id = uniqueId('inv');
    const invoiceNo = `${settings.invoicePrefix || 'INV-'}${(invoices.length + 1).toString().padStart(3, '0')}`;

    const lineItems = invoiceData.items.map(item => ({
      ...item,
      amount: item.qty * item.rate
    }));

    const subtotal = lineItems.reduce((sum, i) => sum + i.amount, 0);
    const grandTotal = Math.max(0, subtotal - (invoiceData.discount || 0));
    const paidAmount = invoiceData.paidAmount || 0;
    const remaining = Math.max(0, grandTotal - paidAmount);

    let paymentStatus: 'paid' | 'partial' | 'unpaid' = 'unpaid';
    if (paidAmount >= grandTotal) {
      paymentStatus = 'paid';
    } else if (paidAmount > 0) {
      paymentStatus = 'partial';
    }

    const newInvoice: SaleInvoice = {
      id,
      invoiceNo,
      orderId: invoiceData.orderId,
      orderNo: targetOrder?.orderNo || 'DIRECT',
      customerId: invoiceData.customerId,
      customerName: invoiceData.customerName,
      date: invoiceData.date,
      items: lineItems,
      subtotal,
      discount: invoiceData.discount || 0,
      grandTotal,
      paidAmount,
      remaining,
      paymentStatus,
      paymentMode: invoiceData.paymentMode,
      notes: invoiceData.notes,
      createdAt: now
    };

    // 1. AUTO LOGIC: For each item, create stock_ledger entry type='out'
    const newStockEntries: StockLedgerEntry[] = lineItems.map((item, idx) => ({
      id: uniqueId(`stk-out-${idx + 1}`),
      productId: item.productId,
      productName: `${item.gloveType} (${item.size}/${item.color})`,
      orderId: invoiceData.orderId,
      orderNo: targetOrder?.orderNo,
      type: 'sale' as const,
      qty: item.qty,
      date: invoiceData.date,
      referenceId: id,
      notes: `Sale Bill #${invoiceNo} to ${invoiceData.customerName}`,
      createdAt: now
    }));

    const nextStockLedger = [...newStockEntries, ...stockLedger];
    setStockLedger(nextStockLedger);
    newStockEntries.forEach(entry => void syncFirestoreDoc('stock_ledger', entry.id, entry));

    // 2. AUTO LOGIC: Recalculate currentStock for affected products
    const updatedProducts = products.map(prod => {
      const soldItem = lineItems.find(i => i.productId === prod.id);
      if (soldItem) {
        const newStock = recalculateStockForProduct(prod.id, nextStockLedger);
        return {
          ...prod,
          currentStock: newStock,
          updatedAt: now
        };
      }
      return prod;
    });
    setProducts(updatedProducts);
    updatedProducts.forEach(prod => {
      if (lineItems.some(i => i.productId === prod.id)) {
        void syncFirestoreDoc('products', prod.id, prod);
      }
    });

    // 3. AUTO LOGIC: Update customer_orders items billedQty += qty & order status
    if (targetOrder) {
      const nextOrders = orders.map(ord => {
        if (ord.id === invoiceData.orderId) {
          const updatedItems = ord.items.map(itm => {
            const invoicedLine = lineItems.find(li => li.productId === itm.productId && li.size === itm.size && li.color === itm.color);
            if (invoicedLine) {
              const newBilled = itm.billedQty + invoicedLine.qty;
              return {
                ...itm,
                billedQty: newBilled,
                pendingQty: Math.max(0, itm.qty - newBilled)
              };
            }
            return itm;
          });

          const allBilled = updatedItems.every(itm => itm.billedQty >= itm.qty);
          const anyBilled = updatedItems.some(itm => itm.billedQty > 0);

          return {
            ...ord,
            status: allBilled ? 'Completed' : anyBilled ? 'Partial-Billed' : ord.status,
            items: updatedItems,
            updatedAt: now
          };
        }
        return ord;
      });
      setOrders(nextOrders);
      const updatedOrd = nextOrders.find(o => o.id === invoiceData.orderId);
      if (updatedOrd) void syncFirestoreDoc('customer_orders', invoiceData.orderId, updatedOrd);
    }

    // 4. Create a customer ledger transaction.
    if (invoiceData.customerId) {
      const ptxId = uniqueId('ptx');
      const ptx: PartyTransaction = {
        id: ptxId,
        partyId: invoiceData.customerId,
        partyName: invoiceData.customerName,
        type: 'debit', // Customer owes us (Receivable)
        amount: remaining > 0 ? remaining : grandTotal,
        date: invoiceData.date,
        description: `Sale Invoice #${invoiceNo} (Remaining Due: ${settings.currency} ${remaining})`,
        referenceType: 'sale_invoice',
        referenceId: id,
        createdAt: now
      };
      setPartyTransactions(prev => [ptx, ...prev]);
      void syncFirestoreDoc('party_transactions', ptxId, ptx);

      // 5. Update parties currentBalance (increases receivable)
      const nextParties = parties.map(p => {
        if (p.id === invoiceData.customerId) {
          return {
            ...p,
            currentBalance: p.currentBalance + remaining,
            updatedAt: now
          };
        }
        return p;
      });
      setParties(nextParties);
      const changedParty = nextParties.find(p => p.id === invoiceData.customerId);
      if (changedParty) void syncFirestoreDoc('parties', invoiceData.customerId, changedParty);
    }

    // 6. AUTO LOGIC: If paidAmount > 0 and cash/bank paid, log to Cashbook
    if (paidAmount > 0 && (invoiceData.paymentMode === 'cash' || invoiceData.paymentMode === 'bank')) {
      const cbId = uniqueId('cb');
      const cbEntry: CashbookEntry = {
        id: cbId,
        type: 'in',
        amount: paidAmount,
        date: invoiceData.date,
        category: 'Sale Invoice Collection',
        paymentMode: invoiceData.paymentMode,
        description: `Bill #${invoiceNo} - ${invoiceData.customerName}`,
        referenceId: id,
        createdAt: now
      };
      setCashbook(prev => [cbEntry, ...prev]);
      void syncFirestoreDoc('cashbook', cbId, cbEntry);
    }

    setInvoices(prev => [newInvoice, ...prev]);
    void syncFirestoreDoc('sales_invoices', id, newInvoice);

    // AUTO LOGIC: Record in order_dispatch_history for this order (Immutable PO)
    if (invoiceData.orderId) {
      const totalPairsDispatched = lineItems.reduce((s, i) => s + i.qty, 0);
      const remainingBalance = Math.max(0, (targetOrder?.totalPairs || 0) - totalPairsDispatched);
      const dispatchHistoryEntry: OrderDispatchHistory = {
        id: uniqueId('disp'),
        orderId: invoiceData.orderId,
        orderNo: targetOrder?.orderNo || '',
        date: invoiceData.date,
        actionType: 'dispatched_to_customer',
        quantity: totalPairsDispatched,
        personName: invoiceData.customerName,
        notes: `Billed & Dispatched via Invoice #${invoiceNo}`,
        remainingBalance,
        createdAt: now
      };
      setOrderDispatchHistory(prev => [dispatchHistoryEntry, ...prev]);
      void syncFirestoreDoc('order_dispatch_history', dispatchHistoryEntry.id, dispatchHistoryEntry);

      if (db) {
        try {
          const subHistoryRef = doc(collection(db, 'customer_orders', invoiceData.orderId, 'order_history'));
          void setDoc(subHistoryRef, stripUndefined(dispatchHistoryEntry));
        } catch (e) {
          console.error('Error logging order dispatch history:', e);
        }
      }
    }

    showToast(`Invoice ${invoiceNo} generated. Stock deducted and customer ledger updated.`);
    return newInvoice;
  };

  const deleteSaleInvoice = async (invoiceId: string): Promise<void> => {
    assertCanDelete();
    let inv = invoices.find(i => i.id === invoiceId);
    if (!inv && db) {
      const snap = await getDoc(doc(db, 'sales_invoices', invoiceId));
      if (snap.exists()) inv = { ...snap.data(), id: snap.id } as SaleInvoice;
    }
    if (!inv) return;

    const now = new Date().toISOString();
    const nextStockLedger = stockLedger.filter(s => s.referenceId !== invoiceId);
    const updatedProducts = products.map(prod => {
      const sold = inv!.items.find(i => i.productId === prod.id);
      if (sold) {
        return {
          ...prod,
          currentStock: recalculateStockForProduct(prod.id, nextStockLedger),
          updatedAt: now
        };
      }
      return prod;
    });

    if (db) {
      try {
        const [ledgerSnap, ptxSnap, cbSnap, dispatchSnap, orderSnap] = await Promise.all([
          getDocs(collection(db, 'stock_ledger')),
          getDocs(collection(db, 'party_transactions')),
          getDocs(collection(db, 'cashbook')),
          getDocs(collection(db, 'order_dispatch_history')),
          inv.orderId ? getDoc(doc(db, 'customer_orders', inv.orderId)) : Promise.resolve(null)
        ]);

        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        ops.push(b => b.delete(doc(db!, 'sales_invoices', invoiceId)));

        ledgerSnap.docs.forEach(d => {
          if (d.data()?.referenceId === invoiceId) ops.push(b => b.delete(doc(db!, 'stock_ledger', d.id)));
        });
        ptxSnap.docs.forEach(d => {
          if (d.data()?.referenceId === invoiceId) ops.push(b => b.delete(doc(db!, 'party_transactions', d.id)));
        });
        cbSnap.docs.forEach(d => {
          if (d.data()?.referenceId === invoiceId) ops.push(b => b.delete(doc(db!, 'cashbook', d.id)));
        });
        dispatchSnap.docs.forEach(d => {
          const data = d.data();
          if (data?.orderId === inv!.orderId && String(data?.notes || '').includes(inv!.invoiceNo)) {
            ops.push(b => b.delete(doc(db!, 'order_dispatch_history', d.id)));
          }
        });

        updatedProducts.forEach(prod => {
          if (inv!.items.some(i => i.productId === prod.id)) {
            ops.push(b => b.set(doc(db!, 'products', prod.id), stripUndefined(prod), { merge: true }));
          }
        });

        if (inv.customerId && inv.remaining > 0) {
          const partySnap = await getDoc(doc(db, 'parties', inv.customerId));
          if (partySnap.exists()) {
            const currentBal = Number(partySnap.data().currentBalance) || 0;
            ops.push(b => b.update(doc(db!, 'parties', inv!.customerId), {
              currentBalance: currentBal - inv!.remaining,
              updatedAt: now
            }));
          }
        }

        if (orderSnap && orderSnap.exists()) {
          const remoteItems: OrderItem[] = Array.isArray(orderSnap.data().items) ? orderSnap.data().items : [];
          const updatedItems = remoteItems.map(itm => {
            const invoicedLine = inv!.items.find(li => li.productId === itm.productId && li.size === itm.size && li.color === itm.color);
            if (invoicedLine) {
              const newBilled = Math.max(0, (Number(itm.billedQty) || 0) - invoicedLine.qty);
              return {
                ...itm,
                billedQty: newBilled,
                pendingQty: Math.max(0, itm.qty - newBilled)
              };
            }
            return itm;
          });
          ops.push(b => b.update(doc(db!, 'customer_orders', inv!.orderId), { items: updatedItems, updatedAt: now }));
        }

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      } catch (err) {
        console.error('Error permanently deleting sale invoice in Firestore:', err);
        showToast('Failed to permanently delete sale invoice.', 'error');
        throw err;
      }
    }

    setStockLedger(nextStockLedger);
    setProducts(updatedProducts);
    setPartyTransactions(prev => prev.filter(pt => pt.referenceId !== invoiceId));
    setCashbook(prev => prev.filter(cb => cb.referenceId !== invoiceId));
    setOrderDispatchHistory(prev => prev.filter(h => !(h.orderId === inv!.orderId && String(h.notes || '').includes(inv!.invoiceNo))));
    if (inv.customerId && inv.remaining > 0) {
      setParties(prev => prev.map(p => p.id === inv!.customerId ? { ...p, currentBalance: p.currentBalance - inv!.remaining, updatedAt: now } : p));
    }
    if (inv.orderId) {
      setOrders(prev => prev.map(ord => {
        if (ord.id !== inv!.orderId) return ord;
        const updatedItems = ord.items.map(itm => {
          const invoicedLine = inv!.items.find(li => li.productId === itm.productId && li.size === itm.size && li.color === itm.color);
          if (invoicedLine) {
            const newBilled = Math.max(0, itm.billedQty - invoicedLine.qty);
            return { ...itm, billedQty: newBilled, pendingQty: Math.max(0, itm.qty - newBilled) };
          }
          return itm;
        });
        return { ...ord, items: updatedItems, updatedAt: now };
      }));
    }
    setInvoices(prev => prev.filter(i => i.id !== invoiceId));
    showToast(`Invoice #${inv.invoiceNo} permanently deleted and stock restored`, 'info');
  };

  // --- 4. Raw Material Purchase (Leather Buying) ---
  const createPurchase = (data: {
    supplierId: string;
    supplierName: string;
    leatherScope?: 'export' | 'local';
    date: string;
    material: string;
    qty: number;
    unit: string;
    rate: number;
    paid: number;
    paymentMode: 'cash' | 'bank' | 'credit';
    notes?: string;
  }): Purchase => {
    const now = new Date().toISOString();
    const id = uniqueId('pur');
    const total = data.qty * data.rate;
    const remaining = Math.max(0, total - data.paid);
    const matchedSup =
      (data.supplierId ? parties.find(p => p.id === data.supplierId) : undefined) ||
      parties.find(p => (p.name || '').trim().toLowerCase() === data.supplierName.trim().toLowerCase());
    const resolvedLeatherScope: 'export' | 'local' =
      data.leatherScope || (matchedSup?.ledgerScope === 'export' ? 'export' : 'local');

    const newPurchase: Purchase = {
      id,
      supplierId: data.supplierId,
      supplierName: data.supplierName,
      leatherScope: resolvedLeatherScope,
      date: data.date,
      material: data.material,
      qty: data.qty,
      unit: data.unit,
      rate: data.rate,
      total,
      paid: data.paid,
      remaining,
      paymentMode: data.paymentMode,
      notes: data.notes,
      createdAt: now
    };

    // 1. Update Raw Material Stock
    const existingRaw = rawMaterials.find(r => r.material.toLowerCase() === data.material.toLowerCase());
    let nextRawMaterials: RawMaterialStock[];
    let syncedRaw: RawMaterialStock;
    if (existingRaw) {
      syncedRaw = {
        ...existingRaw,
        currentStock: existingRaw.currentStock + data.qty,
        lastPurchaseRate: data.rate,
        updatedAt: now
      };
      nextRawMaterials = rawMaterials.map(r => r.id === existingRaw.id ? syncedRaw : r);
    } else {
      syncedRaw = {
        id: uniqueId('raw'),
        material: data.material,
        unit: data.unit,
        currentStock: data.qty,
        lastPurchaseRate: data.rate,
        updatedAt: now
      };
      nextRawMaterials = [...rawMaterials, syncedRaw];
    }
    setRawMaterials(nextRawMaterials);
    void syncFirestoreDoc('raw_materials', syncedRaw.id, syncedRaw);

    // 2. Add supplier ledger transactions.
    if (data.supplierId) {
      const ptxId = uniqueId('ptx');
      const ptx: PartyTransaction = {
        id: ptxId,
        partyId: data.supplierId,
        partyName: data.supplierName,
        type: 'credit', // We owe supplier
        amount: remaining > 0 ? remaining : total,
        date: data.date,
        description: `Leather / Raw Material Purchase: ${data.qty} ${data.unit} ${data.material}`,
        referenceType: 'purchase',
        referenceId: id,
        createdAt: now
      };
      setPartyTransactions(prev => [ptx, ...prev]);
      void syncFirestoreDoc('party_transactions', ptxId, ptx);

      // Update supplier currentBalance (more negative = we owe more)
      const nextParties = parties.map(p => {
        if (p.id === data.supplierId) {
          return {
            ...p,
            currentBalance: p.currentBalance - remaining,
            updatedAt: now
          };
        }
        return p;
      });
      setParties(nextParties);
      const changedParty = nextParties.find(p => p.id === data.supplierId);
      if (changedParty) void syncFirestoreDoc('parties', data.supplierId, changedParty);
    }

    // 3. If paid > 0, log cash out in Cashbook
    if (data.paid > 0 && (data.paymentMode === 'cash' || data.paymentMode === 'bank')) {
      const cbId = uniqueId('cb');
      const cbEntry: CashbookEntry = {
        id: cbId,
        type: 'out',
        amount: data.paid,
        date: data.date,
        category: 'Raw Leather Purchase',
        paymentMode: data.paymentMode,
        description: `Purchase: ${data.material} from ${data.supplierName}`,
        referenceId: id,
        createdAt: now
      };
      setCashbook(prev => [cbEntry, ...prev]);
      void syncFirestoreDoc('cashbook', cbId, cbEntry);
    }

    setPurchases(prev => [newPurchase, ...prev]);
    void syncFirestoreDoc('purchases', id, newPurchase);

    showToast(`Leather purchase recorded: ${data.qty} ${data.unit} added to raw material stock`);
    return newPurchase;
  };

  const updatePurchase = (
    id: string,
    data: {
      supplierId: string;
      supplierName: string;
      leatherScope?: 'export' | 'local';
      date: string;
      material: string;
      qty: number;
      unit: string;
      rate: number;
      paid: number;
      paymentMode: 'cash' | 'bank' | 'credit';
      notes?: string;
    }
  ) => {
    const oldPurchase = purchases.find(p => p.id === id);
    if (!oldPurchase) return;
    const now = new Date().toISOString();
    const total = data.qty * data.rate;
    const remaining = Math.max(0, total - data.paid);

    const updatedPurchase: Purchase = {
      ...oldPurchase,
      supplierId: data.supplierId,
      supplierName: data.supplierName,
      leatherScope: data.leatherScope || oldPurchase.leatherScope,
      date: data.date,
      material: data.material,
      qty: data.qty,
      unit: data.unit,
      rate: data.rate,
      total,
      paid: data.paid,
      remaining,
      paymentMode: data.paymentMode,
      notes: data.notes
    };

    // 1. Adjust Raw Material Stock
    let nextRaw = [...rawMaterials];
    const oldMatNorm = (oldPurchase.material || '').trim().toLowerCase();
    const newMatNorm = (data.material || '').trim().toLowerCase();
    if (oldMatNorm === newMatNorm) {
      const qtyDelta = data.qty - (oldPurchase.qty || 0);
      nextRaw = nextRaw.map(r => {
        if ((r.material || '').trim().toLowerCase() !== newMatNorm) return r;
        const nextRm = {
          ...r,
          unit: data.unit,
          currentStock: Math.max(0, (r.currentStock || 0) + qtyDelta),
          lastPurchaseRate: data.rate,
          updatedAt: now
        };
        void syncFirestoreDoc('raw_materials', r.id, nextRm);
        return nextRm;
      });
    } else {
      nextRaw = nextRaw.map(r => {
        if ((r.material || '').trim().toLowerCase() !== oldMatNorm) return r;
        const nextRm = {
          ...r,
          currentStock: Math.max(0, (r.currentStock || 0) - (oldPurchase.qty || 0)),
          updatedAt: now
        };
        void syncFirestoreDoc('raw_materials', r.id, nextRm);
        return nextRm;
      });
      const existingNew = nextRaw.find(r => (r.material || '').trim().toLowerCase() === newMatNorm);
      if (existingNew) {
        nextRaw = nextRaw.map(r => {
          if (r.id !== existingNew.id) return r;
          const nextRm = {
            ...r,
            unit: data.unit,
            currentStock: (r.currentStock || 0) + data.qty,
            lastPurchaseRate: data.rate,
            updatedAt: now
          };
          void syncFirestoreDoc('raw_materials', r.id, nextRm);
          return nextRm;
        });
      } else {
        const createdRm: RawMaterialStock = {
          id: uniqueId('raw'),
          material: data.material,
          unit: data.unit,
          currentStock: data.qty,
          lastPurchaseRate: data.rate,
          updatedAt: now
        };
        nextRaw.push(createdRm);
        void syncFirestoreDoc('raw_materials', createdRm.id, createdRm);
      }
    }
    setRawMaterials(nextRaw);

    // 2. Adjust supplier balances and linked party_transactions
    let nextParties = [...parties];
    if (oldPurchase.supplierId && oldPurchase.supplierId === data.supplierId) {
      const remDelta = remaining - (oldPurchase.remaining || 0);
      if (remDelta !== 0) {
        nextParties = nextParties.map(p => {
          if (p.id !== data.supplierId) return p;
          const upd = { ...p, currentBalance: p.currentBalance - remDelta, updatedAt: now };
          void syncFirestoreDoc('parties', p.id, upd);
          return upd;
        });
      }
    } else {
      if (oldPurchase.supplierId) {
        nextParties = nextParties.map(p => {
          if (p.id !== oldPurchase.supplierId) return p;
          const upd = { ...p, currentBalance: p.currentBalance + (oldPurchase.remaining || 0), updatedAt: now };
          void syncFirestoreDoc('parties', p.id, upd);
          return upd;
        });
      }
      if (data.supplierId) {
        nextParties = nextParties.map(p => {
          if (p.id !== data.supplierId) return p;
          const upd = { ...p, currentBalance: p.currentBalance - remaining, updatedAt: now };
          void syncFirestoreDoc('parties', p.id, upd);
          return upd;
        });
      }
    }
    setParties(nextParties);

    setPartyTransactions(prev =>
      prev.map(ptx => {
        if (ptx.referenceType !== 'purchase' || ptx.referenceId !== id) return ptx;
        const updPtx: PartyTransaction = {
          ...ptx,
          partyId: data.supplierId,
          partyName: data.supplierName,
          amount: remaining > 0 ? remaining : total,
          date: data.date,
          description: `Leather / Raw Material Purchase: ${data.qty} ${data.unit} ${data.material}`
        };
        void syncFirestoreDoc('party_transactions', ptx.id, updPtx);
        return updPtx;
      })
    );

    // 3. Sync linked Cashbook entry
    const existingCb = cashbook.find(cb => cb.referenceId === id);
    if (data.paid > 0 && (data.paymentMode === 'cash' || data.paymentMode === 'bank')) {
      if (existingCb) {
        const updCb: CashbookEntry = {
          ...existingCb,
          amount: data.paid,
          date: data.date,
          paymentMode: data.paymentMode,
          description: `Purchase: ${data.material} from ${data.supplierName}`
        };
        setCashbook(prev => prev.map(cb => cb.id === existingCb.id ? updCb : cb));
        void syncFirestoreDoc('cashbook', existingCb.id, updCb);
      } else {
        const cbId = uniqueId('cb');
        const newCb: CashbookEntry = {
          id: cbId,
          type: 'out',
          amount: data.paid,
          date: data.date,
          category: 'Raw Leather Purchase',
          paymentMode: data.paymentMode,
          description: `Purchase: ${data.material} from ${data.supplierName}`,
          referenceId: id,
          createdAt: now
        };
        setCashbook(prev => [newCb, ...prev]);
        void syncFirestoreDoc('cashbook', cbId, newCb);
      }
    } else if (existingCb) {
      setCashbook(prev => prev.filter(cb => cb.id !== existingCb.id));
      if (db) void deleteDoc(doc(db, 'cashbook', existingCb.id)).catch(console.error);
    }

    setPurchases(prev => prev.map(p => p.id === id ? updatedPurchase : p));
    void syncFirestoreDoc('purchases', id, updatedPurchase);
    showToast('Purchase entry updated successfully');
  };

  const deletePurchase = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const targetPurchase = purchases.find(p => p.id === id);
    if (!targetPurchase) return;
    const now = new Date().toISOString();

    if (!opts?.skipRecycleBin) {
      await archiveToRecycleBin({
        whatWasDeleted: `Purchase: ${targetPurchase.material} (${targetPurchase.qty} ${targetPurchase.unit})`,
        module: 'Raw Material Purchases',
        itemType: 'purchase',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: targetPurchase,
        relatedRecords: {
          cashbook: cashbook.filter(cb => cb.referenceId === id),
          partyTransactions: partyTransactions.filter(pt => pt.referenceType === 'purchase' && pt.referenceId === id)
        }
      });
    }

    // Roll back raw material stock
    const matNorm = (targetPurchase.material || '').trim().toLowerCase();
    setRawMaterials(prev =>
      prev.map(r => {
        if ((r.material || '').trim().toLowerCase() !== matNorm) return r;
        const nextRm = {
          ...r,
          currentStock: Math.max(0, (r.currentStock || 0) - (targetPurchase.qty || 0)),
          updatedAt: now
        };
        void syncFirestoreDoc('raw_materials', r.id, nextRm);
        return nextRm;
      })
    );

    // Roll back supplier balance
    if (targetPurchase.supplierId && (targetPurchase.remaining || 0) !== 0) {
      setParties(prev =>
        prev.map(p => {
          if (p.id !== targetPurchase.supplierId) return p;
          const upd = { ...p, currentBalance: p.currentBalance + (targetPurchase.remaining || 0), updatedAt: now };
          void syncFirestoreDoc('parties', p.id, upd);
          return upd;
        })
      );
    }

    if (db) {
      try {
        const [cbSnap, ptxSnap] = await Promise.all([
          getDocs(collection(db, 'cashbook')),
          getDocs(collection(db, 'party_transactions'))
        ]);
        const batch = writeBatch(db);
        batch.delete(doc(db, 'purchases', id));
        cbSnap.docs.forEach(d => {
          if (d.data()?.referenceId === id) batch.delete(doc(db!, 'cashbook', d.id));
        });
        ptxSnap.docs.forEach(d => {
          if (d.data()?.referenceType === 'purchase' && d.data()?.referenceId === id) {
            batch.delete(doc(db!, 'party_transactions', d.id));
          }
        });
        await batch.commit();
      } catch (err) {
        console.error('Error deleting purchase in Firestore:', err);
        showToast('Failed to delete purchase.', 'error');
        throw err;
      }
    }

    setPurchases(prev => prev.filter(p => p.id !== id));
    setCashbook(prev => prev.filter(cb => cb.referenceId !== id));
    setPartyTransactions(prev => prev.filter(pt => !(pt.referenceType === 'purchase' && pt.referenceId === id)));
    showToast('Purchase moved to Recycle Bin', 'info');
  };

  // --- 5. Expenses & Cashbook ---
  const addExpense = (data: Omit<Expense, 'id' | 'createdAt'>): Expense => {
    const now = new Date().toISOString();
    const id = uniqueId('exp');
    const newExpense: Expense = {
      ...data,
      id,
      createdAt: now
    };
    setExpenses(prev => [newExpense, ...prev]);
    void syncFirestoreDoc('expenses', id, newExpense);

    // Auto debit cashbook
    const cbId = uniqueId('cb');
    const cbEntry: CashbookEntry = {
      id: cbId,
      type: 'out',
      amount: data.amount,
      date: data.date,
      category: data.category,
      paymentMode: data.paymentMode,
      description: `${data.category}: ${data.title}`,
      referenceId: id,
      createdAt: now
    };
    setCashbook(prev => [cbEntry, ...prev]);
    void syncFirestoreDoc('cashbook', cbId, cbEntry);

    showToast(`Expense of ${settings.currency} ${data.amount} recorded`);
    return newExpense;
  };

  const updateExpense = (id: string, updates: Partial<Omit<Expense, 'id' | 'createdAt'>>) => {
    const existing = expenses.find(e => e.id === id);
    if (!existing) return;
    const updated: Expense = { ...existing, ...updates };
    setExpenses(prev => prev.map(e => e.id === id ? updated : e));
    void syncFirestoreDoc('expenses', id, updated);

    setCashbook(prev =>
      prev.map(cb => {
        if (cb.referenceId !== id) return cb;
        const updCb: CashbookEntry = {
          ...cb,
          amount: updated.amount,
          date: updated.date,
          category: updated.category,
          paymentMode: updated.paymentMode,
          description: `${updated.category}: ${updated.title}`
        };
        void syncFirestoreDoc('cashbook', cb.id, updCb);
        return updCb;
      })
    );
    showToast('Expense updated successfully');
  };

  const deleteExpense = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const targetExpense = expenses.find(e => e.id === id);
    if (!opts?.skipRecycleBin && targetExpense) {
      await archiveToRecycleBin({
        whatWasDeleted: `Expense: ${targetExpense.title} (${settings.currency} ${targetExpense.amount})`,
        module: 'Factory Expenses',
        itemType: 'expense',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: targetExpense,
        relatedRecords: {
          cashbook: cashbook.filter(cb => cb.referenceId === id)
        }
      });
    }
    if (db) {
      try {
        const cbSnap = await getDocs(collection(db, 'cashbook'));
        const batch = writeBatch(db);
        batch.delete(doc(db, 'expenses', id));
        cbSnap.docs.forEach(d => {
          if (d.data()?.referenceId === id) {
            batch.delete(doc(db!, 'cashbook', d.id));
          }
        });
        await batch.commit();
      } catch (err) {
        console.error('Error permanently deleting expense in Firestore:', err);
        showToast('Failed to permanently delete expense.', 'error');
        throw err;
      }
    }
    setExpenses(prev => prev.filter(e => e.id !== id));
    setCashbook(prev => prev.filter(cb => cb.referenceId !== id));
    showToast('Expense moved to Recycle Bin', 'info');
  };

  const addCashbookEntry = (data: Omit<CashbookEntry, 'id' | 'createdAt'>): CashbookEntry => {
    const now = new Date().toISOString();
    const id = uniqueId('cb');
    const newEntry: CashbookEntry = {
      ...data,
      id,
      createdAt: now
    };
    setCashbook(prev => [newEntry, ...prev]);
    void syncFirestoreDoc('cashbook', id, newEntry);
    showToast(`Cashbook ${data.type === 'in' ? 'Cash Inflow' : 'Cash Outflow'} recorded`);
    return newEntry;
  };

  const updateCashbookEntry = (id: string, updates: Partial<Omit<CashbookEntry, 'id' | 'createdAt'>>) => {
    const existing = cashbook.find(c => c.id === id);
    if (!existing) return;
    const updated: CashbookEntry = { ...existing, ...updates };
    setCashbook(prev => prev.map(c => c.id === id ? updated : c));
    void syncFirestoreDoc('cashbook', id, updated);
    showToast('Cashbook entry updated successfully');
  };

  const deleteCashbookEntry = async (id: string, opts?: { skipRecycleBin?: boolean; reason?: string }): Promise<void> => {
    assertCanDelete();
    const targetCb = cashbook.find(c => c.id === id);
    if (!opts?.skipRecycleBin && targetCb) {
      await archiveToRecycleBin({
        whatWasDeleted: `Cashbook (${targetCb.type}): ${targetCb.description} (${settings.currency} ${targetCb.amount})`,
        module: 'Cashbook Register',
        itemType: 'cashbook',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: targetCb
      });
    }
    if (db) {
      try {
        await deleteDoc(doc(db, 'cashbook', id));
      } catch (err) {
        console.error('Error permanently deleting cashbook entry in Firestore:', err);
        showToast('Failed to permanently delete cashbook entry.', 'error');
        throw err;
      }
    }
    setCashbook(prev => prev.filter(c => c.id !== id));
    showToast('Cashbook entry moved to Recycle Bin', 'info');
  };

  // --- 6. Staff Attendance ---
  const markAttendance = (record: Omit<StaffAttendance, 'id'>) => {
    const id = uniqueId('att');
    const newRecord: StaffAttendance = { ...record, id };
    setAttendance(prev => [newRecord, ...prev]);
    void syncFirestoreDoc('attendance', id, newRecord);
    showToast(`Attendance marked for ${record.staffName}`);
  };

  // --- Global Duplicate Scanner & Cleanup Tool ---
  const scanDuplicateRecords = (): DuplicateGroupPreview[] => {
    const groups: DuplicateGroupPreview[] = [];
    const collectGroups = <T extends { id: string; date?: string; createdAt?: string }>(
      items: T[],
      collectionName: string,
      moduleLabel: string,
      keyFn: (item: T) => string | null,
      detailFn: (item: T) => string
    ) => {
      const map = new Map<string, T[]>();
      items.forEach(item => {
        const k = keyFn(item);
        if (!k) return;
        const arr = map.get(k) || [];
        arr.push(item);
        map.set(k, arr);
      });
      map.forEach((arr, k) => {
        if (arr.length < 2) return;
        const sorted = [...arr].sort((a, b) =>
          safeStringCompare(a.createdAt || a.date || '', b.createdAt || b.date || '')
        );
        const [orig, ...dups] = sorted;
        groups.push({
          key: `${collectionName}::${k}`,
          collectionName,
          moduleLabel,
          summary: detailFn(orig),
          original: {
            id: orig.id,
            date: orig.date || '-',
            createdAt: orig.createdAt,
            details: detailFn(orig)
          },
          duplicates: dups.map(d => ({
            id: d.id,
            date: d.date || '-',
            createdAt: d.createdAt,
            details: detailFn(d)
          }))
        });
      });
    };

    // 1. Delivery History (Gate Pass + Article + Size + Date + Order)
    collectGroups(
      deliveryHistory,
      'stock_delivery_history',
      'Delivery / Gate Pass',
      d => {
        const gp = (d.gatePassNo || d.billNo || '').trim().toLowerCase();
        const art = (d.article || '').trim().toLowerCase();
        const sz = (d.size || 'standard').trim().toLowerCase();
        const dt = (d.date || d.deliveryDate || '').slice(0, 10);
        const ord = (d.orderId || d.customerOrderId || d.customerName || '').trim().toLowerCase();
        if (!gp || !art || !dt) return null;
        return `${gp}|${ord}|${art}|${sz}|${dt}`;
      },
      d => `${d.gatePassNo || d.billNo || 'GP'} • ${d.customerName} • ${d.article} (${d.size}) • ${d.quantity} Pairs`
    );

    // 2. Cutting Entries (Date + Cutter + Article + Size + Order + Type + Pairs)
    collectGroups(
      cuttingEntries.filter(e => !e.isDeleted),
      'cuttingEntries',
      'Cutting Management',
      e => {
        const dt = (e.date || '').slice(0, 10);
        const ctr = (e.cutterId || e.cutterName || '').trim().toLowerCase();
        const art = (e.articleTitle || e.article || '').trim().toLowerCase();
        const sz = (e.sizeName || e.size || 'standard').trim().toLowerCase();
        const ord = (e.orderId || e.orderNo || e.customerName || '').trim().toLowerCase();
        const qty = Math.abs(Number(e.pairs ?? e.totalQty ?? 0));
        if (!dt || !ctr || !art || qty <= 0) return null;
        return `${dt}|${ctr}|${art}|${sz}|${ord}|${e.type}|${qty}`;
      },
      e => `${e.date} • ${e.cutterName} • ${e.articleTitle || e.article} (${e.size}) • ${e.pairs} Pairs (${e.orderNo || e.customerName})`
    );

    // 3. Purchases (Date + Supplier + Material + Qty)
    collectGroups(
      purchases,
      'purchases',
      'Leather Purchase',
      p => {
        const dt = (p.date || '').slice(0, 10);
        const sup = (p.supplierId || p.supplierName || '').trim().toLowerCase();
        const mat = (p.material || '').trim().toLowerCase();
        const qty = Number(p.qty) || 0;
        if (!dt || !sup || !mat || qty <= 0) return null;
        return `${dt}|${sup}|${mat}|${qty}`;
      },
      p => `${p.date} • ${p.supplierName} • ${p.material} • ${p.qty} ${p.unit} (Rs. ${p.total.toLocaleString()})`
    );

    // 4. Cashbook (Date + Amount + Payment Mode + Type + Description)
    collectGroups(
      cashbook,
      'cashbook',
      'Cashbook',
      c => {
        const dt = (c.date || '').slice(0, 10);
        const amt = Number(c.amount) || 0;
        const cat = (c.category || '').trim().toLowerCase();
        const desc = (c.description || '').trim().toLowerCase();
        if (!dt || amt <= 0) return null;
        return `${dt}|${c.type}|${amt}|${c.paymentMode}|${cat}|${desc}`;
      },
      c => `${c.date} • ${c.type.toUpperCase()} • Rs. ${c.amount.toLocaleString()} • ${c.description}`
    );

    // 5. Expenses (Date + Title + Category + Amount)
    collectGroups(
      expenses,
      'expenses',
      'Factory Expenses',
      ex => {
        const dt = (ex.date || '').slice(0, 10);
        const amt = Number(ex.amount) || 0;
        const t = (ex.title || '').trim().toLowerCase();
        const cat = (ex.category || '').trim().toLowerCase();
        if (!dt || amt <= 0 || !t) return null;
        return `${dt}|${cat}|${t}|${amt}`;
      },
      ex => `${ex.date} • ${ex.title} (${ex.category}) • Rs. ${ex.amount.toLocaleString()}`
    );

    // 6. Export / Local Bills (Bill No + Date + Party + Amount)
    collectGroups(
      exportBills,
      'export_bills',
      'Ledger Bills',
      b => {
        const bno = (b.billNo || '').trim().toLowerCase();
        const dt = (b.date || '').slice(0, 10);
        const pid = (b.partyId || b.companyName || '').trim().toLowerCase();
        const amt = Number(b.billAmount) || 0;
        if (!bno || !dt || !pid) return null;
        return `${bno}|${dt}|${pid}|${amt}`;
      },
      b => `${b.billNo} • ${b.companyName} • ${b.totalPairs} Pairs • Rs. ${b.billAmount.toLocaleString()}`
    );

    return groups;
  };

  const cleanupDuplicateRecords = async (groups: DuplicateGroupPreview[]): Promise<{ removedCount: number }> => {
    assertCanDelete();
    const idsByCol = new Map<string, Set<string>>();
    let totalToRemove = 0;
    groups.forEach(g => {
      if (g.duplicates.length === 0) return;
      const set = idsByCol.get(g.collectionName) || new Set<string>();
      g.duplicates.forEach(d => {
        if (d.id) {
          set.add(d.id);
          totalToRemove += 1;
        }
      });
      idsByCol.set(g.collectionName, set);
    });

    if (totalToRemove === 0) {
      showToast('No duplicate entries found to remove.', 'info');
      return { removedCount: 0 };
    }

    const delIds = idsByCol.get('stock_delivery_history') || new Set<string>();
    const cutIds = idsByCol.get('cuttingEntries') || new Set<string>();
    const purIds = idsByCol.get('purchases') || new Set<string>();
    const cbIds = idsByCol.get('cashbook') || new Set<string>();
    const expIds = idsByCol.get('expenses') || new Set<string>();
    const billIds = idsByCol.get('export_bills') || new Set<string>();

    const now = new Date().toISOString();
    const removedDeliveries = deliveryHistory.filter(d => delIds.has(d.id));
    const removedPurchases = purchases.filter(p => purIds.has(p.id));
    const removedBills = exportBills.filter(b => billIds.has(b.id));

    // Rollback stored customer_orders.totalDelivered for removed duplicate deliveries
    const orderDeliveryDelta = new Map<string, number>();
    removedDeliveries.forEach(d => {
      const oId = d.orderId || d.customerOrderId;
      if (oId && (Number(d.quantity) || 0) > 0) {
        orderDeliveryDelta.set(oId, (orderDeliveryDelta.get(oId) || 0) + (Number(d.quantity) || 0));
      }
    });

    // Rollback rawMaterials stock and party balances for removed duplicate purchases/bills
    const rawMaterialDelta = new Map<string, number>();
    const partyBalanceDelta = new Map<string, number>();
    removedPurchases.forEach(p => {
      const matNorm = (p.material || '').trim().toLowerCase();
      if (matNorm && (Number(p.qty) || 0) > 0) {
        rawMaterialDelta.set(matNorm, (rawMaterialDelta.get(matNorm) || 0) + (Number(p.qty) || 0));
      }
      if (p.supplierId && (Number(p.remaining) || 0) !== 0) {
        partyBalanceDelta.set(p.supplierId, (partyBalanceDelta.get(p.supplierId) || 0) + (Number(p.remaining) || 0));
      }
    });
    removedBills.forEach(b => {
      if (b.partyId && (Number(b.billAmount) || 0) !== 0) {
        const signed = (b.entryType === 'give' ? -1 : 1) * (Number(b.billAmount) || 0);
        partyBalanceDelta.set(b.partyId, (partyBalanceDelta.get(b.partyId) || 0) - signed);
      }
    });

    if (delIds.size > 0) await markDeliveriesDeleted(delIds);
    if (cutIds.size > 0) await markCuttingIdsDeleted(cutIds);

    if (db) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      delIds.forEach(id => ops.push(b => b.delete(doc(db!, 'stock_delivery_history', id))));
      removedDeliveries.forEach(d => {
        if (d.dispatchHistoryId) ops.push(b => b.delete(doc(db!, 'order_dispatch_history', d.dispatchHistoryId!)));
      });
      cutIds.forEach(id => {
        ops.push(b => b.delete(doc(db!, 'cuttingEntries', id)));
        ops.push(b => b.delete(doc(db!, 'cutting_transactions', id)));
        ops.push(b => b.delete(doc(db!, 'stock_ledger', `stk-${id}`)));
      });
      purIds.forEach(id => ops.push(b => b.delete(doc(db!, 'purchases', id))));
      cbIds.forEach(id => ops.push(b => b.delete(doc(db!, 'cashbook', id))));
      expIds.forEach(id => ops.push(b => b.delete(doc(db!, 'expenses', id))));
      billIds.forEach(id => ops.push(b => b.delete(doc(db!, 'export_bills', id))));

      if (purIds.size > 0 || expIds.size > 0 || billIds.size > 0) {
        partyTransactions.forEach(pt => {
          if ((pt.referenceId && (purIds.has(pt.referenceId) || billIds.has(pt.referenceId))) || (pt.exportBillId && billIds.has(pt.exportBillId))) {
            ops.push(b => b.delete(doc(db!, 'party_transactions', pt.id)));
          }
        });
        cashbook.forEach(cb => {
          if (cb.referenceId && (purIds.has(cb.referenceId) || expIds.has(cb.referenceId))) {
            cbIds.add(cb.id);
            ops.push(b => b.delete(doc(db!, 'cashbook', cb.id)));
          }
        });
      }

      orderDeliveryDelta.forEach((delta, oId) => {
        const ord = orders.find(o => o.id === oId);
        if (ord) {
          const nextDelivered = Math.max(0, (ord.totalDelivered || 0) - delta);
          ops.push(b => b.update(doc(db!, 'customer_orders', oId), { totalDelivered: nextDelivered, updatedAt: now }));
        }
      });

      rawMaterialDelta.forEach((qtySub, matNorm) => {
        const rm = rawMaterials.find(r => (r.material || '').trim().toLowerCase() === matNorm);
        if (rm) {
          ops.push(b => b.update(doc(db!, 'raw_materials', rm.id), { currentStock: Math.max(0, (rm.currentStock || 0) - qtySub), updatedAt: now }));
        }
      });

      partyBalanceDelta.forEach((balDelta, pId) => {
        const party = parties.find(p => p.id === pId);
        if (party) {
          ops.push(b => b.update(doc(db!, 'parties', pId), { currentBalance: (party.currentBalance || 0) + balDelta, updatedAt: now }));
        }
      });

      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        ops.slice(i, i + 450).forEach(fn => fn(batch));
        await batch.commit();
      }
    }

    if (delIds.size > 0) {
      setDeliveryHistory(prev => prev.filter(d => !delIds.has(d.id)));
      const dispIds = new Set(removedDeliveries.map(d => d.dispatchHistoryId).filter(Boolean));
      if (dispIds.size > 0) setOrderDispatchHistory(prev => prev.filter(h => !dispIds.has(h.id)));
    }
    if (orderDeliveryDelta.size > 0) {
      setOrders(prev => prev.map(o => {
        const delta = orderDeliveryDelta.get(o.id);
        return delta ? { ...o, totalDelivered: Math.max(0, (o.totalDelivered || 0) - delta), updatedAt: now } : o;
      }));
    }
    if (rawMaterialDelta.size > 0) {
      setRawMaterials(prev => prev.map(r => {
        const sub = rawMaterialDelta.get((r.material || '').trim().toLowerCase());
        return sub ? { ...r, currentStock: Math.max(0, (r.currentStock || 0) - sub), updatedAt: now } : r;
      }));
    }
    if (partyBalanceDelta.size > 0) {
      setParties(prev => prev.map(p => {
        const delta = partyBalanceDelta.get(p.id);
        return delta ? { ...p, currentBalance: (p.currentBalance || 0) + delta, updatedAt: now } : p;
      }));
    }
    if (cutIds.size > 0) {
      setCuttingEntries(prev => prev.filter(e => !cutIds.has(e.id)));
      setCuttingTransactions(prev => prev.filter(t => !cutIds.has(t.id)));
    }
    if (purIds.size > 0) setPurchases(prev => prev.filter(p => !purIds.has(p.id)));
    if (cbIds.size > 0) setCashbook(prev => prev.filter(c => !cbIds.has(c.id)));
    if (expIds.size > 0) setExpenses(prev => prev.filter(e => !expIds.has(e.id)));
    if (billIds.size > 0) setExportBills(prev => prev.filter(b => !billIds.has(b.id)));
    if (purIds.size > 0 || billIds.size > 0) {
      setPartyTransactions(prev =>
        prev.filter(
          pt =>
            !(pt.referenceId && (purIds.has(pt.referenceId) || billIds.has(pt.referenceId))) &&
            !(pt.exportBillId && billIds.has(pt.exportBillId))
        )
      );
    }

    await resyncStockFromHistory(undefined, { silent: true });
    showToast(`${totalToRemove} duplicate entries saaf ho gayin aur stock & balances update ho gaye.`);
    return { removedCount: totalToRemove };
  };

  const updateSettings = (newSettings: Partial<FactorySettings>) => {
    if (currentUser && currentUser.role !== 'admin') {
      showToast('Access Denied - Admin Only', 'error');
      throw new Error('Access Denied - Admin Only');
    }
    const next: FactorySettings = { ...settings, ...newSettings, companyId: activeCompanyIdRef.current };
    setSettings(next);
    if (db) {
      void setDoc(doc(db, 'settings', 'factory'), stripUndefined(next), { merge: true }).catch(err => {
        console.error('Error saving factory settings to Firestore:', err);
      });
    }
    showToast('Factory settings saved successfully');
  };

  const adminDeleteCodeConfigured = Boolean(
    settings.adminDeleteCodeHash && settings.adminDeleteCodeHash.trim().length > 0
  );

  const setAdminDeleteCode = async (code: string): Promise<void> => {
    assertCanDelete();
    const trimmed = (code || '').trim();
    if (!/^\d{4,6}$/.test(trimmed)) {
      throw new Error('Admin Delete Code must be 4 to 6 digits (numbers only).');
    }
    const hash = await sha256Hex(trimmed);
    const cid = activeCompanyIdRef.current;
    const now = new Date().toISOString();
    if (db) {
      await rawSetDoc(
        rawDoc(db, 'settings', toCompanyScopedDocId('factory', cid)),
        stripUndefined({ companyId: cid, adminDeleteCodeHash: hash, updatedAt: now }),
        { merge: true }
      );
      if (currentUser?.role === 'admin') {
        await rawSetDoc(
          rawDoc(db, 'admin_settings', toCompanyScopedDocId('security', cid)),
          stripUndefined({ companyId: cid, adminDeleteCodeHash: hash, updatedAt: now }),
          { merge: true }
        ).catch(() => {});
      }
    }
    setSettings(prev => ({ ...prev, adminDeleteCodeHash: hash }));
    showToast('Admin Delete Code saved securely.', 'success');
  };

  const verifyAdminDeleteCode = async (code: string): Promise<boolean> => {
    const storedHash = (settings.adminDeleteCodeHash || '').trim();
    if (!storedHash) return false;
    const trimmed = (code || '').trim();
    if (!trimmed) return false;
    const candidateHash = await sha256Hex(trimmed);
    return candidateHash === storedHash;
  };

  const changeAdminDeleteCode = async (oldCode: string, newCode: string): Promise<void> => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Only Admin can change Admin Delete Code.');
    }
    const storedHash = (settings.adminDeleteCodeHash || '').trim();
    if (storedHash) {
      const ok = await verifyAdminDeleteCode(oldCode);
      if (!ok) {
        throw new Error('Old Admin Code is incorrect.');
      }
    }
    const trimmedNew = (newCode || '').trim();
    if (!/^\d{4,6}$/.test(trimmedNew)) {
      throw new Error('New Admin Code must be 4 to 6 digits (numbers only).');
    }
    const nextHash = await sha256Hex(trimmedNew);
    const cid = activeCompanyIdRef.current;
    const now = new Date().toISOString();
    const historyEntry: KeyChangeHistoryEntry = {
      id: uniqueId('khist'),
      keyId: 'deleteKey',
      keyLabel: 'Admin Delete Code',
      changedAt: now,
      changedBy: currentUser.fullName || currentUser.name || 'Admin'
    };
    const nextHistory = [historyEntry, ...keysHistory].slice(0, 100);
    if (db) {
      await rawSetDoc(
        rawDoc(db, 'settings', toCompanyScopedDocId('factory', cid)),
        stripUndefined({ companyId: cid, adminDeleteCodeHash: nextHash, updatedAt: now }),
        { merge: true }
      );
      await rawSetDoc(
        rawDoc(db, 'admin_settings', toCompanyScopedDocId('security', cid)),
        stripUndefined({
          companyId: cid,
          adminDeleteCodeHash: nextHash,
          keysHistory: nextHistory,
          updatedAt: now,
          updatedBy: currentUser.fullName || currentUser.name || 'Admin'
        }),
        { merge: true }
      );
    }
    setSettings(prev => ({ ...prev, adminDeleteCodeHash: nextHash }));
    setKeysHistory(nextHistory);
    showToast('Admin Delete Code updated successfully.', 'success');
  };

  const getEffectiveAdminAccessKey = (): string =>
    (
      activeCompany?.adminAccessKey ||
      activeCompany?.companyKey ||
      settings.adminAccessKey ||
      (activeCompanyIdRef.current === COMPANY_A_ID ? COMPANY_A_KEY : '')
    ).trim();

  const getEffectiveManagerAccessKey = (): string =>
    (
      activeCompany?.managerAccessKey ||
      settings.managerAccessKey ||
      DEFAULT_MANAGER_ACCESS_KEY
    ).trim();

  const revealSecurityKeyForAdmin = async (keyId: SecurityKeyId): Promise<string> => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Access Denied - Admin Only');
    }
    switch (keyId) {
      case 'adminAccessKey':
      case 'companyKey':
        return getEffectiveAdminAccessKey();
      case 'managerAccessKey':
        return getEffectiveManagerAccessKey();
      case 'deleteKey': {
        const rawDel = (settings.deleteKey || 'junnaid34').trim();
        return rawDel === 'JUNAID34' ? 'junnaid34' : rawDel;
      }
      case 'exportLedgerKey':
        return resolveEffectiveExportLedgerKey(settings);
      case 'settingsAdminKey':
        return (settings.settingsAdminKey || '1234').trim();
      case 'dashboardAdminKey':
        return (settings.dashboardAdminKey || settings.settingsAdminKey || '1234').trim();
      case 'deletePin':
        return (settings.deletePin || '1234').trim();
      case 'localManagerKey':
        return (settings.localManagerKey || '').trim() || 'Default (Server Protected)';
      default:
        return '';
    }
  };

  const verifySecurityKey = async (
    keyId: SecurityKeyId,
    oldKeyInput: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { ok: false, error: 'Access Denied - Admin Only' };
    }
    const candidate = (oldKeyInput || '').trim();
    if (!candidate) {
      return { ok: false, error: 'Old Key is required.' };
    }

    if (keyId === 'adminAccessKey' || keyId === 'companyKey') {
      const currentAdminKey = getEffectiveAdminAccessKey();
      if (candidate !== currentAdminKey) {
        return { ok: false, error: 'Old Key is incorrect.' };
      }
      return { ok: true };
    }

    if (keyId === 'managerAccessKey') {
      const currentMgrKey = getEffectiveManagerAccessKey();
      if (candidate !== currentMgrKey) {
        return { ok: false, error: 'Old Key is incorrect.' };
      }
      return { ok: true };
    }

    if (keyId === 'deleteKey') {
      const rawDel = (settings.deleteKey || 'junnaid34').trim();
      const expected = rawDel === 'JUNAID34' ? 'junnaid34' : rawDel;
      if (candidate !== expected) {
        return { ok: false, error: 'Old Key is incorrect.' };
      }
      return { ok: true };
    }

    if (keyId === 'exportLedgerKey') {
      const expected = resolveEffectiveExportLedgerKey(settings);
      if (candidate !== expected) {
        return { ok: false, error: 'Old Key is incorrect.' };
      }
      return { ok: true };
    }

    if (keyId === 'settingsAdminKey') {
      const expected = (settings.settingsAdminKey || '1234').trim();
      if (candidate !== expected) {
        return { ok: false, error: 'Old Key is incorrect.' };
      }
      return { ok: true };
    }

    if (keyId === 'dashboardAdminKey') {
      const expected = (settings.dashboardAdminKey || settings.settingsAdminKey || '1234').trim();
      if (candidate !== expected) {
        return { ok: false, error: 'Old Key is incorrect.' };
      }
      return { ok: true };
    }

    if (keyId === 'deletePin') {
      const expected = (settings.deletePin || '1234').trim();
      if (candidate !== expected) {
        return { ok: false, error: 'Old Key is incorrect.' };
      }
      return { ok: true };
    }

    if (keyId === 'localManagerKey') {
      const overrideMgrKey = (settings.localManagerKey || '').trim();
      if (overrideMgrKey) {
        return candidate === overrideMgrKey
          ? { ok: true }
          : { ok: false, error: 'Old Key is incorrect.' };
      }
      const matchesDefault = await isManagerKeyValue(candidate);
      return matchesDefault
        ? { ok: true }
        : { ok: false, error: 'Old Key is incorrect.' };
    }

    return { ok: false, error: 'Unsupported key type.' };
  };

  const updateSecurityKey = async (params: {
    keyId: SecurityKeyId;
    keyLabel: string;
    oldKey: string;
    newKey: string;
    confirmKey: string;
  }): Promise<void> => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Access Denied - Admin Only');
    }
    const { keyId, keyLabel } = params;
    const oldTrimmed = (params.oldKey || '').trim();
    const newTrimmed = (params.newKey || '').trim();
    const confirmTrimmed = (params.confirmKey || '').trim();

    const oldCheck = await verifySecurityKey(keyId, oldTrimmed);
    if (!oldCheck.ok) {
      throw new Error(oldCheck.error || 'Old Key is incorrect.');
    }
    if (!newTrimmed || newTrimmed.length < 4) {
      throw new Error('New Key must be at least 4 characters long.');
    }
    if (newTrimmed !== confirmTrimmed) {
      throw new Error('New Key and Confirm New Key do not match.');
    }

    const cid = activeCompanyIdRef.current;
    const now = new Date().toISOString();

    if (keyId === 'exportLedgerKey' || keyId === 'settingsAdminKey') {
      if (await isManagerKeyValue(newTrimmed)) {
        throw new Error('Admin Key must be different from the Local Manager Key.');
      }
    }
    if (keyId === 'localManagerKey') {
      if (
        newTrimmed === resolveEffectiveExportLedgerKey(settings) ||
        newTrimmed === (settings.settingsAdminKey || '1234').trim()
      ) {
        throw new Error('Local Manager Key must be different from Admin Keys.');
      }
    }
    if (keyId === 'adminAccessKey' || keyId === 'companyKey') {
      const currentMgrKey = getEffectiveManagerAccessKey();
      if (newTrimmed === currentMgrKey) {
        throw new Error('Admin Access Key and Manager Access Key must be different.');
      }
      let allCompanies = companies;
      if (db) {
        const snap = await rawGetDocs(rawCollection(db, 'erp_companies')).catch(() => null);
        if (snap) {
          allCompanies = snap.docs.map(d => ({ ...d.data(), id: d.id } as ErpCompany));
        }
      }
      const conflict = allCompanies.find(
        c =>
          c.id !== cid &&
          ((c.adminAccessKey || c.companyKey || '').trim().toLowerCase() === newTrimmed.toLowerCase() ||
            (c.managerAccessKey || '').trim().toLowerCase() === newTrimmed.toLowerCase())
      );
      if (conflict) {
        throw new Error('This Access Key is already assigned.');
      }
    }
    if (keyId === 'managerAccessKey') {
      const currentAdmKey = getEffectiveAdminAccessKey();
      if (newTrimmed === currentAdmKey) {
        throw new Error('Manager Access Key and Admin Access Key must be different.');
      }
    }

    // Store Date & Time metadata ONLY in Keys History — never store old or new keys
    const historyEntry: KeyChangeHistoryEntry = {
      id: uniqueId('khist'),
      keyId,
      keyLabel,
      changedAt: now,
      changedBy: currentUser.fullName || currentUser.name || 'Admin'
    };
    const nextHistory = [historyEntry, ...keysHistory].slice(0, 100);

    const isAdminAccessUpdate = keyId === 'adminAccessKey' || keyId === 'companyKey';
    const isManagerAccessUpdate = keyId === 'managerAccessKey';

    const currentAdminAccessKey = isAdminAccessUpdate ? newTrimmed : getEffectiveAdminAccessKey();
    const currentManagerAccessKey = isManagerAccessUpdate ? newTrimmed : getEffectiveManagerAccessKey();
    const currentDeleteKey =
      keyId === 'deleteKey'
        ? newTrimmed
        : (settings.deleteKey && settings.deleteKey !== 'JUNAID34' ? settings.deleteKey : 'junnaid34').trim();
    const currentExportLedgerKey =
      keyId === 'exportLedgerKey' ? newTrimmed : resolveEffectiveExportLedgerKey(settings);
    const nextExportCustomized = Boolean(
      keyId === 'exportLedgerKey' || settings.exportLedgerKeyCustomized
    );
    const currentSettingsAdminKey =
      keyId === 'settingsAdminKey' ? newTrimmed : (settings.settingsAdminKey || '1234').trim();
    const currentDashboardAdminKey =
      keyId === 'dashboardAdminKey' ? newTrimmed : (settings.dashboardAdminKey || settings.settingsAdminKey || '1234').trim();
    const currentDeletePin =
      keyId === 'deletePin' ? newTrimmed : (settings.deletePin || '1234').trim();
    const currentLocalManagerKey =
      keyId === 'localManagerKey' ? newTrimmed : (settings.localManagerKey || '').trim();

    const adminSettingsDocId = toCompanyScopedDocId('security', cid);
    const adminSettingsPayload: AdminSecuritySettings = stripUndefined({
      id: adminSettingsDocId,
      companyId: cid,
      companyKey: currentAdminAccessKey,
      adminAccessKey: currentAdminAccessKey,
      managerAccessKey: currentManagerAccessKey,
      deleteKey: currentDeleteKey,
      exportLedgerKey: currentExportLedgerKey,
      settingsAdminKey: currentSettingsAdminKey,
      dashboardAdminKey: currentDashboardAdminKey,
      deletePin: currentDeletePin,
      ...(currentLocalManagerKey ? { localManagerKey: currentLocalManagerKey } : {}),
      keysHistory: nextHistory,
      updatedAt: now,
      updatedBy: currentUser.fullName || currentUser.name || 'Admin'
    });

    if (db) {
      await rawSetDoc(rawDoc(db, 'admin_settings', adminSettingsDocId), adminSettingsPayload, { merge: true });

      if (isAdminAccessUpdate) {
        await rawSetDoc(
          rawDoc(db, 'erp_companies', cid),
          {
            companyKey: newTrimmed,
            adminAccessKey: newTrimmed,
            normalizedKey: newTrimmed.toLowerCase(),
            updatedAt: now
          },
          { merge: true }
        );
        await rawSetDoc(
          rawDoc(db, 'settings', toCompanyScopedDocId('factory', cid)),
          stripUndefined({
            companyId: cid,
            adminAccessKey: newTrimmed,
            updatedAt: now
          }),
          { merge: true }
        );
      } else if (isManagerAccessUpdate) {
        await rawSetDoc(
          rawDoc(db, 'erp_companies', cid),
          {
            managerAccessKey: newTrimmed,
            updatedAt: now
          },
          { merge: true }
        );
        await rawSetDoc(
          rawDoc(db, 'settings', toCompanyScopedDocId('factory', cid)),
          stripUndefined({
            companyId: cid,
            managerAccessKey: newTrimmed,
            updatedAt: now
          }),
          { merge: true }
        );
      } else {
        await rawSetDoc(
          rawDoc(db, 'settings', toCompanyScopedDocId('factory', cid)),
          stripUndefined({
            companyId: cid,
            deleteKey: currentDeleteKey,
            exportLedgerKey: currentExportLedgerKey,
            ...(nextExportCustomized ? { exportLedgerKeyCustomized: true } : {}),
            settingsAdminKey: currentSettingsAdminKey,
            dashboardAdminKey: currentDashboardAdminKey,
            deletePin: currentDeletePin,
            ...(currentLocalManagerKey ? { localManagerKey: currentLocalManagerKey } : {}),
            updatedAt: now
          }),
          { merge: true }
        );
      }
    }

    if (isAdminAccessUpdate) {
      setCompanies(prev =>
        prev.map(c =>
          c.id === cid
            ? {
                ...c,
                companyKey: newTrimmed,
                adminAccessKey: newTrimmed,
                normalizedKey: newTrimmed.toLowerCase(),
                updatedAt: now
              }
            : c
        )
      );
      setSettings(prev => ({ ...prev, adminAccessKey: newTrimmed }));
    } else if (isManagerAccessUpdate) {
      setCompanies(prev =>
        prev.map(c => (c.id === cid ? { ...c, managerAccessKey: newTrimmed, updatedAt: now } : c))
      );
      setSettings(prev => ({ ...prev, managerAccessKey: newTrimmed }));
    } else {
      setSettings(prev => ({
        ...prev,
        deleteKey: currentDeleteKey,
        exportLedgerKey: currentExportLedgerKey,
        ...(nextExportCustomized ? { exportLedgerKeyCustomized: true } : {}),
        settingsAdminKey: currentSettingsAdminKey,
        dashboardAdminKey: currentDashboardAdminKey,
        deletePin: currentDeletePin,
        ...(currentLocalManagerKey ? { localManagerKey: currentLocalManagerKey } : {})
      }));
    }

    setKeysHistory(nextHistory);
    showToast('Key Changed Successfully', 'success');
  };

  // --- Customer PO Orders Management & Auto-Sync ---
  const createPurchaseOrder = async (data: {
    poNo: string;
    companyName: string;
    customerId?: string;
    ledgerScope?: 'export' | 'local';
    poDate: string;
    deliveryDate: string;
    article: string;
    sizes: PurchaseOrderSizeRow[];
    status: POStatus;
    remarks?: string;
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentType?: string;
  }): Promise<PurchaseOrder> => {
    const now = new Date().toISOString();
    const id = uniqueId('po');
    const cleanSizes: PurchaseOrderSizeRow[] = (data.sizes || []).map((row, idx) => {
      const qty = Math.max(0, Number(row.quantity) || 0);
      const rate = Math.max(0, Number(row.rate) || 0);
      return {
        id: row.id || uniqueId(`posz-${idx + 1}`),
        size: String(row.size || '').trim(),
        quantity: qty,
        rate,
        amount: Number((qty * rate).toFixed(2))
      };
    });
    const totalPairs = cleanSizes.reduce((s, r) => s + r.quantity, 0);
    const totalAmount = Number(cleanSizes.reduce((s, r) => s + r.amount, 0).toFixed(2));
    const matchedParty =
      (data.customerId ? parties.find(p => p.id === data.customerId) : undefined) ||
      parties.find(p => (p.name || '').trim().toLowerCase() === data.companyName.trim().toLowerCase());
    const resolvedScope: 'export' | 'local' =
      data.ledgerScope || (matchedParty?.ledgerScope === 'local' ? 'local' : 'export');

    const newPo: PurchaseOrder = {
      id,
      poNo: data.poNo.trim(),
      companyName: data.companyName.trim(),
      customerId: data.customerId || matchedParty?.id || '',
      ledgerScope: resolvedScope,
      poDate: data.poDate,
      deliveryDate: data.deliveryDate,
      article: data.article.trim(),
      sizes: cleanSizes,
      totalPairs,
      totalAmount,
      status: data.status || 'Pending',
      remarks: (data.remarks || '').trim(),
      attachmentUrl: data.attachmentUrl || undefined,
      attachmentName: data.attachmentName || undefined,
      attachmentType: data.attachmentType || undefined,
      createdAt: now,
      updatedAt: now
    };

    if (db) {
      try {
        await setDoc(doc(db, 'purchase_orders', id), stripUndefined(newPo));
      } catch (err) {
        console.error('Error creating PO in Firestore:', err);
        throw new Error('Failed to save PO Order. Check attachment size or connection.');
      }
    }

    setPurchaseOrders(prev => [newPo, ...prev.filter(p => p.id !== id)]);
    showToast(`PO ${newPo.poNo} created successfully`);
    return newPo;
  };

  const updatePurchaseOrder = async (
    poId: string,
    updates: {
      poNo: string;
      companyName: string;
      customerId?: string;
      ledgerScope?: 'export' | 'local';
      poDate: string;
      deliveryDate: string;
      article: string;
      sizes: PurchaseOrderSizeRow[];
      status: POStatus;
      remarks?: string;
      attachmentUrl?: string;
      attachmentName?: string;
      attachmentType?: string;
    }
  ): Promise<void> => {
    const existing = purchaseOrders.find(p => p.id === poId);
    if (!existing) throw new Error('PO not found.');
    const now = new Date().toISOString();
    const cleanSizes: PurchaseOrderSizeRow[] = (updates.sizes || []).map((row, idx) => {
      const qty = Math.max(0, Number(row.quantity) || 0);
      const rate = Math.max(0, Number(row.rate) || 0);
      return {
        id: row.id || uniqueId(`posz-${idx + 1}`),
        size: String(row.size || '').trim(),
        quantity: qty,
        rate,
        amount: Number((qty * rate).toFixed(2))
      };
    });
    const totalPairs = cleanSizes.reduce((s, r) => s + r.quantity, 0);
    const totalAmount = Number(cleanSizes.reduce((s, r) => s + r.amount, 0).toFixed(2));
    const matchedParty =
      (updates.customerId ? parties.find(p => p.id === updates.customerId) : undefined) ||
      parties.find(p => (p.name || '').trim().toLowerCase() === updates.companyName.trim().toLowerCase());

    const payload: PurchaseOrder = {
      ...existing,
      poNo: updates.poNo.trim(),
      companyName: updates.companyName.trim(),
      customerId: updates.customerId || matchedParty?.id || existing.customerId || '',
      ledgerScope: updates.ledgerScope || existing.ledgerScope || (matchedParty?.ledgerScope === 'local' ? 'local' : 'export'),
      poDate: updates.poDate,
      deliveryDate: updates.deliveryDate,
      article: updates.article.trim(),
      sizes: cleanSizes,
      totalPairs,
      totalAmount,
      status: existing.convertedOrderId && updates.status !== 'Cancelled' ? existing.status : updates.status,
      remarks: (updates.remarks || '').trim(),
      attachmentUrl: updates.attachmentUrl,
      attachmentName: updates.attachmentName,
      attachmentType: updates.attachmentType,
      updatedAt: now
    };

    if (db) {
      try {
        await setDoc(doc(db, 'purchase_orders', poId), stripUndefined({
          ...payload,
          attachmentUrl: payload.attachmentUrl ?? deleteField(),
          attachmentName: payload.attachmentName ?? deleteField(),
          attachmentType: payload.attachmentType ?? deleteField()
        }), { merge: true });
      } catch (err) {
        console.error('Error updating PO in Firestore:', err);
        throw new Error('Failed to update PO Order.');
      }
    }

    setPurchaseOrders(prev => prev.map(p => (p.id === poId ? payload : p)));
    showToast(`PO ${payload.poNo} updated successfully`);
  };

  const deletePurchaseOrder = async (
    poId: string,
    opts?: { skipRecycleBin?: boolean; reason?: string }
  ): Promise<void> => {
    assertCanDelete();
    const existing = purchaseOrders.find(p => p.id === poId);
    if (!opts?.skipRecycleBin && existing) {
      await archiveToRecycleBin({
        whatWasDeleted: `PO Order: ${existing.poNo} (${existing.companyName} - ${existing.article})`,
        module: 'PO Orders',
        itemType: 'purchase_order',
        deletedBy: 'Admin',
        reason: opts?.reason,
        originalData: existing
      });
    }
    if (db) {
      try {
        await deleteDoc(doc(db, 'purchase_orders', poId));
      } catch (err) {
        console.error('Error deleting PO from Firestore:', err);
        throw new Error('Failed to delete PO Order.');
      }
    }
    setPurchaseOrders(prev => prev.filter(p => p.id !== poId));
    showToast(existing ? `PO ${existing.poNo} deleted` : 'PO deleted');
  };

  const convertPOToCustomerOrder = async (poId: string): Promise<CustomerOrder> => {
    const po = purchaseOrders.find(p => p.id === poId);
    if (!po) throw new Error('PO Order not found.');

    if (po.convertedOrderId) {
      const existingLinkedOrder = orders.find(o => o.id === po.convertedOrderId);
      if (existingLinkedOrder) {
        showToast(`PO ${po.poNo} is already converted to ${existingLinkedOrder.orderNo}`, 'info');
        return existingLinkedOrder;
      }
    }

    const companyNorm = po.companyName.trim().toLowerCase();
    const matchedParty = parties.find(
      p => p.type === 'customer' && (p.name || '').trim().toLowerCase() === companyNorm
    );
    const matchedCompany = orderCompanies.find(
      c => (c.normalizedName || c.name || '').trim().toLowerCase() === companyNorm
    );

    const sizeRows = (po.sizes || []).filter(s => s.size.trim().length > 0 && Number(s.quantity) > 0);
    if (sizeRows.length === 0) {
      throw new Error('PO must have at least one valid size and quantity before converting.');
    }
    if (sizeRows.some(s => !(Number(s.rate) > 0))) {
      throw new Error('Rate is mandatory on all sizes before converting PO to Customer Order.');
    }

    const totalPairs = sizeRows.reduce((acc, s) => acc + Number(s.quantity), 0);
    const totalAmount = Number(
      sizeRows.reduce((acc, s) => acc + Number(s.quantity) * Number(s.rate), 0).toFixed(2)
    );
    const avgRate = totalPairs > 0 ? Number((totalAmount / totalPairs).toFixed(4)) : 0;

    const createdOrder = await createCustomerOrder({
      customerId: po.customerId || matchedParty?.id || '',
      customerName: po.companyName,
      customerPhone: matchedCompany?.phone || matchedParty?.phone || '',
      ledgerScope: po.ledgerScope || matchedCompany?.ledgerScope || (matchedParty?.ledgerScope === 'local' ? 'local' : 'export'),
      orderDate: po.poDate || new Date().toISOString().split('T')[0],
      deliveryDate: po.deliveryDate,
      poId: po.id,
      poNo: po.poNo,
      notes: po.remarks || `Converted from PO ${po.poNo}`,
      totalAmount,
      items: [
        {
          article: po.article,
          title: po.article,
          gloveType: po.article,
          sizes: { small: 0, medium: 0, large: 0, xl: 0, xxl: 0 },
          customSizes: sizeRows.map((s, idx) => ({
            id: s.id || uniqueId(`cs-${idx + 1}`),
            size: s.size.trim(),
            quantity: Number(s.quantity),
            rate: Number(s.rate),
            amount: Number((Number(s.quantity) * Number(s.rate)).toFixed(2))
          })),
          totalPairs,
          qty: totalPairs,
          rate: avgRate,
          manualUnitRate: avgRate > 0 ? avgRate : null,
          amount: totalAmount
        }
      ]
    });

    const now = new Date().toISOString();
    const poUpdate = {
      status: 'Converted to Order' as POStatus,
      convertedOrderId: createdOrder.id,
      convertedOrderNo: createdOrder.orderNo,
      convertedAt: now,
      updatedAt: now
    };
    if (db) {
      try {
        await updateDoc(doc(db, 'purchase_orders', po.id), poUpdate);
      } catch (err) {
        console.error('Error updating PO conversion metadata in Firestore:', err);
      }
    }
    setPurchaseOrders(prev => prev.map(p => (p.id === po.id ? { ...p, ...poUpdate } : p)));
    showToast(`Converted ${po.poNo} to ${createdOrder.orderNo}`);
    return createdOrder;
  };

  // Auto-sync PO Status -> 'Completed' whenever its linked Customer Order is completed
  const poAutoSyncBusyRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (purchaseOrders.length === 0 || orders.length === 0) return;

    const toComplete: PurchaseOrder[] = [];
    purchaseOrders.forEach(po => {
      if (!po.convertedOrderId) return;
      if (po.status === 'Completed' || po.status === 'Cancelled') return;
      if (poAutoSyncBusyRef.current.has(po.id)) return;
      const ord = orders.find(o => o.id === po.convertedOrderId);
      if (!ord) return;

      let completed = ord.status === 'Completed' || ord.status === 'Closed';
      if (!completed) {
        const totalOrig = Number(ord.originalTotalPairs || ord.totalPairs || ord.totalQty || 0);
        if (totalOrig > 0) {
          const ordCustNorm = (ord.customerName || '').trim().toLowerCase();
          const ordEntries = cuttingEntries.filter(e => !e.isDeleted && e.orderId === ord.id);
          let netCut = 0;
          if (ordEntries.length > 0) {
            const seenCut = new Set<string>();
            ordEntries.forEach(e => {
              if (seenCut.has(e.id)) return;
              seenCut.add(e.id);
              const q = Math.abs(Number(e.pairs ?? (e as any).totalQty ?? 0));
              netCut += e.type === 'RETURN' ? -q : q;
            });
          } else {
            const txs = cuttingTransactions.filter(t => !t.isDeleted && t.orderId === ord.id);
            if (txs.length > 0) {
              txs.forEach(t => {
                const q = Math.abs(Number(t.totalQty ?? t.qty ?? 0));
                netCut += t.type === 'RETURN' ? -q : q;
              });
            }
          }

          let netDel = 0;
          const seenDel = new Set<string>();
          deliveryHistory.forEach(d => {
            if (d.article && d.article.includes(',')) return;
            const dCustNorm = (d.customerName || d.partyName || '').trim().toLowerCase();
            const matchOrd =
              d.orderId === ord.id ||
              d.customerOrderId === ord.id ||
              (!d.orderId && !d.customerOrderId && Boolean(ord.orderNo && d.orderNo === ord.orderNo) && (!dCustNorm || !ordCustNorm || dCustNorm === ordCustNorm));
            if (!matchOrd) return;
            if (ordCustNorm && dCustNorm && ordCustNorm !== dCustNorm) return;
            const q = Math.abs(Number(d.quantity) || 0);
            const sig = `${d.gatePassNo || d.billNo || d.id}_${d.article || ''}_${d.size || ''}_${q}_${d.date || d.deliveryDate || ''}`;
            if (seenDel.has(d.id) || seenDel.has(sig)) return;
            seenDel.add(d.id);
            seenDel.add(sig);
            netDel += q;
          });

          if (netCut >= totalOrig && netDel >= totalOrig) {
            completed = true;
          }
        }
      }

      if (completed) {
        toComplete.push(po);
      }
    });

    if (toComplete.length === 0) return;

    const now = new Date().toISOString();
    const idsToComplete = new Set(toComplete.map(p => p.id));
    toComplete.forEach(p => poAutoSyncBusyRef.current.add(p.id));
    setPurchaseOrders(prev =>
      prev.map(p => (idsToComplete.has(p.id) ? { ...p, status: 'Completed', updatedAt: now } : p))
    );
    if (db) {
      toComplete.forEach(po => {
        updateDoc(doc(db!, 'purchase_orders', po.id), { status: 'Completed', updatedAt: now })
          .catch(err => console.error('Error auto-completing PO in Firestore:', err))
          .finally(() => {
            poAutoSyncBusyRef.current.delete(po.id);
          });
      });
    }
  }, [purchaseOrders, orders, cuttingEntries, cuttingTransactions, deliveryHistory]);

  const clearAllFactoryData = async (): Promise<void> => {
    assertCanDelete();
    if (currentUser && currentUser.role !== 'admin') {
      throw new Error('Only Admin can clear all factory data.');
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      LEGACY_STORAGE_KEYS.forEach(k => window.localStorage.removeItem(k));
      window.localStorage.setItem(DEMO_SEEDED_STORAGE_KEY, 'true');
    }

    if (db) {
      try {
        const ordersSnap = await getDocs(collection(db, 'customer_orders'));
        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        for (const oDoc of ordersSnap.docs) {
          const histSnap = await getDocs(collection(db, 'customer_orders', oDoc.id, 'order_history'));
          histSnap.docs.forEach(h => {
            ops.push(b => b.delete(doc(db!, 'customer_orders', oDoc.id, 'order_history', h.id)));
          });
        }

        const allCollections = [
          'customer_orders',
          'purchase_orders',
          'parties',
          'party_transactions',
          'staff',
          'staff_ledger',
          'attendance',
          'products',
          'deleted_products',
          'cuttings',
          'cutters',
          'cutting_transactions',
          'cuttingEntries',
          'cutting_return_totals',
          'deleted_cutting_ids',
          'deleted_order_ids',
          'deleted_delivery_ids',
          'order_dispatch_history',
          'order_companies',
          'deleted_order_companies',
          'stock_ledger',
          'stock_management',
          'article_stock',
          'stock_delivery_history',
          'articles_master',
          'articles',
          'article_master',
          'sales_invoices',
          'purchases',
          'raw_materials',
          'expenses',
          'cashbook',
          'stitchers',
          'stitching_orders',
          'stitching_history',
          'stitcher_khata_transactions',
          'nasim_ledger_payments',
          'extra_cutting_transfers',
          'balance_transfers',
          'export_bills',
          'receive_bills'
        ];

        const snaps = await Promise.all(allCollections.map(col => getDocs(collection(db!, col))));
        snaps.forEach((snap, idx) => {
          const colName = allCollections[idx];
          snap.docs.forEach(d => {
            ops.push(b => b.delete(doc(db!, colName, d.id)));
          });
        });

        for (let i = 0; i < ops.length; i += 450) {
          const batch = writeBatch(db);
          ops.slice(i, i + 450).forEach(fn => fn(batch));
          await batch.commit();
        }
      } catch (err) {
        console.error('Error clearing all factory data from Firestore:', err);
        showToast('Failed to permanently clear all factory data.', 'error');
        throw err;
      }
    }

    deletedOrderIdsRef.current = new Set();
    deletedCuttingIdsRef.current = new Set();
    deletedDeliveryIdsRef.current = new Set();
    deletedProductNamesRef.current = new Set();

    setParties([]);
    setStaff([]);
    setProducts([]);
    setOrders([]);
    setCuttings([]);
    setCutters([]);
    setCuttingTransactions([]);
    setCuttingEntries([]);
    setOrderDispatchHistory([]);
    setOrderCompanies([]);
    setDeletedCompanyNorms([]);
    setStockLedger([]);
    setStockManagement([]);
    setArticleStock([]);
    setDeliveryHistory([]);
    setArticlesMaster([]);
    setArticleCatalog([]);
    setLegacyArticleMaster([]);
    setDeletedProductsList([]);
    setInvoices([]);
    setPartyTransactions([]);
    setStaffLedger([]);
    setPurchases([]);
    setRawMaterials([]);
    setExpenses([]);
    setCashbook([]);
    setAttendance([]);
    setStitchers([]);
    setStitchingOrders([]);
    setStitcherKhataTransactions([]);
    setStitchingHistory([]);
    setExtraCuttingTransfers([]);
    setBalanceTransfers([]);
    setExportBills([]);
    setReceiveBills([]);
    setPurchaseOrders([]);
    showToast('All factory records permanently deleted', 'info');
  };

  // Auth, Multi-Company, Company Key, Approvals, Permissions & Cloud Backup Engine
  const persistSessionToStorage = (user: ErpUserAccount | null, rememberMe: boolean) => {
    try {
      if (typeof window === 'undefined') return;
      if (!user) {
        window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
        window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
        window.localStorage.removeItem(LAST_ACTIVE_AT_KEY);
        return;
      }
      const ttl = rememberMe ? REMEMBER_ME_SESSION_MS : DEFAULT_SESSION_MS;
      const payload = JSON.stringify({
        userId: user.id,
        normalizedEmail: user.normalizedEmail,
        rememberMe,
        expiresAt: Date.now() + ttl,
        isManagerKeySession: user.id === 'mgr-local-key',
        managerUser: user.id === 'mgr-local-key' ? user : undefined
      });
      window.localStorage.setItem(AUTH_SESSION_STORAGE_KEY, payload);
      window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      window.localStorage.setItem(LAST_ACTIVE_AT_KEY, String(Date.now()));
    } catch {
      // ignore storage quota errors
    }
  };

  const persistGateUserToStorage = (user: ErpUserAccount | null) => {
    try {
      if (typeof window === 'undefined') return;
      if (!user) {
        window.localStorage.removeItem(AUTH_GATE_STORAGE_KEY);
        return;
      }
      window.localStorage.setItem(
        AUTH_GATE_STORAGE_KEY,
        JSON.stringify({ userId: user.id, user })
      );
    } catch {
      // ignore storage quota errors
    }
  };

  // Restore active session or pending/key/blocked auth gate cleanly from localStorage
  useEffect(() => {
    const restoreSession = async () => {
      try {
        if (typeof window === 'undefined') {
          setIsAuthLoading(false);
          return;
        }
        const rawLocal = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
        const rawSession = window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
        const raw = rawLocal || rawSession;
        const rawGate = window.localStorage.getItem(AUTH_GATE_STORAGE_KEY);

        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.expiresAt && Date.now() > Number(parsed.expiresAt)) {
            window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
            window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
            window.localStorage.removeItem(LAST_ACTIVE_AT_KEY);
          } else if (parsed?.isManagerKeySession && parsed?.managerUser) {
            const mUsr = parsed.managerUser as ErpUserAccount;
            setCurrentUser({ ...mUsr, companyId: getDocCompanyId(mUsr) });
            setAuthGateUser(null);
            persistGateUserToStorage(null);
            setIsAuthLoading(false);
            return;
          } else if (db && parsed?.userId) {
            const snap = await getDoc(rawDoc(db, 'erp_users', parsed.userId)).catch(() => null);
            if (snap && snap.exists()) {
              let usr = { ...snap.data(), id: snap.id } as ErpUserAccount;
              const isStuckAdmin =
                usr.role === 'admin' &&
                (usr.status === 'pending' || usr.status === 'needs_company_key' || !usr.status);
              if (isStuckAdmin) {
                const fixedCompanyId = getDocCompanyId(usr);
                usr = { ...usr, status: 'approved', companyId: fixedCompanyId };
                await rawSetDoc(
                  rawDoc(db, 'erp_users', usr.id),
                  { status: 'approved', companyId: fixedCompanyId, updatedAt: new Date().toISOString() },
                  { merge: true }
                ).catch(() => {});
              }
              if (usr.status === 'approved') {
                const normalized = { ...usr, companyId: getDocCompanyId(usr) };
                setCurrentUser(normalized);
                setAuthGateUser(null);
                persistGateUserToStorage(null);
                window.localStorage.setItem(LAST_ACTIVE_AT_KEY, String(Date.now()));
                setIsAuthLoading(false);
                return;
              }
              setCurrentUser(null);
              persistSessionToStorage(null, false);
              setAuthGateUser(usr);
              persistGateUserToStorage(usr);
              setIsAuthLoading(false);
              return;
            }
          }
        }

        if (rawGate) {
          const parsedGate = JSON.parse(rawGate);
          const gateUserId = parsedGate?.userId || parsedGate?.user?.id;
          if (db && gateUserId) {
            const snap = await getDoc(rawDoc(db, 'erp_users', gateUserId)).catch(() => null);
            if (snap && snap.exists()) {
              let usr = { ...snap.data(), id: snap.id } as ErpUserAccount;
              const isStuckAdmin =
                usr.role === 'admin' &&
                (usr.status === 'pending' || usr.status === 'needs_company_key' || !usr.status);
              if (isStuckAdmin) {
                const fixedCompanyId = getDocCompanyId(usr);
                usr = { ...usr, status: 'approved', companyId: fixedCompanyId };
                await rawSetDoc(
                  rawDoc(db, 'erp_users', usr.id),
                  { status: 'approved', companyId: fixedCompanyId, updatedAt: new Date().toISOString() },
                  { merge: true }
                ).catch(() => {});
              }
              if (usr.status === 'approved' && (usr.companyId || usr.role === 'admin')) {
                const normalized = { ...usr, companyId: getDocCompanyId(usr) };
                setCurrentUser(normalized);
                setAuthGateUser(null);
                persistGateUserToStorage(null);
                persistSessionToStorage(normalized, true);
              } else {
                setAuthGateUser(usr);
                persistGateUserToStorage(usr);
              }
              setIsAuthLoading(false);
              return;
            }
          }
          if (parsedGate?.user) {
            const cachedGateUser = parsedGate.user as ErpUserAccount;
            if (
              cachedGateUser.role === 'admin' &&
              (cachedGateUser.status === 'pending' || cachedGateUser.status === 'needs_company_key' || !cachedGateUser.status)
            ) {
              const normalized = { ...cachedGateUser, status: 'approved' as ErpApprovalStatus, companyId: getDocCompanyId(cachedGateUser) };
              setCurrentUser(normalized);
              setAuthGateUser(null);
              persistGateUserToStorage(null);
              persistSessionToStorage(normalized, true);
            } else {
              setAuthGateUser(cachedGateUser);
            }
          }
        }
      } catch {
        // ignore restore error
      } finally {
        setIsAuthLoading(false);
      }
    };
    void restoreSession();
  }, []);

  // Keep currentUser & authGateUser synced with live rawErpUsers snapshot (instant block, reject, & auto-approve)
  useEffect(() => {
    if (currentUser) {
      const liveMatch = rawErpUsers.find(u => u.id === currentUser.id);
      if (liveMatch) {
        if (liveMatch.role === 'admin' && (liveMatch.status === 'pending' || liveMatch.status === 'needs_company_key')) {
          return;
        }
        if (liveMatch.status !== 'approved') {
          setCurrentUser(null);
          persistSessionToStorage(null, false);
          setAuthGateUser(liveMatch);
          persistGateUserToStorage(liveMatch);
          showToast(
            liveMatch.status === 'blocked'
              ? 'You Are Blocked By Admin'
              : liveMatch.status === 'rejected'
                ? 'Admin Has Rejected Your Request - Access Denied'
                : 'Your account is pending Admin approval.',
            'error'
          );
        } else {
          const normalized = { ...liveMatch, companyId: getDocCompanyId(liveMatch) };
          if (
            normalized.updatedAt !== currentUser.updatedAt ||
            normalized.role !== currentUser.role ||
            normalized.companyId !== currentUser.companyId ||
            JSON.stringify(normalized.permissions) !== JSON.stringify(currentUser.permissions)
          ) {
            setCurrentUser(normalized);
          }
        }
      }
      return;
    }

    if (authGateUser) {
      const liveMatch = rawErpUsers.find(u => u.id === authGateUser.id);
      if (liveMatch) {
        if (
          liveMatch.role === 'admin' &&
          (liveMatch.status === 'approved' || liveMatch.status === 'pending' || liveMatch.status === 'needs_company_key')
        ) {
          const normalized = {
            ...liveMatch,
            status: 'approved' as ErpApprovalStatus,
            companyId: getDocCompanyId(liveMatch)
          };
          if (liveMatch.status !== 'approved' && db) {
            void rawSetDoc(
              rawDoc(db, 'erp_users', liveMatch.id),
              { status: 'approved', companyId: normalized.companyId, updatedAt: new Date().toISOString() },
              { merge: true }
            ).catch(() => {});
          }
          setAuthGateUser(null);
          persistGateUserToStorage(null);
          setCurrentUser(normalized);
          persistSessionToStorage(normalized, true);
          showToast('Welcome, Admin!', 'success');
        } else if (liveMatch.status === 'approved' && liveMatch.companyId) {
          const normalized = { ...liveMatch, companyId: getDocCompanyId(liveMatch) };
          setAuthGateUser(null);
          persistGateUserToStorage(null);
          setCurrentUser(normalized);
          persistSessionToStorage(normalized, true);
          showToast('Account approved! Welcome.', 'success');
        } else if (
          liveMatch.status !== authGateUser.status ||
          liveMatch.companyId !== authGateUser.companyId ||
          liveMatch.updatedAt !== authGateUser.updatedAt
        ) {
          setAuthGateUser(liveMatch);
          persistGateUserToStorage(liveMatch);
        }
      }
    }
  }, [rawErpUsers, currentUser, authGateUser]);

  const getLocalDateKey = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const downloadFullExcelBackup = () => {
    try {
      const wb = XLSX.utils.book_new();

      const ordersRows = orders.map(o => {
        const metrics = getOrderDerivedMetrics({
          order: o,
          deliveryHistory,
          orderDispatchHistory,
          deletedDeliveryIds: deletedDeliveryIdSet,
          cuttingEntries,
          cuttingTransactions,
          cuttings,
          deletedCuttingIds: deletedCuttingIdSet,
          extraCuttingTransfers,
          exportBills
        });
        const itemsSummary = (o.items || [])
          .map(it => `${it.title || it.gloveType || it.article || ''} (${it.qty || it.totalPairs || 0})`)
          .join('; ');
        return {
          'Order No': o.orderNo || o.id,
          'Customer': o.customerName || '',
          'Order Date': o.orderDate || o.createdAt || '',
          'Delivery Date': o.deliveryDate || '',
          'Status': o.status || '',
          'Total Qty': metrics.orderedQty,
          'Cutting Received': metrics.cuttingReceived,
          'Delivered Qty': metrics.delivered,
          'Pending Qty': metrics.remainingToDeliver,
          'Total Amount': o.totalAmount ?? 0,
          'Items': itemsSummary,
          'Notes': o.notes || '',
          'Created At': o.createdAt || ''
        };
      });

      const cuttingRows = [
        ...cuttingTransactions.map(t => ({
          'Source': 'Cutting Ledger',
          'Date': t.date || '',
          'Type': t.type || '',
          'Cutter': t.cutterName || '',
          'Order No': t.orderNo || t.customerOrder || '',
          'Customer': t.customerName || '',
          'Article': t.article || t.articleTitle || '',
          'Size': t.size || t.sizeName || '',
          'Qty': t.totalQty ?? t.qty ?? 0,
          'Rate': t.rate ?? 0,
          'Remarks': t.remarks || t.notes || ''
        })),
        ...cuttingEntries.map(e => ({
          'Source': 'Cutting Entry',
          'Date': e.date || '',
          'Type': e.type || 'RECEIVE',
          'Cutter': e.cutterName || '',
          'Order No': e.orderNo || '',
          'Customer': e.customerName || '',
          'Article': e.article || '',
          'Size': e.size || '',
          'Qty': e.pairs ?? 0,
          'Rate': e.rate ?? 0,
          'Remarks': e.remarks || ''
        })),
        ...cuttings.map(c => ({
          'Source': 'Legacy Cutting',
          'Date': c.date || c.createdAt || '',
          'Type': c.status || '',
          'Cutter': c.personName || '',
          'Order No': c.orderNo || '',
          'Customer': '',
          'Article': c.gloveType || '',
          'Size': c.size || 'Mixed',
          'Qty': c.qty ?? 0,
          'Rate': c.rate ?? 0,
          'Remarks': c.notes || ''
        }))
      ];

      const ledgerRows = [
        ...partyTransactions.map(p => ({
          'Ledger Type': 'Party Khata',
          'Date': p.date || '',
          'Party / Title': p.partyName || '',
          'Entry Type': p.type || '',
          'Debit / Bill': p.type === 'debit' ? p.amount : 0,
          'Credit / Paid': p.type === 'credit' ? p.amount : 0,
          'Amount': p.amount ?? 0,
          'Notes': p.description || ''
        })),
        ...exportBills.map(b => ({
          'Ledger Type': 'Export Bill',
          'Date': b.date || '',
          'Party / Title': b.companyName || b.billNo || '',
          'Entry Type': b.ledgerScope || 'export',
          'Debit / Bill': b.billAmount ?? 0,
          'Credit / Paid': b.paidAmount ?? 0,
          'Amount': (b.billAmount ?? 0) - (b.paidAmount ?? 0),
          'Notes': `Bill #${b.billNo || b.id}${b.description ? ` - ${b.description}` : ''}`
        })),
        ...receiveBills.map(b => ({
          'Ledger Type': 'Receive Bill',
          'Date': b.date || '',
          'Party / Title': b.partyName || b.billNo || '',
          'Entry Type': 'RECEIVE',
          'Debit / Bill': b.amount ?? 0,
          'Credit / Paid': b.paidAmount ?? 0,
          'Amount': (b.amount ?? 0) - (b.paidAmount ?? 0),
          'Notes': `Bill #${b.billNo || b.id}${b.description ? ` - ${b.description}` : ''}`
        })),
        ...cashbook.map(c => ({
          'Ledger Type': 'Cashbook',
          'Date': c.date || '',
          'Party / Title': c.category || '',
          'Entry Type': c.type || '',
          'Debit / Bill': c.type === 'out' ? c.amount : 0,
          'Credit / Paid': c.type === 'in' ? c.amount : 0,
          'Amount': c.amount ?? 0,
          'Notes': c.description || ''
        })),
        ...expenses.map(ex => ({
          'Ledger Type': 'Expense',
          'Date': ex.date || '',
          'Party / Title': ex.category || ex.title || '',
          'Entry Type': 'EXPENSE',
          'Debit / Bill': ex.amount ?? 0,
          'Credit / Paid': 0,
          'Amount': ex.amount ?? 0,
          'Notes': ex.notes || ''
        }))
      ];

      const stockRows = [
        ...stockManagement.map(s => ({
          'Stock Type': 'Factory Stock',
          'Article': s.article || s.articleName || '',
          'Size': s.size || '',
          'Available Qty': s.balance ?? s.qty ?? 0,
          'Total In': s.totalCuttingReceived ?? s.totalStock ?? 0,
          'Total Out': s.totalDelivered ?? 0,
          'Unit / Rate': s.rate ?? '',
          'Updated At': s.updatedAt || ''
        })),
        ...articleStock.map(a => ({
          'Stock Type': 'Article Stock',
          'Article': a.articleName || '',
          'Size': 'All Sizes',
          'Available Qty': a.totalAvailable ?? 0,
          'Total In': a.totalReceived ?? 0,
          'Total Out': a.totalDelivered ?? 0,
          'Unit / Rate': '',
          'Updated At': typeof a.lastUpdated === 'string' ? a.lastUpdated : ''
        })),
        ...rawMaterials.map(r => ({
          'Stock Type': 'Raw Material',
          'Article': r.material || '',
          'Size': r.unit || '',
          'Available Qty': r.currentStock ?? 0,
          'Total In': r.currentStock ?? 0,
          'Total Out': 0,
          'Unit / Rate': r.lastPurchaseRate ?? '',
          'Updated At': r.updatedAt || ''
        }))
      ];

      const userRows = erpUsers.map(u => ({
        'User ID': u.id,
        'Name': u.name || u.fullName || '',
        'Email': u.email || '',
        'Phone': u.phone || '',
        'Role': u.role || '',
        'Category': u.category || '',
        'Profession': u.profession || '',
        'Address': u.address || '',
        'Status': u.status || '',
        'Created At': u.createdAt || ''
      }));

      const appendSheetSafe = (sheetName: string, rows: Record<string, any>[], emptyNote: string) => {
        const ws = XLSX.utils.json_to_sheet(
          rows.length > 0 ? rows : [{ Info: emptyNote }]
        );
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
      };

      appendSheetSafe('Orders', ordersRows, 'No orders recorded yet');
      appendSheetSafe('Cutting', cuttingRows, 'No cutting records yet');
      appendSheetSafe('Ledger', ledgerRows, 'No ledger entries yet');
      appendSheetSafe('Stock', stockRows, 'No stock records yet');
      appendSheetSafe('Users', userRows, 'No users recorded yet');

      const todayKey = getLocalDateKey();
      const fileName = `Gloves-Factory-Backup-${todayKey}.xlsx`;
      XLSX.writeFile(wb, fileName);

      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(`gferp_last_excel_backup_date_${activeCompanyIdRef.current}`, todayKey);
      }
      setIsBackupReminderOpen(false);
      showToast(`Backup downloaded: ${fileName}`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not generate Excel backup.', 'error');
    }
  };

  const dismissBackupReminder = () => {
    const todayKey = getLocalDateKey();
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`gferp_backup_reminder_dismissed_${activeCompanyIdRef.current}`, todayKey);
    }
    setIsBackupReminderOpen(false);
  };

  const backupFactoryDataNow = async (opts?: { silent?: boolean }): Promise<ErpCloudBackup | null> => {
    if (!db) return null;
    const cid = activeCompanyIdRef.current;
    const adminEmail =
      currentUser?.role === 'admin'
        ? currentUser.normalizedEmail
        : erpUsers.find(u => u.role === 'admin')?.normalizedEmail || 'factory-admin';
    const docId = emailToDocKey(adminEmail);
    const now = new Date().toISOString();
    const backup: ErpCloudBackup = {
      id: docId,
      companyId: cid,
      adminEmail,
      factoryName: settings.factoryName || activeCompany?.name || 'Glove Factory ERP',
      createdAt: now,
      counts: {
        orders: orders.length,
        parties: parties.length,
        exportBills: exportBills.length,
        deliveryHistory: deliveryHistory.length,
        cuttingEntries: cuttingEntries.length
      },
      snapshot: {
        settings: stripUndefined(settings),
        ordersCount: orders.length,
        partiesCount: parties.length,
        exportBillsCount: exportBills.length,
        receiveBillsCount: receiveBills.length,
        deliveryHistoryCount: deliveryHistory.length
      }
    };
    await setDoc(doc(db, 'erp_cloud_backups', docId), stripUndefined(backup), { merge: true });
    setLastCloudBackupAt(now);
    const nextSettings: FactorySettings = { ...settings, companyId: cid, lastAutoBackupAt: now };
    setSettings(nextSettings);
    await setDoc(doc(db, 'settings', 'factory'), stripUndefined({ companyId: cid, lastAutoBackupAt: now }), { merge: true }).catch(() => {});
    if (!opts?.silent) {
      showToast('Cloud backup saved securely.', 'success');
    }
    return backup;
  };

  // Daily 8:00 PM Excel Backup Reminder for Admin ("Aaj ka Backup Download kar lein?")
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'admin') {
      setIsBackupReminderOpen(false);
      return;
    }
    const checkBackupReminder = () => {
      const now = new Date();
      if (now.getHours() < 20) return;
      const todayKey = getLocalDateKey();
      const cid = activeCompanyIdRef.current;
      const downloadedToday =
        typeof window !== 'undefined' &&
        window.localStorage?.getItem(`gferp_last_excel_backup_date_${cid}`) === todayKey;
      const dismissedToday =
        typeof window !== 'undefined' &&
        window.localStorage?.getItem(`gferp_backup_reminder_dismissed_${cid}`) === todayKey;
      if (!downloadedToday && !dismissedToday) {
        setIsBackupReminderOpen(true);
      }
    };
    checkBackupReminder();
    const interval = window.setInterval(checkBackupReminder, 60000);
    return () => window.clearInterval(interval);
  }, [currentUser?.id, currentUser?.role, activeCompanyId]);

  // Auto-purge Trash / Recycle Bin items older than 30 days (Admin session)
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'admin' || recycleBin.length === 0) return;
    const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const expiredItems = recycleBin.filter(item => {
      if (!item.deletedAt) return false;
      const deletedMs = new Date(item.deletedAt).getTime();
      if (Number.isNaN(deletedMs)) return false;
      return nowMs - deletedMs >= THIRTY_DAYS_MS;
    });
    if (expiredItems.length === 0) return;
    const expiredIds = new Set(expiredItems.map(i => i.id));
    setRecycleBin(prev => prev.filter(r => !expiredIds.has(r.id)));
    if (db) {
      void Promise.allSettled(
        expiredItems.map(item => deleteDoc(doc(db!, 'recycle_bin', item.id)))
      );
    }
  }, [currentUser?.id, currentUser?.role, recycleBin]);

  // Daily Auto-Backup at 11:00 PM (23:00) local time
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'admin') return;
    const checkAutoBackup = () => {
      const now = new Date();
      const todayKey = now.toISOString().slice(0, 10);
      const lastDate = (settings.lastAutoBackupAt || lastCloudBackupAt || '').slice(0, 10);
      if (now.getHours() >= 23 && lastDate !== todayKey) {
        void backupFactoryDataNow({ silent: true });
      }
    };
    const interval = window.setInterval(checkAutoBackup, 60000);
    return () => window.clearInterval(interval);
  }, [currentUser?.id, currentUser?.role, settings.lastAutoBackupAt, lastCloudBackupAt]);

  const getOccupiedAdminEmailsFromCloud = async (): Promise<string[]> => {
    const slotSet = new Set<string>();
    const addEmail = (raw?: string) => {
      const norm = normalizeEmail(raw || '');
      if (norm) slotSet.add(norm);
    };

    if (db) {
      const adminSnap = await rawGetDocs(query(rawCollection(db, 'erp_users'), where('role', '==', 'admin'))).catch(() => null);
      if (adminSnap) {
        adminSnap.docs.forEach(d => {
          const data = d.data() as ErpUserAccount;
          if (data.status === 'approved') {
            addEmail(data.normalizedEmail || data.email || '');
          }
        });
        return Array.from(slotSet);
      }
    }

    rawErpUsers
      .filter(u => u.role === 'admin' && u.status === 'approved')
      .forEach(u => addEmail(u.normalizedEmail || u.email));

    return Array.from(slotSet);
  };

  const sendServerOtp = async (
    email: string,
    purpose: 'admin_login' | 'admin_signup' | 'manager_signup' | 'forgot_code' | 'reset_password'
  ): Promise<{ email: string; expiresAt: number; resendAvailableAt: number; message: string }> => {
    const resp = await fetch('/api/auth/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), purpose })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Unable to send verification code.');
    }
    return {
      email: data.email || email.trim(),
      expiresAt: Number(data.expiresAt || Date.now() + 5 * 60 * 1000),
      resendAvailableAt: Number(data.resendAvailableAt || Date.now() + 60 * 1000),
      message:
        data.message ||
        'We have sent a 6-digit code to your Email. Check Inbox and Spam folder. Code will expire in 5 minutes.'
    };
  };

  const verifyServerOtp = async (email: string, code: string): Promise<string> => {
    const resp = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), code: code.trim() })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.verified) {
      throw new Error(data?.error || 'Wrong Verification Code');
    }
    return String(data?.resetToken || '');
  };

  const requestAdminLoginOtp = async (
    email: string,
    opts?: { requireExistingAdmin?: boolean }
  ) => {
    const cleanEmail = email.trim();
    const normEmail = normalizeEmail(cleanEmail);
    if (!normEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail)) {
      throw new Error('Please enter a valid Email address.');
    }
    return sendServerOtp(cleanEmail, opts?.requireExistingAdmin ? 'forgot_code' : 'admin_login');
  };

  const verifyAdminLoginOtp = async (params: {
    email: string;
    code: string;
    rememberMe: boolean;
  }): Promise<ErpUserAccount> => {
    const cleanEmail = params.email.trim();
    const normEmail = normalizeEmail(cleanEmail);
    if (!normEmail) {
      throw new Error('Email address is required.');
    }
    await verifyServerOtp(cleanEmail, params.code);
    const userId = `usr-${emailToDocKey(normEmail)}`;
    let userRecord = rawErpUsers.find(u => u.normalizedEmail === normEmail);
    if (!userRecord && db) {
      const snap = await getDoc(rawDoc(db, 'erp_users', userId)).catch(() => null);
      if (snap && snap.exists()) {
        userRecord = { ...snap.data(), id: snap.id } as ErpUserAccount;
      }
    }
    if (!userRecord) {
      throw new Error('No account found with this email. Please sign up first.');
    }
    const now = new Date().toISOString();
    const updatedUser: ErpUserAccount = {
      ...userRecord,
      companyId: getDocCompanyId(userRecord),
      lastLoginAt: now,
      updatedAt: now
    };
    if (updatedUser.status === 'approved') {
      setCurrentUser(updatedUser);
      setAuthGateUser(null);
      persistGateUserToStorage(null);
      persistSessionToStorage(updatedUser, params.rememberMe);
    } else {
      setCurrentUser(null);
      setAuthGateUser(updatedUser);
      persistGateUserToStorage(updatedUser);
    }
    return updatedUser;
  };

  const loginWithManagerKey = async (params: {
    managerKey: string;
    rememberMe: boolean;
  }): Promise<ErpUserAccount> => {
    const ok = await verifyLocalManagerKey(params.managerKey);
    if (!ok) {
      throw new Error('Wrong Manager Key');
    }
    const now = new Date().toISOString();
    const managerUser: ErpUserAccount = {
      id: 'mgr-local-key',
      fullName: 'Factory Manager',
      email: 'manager@factory.local',
      normalizedEmail: 'manager@factory.local',
      phone: '',
      companyId: COMPANY_A_ID,
      companyName: COMPANY_A_NAME,
      factoryName: COMPANY_A_NAME,
      role: 'manager',
      passwordHash: '',
      passwordSalt: '',
      status: 'approved',
      permissions: {
        canViewOrders: true,
        canAddDelivery: true,
        canViewBills: true,
        canViewStaff: true,
        canOpenSystemSettings: false,
        canEmptyRecycleBin: false
      },
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now
    };
    setCurrentUser(managerUser);
    setAuthGateUser(null);
    persistGateUserToStorage(null);
    persistSessionToStorage(managerUser, params.rememberMe);
    showToast('Logged in as Factory Manager.', 'success');
    return managerUser;
  };

  const signupAdminWithOtpCheck = async (params: {
    fullName: string;
    email: string;
    phone: string;
    factoryName: string;
    password: string;
  }) => {
    const cleanName = params.fullName.trim();
    const cleanEmail = params.email.trim();
    const normEmail = normalizeEmail(cleanEmail);
    if (!cleanName || !normEmail || !params.phone.trim() || !params.factoryName.trim()) {
      throw new Error('All fields are required for Admin registration.');
    }
    const pwdErr = validateStrongPassword(params.password);
    if (pwdErr) throw new Error(pwdErr);

    const existing = rawErpUsers.find(u => u.normalizedEmail === normEmail);
    if (existing) throw new Error('An account with this email already exists.');

    const { hash: passwordHash, salt: passwordSalt } = await hashPasswordPBKDF2(params.password);
    const otpResult = await sendServerOtp(cleanEmail, 'admin_signup');

    pendingOtpMapRef.current.set(normEmail, {
      kind: 'signup_admin',
      email: cleanEmail,
      normalizedEmail: normEmail,
      expiresAt: otpResult.expiresAt,
      resendAvailableAt: otpResult.resendAvailableAt,
      payload: {
        fullName: cleanName,
        email: cleanEmail,
        normalizedEmail: normEmail,
        phone: params.phone.trim(),
        factoryName: params.factoryName.trim(),
        passwordHash,
        passwordSalt
      }
    });

    return otpResult;
  };

  const signupManagerWithOtpCheck = async (params: {
    fullName: string;
    role: Exclude<ErpUserRole, 'admin'>;
    profession: string;
    phone: string;
    address: string;
    email: string;
    password: string;
  }) => {
    const cleanName = params.fullName.trim();
    const cleanEmail = params.email.trim();
    const normEmail = normalizeEmail(cleanEmail);
    if (!cleanName || !normEmail || !params.phone.trim()) {
      throw new Error('Full Name, Email, and Phone Number are required.');
    }
    const pwdErr = validateStrongPassword(params.password);
    if (pwdErr) throw new Error(pwdErr);

    const existing = rawErpUsers.find(u => u.normalizedEmail === normEmail);
    if (existing) throw new Error('An account with this email already exists.');

    const { hash: passwordHash, salt: passwordSalt } = await hashPasswordPBKDF2(params.password);
    const otpResult = await sendServerOtp(cleanEmail, 'manager_signup');

    pendingOtpMapRef.current.set(normEmail, {
      kind: 'signup_manager',
      email: cleanEmail,
      normalizedEmail: normEmail,
      expiresAt: otpResult.expiresAt,
      resendAvailableAt: otpResult.resendAvailableAt,
      payload: {
        fullName: cleanName,
        email: cleanEmail,
        normalizedEmail: normEmail,
        role: params.role,
        profession: params.profession.trim(),
        phone: params.phone.trim(),
        address: params.address.trim(),
        passwordHash,
        passwordSalt
      }
    });

    return otpResult;
  };

  const resendSignupOtp = async (email: string) => {
    const normEmail = normalizeEmail(email);
    const challenge = pendingOtpMapRef.current.get(normEmail);
    if (!challenge) {
      throw new Error('Verification session expired. Please submit the form again.');
    }
    const otpPurpose =
      challenge.kind === 'signup_admin'
        ? 'admin_signup'
        : challenge.kind === 'signup_manager'
          ? 'manager_signup'
          : 'reset_password';
    const otpResult = await sendServerOtp(challenge.email, otpPurpose);
    challenge.expiresAt = otpResult.expiresAt;
    challenge.resendAvailableAt = otpResult.resendAvailableAt;
    pendingOtpMapRef.current.set(normEmail, challenge);
    return {
      expiresAt: otpResult.expiresAt,
      resendAvailableAt: otpResult.resendAvailableAt,
      message: otpResult.message
    };
  };

  const verifySignupOtpAndCreateAccount = async (email: string, enteredOtp: string): Promise<ErpUserAccount> => {
    const normEmail = normalizeEmail(email);
    const challenge = pendingOtpMapRef.current.get(normEmail);
    if (!challenge) {
      throw new Error('Verification session expired. Please request a new code.');
    }
    await verifyServerOtp(challenge.email, enteredOtp);
    const isAdmin = challenge.kind === 'signup_admin';
    const now = new Date().toISOString();
    const userId = `usr-${emailToDocKey(normEmail)}`;
    const userRecord: ErpUserAccount = {
      id: userId,
      fullName: challenge.payload.fullName,
      email: challenge.payload.email,
      normalizedEmail: normEmail,
      phone: challenge.payload.phone,
      address: challenge.payload.address || '',
      factoryName: challenge.payload.factoryName || '',
      role: isAdmin ? 'admin' : challenge.payload.role,
      profession: challenge.payload.profession || '',
      passwordHash: challenge.payload.passwordHash,
      passwordSalt: challenge.payload.passwordSalt,
      status: 'needs_company_key',
      permissions: isAdmin ? { ...ADMIN_ALL_PERMISSIONS } : { ...ALL_OFF_PERMISSIONS },
      createdAt: now,
      updatedAt: now
    };
    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_users', userId), stripUndefined(userRecord));
    }
    pendingOtpMapRef.current.delete(normEmail);
    setRawErpUsers(prev => upsertById(prev, userRecord));
    setAuthGateUser(userRecord);
    persistGateUserToStorage(userRecord);
    return userRecord;
  };

  const fetchAllCompaniesMerged = async (): Promise<ErpCompany[]> => {
    let companyList: ErpCompany[] = companies;
    if (db) {
      const snap = await rawGetDocs(rawCollection(db, 'erp_companies')).catch(() => null);
      if (snap) {
        const fetched = snap.docs.map(d => {
          const data = d.data();
          const admKey = (data?.adminAccessKey || data?.companyKey || (d.id === COMPANY_A_ID ? COMPANY_A_KEY : '')).trim();
          const mgrKey = (data?.managerAccessKey || (d.id === COMPANY_A_ID ? DEFAULT_MANAGER_ACCESS_KEY : '')).trim();
          return {
            ...data,
            id: d.id,
            ...(admKey ? { companyKey: admKey, adminAccessKey: admKey } : {}),
            ...(mgrKey ? { managerAccessKey: mgrKey } : {})
          } as ErpCompany;
        });
        if (fetched.length > 0) {
          const map = new Map<string, ErpCompany>();
          companyList.forEach(c => map.set(c.id, c));
          fetched.forEach(c => map.set(c.id, c));
          companyList = Array.from(map.values());
          setCompanies(companyList);
        }
      }
    }
    return companyList;
  };

  const resolveCompanyByRoleKey = async (
    keyInput: string,
    portal: 'admin' | 'manager'
  ): Promise<ErpCompany> => {
    const trimmedKey = (keyInput || '').trim();
    if (!trimmedKey) {
      throw new Error(portal === 'admin' ? 'Wrong Admin Access Key' : 'Wrong Manager Access Key');
    }

    const companyList = await fetchAllCompaniesMerged();

    if (portal === 'admin') {
      let matched = companyList.find(
        c => (c.adminAccessKey || c.companyKey || '').trim() === trimmedKey
      );
      const hasCompanyAWithAdminKey = companyList.some(
        c => c.id === COMPANY_A_ID && Boolean((c.adminAccessKey || c.companyKey || '').trim())
      );
      if (!matched && !hasCompanyAWithAdminKey && trimmedKey === COMPANY_A_KEY) {
        matched = {
          id: COMPANY_A_ID,
          name: COMPANY_A_NAME,
          companyKey: COMPANY_A_KEY,
          adminAccessKey: COMPANY_A_KEY,
          managerAccessKey: DEFAULT_MANAGER_ACCESS_KEY,
          createdAt: '2026-01-01T00:00:00.000Z'
        };
      }
      if (!matched) {
        const isManagerKeyAttempt =
          companyList.some(c => (c.managerAccessKey || '').trim() === trimmedKey) ||
          trimmedKey === (settings.managerAccessKey || DEFAULT_MANAGER_ACCESS_KEY).trim();
        if (isManagerKeyAttempt) {
          throw new Error('Manager Access Key cannot be used for Admin login. Enter your Admin Access Key.');
        }
        throw new Error('Wrong Admin Access Key');
      }
      return matched;
    }

    let matched = companyList.find(
      c =>
        (
          c.managerAccessKey ||
          (c.id === activeCompanyIdRef.current ? settings.managerAccessKey : '') ||
          (c.id === COMPANY_A_ID ? DEFAULT_MANAGER_ACCESS_KEY : '')
        ).trim() === trimmedKey
    );
    if (!matched && trimmedKey === (settings.managerAccessKey || DEFAULT_MANAGER_ACCESS_KEY).trim()) {
      matched =
        companyList.find(c => c.id === activeCompanyIdRef.current) ||
        companyList.find(c => c.id === COMPANY_A_ID) || {
          id: COMPANY_A_ID,
          name: COMPANY_A_NAME,
          companyKey: COMPANY_A_KEY,
          adminAccessKey: COMPANY_A_KEY,
          managerAccessKey: (settings.managerAccessKey || DEFAULT_MANAGER_ACCESS_KEY).trim(),
          createdAt: '2026-01-01T00:00:00.000Z'
        };
    }
    if (!matched) {
      const isAdminKeyAttempt =
        companyList.some(c => (c.adminAccessKey || c.companyKey || '').trim() === trimmedKey) ||
        trimmedKey === COMPANY_A_KEY;
      if (isAdminKeyAttempt) {
        throw new Error('Admin Access Key cannot be used for Manager / Staff login. Enter your Manager Access Key.');
      }
      throw new Error('Wrong Manager Access Key');
    }
    return matched;
  };

  // Role-based Signup with separate Admin Access Key vs Manager Access Key:
  // - Admin: Admin Username + Email + Password + Admin Access Key -> APPROVED immediately
  // - Manager / Staff: Username + Email + Password + Role (typed text) + Manager Access Key -> PENDING approval
  const createAccountDirect = async (params: {
    role?: 'admin' | 'manager' | 'staff';
    accountType?: 'admin' | 'manager' | 'staff' | 'manager_staff';
    username?: string;
    fullName?: string;
    name?: string;
    email: string;
    phone?: string;
    password: string;
    companyKey: string;
    customRole?: string;
    category?: 'Staff' | 'Manager' | 'Owner / Admin' | string;
    profession?: string;
    address?: string;
  }): Promise<ErpUserAccount> => {
    const isOwnerAdmin = params.role === 'admin' || params.accountType === 'admin';
    const cleanEmail = (params.email || '').trim();
    const normEmail = normalizeEmail(cleanEmail);
    const cleanUsername = (params.username || params.fullName || params.name || '').trim();
    const normUsername = cleanUsername.toLowerCase();
    const cleanTypedRole = isOwnerAdmin
      ? 'Owner / Admin'
      : (params.customRole || params.profession || params.category || '').trim();
    const cleanPhone = (params.phone || '').trim();
    const cleanAddress = (params.address || '').trim();

    if (!cleanUsername || !normEmail || !params.password || !(params.companyKey || '').trim()) {
      throw new Error(
        isOwnerAdmin
          ? 'Admin Username, Email, Password, and Admin Access Key are required.'
          : 'Username, Email, Password, Role, and Manager Access Key are required.'
      );
    }
    if (!isOwnerAdmin && !cleanTypedRole) {
      throw new Error('Please type your Role (e.g. Manager, Staff, Cutter).');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail)) {
      throw new Error('Please enter a valid Email address.');
    }
    if (params.password.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }

    const matchedCompany = await resolveCompanyByRoleKey(
      params.companyKey,
      isOwnerAdmin ? 'admin' : 'manager'
    );

    const chosenRole: ErpUserRole = isOwnerAdmin
      ? 'admin'
      : cleanTypedRole.toLowerCase().includes('manager')
        ? 'manager'
        : 'staff';

    const userId = `usr-${emailToDocKey(normEmail)}`;
    let allUsers = rawErpUsers;
    let existing = allUsers.find(u => u.normalizedEmail === normEmail);
    if (!existing && db) {
      const snap = await getDoc(rawDoc(db, 'erp_users', userId)).catch(() => null);
      if (snap && snap.exists()) {
        existing = { ...snap.data(), id: snap.id } as ErpUserAccount;
      } else {
        const listSnap = await rawGetDocs(rawCollection(db, 'erp_users')).catch(() => null);
        if (listSnap) {
          allUsers = listSnap.docs.map(d => ({ ...d.data(), id: d.id } as ErpUserAccount));
          existing = allUsers.find(u => u.normalizedEmail === normEmail);
        }
      }
    }

    if (existing) {
      throw new Error('An account with this email already exists. Please Sign In.');
    }

    const usernameConflict = allUsers.find(
      u => (u.normalizedUsername || (u.username || u.name || u.fullName || '').trim().toLowerCase()) === normUsername
    );
    if (usernameConflict) {
      throw new Error('This Username is already taken. Please choose another username.');
    }

    const { hash: passwordHash, salt: passwordSalt } = await hashPasswordPBKDF2(params.password);
    const now = new Date().toISOString();

    const targetCompanyId = matchedCompany.id;
    const targetCompanyName = matchedCompany.name;
    const initialStatus: ErpApprovalStatus = isOwnerAdmin ? 'approved' : 'pending';

    const userRecord: ErpUserAccount = {
      id: userId,
      companyId: targetCompanyId,
      companyName: targetCompanyName,
      factoryName: targetCompanyName,
      username: cleanUsername,
      normalizedUsername: normUsername,
      name: cleanUsername,
      fullName: cleanUsername,
      email: cleanEmail,
      normalizedEmail: normEmail,
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      ...(cleanAddress ? { address: cleanAddress } : {}),
      role: chosenRole,
      customRole: cleanTypedRole,
      category: cleanTypedRole,
      profession: cleanTypedRole,
      passwordHash,
      passwordSalt,
      status: initialStatus,
      ...(isOwnerAdmin ? { lastLoginAt: now } : {}),
      permissions: chosenRole === 'admin' ? { ...ADMIN_ALL_PERMISSIONS } : { ...ALL_OFF_PERMISSIONS },
      createdAt: now,
      updatedAt: now
    };

    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_users', userId), stripUndefined(userRecord));
      if (!isOwnerAdmin) {
        const notifId = uniqueId('notif');
        const notif: ErpNotification = {
          id: notifId,
          companyId: targetCompanyId,
          recipientRole: 'admin',
          title: 'New Staff / Manager Approval Request',
          message: `${cleanUsername} (${cleanTypedRole}) requested access and is waiting for Admin approval.`,
          type: 'approval_request',
          relatedUserId: userId,
          isRead: false,
          createdAt: now
        };
        await rawSetDoc(rawDoc(db, 'erp_notifications', notifId), stripUndefined(notif));
        setRawErpNotifications(prev => [notif, ...prev]);
      }
    }

    // Best-effort sync with Firebase Auth so sendPasswordResetEmail works for newly created accounts
    if (auth) {
      try {
        await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
        await firebaseSignOut(auth).catch(() => {});
      } catch {
        // Ignore if email-password provider is disabled or account already exists in Firebase Auth
      }
    }

    setRawErpUsers(prev => upsertById(prev, userRecord));
    if (isOwnerAdmin) {
      setAuthGateUser(null);
      persistGateUserToStorage(null);
      setCurrentUser(userRecord);
      persistSessionToStorage(userRecord, true);
      showToast(`Welcome, ${cleanUsername}! Admin account created and approved.`, 'success');
    } else {
      setCurrentUser(null);
      persistSessionToStorage(null, false);
      setAuthGateUser(userRecord);
      persistGateUserToStorage(userRecord);
      showToast('Account created! Waiting for Owner / Admin approval.', 'info');
    }
    return userRecord;
  };

  // Access Key Gate: Admin uses Admin Access Key; Manager/Staff uses Manager Access Key
  const submitCompanyKeyForUser = async (userId: string, companyKeyInput: string): Promise<ErpUserAccount> => {
    let target = rawErpUsers.find(u => u.id === userId) || (authGateUser?.id === userId ? authGateUser : undefined);
    if (!target && db) {
      const snap = await getDoc(rawDoc(db, 'erp_users', userId)).catch(() => null);
      if (snap && snap.exists()) {
        target = { ...snap.data(), id: snap.id } as ErpUserAccount;
      }
    }
    if (!target) {
      throw new Error('User account not found. Please sign up again.');
    }

    const isTargetAdmin = target.role === 'admin';
    const matchedCompany = await resolveCompanyByRoleKey(
      companyKeyInput,
      isTargetAdmin ? 'admin' : 'manager'
    );
    const nextStatus: ErpApprovalStatus = isTargetAdmin ? 'approved' : 'pending';

    const now = new Date().toISOString();
    const updatedUser: ErpUserAccount = {
      ...target,
      companyId: matchedCompany.id,
      companyName: matchedCompany.name,
      factoryName: matchedCompany.name,
      status: nextStatus,
      lastLoginAt: isTargetAdmin ? now : target.lastLoginAt,
      updatedAt: now
    };

    if (db) {
      await rawSetDoc(
        rawDoc(db, 'erp_users', target.id),
        stripUndefined({
          companyId: matchedCompany.id,
          companyName: matchedCompany.name,
          factoryName: matchedCompany.name,
          status: nextStatus,
          ...(isTargetAdmin ? { lastLoginAt: now } : {}),
          updatedAt: now
        }),
        { merge: true }
      );
      if (!isTargetAdmin) {
        const notifId = uniqueId('notif');
        const notif: ErpNotification = {
          id: notifId,
          companyId: matchedCompany.id,
          recipientRole: 'admin',
          title: 'New User Approval Request',
          message: `${updatedUser.username || updatedUser.fullName} (${updatedUser.customRole || updatedUser.role.toUpperCase()}) requested access and is waiting for Admin approval.`,
          type: 'approval_request',
          relatedUserId: updatedUser.id,
          isRead: false,
          createdAt: now
        };
        await rawSetDoc(rawDoc(db, 'erp_notifications', notifId), stripUndefined(notif));
        setRawErpNotifications(prev => [notif, ...prev]);
      }
    }

    setRawErpUsers(prev => upsertById(prev, updatedUser));
    if (isTargetAdmin) {
      setAuthGateUser(null);
      persistGateUserToStorage(null);
      setCurrentUser(updatedUser);
      persistSessionToStorage(updatedUser, true);
      showToast(`Workspace verified! Welcome, ${updatedUser.username || updatedUser.fullName} (Admin).`, 'success');
    } else {
      setAuthGateUser(updatedUser);
      persistGateUserToStorage(updatedUser);
      showToast(`Linked to ${matchedCompany.name}. Waiting for Admin Approval.`, 'info');
    }
    return updatedUser;
  };

  const clearAuthGateUser = () => {
    setAuthGateUser(null);
    persistGateUserToStorage(null);
  };

  // Admin Tool: Create additional workspace with isolated Admin/Manager Access Keys
  const createErpCompany = async (params: {
    name: string;
    companyKey: string;
    adminFullName?: string;
    adminEmail?: string;
    adminPhone?: string;
    adminPassword?: string;
  }): Promise<ErpCompany> => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Only Admin can create a new Factory.');
    }
    const cleanName = params.name.trim();
    const cleanKey = params.companyKey.trim();
    if (!cleanName || !cleanKey) {
      throw new Error('Factory Name and Access Key are required.');
    }
    if (companies.some(c => (c.adminAccessKey || c.companyKey || '').trim().toLowerCase() === cleanKey.toLowerCase())) {
      throw new Error('This Access Key is already in use.');
    }

    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'comp';
    const companyId = `company-${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const newCompany: ErpCompany = {
      id: companyId,
      name: cleanName,
      companyKey: cleanKey,
      adminAccessKey: cleanKey,
      managerAccessKey: `${cleanKey}-MGR`,
      createdBy: currentUser.id,
      createdAt: now
    };

    const hasAdminCreds = Boolean(params.adminEmail?.trim() && params.adminPassword);
    let initialAdmin: ErpUserAccount | null = null;
    if (hasAdminCreds) {
      const admEmail = params.adminEmail!.trim();
      const normAdmEmail = normalizeEmail(admEmail);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normAdmEmail)) {
        throw new Error('Please enter a valid Admin Email address.');
      }
      if ((params.adminPassword || '').length < 6) {
        throw new Error('Admin password must be at least 6 characters.');
      }
      const admId = `usr-${emailToDocKey(normAdmEmail)}`;
      if (rawErpUsers.some(u => u.normalizedEmail === normAdmEmail)) {
        throw new Error('An account with that Admin Email already exists.');
      }
      const admName = (params.adminFullName || '').trim() || `${cleanName} Admin`;
      const { hash: passwordHash, salt: passwordSalt } = await hashPasswordPBKDF2(params.adminPassword!);
      initialAdmin = {
        id: admId,
        username: admName,
        normalizedUsername: admName.toLowerCase(),
        name: admName,
        fullName: admName,
        email: admEmail,
        normalizedEmail: normAdmEmail,
        phone: (params.adminPhone || '').trim(),
        companyId,
        companyName: cleanName,
        factoryName: cleanName,
        role: 'admin',
        passwordHash,
        passwordSalt,
        status: 'approved',
        permissions: {
          canViewOrders: true,
          canAddDelivery: true,
          canViewBills: true,
          canViewStaff: true,
          canOpenSystemSettings: true,
          canEmptyRecycleBin: true
        },
        createdAt: now,
        updatedAt: now
      };
    }

    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_companies', companyId), stripUndefined(newCompany));
      await rawSetDoc(
        rawDoc(db, 'settings', toCompanyScopedDocId('factory', companyId)),
        stripUndefined({
          ...defaultFactorySettings,
          companyId,
          factoryName: cleanName,
          adminAccessKey: cleanKey,
          managerAccessKey: `${cleanKey}-MGR`
        })
      );
      if (initialAdmin) {
        await rawSetDoc(rawDoc(db, 'erp_users', initialAdmin.id), stripUndefined(initialAdmin));
      }
    }

    setCompanies(prev => [...prev.filter(c => c.id !== companyId), newCompany]);
    if (initialAdmin) {
      setRawErpUsers(prev => upsertById(prev, initialAdmin!));
    }
    showToast(`Factory "${cleanName}" created successfully.`, 'success');
    return newCompany;
  };

  const loginUserAccount = async (params: {
    identifier?: string;
    email?: string;
    username?: string;
    password: string;
    companyKey: string;
    expectedTab?: 'admin' | 'manager';
    rememberMe: boolean;
  }): Promise<ErpUserAccount> => {
    const INVALID_LOGIN_MSG = 'Wrong Username/Email, Password or Key. Please try again.';
    const portal: 'admin' | 'manager' = params.expectedTab === 'manager' ? 'manager' : 'admin';
    const rawIdentifier = (params.identifier || params.email || params.username || '').trim();
    const rawPassword = params.password || '';
    const cleanKey = (params.companyKey || '').trim();

    if (!rawIdentifier || !rawPassword || !cleanKey) {
      throw new Error(INVALID_LOGIN_MSG);
    }

    let matchedCompany: ErpCompany;
    try {
      matchedCompany = await resolveCompanyByRoleKey(cleanKey, portal);
    } catch {
      throw new Error(INVALID_LOGIN_MSG);
    }

    const isEmailInput = rawIdentifier.includes('@');
    const normEmailInput = normalizeEmail(rawIdentifier);
    const normUsernameInput = rawIdentifier.toLowerCase();

    const matchesAccount = (u: ErpUserAccount): boolean => {
      if (isEmailInput) {
        return (u.normalizedEmail || normalizeEmail(u.email || '')) === normEmailInput;
      }
      const storedUsername =
        u.normalizedUsername || (u.username || u.name || u.fullName || '').trim().toLowerCase();
      return storedUsername === normUsernameInput;
    };

    let user = rawErpUsers.find(matchesAccount);
    if (!user && db) {
      if (isEmailInput) {
        const directSnap = await getDoc(rawDoc(db, 'erp_users', `usr-${emailToDocKey(normEmailInput)}`)).catch(() => null);
        if (directSnap && directSnap.exists()) {
          user = { ...directSnap.data(), id: directSnap.id } as ErpUserAccount;
        }
      }
      if (!user) {
        const snap = await rawGetDocs(rawCollection(db, 'erp_users')).catch(() => null);
        if (snap) {
          const fetched = snap.docs.map(d => ({ ...d.data(), id: d.id } as ErpUserAccount));
          user = fetched.find(matchesAccount);
        }
      }
    }

    if (!user) {
      throw new Error(INVALID_LOGIN_MSG);
    }

    if (portal === 'admin' && user.role !== 'admin') {
      throw new Error(INVALID_LOGIN_MSG);
    }
    if (portal === 'manager' && user.role === 'admin') {
      throw new Error(INVALID_LOGIN_MSG);
    }
    if (user.companyId && getDocCompanyId(user) !== matchedCompany.id) {
      throw new Error(INVALID_LOGIN_MSG);
    }

    const passwordMatches = await verifyPasswordPBKDF2(
      rawPassword,
      user.passwordHash || '',
      user.passwordSalt || ''
    );
    if (!passwordMatches) {
      throw new Error(INVALID_LOGIN_MSG);
    }

    if (portal === 'admin') {
      if (user.status === 'blocked' || user.status === 'rejected') {
        const gateUser: ErpUserAccount = { ...user, companyId: matchedCompany.id };
        setCurrentUser(null);
        persistSessionToStorage(null, false);
        setAuthGateUser(gateUser);
        persistGateUserToStorage(gateUser);
        return gateUser;
      }

      setIsRestoringCloudBackup(true);
      try {
        const now = new Date().toISOString();
        const cid = matchedCompany.id;
        const updatedUser: ErpUserAccount = {
          ...user,
          status: 'approved',
          companyId: cid,
          companyName: matchedCompany.name,
          factoryName: matchedCompany.name,
          lastLoginAt: now,
          updatedAt: now
        };
        if (db) {
          await rawSetDoc(
            rawDoc(db, 'erp_users', user.id),
            {
              status: 'approved',
              companyId: cid,
              companyName: matchedCompany.name,
              factoryName: matchedCompany.name,
              lastLoginAt: now,
              updatedAt: now
            },
            { merge: true }
          ).catch(() => {});
          const backupDocId = toCompanyScopedDocId(
            emailToDocKey(user.normalizedEmail || normalizeEmail(user.email || '')),
            cid
          );
          const backupSnap = await getDoc(rawDoc(db, 'erp_cloud_backups', backupDocId)).catch(() => null);
          if (backupSnap && backupSnap.exists()) {
            const bData = backupSnap.data() as ErpCloudBackup;
            if (bData?.createdAt) setLastCloudBackupAt(bData.createdAt);
          }
        }
        setRawErpUsers(prev => upsertById(prev, updatedUser));
        setAuthGateUser(null);
        persistGateUserToStorage(null);
        setCurrentUser(updatedUser);
        persistSessionToStorage(updatedUser, params.rememberMe);
        return updatedUser;
      } finally {
        window.setTimeout(() => setIsRestoringCloudBackup(false), 600);
      }
    }

    // MANAGER / STAFF PORTAL
    if (
      user.status === 'pending' ||
      user.status === 'blocked' ||
      user.status === 'rejected' ||
      user.status === 'needs_company_key'
    ) {
      const gateUser: ErpUserAccount = {
        ...user,
        status: user.status === 'needs_company_key' ? 'pending' : user.status,
        companyId: matchedCompany.id,
        companyName: matchedCompany.name,
        factoryName: matchedCompany.name
      };
      setCurrentUser(null);
      persistSessionToStorage(null, false);
      setAuthGateUser(gateUser);
      persistGateUserToStorage(gateUser);
      return gateUser;
    }

    setIsRestoringCloudBackup(true);
    try {
      const now = new Date().toISOString();
      const cid = matchedCompany.id;
      const updatedUser: ErpUserAccount = {
        ...user,
        status: 'approved',
        companyId: cid,
        companyName: matchedCompany.name,
        factoryName: matchedCompany.name,
        lastLoginAt: now,
        updatedAt: now
      };
      if (db) {
        await rawSetDoc(
          rawDoc(db, 'erp_users', user.id),
          {
            status: 'approved',
            companyId: cid,
            companyName: matchedCompany.name,
            factoryName: matchedCompany.name,
            lastLoginAt: now,
            updatedAt: now
          },
          { merge: true }
        ).catch(() => {});
        const backupDocId = toCompanyScopedDocId(
          emailToDocKey(
            rawErpUsers.find(u => u.role === 'admin' && isSameCompany(u, cid))?.normalizedEmail || 'factory-admin'
          ),
          cid
        );
        const backupSnap = await getDoc(rawDoc(db, 'erp_cloud_backups', backupDocId)).catch(() => null);
        if (backupSnap && backupSnap.exists()) {
          const bData = backupSnap.data() as ErpCloudBackup;
          if (bData?.createdAt) setLastCloudBackupAt(bData.createdAt);
        }
      }
      setRawErpUsers(prev => upsertById(prev, updatedUser));
      setAuthGateUser(null);
      persistGateUserToStorage(null);
      setCurrentUser(updatedUser);
      persistSessionToStorage(updatedUser, params.rememberMe);
      return updatedUser;
    } finally {
      window.setTimeout(() => setIsRestoringCloudBackup(false), 600);
    }
  };

  const requestPasswordResetOtp = async (email: string) => {
    const normEmail = normalizeEmail(email);
    if (!normEmail) throw new Error('Enter your registered email address.');
    let user = rawErpUsers.find(u => u.normalizedEmail === normEmail);
    if (!user && db) {
      const snap = await getDoc(rawDoc(db, 'erp_users', `usr-${emailToDocKey(normEmail)}`)).catch(() => null);
      if (snap && snap.exists()) user = { ...snap.data(), id: snap.id } as ErpUserAccount;
    }
    if (!user) throw new Error('No account registered with this email address.');

    const otpResult = await sendServerOtp(user.email, 'reset_password');

    pendingOtpMapRef.current.set(normEmail, {
      kind: 'reset_password',
      email: user.email,
      normalizedEmail: normEmail,
      expiresAt: otpResult.expiresAt,
      resendAvailableAt: otpResult.resendAvailableAt,
      payload: { userId: user.id }
    });
    return otpResult;
  };

  const verifyResetOtpAndChangePassword = async (params: {
    email: string;
    enteredOtp: string;
    newPassword: string;
  }) => {
    const normEmail = normalizeEmail(params.email);
    const pwdErr = validateStrongPassword(params.newPassword);
    if (pwdErr) throw new Error(pwdErr);

    const challenge = pendingOtpMapRef.current.get(normEmail);
    if (!challenge || challenge.kind !== 'reset_password') {
      throw new Error('Verification session expired. Request a new code.');
    }

    await verifyServerOtp(challenge.email, params.enteredOtp);

    const { hash: passwordHash, salt: passwordSalt } = await hashPasswordPBKDF2(params.newPassword);
    const now = new Date().toISOString();
    if (db && challenge.payload?.userId) {
      await rawSetDoc(
        rawDoc(db, 'erp_users', challenge.payload.userId),
        { passwordHash, passwordSalt, updatedAt: now },
        { merge: true }
      );
    }
    setRawErpUsers(prev =>
      prev.map(u => (u.normalizedEmail === normEmail ? { ...u, passwordHash, passwordSalt, updatedAt: now } : u))
    );
    pendingOtpMapRef.current.delete(normEmail);
    showToast('Password updated successfully. You can now log in.', 'success');
  };

  const requestForgotPasswordCode = async (params: { email: string }) => {
    const normEmail = normalizeEmail(params.email || '');
    if (!normEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail)) {
      throw new Error('Please enter a valid Email address.');
    }

    let user = rawErpUsers.find(u => u.normalizedEmail === normEmail);
    if (!user && db) {
      const snap = await getDoc(rawDoc(db, 'erp_users', `usr-${emailToDocKey(normEmail)}`)).catch(() => null);
      if (snap && snap.exists()) {
        user = { ...snap.data(), id: snap.id } as ErpUserAccount;
      } else {
        const allSnap = await rawGetDocs(rawCollection(db, 'erp_users')).catch(() => null);
        if (allSnap) {
          const allUsers = allSnap.docs.map(d => ({ ...d.data(), id: d.id } as ErpUserAccount));
          user = allUsers.find(u => u.normalizedEmail === normEmail);
        }
      }
    }
    if (!user) {
      throw new Error('No account registered with this email address.');
    }

    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    const generatedCode = String(100000 + (buf[0] % 900000));

    const regResp = await fetch('/api/auth/register-emailjs-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, code: generatedCode })
    });
    const regData = await regResp.json().catch(() => ({}));
    if (!regResp.ok) {
      throw new Error(regData?.error || 'Unable to prepare OTP verification.');
    }

    try {
      await emailjs.send(
        'service_zq9lykf',
        'template_u9k2rvx',
        {
          to_email: user.email,
          email: user.email,
          otp_code: generatedCode,
          passcode: generatedCode,
          time: '15 minutes'
        },
        'ql2nuO0wG42lYbmd0'
      );
    } catch (err: any) {
      throw new Error(err?.text || err?.message || 'Unable to send OTP email. Please try again.');
    }

    return {
      email: user.email,
      message: 'OTP code sent to your email. Please check your email.',
      resendAvailableAt: Number(regData?.resendAvailableAt || Date.now() + 60 * 1000)
    };
  };

  const verifyForgotPasswordOtp = async (params: { email: string; code: string }) => {
    const cleanEmail = (params.email || '').trim();
    const cleanCode = (params.code || '').trim();
    if (!cleanEmail) throw new Error('Email session missing. Please start again.');
    if (!/^\d{6}$/.test(cleanCode)) throw new Error('Wrong OTP code, please try again');
    try {
      const resetToken = await verifyServerOtp(cleanEmail, cleanCode);
      return { verified: true, resetToken };
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.toLowerCase().includes('wrong') || msg.toLowerCase().includes('invalid')) {
        throw new Error('Wrong OTP code, please try again');
      }
      throw err;
    }
  };

  const saveForgotPasswordNewPassword = async (params: {
    email: string;
    resetToken: string;
    newPassword: string;
  }) => {
    const cleanEmail = (params.email || '').trim();
    const normEmail = normalizeEmail(cleanEmail);
    if (!normEmail) throw new Error('Account email missing.');
    if (!params.newPassword || params.newPassword.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }

    const resp = await fetch('/api/auth/consume-reset-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, resetToken: params.resetToken })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.verified) {
      throw new Error(data?.error || 'Verification session expired. Please request a new code.');
    }

    const existingUser = rawErpUsers.find(u => u.normalizedEmail === normEmail);
    const userId = existingUser?.id || `usr-${emailToDocKey(normEmail)}`;
    const { hash: passwordHash, salt: passwordSalt } = await hashPasswordPBKDF2(params.newPassword);
    const now = new Date().toISOString();

    if (db) {
      await rawSetDoc(
        rawDoc(db, 'erp_users', userId),
        { passwordHash, passwordSalt, updatedAt: now },
        { merge: true }
      );
    }
    setRawErpUsers(prev =>
      prev.map(u => (u.normalizedEmail === normEmail ? { ...u, passwordHash, passwordSalt, updatedAt: now } : u))
    );
    showToast('Your password has been reset successfully. Please login with your new password.', 'success');
  };

  const changeCurrentUserPassword = async (currentPassword: string, newPassword: string) => {
    if (!currentUser) throw new Error('You must be logged in to change password.');
    const ok = await verifyPasswordPBKDF2(currentPassword, currentUser.passwordHash, currentUser.passwordSalt);
    if (!ok) throw new Error('Current password is incorrect.');
    const pwdErr = validateStrongPassword(newPassword);
    if (pwdErr) throw new Error(pwdErr);

    const { hash: passwordHash, salt: passwordSalt } = await hashPasswordPBKDF2(newPassword);
    const now = new Date().toISOString();
    const updatedUser: ErpUserAccount = { ...currentUser, passwordHash, passwordSalt, updatedAt: now };
    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_users', currentUser.id), { passwordHash, passwordSalt, updatedAt: now }, { merge: true });
    }
    setCurrentUser(updatedUser);
    setRawErpUsers(prev => upsertById(prev, updatedUser));
    showToast('Password changed successfully.', 'success');
  };

  const logoutUserAccount = (reason?: string) => {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith('dashboard_admin_unlocked')) {
          sessionStorage.removeItem(k);
        }
      });
    } catch {
      // ignore storage errors
    }
    setCurrentUser(null);
    setAuthGateUser(null);
    persistSessionToStorage(null, false);
    persistGateUserToStorage(null);
    setActiveModule('dashboard');
    if (reason) showToast(reason, 'info');
  };

  const approveManagerUser = async (userId: string, permissions?: Partial<ErpStaffPermissions>) => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Only Admin can approve users.');
    }
    const cid = activeCompanyIdRef.current;
    const target = rawErpUsers.find(u => u.id === userId && isSameCompany(u, cid));
    if (!target) return;
    const isTargetAdmin = target.role === 'admin';
    const mergedPerms: ErpStaffPermissions = isTargetAdmin
      ? { ...ADMIN_ALL_PERMISSIONS }
      : {
          ...ALL_OFF_PERMISSIONS,
          ...target.permissions,
          ...permissions,
          canOpenSystemSettings: false,
          canManageUsers: false
        };
    const now = new Date().toISOString();
    const updated: ErpUserAccount = {
      ...target,
      companyId: cid,
      status: 'approved',
      permissions: mergedPerms,
      updatedAt: now
    };
    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_users', userId), stripUndefined(updated), { merge: true });
      const relatedNotifs = erpNotifications.filter(n => n.relatedUserId === userId && !n.isRead);
      await Promise.allSettled(
        relatedNotifs.map(n => rawSetDoc(rawDoc(db!, 'erp_notifications', n.id), { isRead: true }, { merge: true }))
      );
      const userNotifId = uniqueId('notif');
      const approvedNotif: ErpNotification = {
        id: userNotifId,
        companyId: cid,
        recipientRole: 'user',
        recipientEmail: target.normalizedEmail,
        title: 'Account Approved',
        message: 'Your account was approved by Admin.',
        type: 'approval_accepted',
        relatedUserId: userId,
        isRead: false,
        createdAt: now
      };
      await rawSetDoc(rawDoc(db, 'erp_notifications', userNotifId), stripUndefined(approvedNotif));
    }
    setRawErpUsers(prev => upsertById(prev, updated));
    showToast(`${target.fullName} approved for access.`, 'success');
  };

  const rejectManagerUser = async (userId: string) => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Only Admin can reject users.');
    }
    const cid = activeCompanyIdRef.current;
    const target = rawErpUsers.find(u => u.id === userId && isSameCompany(u, cid));
    if (!target) return;
    if (target.id === currentUser.id) {
      throw new Error('You cannot reject your own active Admin account.');
    }
    const now = new Date().toISOString();
    const updated: ErpUserAccount = { ...target, status: 'rejected', updatedAt: now };
    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_users', userId), { status: 'rejected', updatedAt: now }, { merge: true });
      const relatedNotifs = erpNotifications.filter(n => n.relatedUserId === userId && !n.isRead);
      await Promise.allSettled(
        relatedNotifs.map(n => rawSetDoc(rawDoc(db!, 'erp_notifications', n.id), { isRead: true }, { merge: true }))
      );
    }
    setRawErpUsers(prev => upsertById(prev, updated));
    showToast(`${target.fullName} request rejected.`, 'info');
  };

  const blockManagerUser = async (userId: string, blocked: boolean) => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Only Admin can block or unblock users.');
    }
    const cid = activeCompanyIdRef.current;
    const target = rawErpUsers.find(u => u.id === userId && isSameCompany(u, cid));
    if (!target) return;
    if (target.id === currentUser.id && blocked) {
      throw new Error('You cannot block your own active Admin account.');
    }
    const nextStatus: ErpApprovalStatus = blocked ? 'blocked' : 'approved';
    const now = new Date().toISOString();
    const updated: ErpUserAccount = { ...target, status: nextStatus, updatedAt: now };
    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_users', userId), { status: nextStatus, updatedAt: now }, { merge: true });
    }
    setRawErpUsers(prev => upsertById(prev, updated));
    showToast(`${target.fullName} ${blocked ? 'blocked' : 'unblocked'}.`, 'info');
  };

  const updateManagerPermissions = async (userId: string, permissions: Partial<ErpStaffPermissions>) => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Only Admin can update user permissions.');
    }
    const cid = activeCompanyIdRef.current;
    const target = rawErpUsers.find(u => u.id === userId && isSameCompany(u, cid));
    if (!target) return;
    const isTargetAdmin = target.role === 'admin';
    const merged: ErpStaffPermissions = isTargetAdmin
      ? { ...ADMIN_ALL_PERMISSIONS }
      : {
          ...ALL_OFF_PERMISSIONS,
          ...target.permissions,
          ...permissions,
          canOpenSystemSettings: false,
          canManageUsers: false
        };
    const now = new Date().toISOString();
    const updated: ErpUserAccount = { ...target, permissions: merged, updatedAt: now };
    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_users', userId), { permissions: merged, updatedAt: now }, { merge: true });
    }
    setRawErpUsers(prev => upsertById(prev, updated));
    showToast(`Permissions updated for ${target.fullName}.`, 'success');
  };

  const deleteErpUser = async (userId: string): Promise<void> => {
    if (!currentUser || currentUser.role !== 'admin') {
      throw new Error('Only Admin can delete users.');
    }
    const cid = activeCompanyIdRef.current;
    const target = rawErpUsers.find(u => u.id === userId && isSameCompany(u, cid));
    if (!target) return;
    if (target.id === currentUser.id) {
      throw new Error('You cannot delete your own active Admin account.');
    }
    const displayName = target.name || target.fullName || target.email || 'User';
    const roleLabel =
      target.category ||
      (target.role === 'admin' ? 'Owner / Admin' : target.role === 'manager' ? 'Manager' : 'Staff');
    await archiveToRecycleBin({
      companyId: cid,
      whatWasDeleted: `${displayName} (${roleLabel}${target.profession ? ` • ${target.profession}` : ''}) - ${target.email}`,
      module: 'Admin Users & Approvals',
      itemType: 'erp_user',
      deletedBy: currentUser.fullName || currentUser.name || 'Admin',
      reason: 'Moved to Recycle Bin from Staff / Users Management',
      originalData: target
    });
    setRawErpUsers(prev => prev.filter(u => u.id !== userId));
    if (db) {
      await deleteDoc(rawDoc(db, 'erp_users', userId)).catch(err => {
        console.error('Error moving erp_user to recycle bin:', err);
      });
    }
    showToast(`${displayName} moved to Recycle Bin.`, 'info');
  };

  const markNotificationRead = async (notifId: string) => {
    setRawErpNotifications(prev => prev.map(n => (n.id === notifId ? { ...n, isRead: true } : n)));
    if (db) {
      await rawSetDoc(rawDoc(db, 'erp_notifications', notifId), { isRead: true }, { merge: true }).catch(() => {});
    }
  };

  const markAllNotificationsRead = async () => {
    const unread = erpNotifications.filter(n => !n.isRead);
    const unreadIds = new Set(unread.map(u => u.id));
    setRawErpNotifications(prev => prev.map(n => (unreadIds.has(n.id) ? { ...n, isRead: true } : n)));
    if (db && unread.length > 0) {
      await Promise.allSettled(
        unread.map(n => rawSetDoc(rawDoc(db!, 'erp_notifications', n.id), { isRead: true }, { merge: true }))
      );
    }
  };

  return (
    <FactoryContext.Provider
      value={{
        activeModule,
        setActiveModule,
        selectedOrderId,
        setSelectedOrderId,
        selectedInvoiceId,
        setSelectedInvoiceId,
        selectedCompanyName,
        setSelectedCompanyName,
        selectedExportBillId,
        setSelectedExportBillId,
        isBillUnlockOpen,
        billUnlockScope,
        requestBillUnlock,
        cancelBillUnlock,
        verifyBillUnlock,
        verifyLocalManagerKey,
        isManagerKeyValue,
        parties,
        staff,
        products: products.filter(p => !deletedProductNames.has((p.gloveName || '').trim().toLowerCase())),
        orders,
        cuttings,
        cutters,
        stitchers,
        stitchingOrders,
        stitcherKhataTransactions,
        stitchingHistory,
        cuttingTransactions,
        cuttingEntries,
        orderDispatchHistory,
        stockLedger,
        stockManagement: stockManagement.filter(s => !deletedProductNames.has((s.article || s.articleName || '').trim().toLowerCase())),
        articleStock: articleStock.filter(a => !deletedProductNames.has((a.articleName || '').trim().toLowerCase())),
        deliveryHistory,
        articlesMaster: [...new Map(
          [...articlesMaster, ...articleCatalog, ...legacyArticleMaster]
            .map(article => [article.articleName.trim().toLocaleLowerCase(), article] as const)
        ).values()]
          .filter(a => !deletedProductNames.has(a.articleName.trim().toLowerCase()))
          .sort((a, b) => a.articleName.localeCompare(b.articleName)),
        invoices,
        partyTransactions,
        staffLedger,
        purchases,
        rawMaterials,
        expenses,
        cashbook,
        attendance,
        settings,
        deletedProductsList,
        deletedCuttingIdsList,
        deletedDeliveryIdsList,
        extraCuttingTransfers,
        cuttingStockTransfers,
        customPartyCategories,
        extraCuttingSales,
        balanceTransfers,
        recycleBin,
        exportBills,
        receiveBills,
        purchaseOrders,
        toasts,
        showToast,
        removeToast,
        archiveToRecycleBin,
        restoreFromRecycleBin,
        deleteForeverFromRecycleBin,
        emptyRecycleBin,
        companies,
        activeCompanyId,
        activeCompany,
        erpUsers,
        erpNotifications,
        currentUser,
        authGateUser,
        canDeleteRecords,
        canManageUsers,
        isAuthLoading,
        isRestoringCloudBackup,
        lastCloudBackupAt,
        requestAdminLoginOtp,
        verifyAdminLoginOtp,
        loginWithManagerKey,
        signupAdminWithOtpCheck,
        signupManagerWithOtpCheck,
        verifySignupOtpAndCreateAccount,
        resendSignupOtp,
        createAccountDirect,
        submitCompanyKeyForUser,
        clearAuthGateUser,
        createErpCompany,
        loginUserAccount,
        requestPasswordResetOtp,
        verifyResetOtpAndChangePassword,
        requestForgotPasswordCode,
        verifyForgotPasswordOtp,
        saveForgotPasswordNewPassword,
        changeCurrentUserPassword,
        logoutUserAccount,
        approveManagerUser,
        rejectManagerUser,
        blockManagerUser,
        updateManagerPermissions,
        deleteErpUser,
        markNotificationRead,
        markAllNotificationsRead,
        backupFactoryDataNow,
        downloadFullExcelBackup,
        isBackupReminderOpen,
        dismissBackupReminder,
        keysHistory,
        adminDeleteCodeConfigured,
        setAdminDeleteCode,
        verifyAdminDeleteCode,
        changeAdminDeleteCode,
        verifyExportLedgerKey,
        verifyDashboardAdminKey,
        revealSecurityKeyForAdmin,
        verifySecurityKey,
        updateSecurityKey,
        addCutter,
        updateCutter,
        setCutterActive,
        deleteCutter,
        deleteCutterWithOptions,
        saveCuttingTransaction,
        deleteCuttingTransaction,
        updateCuttingEntry,
        deleteCuttingEntry,
        updateCuttingReturn,
        deleteCuttingReturn,
        clearCuttingData,
        returnCutting,
        createArticleMaster,
        deliverFromStock,
        deliverBulkFromStock,
        updateBulkDeliveryPass,
        addReturnInward,
        updateReturnInward,
        deleteReturnInward,
        addStockReceipt,
        deleteFactoryStock,
        deleteStockInEntry,
        updateArticleName,
        deleteWholeArticle,
        restoreArticle,
        resyncStockFromHistory,
        updateStockDelivery,
        deleteStockDelivery,
        deleteBulkDeliveryPass,
        clearAllStockOutData,
        addStitcher,
        updateStitcher,
        deleteStitcher,
        createStitchingOrder,
        updateStitchingOrderStatus,
        receiveStitchingOrder,
        returnStitchingOrder,
        updateStitchingHistoryEntry,
        deleteStitchingHistoryEntry,
        bulkDeleteStitchingHistoryEntries,
        addStitcherKhataPayment,
        updateStitcherKhataPayment,
        deleteStitcherKhataPayment,
        addParty,
        updateParty,
        deleteParty,
        transferExtraCutting,
        deleteExtraCuttingTransfer,
        sellFromExtraCutting,
        transferOrderBalance,
        deleteBalanceTransfer,
        addExportBill,
        updateExportBill,
        updateLocalBillSummaryAdjustments,
        deleteExportBill,
        addReceiveBill,
        updateReceiveBill,
        updateReceiveBillSummaryAdjustments,
        deleteReceiveBill,
        toggleDispatchExportBill,
        addExportPayment,
        addExportDirectDebit,
        addLocalLedgerEntry,
        cancelExportBill,
        moveExportBillToOrder,
        updateExportTransaction,
        deleteExportTransaction,
        scanDuplicateRecords,
        cleanupDuplicateRecords,
        addStaff,
        updateStaff,
        deleteStaff,
        payStaffWage,
        addProduct,
        updateProduct,
        deleteProduct,
        loadFactoryPresets,
        createCustomerOrder,
        updateCustomerOrder,
        updateOrderStatus,
        updateOrderItemManualRate,
        updateOrderSizeRow,
        deleteOrderSizeRow,
        updateCustomerOrderNo,
        closeCustomerOrder,
        forceCloseCustomerOrder,
        reopenCustomerOrder,
        transferCuttingStockToOrder,
        createCustomPartyCategory,
        renameCustomPartyCategory,
        deleteCustomPartyCategory,
        renameLedgerCategory,
        deleteLedgerCategory,
        mergeDuplicateParties,
        transferOrderParty,
        deleteCustomerOrder,
        createPurchaseOrder,
        updatePurchaseOrder,
        deletePurchaseOrder,
        convertPOToCustomerOrder,
        orderCompanies,
        createCutting,
        receiveCutting,
        deleteCutting,
        createSaleInvoice,
        deleteSaleInvoice,
        createPurchase({ ...data }) {
          return createPurchase(data);
        },
        updatePurchase,
        deletePurchase,
        addExpense,
        updateExpense,
        deleteExpense,
        addCashbookEntry,
        updateCashbookEntry,
        deleteCashbookEntry,
        markAttendance,
        updateSettings,
        clearAllFactoryData,
        getCuttingLedgerByCutter,
        getStockInHistory,
        getStockOutHistory,
        getDistinctArticles,
        getArticleSizeBreakdown,
        getSizeDetailHistory,
        getCompanyStats,
        updateCompanyAndSyncOrders,
        toggleCompanyComplete,
        upsertOrderCompany,
        deleteOrderCompany
      }}
    >
      {children}
    </FactoryContext.Provider>
  );
};

export const useFactory = () => {
  const ctx = useContext(FactoryContext);
  if (!ctx) throw new Error('useFactory must be used within FactoryProvider');
  return ctx;
};
