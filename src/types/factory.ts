export type PartyType = 'customer' | 'supplier' | 'cutter_maker' | 'buyer';
export type ExportPartyCategory = 'customer' | 'supplier' | 'bank';

export type CustomCategoryColor =
  | 'blue'
  | 'green'
  | 'purple'
  | 'orange'
  | 'teal'
  | 'rose'
  | 'amber'
  | 'indigo';

export interface CustomPartyCategory {
  id: string;
  companyId?: string;
  name: string;
  color: CustomCategoryColor;
  ledgerScope: 'local' | 'export' | 'both' | 'advance';
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface Party {
  id: string;
  companyId?: string;
  name: string;
  phone: string;
  address?: string;
  type: PartyType;
  entityKind?: 'party' | 'banda';
  ledgerScope?: 'local' | 'export';
  exportCategory?: ExportPartyCategory;
  customCategory?: string;
  dueDate?: string;
  reminderDate?: string;
  reminderNote?: string;
  openingBalance: number;
  currentBalance: number; // Auto: > 0 means Receivable (Maine Lene), < 0 means Payable (Maine Dene)
  signRuleVersion?: number; // 2 = unified sign rule (debit = You Gave +, credit = You Got -, opening + = Lena Hai)
  createdAt: string;
  updatedAt: string;
}

export interface Staff {
  id: string;
  companyId?: string;
  name: string;
  phone?: string;
  role: 'cutter' | 'stitcher' | 'finisher';
  perPairRate: number; // Rate in Rs. per pair cut / stitched
  currentBalance: number; // Unpaid accumulated wages
  createdAt: string;
  updatedAt?: string;
}

export interface Product {
  id: string;
  companyId?: string;
  gloveName: string; // e.g. "Driver Leather Gloves", "Welding Leather Gloves"
  size: string; // S, M, L, XL, XXL, 10", 14", 16"
  color: string; // Yellow, Grey, Natural, Black
  leatherType: string; // Goatskin, Cow Split, Sheep Nappa
  purchasePrice: number; // Cost of manufacturing / pair
  salePrice: number; // Selling rate per pair
  currentStock: number; // AUTO CALCULATED: sum(in) - sum(out) from stock_ledger
  lowStockLimit: number;
  imageUrl?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SizeMatrix {
  small: number;
  medium: number;
  large: number;
  xl: number;
  xxl: number;
}

export interface CustomSizeQty {
  id?: string;
  size: string;
  quantity: number;
  rate?: number;
  amount?: number;
}

export interface OrderItem {
  id: string;
  productId?: string;
  article?: string;
  articleName?: string;
  title: string; // Custom Glove Name
  gloveType: string; // Mirror of title
  size?: string; // Optional display string e.g. "S: 10, M: 20..."
  color?: string; // Optional
  leatherType?: string;
  sizes: SizeMatrix; // Size Matrix: S, M, L, XL, XXL (for legacy compatibility)
  customSizes?: CustomSizeQty[]; // Dynamic Size + Quantity pairs
  totalPairs: number; // Sum of all sizes
  originalQty: number; // IMMUTABLE original quantity - NEVER subtracts
  qty: number; // Total ordered pairs for compatibility
  rate?: number; // Optional
  manualUnitRate?: number | null; // Explicit user-entered unit rate in Order Created history
  amount?: number; // Optional
  cuttingGivenQty: number; // Auto: pairs given for cutting
  stockReceivedQty: number; // Auto: pairs finished & received into stock
  billedQty: number; // Auto: pairs billed on sale invoice
  pendingQty: number; // Auto: qty - billedQty
}

export type OrderStatus = 
  | 'Pending' 
  | 'Cutting-Given' 
  | 'In-Production' 
  | 'Stock-Ready' 
  | 'Partial-Billed' 
  | 'Completed'
  | 'Closed'
  | 'Closed - Force Closed'
  | 'Zero Order - Editable';

export interface CustomerOrder {
  id: string;
  companyId?: string;
  orderNo: string; // ORD-001
  poId?: string;
  poNo?: string;
  article?: string;
  articleName?: string;
  rate?: number;
  articleRate?: number;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  ledgerScope?: 'export' | 'local';
  orderDate: string;
  deliveryDate: string;
  totalPairs: number; // Sum of all glove items total pairs
  originalTotalPairs?: number; // Sum of originalQty (Immutable)
  totalQty: number; // Compatibility mirror
  totalOrder?: number;
  totalCuttingReceived?: number;
  totalDelivered?: number;
  dispatchedPairs?: number;
  stockBalance?: number;
  remaining?: number;
  totalAmount?: number;
  status: OrderStatus;
  isAutoOrder?: boolean;
  sourceBillId?: string;
  forceClosedAt?: string;
  forceClosedBy?: string;
  forceCloseReason?: string;
  closedRemainingPairs?: number;
  reopenedAt?: string;
  reopenedBy?: string;
  items: OrderItem[];
  cuttingArticleSizes?: Array<{ article: string; size: string }>;
  notes?: string;
  transferLogs?: Array<{
    id: string;
    fromPartyName: string;
    toPartyName: string;
    date: string;
    message: string;
    createdAt: string;
  }>;
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface OrderCompany {
  id: string;
  companyId?: string;
  name: string;
  normalizedName?: string;
  contactPerson?: string;
  phone?: string;
  address?: string;
  notes?: string;
  ledgerScope?: 'export' | 'local';
  status?: 'active' | 'completed' | string;
  isCompleted?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface CompanyOrderStats {
  company: OrderCompany;
  name: string;
  normalizedName: string;
  totalOrdersCount: number;
  activeOrdersCount: number;
  completedOrdersCount: number;
  activeOrderedPairs: number;
  activeDeliveredPairs: number;
  activePendingPairs: number;
  totalPairsLifetime: number;
  totalDeliveredPairs: number;
  totalRemainingPairs: number;
  lastOrderDate: string;
  isCompleted: boolean;
  activeOrders: CustomerOrder[];
  completedOrders: CustomerOrder[];
  allOrders: CustomerOrder[];
  exportBills?: ExportBill[];
  exportDeliveriesCount?: number;
  exportDeliveredPairs?: number;
  exportDeliveredAmount?: number;
}

export type CutterCategory = 'cutting_man' | 'cutting_maker' | 'product';
export type CuttingType = 'cutting_man' | 'cutter_maker';

export interface Cutter {
  id: string;
  companyId?: string;
  name: string;
  khataName?: string;
  phone?: string;
  address?: string;
  perPairRate?: number;
  cutterType: CutterCategory;
  totalGiven: number;
  totalReceived: number;
  pendingBalance: number;
  lastTransactionDate?: string;
  createdAt: string;
  updatedAt?: string;
  isActive?: boolean;
  status?: 'active' | 'deactive';
  deactivatedAt?: unknown;
  deactivatedReason?: string;
}

export interface CuttingTransaction {
  id: string;
  companyId?: string;
  cutterId: string;
  cutterName: string;
  cutterType: CutterCategory;
  type: 'GIVE' | 'RECEIVE' | 'RETURN';
  date: string;
  qty: number;
  totalQty?: number;
  rate?: number;
  lotTotal?: number;
  article: string;
  articleTitle?: string;
  size?: string;
  sizeName?: string;
  average?: string;
  remarks?: string;
  totalBalance?: number;
  customerOrder?: string;
  orderId?: string;
  orderNo?: string;
  customerName: string;
  sizes?: SizeMatrix;
  billNo?: string;
  factoryName?: string;
  addToStock?: boolean;
  allocatedToOrder?: number;
  sentToStock?: number;
  linkedStockId?: string;
  parentCuttingId?: string;
  isSizeMatrixChild?: boolean;
  isExtraCutting?: boolean;
  extraCuttingQty?: number;
  isExtraTransferCredit?: boolean;
  extraTransferId?: string;
  transferredFromOrderNo?: string;
  isMismatch?: boolean;
  mismatchConfirmed?: boolean;
  orderArticlesAtTime?: string[];
  mismatchNote?: string;
  isDirectStock?: boolean;
  isDeleted?: boolean;
  hideInOrder?: boolean;
  hideInStock?: boolean;
  deletedCutterDisplay?: string;
  isCompanyStockFromCutterDelete?: boolean;
  pairs?: number;
  notes?: string;
  advanceDeductAmount?: number;
  advanceEntryId?: string;
  advancePartyId?: string;
  createdAt: string;
}

export interface LotPaymentSplit {
  lotId: string;
  lotNo?: string;
  billNo?: string;
  article?: string;
  amount: number;
}

export interface CuttingEntry {
  id: string;
  companyId?: string;
  cutterId: string;
  cutterName: string;
  type: 'GIVE' | 'RECEIVE' | 'RETURN';
  date: string;
  customerName: string;
  article: string;
  articleTitle?: string;
  size: string;
  sizeName?: string;
  average?: string;
  remarks?: string;
  pairs: number;
  quantity?: number;
  totalQty?: number;
  rate: number;
  boxRate?: number;
  lotTotal: number;
  totalBalance?: number;
  customerOrder?: string;
  orderId?: string;
  orderNo?: string;
  isDirectStock?: boolean;
  runningBalance: number;
  billNo: string;
  linkedStockId?: string;
  returnReferenceId?: string;
  returnReason?: 'Damaged' | 'Wrong Size' | 'Quality' | string;
  stockAdjustedQty?: number;
  articleStockAdjustedQty?: number;
  parentCuttingId?: string;
  isSizeMatrixChild?: boolean;
  isExtraCutting?: boolean;
  extraCuttingQty?: number;
  isExtraTransferCredit?: boolean;
  extraTransferId?: string;
  transferredFromOrderNo?: string;
  isMismatch?: boolean;
  mismatchConfirmed?: boolean;
  orderArticlesAtTime?: string[];
  mismatchNote?: string;
  isDeleted?: boolean;
  hideInOrder?: boolean;
  hideInStock?: boolean;
  deletedCutterDisplay?: string;
  isCompanyStockFromCutterDelete?: boolean;
  transferDate?: string;
  advanceDeductAmount?: number;
  advanceEntryId?: string;
  advancePartyId?: string;
  createdAt: string;
  editedAt?: unknown;
  editedBy?: string;
}

export interface OrderDispatchHistory {
  id: string;
  companyId?: string;
  cuttingId?: string;
  orderId: string;
  orderNo?: string;
  date: string;
  actionType: 'cutting_given' | 'stock_received' | 'dispatched_to_customer';
  quantity: number;
  personName?: string;
  notes?: string;
  remainingBalance?: number;
  article?: string;
  size?: string;
  sizes?: SizeMatrix;
  isExtraCutting?: boolean;
  extraCuttingQty?: number;
  isMismatch?: boolean;
  mismatchConfirmed?: boolean;
  orderArticlesAtTime?: string[];
  mismatchNote?: string;
  createdAt: string;
}

export interface Cutting {
  id: string;
  companyId?: string;
  orderId: string;
  orderNo: string;
  orderItemId: string;
  gloveType: string;
  size: string;
  color: string;
  date: string;
  cuttingType: CuttingType; // 'cutting_man' = internal factory worker, 'cutter_maker' = outside contractor
  personId: string; // staffId if cutting_man, partyId if cutter_maker
  personName: string; // Auto filled
  qty: number; // pairs given for cutting
  rate: number; // cutting wage rate per pair
  totalAmount: number; // qty * rate
  status: 'Given' | 'Received';
  receivedDate?: string;
  notes?: string;
  isExtraCutting?: boolean;
  extraCuttingQty?: number;
  isMismatch?: boolean;
  mismatchConfirmed?: boolean;
  orderArticlesAtTime?: string[];
  mismatchNote?: string;
  createdAt: string;
}

export type StitchingOrderStatus =
  | 'Pending'
  | 'In Progress'
  | 'Completed'
  | 'Received'
  | 'Returned'
  | 'Cancelled'
  | 'Customer Stock Created'
  | 'Stock Received'
  | 'Ready for Stitching'
  | 'Packing';

export type StitcherCategory = 'factory_worker' | 'outside_contractor' | 'stitching_maker' | 'product';

export interface Stitcher {
  id: string;
  companyId?: string;
  name: string;
  phone?: string;
  city?: string;
  perPairRate?: number;
  stitcherType?: StitcherCategory;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface StitchingOrder {
  id: string;
  companyId?: string;
  groupId?: string;
  orderId: string;
  orderNo: string;
  orderItemId: string;
  article: string;
  customerName: string;
  stitcherId: string;
  stitcherName: string;
  stitcherPhone?: string;
  size?: string;
  color?: string;
  qty: number;
  receivedQuantity?: number;
  returnedQuantity?: number;
  lossQuantity?: number;
  receivedDate?: string;
  sizes: Pick<SizeMatrix, 'small' | 'medium' | 'large' | 'xl'>;
  issueDate: string;
  dueDate: string;
  rate: number;
  totalAmount: number;
  advancePaid: number;
  remainingBalance: number;
  status: StitchingOrderStatus;
  remarks?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface StitcherKhataTransaction {
  id: string;
  companyId?: string;
  stitcherId: string;
  stitcherName: string;
  orderId?: string;
  stitchingOrderId?: string;
  closingBillId?: string;
  billNo?: string;
  type: 'WORK' | 'ADVANCE' | 'PAYMENT_RETURN';
  date: string;
  amount: number;
  qty?: number;
  rate?: number;
  description: string;
  createdAt: string;
}

export interface StitchingHistoryEntry {
  id: string;
  companyId?: string;
  groupId?: string;
  stitchingOrderId: string;
  orderId: string;
  orderNo: string;
  stitcherId: string;
  stitcherName: string;
  customerName: string;
  article: string;
  size?: string;
  color?: string;
  type: 'ISSUE' | 'RECEIVE' | 'RETURN' | 'STATUS';
  date: string;
  quantity: number;
  lossQuantity?: number;
  rate: number;
  amount: number;
  status?: StitchingOrderStatus;
  linkedReceiveId?: string;
  linkedReceiveLabel?: string;
  returnReason?: string;
  remarks?: string;
  closingId?: string;
  closingBillNo?: string;
  closedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface StitchingClosingBillItem {
  article: string;
  size: string;
  color: string;
  outQty: number;
  inQty: number;
  returnQty: number;
  remainingQty: number;
  carryForwardQty: number;
}

export interface StitchingClosingBill {
  id: string;
  companyId?: string;
  billNo: string;
  billDate: string;
  stitcherId: string;
  stitcherName: string;
  stitcherCategory: StitcherCategory;
  entryIds: string[];
  items: StitchingClosingBillItem[];
  totalOutPairs: number;
  totalInPairs: number;
  totalReturnPairs: number;
  totalRemainingPairs: number;
  ratePerPair: number;
  totalAmount: number;
  advanceDeducted: number;
  netPayable: number;
  note?: string;
  khataTxId?: string;
  advanceEntryId?: string;
  createdAt: string;
  updatedAt?: string;
}

export type StockLedgerType = 
  | 'in' 
  | 'out' 
  | 'purchase' 
  | 'sale' 
  | 'cutting_received';

export interface StockLedgerEntry {
  id: string;
  companyId?: string;
  productId: string;
  productName: string;
  orderId?: string;
  orderNo?: string;
  type: StockLedgerType;
  qty: number;
  date: string;
  referenceId: string; // Cutting ID or Invoice ID
  isExtraCutting?: boolean;
  extraCuttingQty?: number;
  notes?: string;
  createdAt: string;
}

export interface SaleInvoiceItem {
  productId: string;
  gloveType: string;
  size: string;
  color: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface SaleInvoice {
  id: string;
  companyId?: string;
  invoiceNo: string; // INV-001
  orderId: string; // Linked customer order
  orderNo: string;
  customerId: string;
  customerName: string;
  date: string;
  items: SaleInvoiceItem[];
  subtotal: number;
  discount: number;
  grandTotal: number;
  paidAmount: number;
  remaining: number; // Auto: grandTotal - paidAmount
  paymentStatus: 'paid' | 'partial' | 'unpaid';
  paymentMode: 'cash' | 'bank' | 'credit';
  notes?: string;
  createdAt: string;
}

export interface PartyTransaction {
  id: string;
  companyId?: string;
  partyId: string;
  partyName: string;
  type: 'credit' | 'debit'; // Unified rule: debit = You Gave (+, Lena Hai, Red), credit = You Got (-, Dena Hai, Green)
  amount: number;
  date: string;
  description: string;
  referenceType: 'order' | 'cutting' | 'sale_invoice' | 'purchase' | 'cash_payment' | 'export_bill' | 'receive_bill' | 'return_inward';
  referenceId?: string;
  ledgerScope?: 'local' | 'export';
  billNo?: string;
  orderNo?: string;
  totalPairs?: number;
  exportBillId?: string;
  receiveBillId?: string;
  entryType?: 'give' | 'take';
  entryKind?: 'bill' | 'random_entry';
  paymentMethod?: string;
  bankName?: string;
  receiptNo?: string;
  itemCategory?: string;
  receiveDate?: string;
  billAdjustmentType?: 'advance' | 'advance_ledger_cut' | 'expense' | 'cash_expense';
  attachments?: BillAttachment[];
  signRuleVersion?: number; // 2 = unified sign rule
  createdAt: string;
}

export interface BalanceTransfer {
  id: string;
  companyId?: string;
  sourceOrderId: string;
  sourceOrderNo: string;
  sourceCustomerName: string;
  sourceArticle: string;
  sourceSize: string;
  targetOrderId: string;
  targetOrderNo: string;
  targetCustomerName: string;
  targetArticle?: string;
  targetSize: string;
  targetIsNewOrder?: boolean;
  qty: number;
  date: string;
  notes?: string;
  createdAt: string;
}

export interface ExtraCuttingTransfer {
  id: string;
  companyId?: string;
  sourceOrderId: string;
  sourceOrderNo: string;
  sourceCustomerName: string;
  targetOrderId: string;
  targetOrderNo: string;
  targetCustomerName: string;
  targetIsNewOrder?: boolean;
  article: string;
  size: string;
  qty: number;
  date: string;
  creditedCuttingEntryId?: string;
  logMessage: string;
  createdAt: string;
}

export interface CuttingStockTransfer {
  id: string;
  companyId?: string;
  sourceOrderId: string;
  sourceOrderNo: string;
  sourceCustomerName: string;
  sourceArticle: string;
  sourceSize: string;
  targetOrderId: string;
  targetOrderNo: string;
  targetCustomerName: string;
  targetArticle: string;
  targetSize: string;
  targetIsNewOrder?: boolean;
  qty: number;
  date: string;
  notes?: string;
  creditedCuttingEntryId?: string;
  logMessage: string;
  createdBy?: string;
  createdAt: string;
}

export interface ExtraCuttingSale {
  id: string;
  companyId?: string;
  sourceOrderId: string;
  sourceOrderNo: string;
  article: string;
  size: string;
  customerName: string;
  qty: number;
  price: number;
  totalAmount: number;
  date: string;
  deliveryId?: string;
  notes?: string;
  createdAt: string;
}

export type ExportBillAdjustmentCategory =
  | 'Expense'
  | 'Freight'
  | 'Tax'
  | 'Discount'
  | 'Depreciation'
  | 'Other';

export interface ExportBillAdjustment {
  id: string;
  category: ExportBillAdjustmentCategory;
  description: string;
  qty?: number;
  size?: string;
  amount: number;
  sign: 'plus' | 'minus';
}

export interface ExportBillItem {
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
}

export type BillCategory = 'gloves_pairs' | 'material_receipt';

export interface BillAttachment {
  id: string;
  name: string;
  type: string;
  url: string;
  thumbUrl?: string;
  size?: number;
  addedAt?: string;
}

export interface ExportBill {
  id: string;
  companyId?: string;
  billNo: string;
  date: string;
  partyId: string;
  companyName: string;
  orderId?: string;
  orderNo?: string;
  entryMode?: 'automatic' | 'manual' | 'without_delivery';
  entryType?: 'give' | 'take'; // 'give' = You Will Give (Payable), 'take' = You Will Take / You Got (Receivable)
  entryKind?: 'bill' | 'random_entry';
  billCategory?: BillCategory;
  ledgerScope?: 'export' | 'local';
  isPaperBill?: boolean;
  items?: ExportBillItem[];
  adjustments?: ExportBillAdjustment[];
  glovesAmount?: number;
  totalExpensePlus?: number;
  totalFreightPlus?: number;
  totalOtherPlus?: number;
  totalAdjustmentsMinus?: number;
  totalPairs: number;
  totalPlusAmount?: number;
  totalMinusAmount?: number;
  subTotal?: number;
  othersAmount?: number;
  specialDiscount?: number;
  advanceAmount?: number;
  advanceNote?: string;
  advanceRows?: Array<{ id: string; description: string; amount: number }>;
  advanceBalanceBefore?: number;
  advanceBalanceAfter?: number;
  expenseAmount?: number;
  expenseNote?: string;
  cashExpenseAmount?: number;
  cashExpenseNote?: string;
  preBalanceSnapshot?: number;
  finalTotalAmount?: number;
  advanceLedgerPartyId?: string;
  advanceLedgerPartyName?: string;
  advanceLedgerCutAmount?: number;
  advanceLedgerCutMode?: 'full' | 'partial' | 'none';
  payableNowAmount?: number;
  billAmount: number;
  paidAmount: number;
  status: 'paid' | 'unpaid';
  isDispatched?: boolean;
  dispatchedOn?: string;
  linkedDeliveryIds?: string[];
  stockReturnedOnUnassign?: Array<{ article: string; size: string; qty: number; date: string }>;
  description?: string;
  attachments?: BillAttachment[];
  isCancelled?: boolean;
  cancelledAt?: string;
  cancelReason?: string;
  cancelledNote?: string;
  originalBillAmount?: number;
  originalTotalPairs?: number;
  originalPaidAmount?: number;
  moveHistory?: Array<{
    fromPartyId: string;
    fromCustomerName: string;
    fromOrderId: string;
    fromOrderNo: string;
    toPartyId: string;
    toCustomerName: string;
    toOrderId: string;
    toOrderNo: string;
    movedAt: string;
    reason?: string;
  }>;
  createdAt: string;
  updatedAt?: string;
}

export interface ReceiveBill {
  id: string;
  companyId?: string;
  billNo: string;
  date: string;
  receiveDate: string;
  partyId: string;
  partyName: string;
  cutterId?: string;
  ledgerScope: 'export' | 'local';
  orderId?: string;
  orderNo?: string;
  entryMode?: 'automatic' | 'manual' | 'without_delivery';
  entryType?: 'give' | 'take';
  entryKind?: 'bill' | 'random_entry';
  items?: ExportBillItem[];
  adjustments?: ExportBillAdjustment[];
  totalPairs?: number;
  qty?: number;
  rate?: number;
  subTotal?: number;
  othersAmount?: number;
  specialDiscount?: number;
  advanceAmount?: number;
  advanceNote?: string;
  expenseAmount?: number;
  expenseNote?: string;
  cashExpenseAmount?: number;
  cashExpenseNote?: string;
  paidAmount?: number;
  advanceLedgerPartyId?: string;
  advanceLedgerPartyName?: string;
  advanceLedgerCutAmount?: number;
  advanceLedgerCutMode?: 'full' | 'partial' | 'none';
  payableNowAmount?: number;
  amount: number;
  status?: 'paid' | 'unpaid';
  itemCategory?: string;
  description?: string;
  attachments?: BillAttachment[];
  paymentMethod: string;
  bankName?: string;
  receiptNo?: string;
  linkedCuttingIds?: string[];
  createdCuttingByReceiveBill?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface StaffLedgerEntry {
  id: string;
  companyId?: string;
  staffId: string;
  staffName: string;
  type: 'credit' | 'debit'; // credit = wage earned (payable to worker), debit = wage paid out
  amount: number;
  qty?: number;
  date: string;
  description: string;
  cuttingId?: string;
  createdAt: string;
}

export interface Purchase {
  id: string;
  companyId?: string;
  supplierId: string;
  supplierName: string;
  date: string;
  material: string; // e.g. "Goatskin Raw Leather (Grade A)"
  qty: number;
  unit: string; // sqft, skins, kg, rolls
  rate: number;
  total: number;
  paid: number;
  remaining: number;
  paymentMode: 'cash' | 'bank' | 'credit';
  leatherScope?: 'export' | 'local';
  notes?: string;
  createdAt: string;
}

export interface RawMaterialStock {
  id: string;
  companyId?: string;
  material: string;
  unit: string;
  currentStock: number;
  lastPurchaseRate: number;
  updatedAt: string;
}

export interface Expense {
  id: string;
  companyId?: string;
  title: string;
  category: string;
  amount: number;
  date: string;
  paymentMode: 'cash' | 'bank';
  notes?: string;
  createdAt: string;
}

export interface CashbookEntry {
  id: string;
  companyId?: string;
  type: 'in' | 'out'; // in = cash received (green), out = cash spent (red)
  amount: number;
  date: string;
  billNo?: string;
  category: string;
  paymentMode: 'cash' | 'bank';
  description: string;
  referenceId?: string;
  createdAt: string;
}

export interface CashTransaction {
  id: string;
  cutterId?: string;
  cutterName?: string;
  customerName: string;
  type: 'PAYMENT' | 'PAYMENT_RETURN' | 'ADVANCE' | 'RECEIPT';
  date: string;
  amount: number;
  billNo: string;
  paymentMethod: string;
  createdAt: string;
}

export interface FactoryStockItem {
  id: string;
  companyId?: string;
  article: string;
  articleName: string;
  size: string;
  qty: number;
  totalStock: number;
  totalCuttingReceived: number;
  totalDelivered: number;
  balance: number;
  rate: number;
  updatedAt?: string;
  receiveIds?: string[];
  deliveryIds?: string[];
}

export interface DeliveryHistoryEntry {
  id: string;
  companyId?: string;
  deliveryGroupId?: string;
  orderId?: string;
  customerOrderId?: string;
  orderNo?: string;
  linkedStockId?: string;
  stockId?: string;
  dispatchHistoryId?: string;
  orderHistoryId?: string;
  date: string;
  deliveryDate?: string;
  customerName: string;
  partyName?: string;
  article: string;
  size: string;
  quantity: number;
  rate?: number;
  amount?: number;
  billNo?: string;
  gatePassNo?: string;
  vehicleNo?: string;
  driverName?: string;
  biltyNo?: string;
  extraDeliveredQty?: number;
  isExtraDeliveryConfirmed?: boolean;
  isExtraSale?: boolean;
  entryType?: 'delivery' | 'return_inward';
  returnNo?: string;
  returnReason?: string;
  returnNote?: string;
  notes?: string;
  createdAt: string;
}

export interface FactoryArticle {
  id: string;
  name: string;
}

export interface FactoryArticleMaster {
  id: string;
  companyId?: string;
  articleName: string;
  articleCode?: string;
  sizes: Array<{ sizeName: string; pairs: number }>;
  createdAt: string;
}

export interface ArticleStockCuttingHistoryEntry {
  date: string;
  pairs: number;
  receiveId: string;
  source: string;
  cutterName?: string;
  customerName?: string;
  orderNo?: string;
  orderId?: string;
  article?: string;
  size?: string;
  totalBalance?: number;
  isExtraCutting?: boolean;
  extraCuttingQty?: number;
  isExtraTransferCredit?: boolean;
  reason?: string;
  returnReferenceId?: string;
}

export interface ArticleStockDeliveryHistoryEntry {
  date: string;
  orderNo: string;
  customerName: string;
  pairs: number;
  remainingAfter: number;
  deliveryId?: string;
}

export interface ArticleStockItem {
  id: string;
  companyId?: string;
  articleName: string;
  totalReceived: number;
  totalAvailable: number;
  totalDelivered: number;
  lastUpdated?: string | { toDate?: () => Date };
  cuttingHistory: ArticleStockCuttingHistoryEntry[];
  deliveryHistory: ArticleStockDeliveryHistoryEntry[];
}

export interface StockInHistoryItem {
  id: string;
  date: string;
  time?: string;
  formattedDateTime: string;
  source: string;
  cutterName?: string;
  customerName?: string;
  orderNo?: string;
  orderId?: string;
  article?: string;
  quantity: number;
  rate?: number;
  size?: string;
  billNo?: string;
  notes?: string;
  hideInOrder?: boolean;
  hideInStock?: boolean;
  deletedCutterDisplay?: string;
  isCompanyStockFromCutterDelete?: boolean;
  rawEntry?: unknown;
}

export interface StockOutHistoryItem {
  id: string;
  date: string;
  orderName: string;
  orderNo?: string;
  customerName?: string;
  quantity: number;
  destination: string;
  size?: string;
  entryType?: 'delivery' | 'return_inward';
  notes?: string;
  isExtraSale?: boolean;
  isExtraDeliveryConfirmed?: boolean;
  extraDeliveredQty?: number;
  rawEntry?: unknown;
}

export interface ArticleSizeStockSummary {
  articleName: string;
  size: string;
  totalIn: number;
  totalOut: number;
  netCustomerOut?: number;
  balance: number;
}

export interface SizeLedgerEntry {
  id: string;
  direction: 'IN' | 'OUT';
  entryCategory?: 'RECEIVE' | 'EXTRA_TRANSFER' | 'STOCK_IN' | 'STOCK_OUT' | 'RETURN_INWARD';
  date: string;
  typeLabel: string;
  orderNo: string;
  orderId?: string;
  customerName: string;
  cutterOrSender: string;
  qty: number;
  balanceAfter: number;
  notes?: string;
  isDirectNoOrder?: boolean;
  isCompanyStockFromCutterDelete?: boolean;
  deletedCutterDisplay?: string;
  rawEntry?: unknown;
}

export interface CutterDeleteOptions {
  deleteCutterFromRoster: boolean;
  deleteOrderCutting: boolean;
  deleteStockDetail: boolean;
}

export type RecycleBinItemType =
  | 'order'
  | 'order_company'
  | 'order_size_row'
  | 'article'
  | 'stock_in'
  | 'stock_out'
  | 'delivery_pass'
  | 'clear_stock_out'
  | 'cutter'
  | 'cutting_entry'
  | 'cutting_return'
  | 'nasim_payment'
  | 'party'
  | 'staff'
  | 'erp_user'
  | 'stitcher'
  | 'stitching_history'
  | 'stitcher_khata'
  | 'stitching_cashbook'
  | 'stitching_closing_bill'
  | 'expense'
  | 'cashbook'
  | 'purchase'
  | 'purchase_order'
  | 'product'
  | 'daily_page'
  | 'advance_entry'
  | 'advance_party';

export type POStatus =
  | 'Pending'
  | 'Approved'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled'
  | 'Converted to Order';

export interface PurchaseOrderSizeRow {
  id: string;
  size: string;
  quantity: number;
  rate: number;
  amount: number;
}

export interface PurchaseOrder {
  id: string;
  companyId?: string;
  poNo: string;
  companyName: string;
  customerId?: string;
  ledgerScope?: 'export' | 'local';
  poDate: string;
  deliveryDate: string;
  article: string;
  sizes: PurchaseOrderSizeRow[];
  totalPairs: number;
  totalAmount: number;
  status: POStatus;
  remarks?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: string;
  convertedOrderId?: string;
  convertedOrderNo?: string;
  convertedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface RecycleBinItem {
  id: string;
  companyId?: string;
  deletedAt: string;
  whatWasDeleted: string;
  module: string;
  itemType: RecycleBinItemType;
  deletedBy: string;
  reason?: string;
  originalData: any;
  relatedRecords?: Record<string, any[]>;
}

export interface DistinctArticleStock {
  articleName: string;
  totalIn: number;
  totalOut: number;
  availableStock: number;
  unitRate: number;
  stockValue: number;
  sizes?: string[];
  lastReceivedDate?: string;
  lastDeliveredDate?: string;
  lastOrderNo?: string;
  lastCustomerName?: string;
  lastUsedSource?: string;
}

export interface StaffAttendance {
  id: string;
  companyId?: string;
  staffId: string;
  staffName: string;
  date: string;
  status: 'present' | 'absent' | 'half_day' | 'leave';
  pairsCut?: number;
  notes?: string;
}

export type FactoryModule = 
  | 'dashboard' 
  | 'orders' 
  | 'po_orders'
  | 'order_detail' 
  | 'order_companies'
  | 'company_detail'
  | 'cuttings' 
  | 'daily_activity'
  | 'stitching'
  | 'stock_management'
  | 'stock' 
  | 'sales' 
  | 'purchase' 
  | 'material_po_orders'
  | 'khata' 
  | 'export_ledger'
  | 'local_ledger'
  | 'staff' 
  | 'expense' 
  | 'cashbook' 
  | 'reports' 
  | 'recycle_bin'
  | 'users'
  | 'settings';

export type ErpUserRole = 'admin' | 'manager' | 'staff' | 'cutting_manager' | 'delivery_staff' | 'accountant' | 'other';
export type ErpApprovalStatus = 'needs_company_key' | 'approved' | 'pending' | 'rejected' | 'blocked';

export interface ErpCompany {
  id: string;
  name: string;
  companyKey: string;
  adminAccessKey?: string;
  managerAccessKey?: string;
  normalizedKey?: string;
  isDefault?: boolean;
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
  createdByEmail?: string;
}

export interface ErpStaffPermissions {
  canViewDashboard?: boolean;
  canViewOrders: boolean;
  canEditOrders?: boolean;
  canDeleteOrders?: boolean;
  canViewCutting?: boolean;
  canEditCutting?: boolean;
  canViewStitching?: boolean;
  canEditStitching?: boolean;
  canViewDelivery?: boolean;
  canAddDelivery: boolean;
  canAddDeliveryReturn?: boolean;
  canViewBills: boolean;
  canViewExportLedger?: boolean;
  canEditExportLedger?: boolean;
  canViewLocalLedger?: boolean;
  canEditLocalLedger?: boolean;
  canViewExpenses?: boolean;
  canViewStaff: boolean;
  canOpenSystemSettings: boolean; // Always false for non-admin
  canManageUsers?: boolean; // Always false for non-admin
  canEmptyRecycleBin: boolean;
}

export interface ErpUserAccount {
  id: string;
  companyId?: string;
  companyName?: string;
  username?: string;
  normalizedUsername?: string;
  name?: string;
  fullName: string;
  email: string;
  normalizedEmail: string;
  phone?: string;
  address?: string;
  factoryName?: string;
  role: ErpUserRole;
  customRole?: string;
  category?: 'Staff' | 'Manager' | 'Owner / Admin' | string;
  profession?: string;
  passwordHash: string;
  passwordSalt: string;
  status: ErpApprovalStatus;
  permissions: ErpStaffPermissions;
  adminEmail?: string;
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export interface ErpNotification {
  id: string;
  companyId?: string;
  recipientRole: 'admin' | 'user';
  recipientEmail?: string;
  title: string;
  message: string;
  type: 'approval_request' | 'approval_accepted' | 'approval_rejected' | 'system';
  relatedUserId?: string;
  isRead: boolean;
  createdAt: string;
}

export interface ErpCloudBackup {
  id: string;
  companyId?: string;
  adminEmail: string;
  factoryName: string;
  createdAt: string;
  counts: {
    orders: number;
    parties: number;
    exportBills: number;
    deliveryHistory: number;
    cuttingEntries: number;
  };
  snapshot: Record<string, any>;
}

export type SecurityKeyId =
  | 'adminAccessKey'
  | 'managerAccessKey'
  | 'companyKey'
  | 'deleteKey'
  | 'exportLedgerKey'
  | 'settingsAdminKey'
  | 'dashboardAdminKey'
  | 'deletePin'
  | 'localManagerKey';

export interface KeyChangeHistoryEntry {
  id: string;
  keyId: SecurityKeyId;
  keyLabel: string;
  changedAt: string;
  changedBy?: string;
}

export interface AdminSecuritySettings {
  id: string;
  companyId: string;
  companyKey: string;
  adminAccessKey?: string;
  managerAccessKey?: string;
  deleteKey: string;
  exportLedgerKey: string;
  settingsAdminKey: string;
  dashboardAdminKey?: string;
  deletePin: string;
  localManagerKey?: string;
  adminDeleteCodeHash?: string;
  keysHistory: KeyChangeHistoryEntry[];
  updatedAt: string;
  updatedBy?: string;
}

export type AdvanceEntryType = 'advance_given' | 'advance_recovered' | 'correction';

export interface AdvanceParty {
  id: string;
  companyId?: string;
  name: string;
  phone: string;
  category: string; // 'cutter' | 'maker' | 'job_holder' | 'leather_supplier' | 'packing' | 'other' | custom category id/name
  entityKind?: 'party' | 'banda';
  address?: string;
  openingBalance: number;
  note?: string;
  linkedTargetType?: 'cutter' | 'maker' | 'staff';
  linkedTargetId?: string;
  linkedTargetName?: string;
  linkedAt?: string;
  createdBy?: string;
  computer?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdvanceEntry {
  id: string;
  companyId?: string;
  partyId: string;
  partyName: string;
  type: AdvanceEntryType;
  entryKind?: 'bill' | 'random_entry';
  /** Signed amount: positive for advance_given / positive correction, negative for advance_recovered / negative correction */
  amount: number;
  date: string;
  refNo?: string;
  billNo?: string;
  detail: string;
  note?: string;
  attachments?: BillAttachment[];
  items?: ExportBillItem[];
  adjustments?: ExportBillAdjustment[];
  glovesAmount?: number;
  totalPairs?: number;
  totalPlusAmount?: number;
  totalMinusAmount?: number;
  subTotal?: number;
  advanceRows?: Array<{ id: string; description: string; amount: number }>;
  advanceBalanceBefore?: number;
  advanceBalanceAfter?: number;
  preBalanceSnapshot?: number;
  finalTotalAmount?: number;
  billStatus?: 'paid' | 'unpaid';
  linkedBillId?: string;
  linkedBillNo?: string;
  linkedBillScope?: 'local' | 'export' | 'cutting' | 'stitching' | 'staff';
  linkedLedgerScope?: 'local' | 'export' | 'cutting' | 'stitching' | 'staff';
  linkedLocalPartyId?: string;
  linkedLocalPartyName?: string;
  linkedTargetType?: 'cutter' | 'maker' | 'staff';
  linkedTargetId?: string;
  isPossibleDuplicate?: boolean;
  correctionOfEntryId?: string;
  correctionReason?: string;
  entryHash?: string;
  createdBy?: string;
  computer?: string;
  createdAt: string;
  updatedAt?: string;
  serverTimestamp?: string | unknown;
}

export interface AdvanceLedgerAdjustmentInput {
  advancePartyId: string;
  advancePartyName: string;
  cutAmount: number;
  mode: 'full' | 'partial' | 'none';
}

export interface AuditLogEntry {
  id: string;
  companyId?: string;
  module: 'advance_ledger' | 'cutting_ledger' | 'stitching_ledger' | 'staff_ledger' | 'local_ledger' | 'system';
  action: 'advance_given' | 'advance_recovered' | 'advance_correction' | 'advance_party_created' | 'cutting_entry_created' | 'cutting_entry_updated' | 'cutting_entry_deleted' | string;
  entityType?: string;
  entityId?: string;
  entryId?: string;
  partyId?: string;
  partyName?: string;
  amount?: number;
  totalPairs?: number;
  billNo?: string;
  linkedBillId?: string;
  linkedBillNo?: string;
  who: string;
  whoEmail?: string;
  whoRole?: string;
  computer: string;
  detail?: string;
  details?: string;
  entryHash?: string;
  timestamp?: string;
  createdAt?: string;
  serverTimestamp?: string | unknown;
}

export type DailyPageType = 'cutting' | 'export' | 'delivered' | 'receiving' | 'other';

export type DailyPageLinkedRecordType =
  | 'cutting'
  | 'export_bill'
  | 'delivery'
  | 'receive_bill'
  | 'stock_receipt';

export interface DailyPageRow {
  id: string;
  customerId?: string;
  customerName?: string;
  orderId?: string;
  orderNo?: string;
  article?: string;
  cutterId?: string;
  cutterName?: string;
  partyId?: string;
  partyName?: string;
  billNo?: string;
  gatePassNo?: string;
  size?: string;
  pairs: number;
  rate?: number;
  amount?: number;
  description?: string;
  notes?: string;
  linkedRecordId?: string;
  linkedRecordType?: DailyPageLinkedRecordType;
}

export interface DailyPage {
  id: string;
  companyId?: string;
  date: string;
  type: DailyPageType;
  title?: string;
  rows: DailyPageRow[];
  totalPairs: number;
  sequenceNo?: number;
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
}

export type MaterialPOCategory =
  | 'Leather'
  | 'Thread'
  | 'Needle'
  | 'Lining'
  | 'Foam'
  | 'Elastic'
  | 'Velcro'
  | 'Packing'
  | 'Label / Tag'
  | 'Machine Part'
  | 'Other';

export type MaterialPOUnit =
  | 'Feet'
  | 'Kg'
  | 'Piece'
  | 'Dozen'
  | 'Cone / Gatti'
  | 'Roll'
  | 'Meter'
  | 'Pair'
  | 'Carton'
  | 'Liter';

export type MaterialPOStatus =
  | 'Draft'
  | 'Pending'
  | 'Partially Received'
  | 'Completed'
  | 'Cancelled';

export interface MaterialPOItem {
  id: string;
  category: MaterialPOCategory;
  name: string;
  unit: MaterialPOUnit;
  qtyOrdered: number;
  qtyReceived: number;
  qtyRejected: number;
  qtyCancelledShort: number;
  rate: number;
  amount: number;
}

export interface MaterialPurchaseOrder {
  id: string;
  companyId: string;
  poNo: string;
  supplierId: string;
  supplierName: string;
  supplierScope?: 'local' | 'export';
  poDate: string;
  expectedDeliveryDate: string;
  items: MaterialPOItem[];
  subtotal: number;
  discount: number;
  deliveryCharges: number;
  grandTotal: number;
  advancePaid: number;
  receivedValue: number;
  pendingValue: number;
  notes: string;
  status: MaterialPOStatus;
  isClosedShort?: boolean;
  closeShortReason?: string;
  cancelReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MaterialPOReceiptItem {
  itemId: string;
  category: MaterialPOCategory;
  name: string;
  unit: MaterialPOUnit;
  receivedQty: number;
  rejectedQty: number;
  rate: number;
  acceptedValue: number;
  rawMaterialId?: string;
}

export interface MaterialPOReceipt {
  id: string;
  companyId: string;
  poId: string;
  poNo: string;
  supplierId: string;
  supplierName: string;
  receivedDate: string;
  billNo: string;
  remarks: string;
  items: MaterialPOReceiptItem[];
  totalAcceptedQty: number;
  totalRejectedQty: number;
  totalReceivedValue: number;
  ledgerTxId: string;
  createdAt: string;
}

