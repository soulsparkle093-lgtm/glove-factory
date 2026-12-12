import { generateSaltHex, sha256Hex, verifyPasswordPBKDF2 } from './authCrypto';

const LEGACY_APP_LOCK_STORAGE_KEY = 'glove_factory_app_lock_v2';
const USER_APP_LOCK_STORAGE_KEY = 'glove_factory_app_lock_users_v1';
const PENDING_APP_LOCK_SETUP_KEY = 'glove_factory_pending_app_lock_setup_v1';
const DEFAULT_ADMIN_PASSWORD = '2345';

export type AppLockMode = 'lock' | 'unlock';

export interface AppLockUserLike {
  id?: string;
  role?: string;
  username?: string;
  name?: string;
  email?: string;
  passwordHash?: string;
  passwordSalt?: string;
}

export interface UserAppLockRecord {
  userId: string;
  lockEnabled: boolean;
  lockMode: AppLockMode;
  hash: string;
  salt: string;
  updatedAt: string;
}

export interface EffectiveUserAppLockState {
  lockEnabled: boolean;
  lockMode: AppLockMode;
  hasPassword: boolean;
  usesLegacyDefault: boolean;
}

const readAllUserLockRecords = (): Record<string, UserAppLockRecord> => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(USER_APP_LOCK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<UserAppLockRecord>>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, UserAppLockRecord> = {};
    Object.entries(parsed).forEach(([uid, rec]) => {
      if (!uid || !rec || typeof rec !== 'object') return;
      clean[uid] = {
        userId: uid,
        lockEnabled: Boolean(rec.lockEnabled),
        lockMode: rec.lockMode === 'unlock' ? 'unlock' : 'lock',
        hash: typeof rec.hash === 'string' ? rec.hash : '',
        salt: typeof rec.salt === 'string' ? rec.salt : '',
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : ''
      };
    });
    return clean;
  } catch {
    return {};
  }
};

const writeAllUserLockRecords = (records: Record<string, UserAppLockRecord>) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USER_APP_LOCK_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
};

const readLegacyRecord = (): { hash: string; salt: string } | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LEGACY_APP_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { hash?: string; salt?: string };
    if (parsed && typeof parsed.hash === 'string' && typeof parsed.salt === 'string' && parsed.hash && parsed.salt) {
      return { hash: parsed.hash, salt: parsed.salt };
    }
    return null;
  } catch {
    return null;
  }
};

const constantTimeHashMatch = async (salt: string, hash: string, candidate: string): Promise<boolean> => {
  if (!salt || !hash) return false;
  const candidateHash = await sha256Hex(`${salt}::${candidate}`);
  if (candidateHash.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < candidateHash.length; i++) {
    diff |= candidateHash.charCodeAt(i) ^ hash.charCodeAt(i);
  }
  return diff === 0;
};

export const markUserPendingAppLockSetup = (userId: string) => {
  if (typeof window === 'undefined' || !userId) return;
  try {
    const raw = window.localStorage.getItem(PENDING_APP_LOCK_SETUP_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (!list.includes(userId)) {
      list.push(userId);
      window.localStorage.setItem(PENDING_APP_LOCK_SETUP_KEY, JSON.stringify(list));
    }
  } catch {
    // ignore
  }
};

export const clearUserPendingAppLockSetup = (userId: string) => {
  if (typeof window === 'undefined' || !userId) return;
  try {
    const raw = window.localStorage.getItem(PENDING_APP_LOCK_SETUP_KEY);
    if (!raw) return;
    const list: string[] = JSON.parse(raw);
    const next = Array.isArray(list) ? list.filter(id => id !== userId) : [];
    window.localStorage.setItem(PENDING_APP_LOCK_SETUP_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
};

export const isUserPendingAppLockSetup = (userId?: string | null): boolean => {
  if (typeof window === 'undefined' || !userId) return false;
  try {
    const raw = window.localStorage.getItem(PENDING_APP_LOCK_SETUP_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw);
    return Array.isArray(list) && list.includes(userId);
  } catch {
    return false;
  }
};

export const getUserAppLockState = (user?: AppLockUserLike | null): EffectiveUserAppLockState => {
  if (!user?.id) {
    return { lockEnabled: false, lockMode: 'unlock', hasPassword: false, usesLegacyDefault: false };
  }
  const records = readAllUserLockRecords();
  const rec = records[user.id];
  if (rec) {
    const hasPassword = Boolean(rec.hash && rec.salt);
    return {
      lockEnabled: rec.lockEnabled && hasPassword,
      lockMode: rec.lockEnabled && hasPassword ? rec.lockMode : 'unlock',
      hasPassword,
      usesLegacyDefault: false
    };
  }
  // Legacy / existing Admin account without explicit signup onboarding defaults to Lock Mood with password 2345
  if (user.role === 'admin') {
    return {
      lockEnabled: true,
      lockMode: 'lock',
      hasPassword: true,
      usesLegacyDefault: true
    };
  }
  // Manager/Staff without a separate custom App Password defaults to Lock Mood using their Account Password
  const hasAccountPwd = Boolean(user.passwordHash && user.passwordSalt);
  return {
    lockEnabled: hasAccountPwd,
    lockMode: hasAccountPwd ? 'lock' : 'unlock',
    hasPassword: hasAccountPwd,
    usesLegacyDefault: false
  };
};

export const verifyUserAppPassword = async (
  user: AppLockUserLike | null | undefined,
  candidate: string
): Promise<boolean> => {
  const rawCandidate = candidate || '';
  const input = rawCandidate.trim();
  if (!input || !user?.id) return false;

  const records = readAllUserLockRecords();
  const rec = records[user.id];
  if (rec) {
    if (!rec.hash || !rec.salt) return false;
    return constantTimeHashMatch(rec.salt, rec.hash, input);
  }

  // Only Admin falls back to legacy/default password 2345 when no per-user record exists yet
  if (user.role === 'admin') {
    const legacy = readLegacyRecord();
    if (legacy) {
      return constantTimeHashMatch(legacy.salt, legacy.hash, input);
    }
    return input === DEFAULT_ADMIN_PASSWORD;
  }

  // Manager / Staff with no custom App Password: default App Password is their Account Password
  if (user.passwordHash && user.passwordSalt) {
    if (await verifyPasswordPBKDF2(rawCandidate, user.passwordHash, user.passwordSalt)) {
      return true;
    }
    if (input !== rawCandidate) {
      return verifyPasswordPBKDF2(input, user.passwordHash, user.passwordSalt);
    }
  }

  return false;
};

export const setUserAppLockPassword = async (
  userId: string,
  newPassword: string,
  lockMode: AppLockMode = 'lock'
): Promise<UserAppLockRecord> => {
  const cleanPwd = newPassword.trim();
  const salt = generateSaltHex(16);
  const hash = await sha256Hex(`${salt}::${cleanPwd}`);
  const record: UserAppLockRecord = {
    userId,
    lockEnabled: true,
    lockMode,
    hash,
    salt,
    updatedAt: new Date().toISOString()
  };
  const records = readAllUserLockRecords();
  records[userId] = record;
  writeAllUserLockRecords(records);
  clearUserPendingAppLockSetup(userId);
  return record;
};

export const disableUserAppLockOnSignup = (userId: string): UserAppLockRecord => {
  const record: UserAppLockRecord = {
    userId,
    lockEnabled: false,
    lockMode: 'unlock',
    hash: '',
    salt: '',
    updatedAt: new Date().toISOString()
  };
  const records = readAllUserLockRecords();
  records[userId] = record;
  writeAllUserLockRecords(records);
  clearUserPendingAppLockSetup(userId);
  return record;
};

export const toggleUserAppLockModeWithPassword = async (
  user: AppLockUserLike | null | undefined,
  password: string
): Promise<{ ok: boolean; lockMode?: AppLockMode; message: string }> => {
  if (!user?.id) {
    return { ok: false, message: 'User session not found.' };
  }
  const ok = await verifyUserAppPassword(user, password);
  if (!ok) {
    return { ok: false, message: 'Wrong Password' };
  }

  const current = getUserAppLockState(user);
  const nextMode: AppLockMode = current.lockMode === 'lock' ? 'unlock' : 'lock';
  const records = readAllUserLockRecords();
  const existing = records[user.id];

  if (existing && existing.hash && existing.salt) {
    records[user.id] = {
      ...existing,
      lockEnabled: true,
      lockMode: nextMode,
      updatedAt: new Date().toISOString()
    };
    writeAllUserLockRecords(records);
  } else {
    // Legacy Admin toggling mode: materialize password hash for their account
    await setUserAppLockPassword(user.id, password.trim(), nextMode);
  }

  return {
    ok: true,
    lockMode: nextMode,
    message: nextMode === 'lock' ? 'Lock Mood Activated' : 'Unlock Mood Activated'
  };
};

export const changeUserAppPassword = async (
  user: AppLockUserLike | null | undefined,
  params: {
    oldPassword: string;
    newPassword: string;
    confirmPassword: string;
  }
): Promise<{ ok: boolean; message: string }> => {
  if (!user?.id) {
    return { ok: false, message: 'User session not found.' };
  }
  const current = getUserAppLockState(user);
  const oldPwd = params.oldPassword.trim();
  const newPwd = params.newPassword.trim();
  const confirmPwd = params.confirmPassword.trim();

  if (current.hasPassword) {
    if (!oldPwd) {
      return { ok: false, message: 'Old Password is required.' };
    }
    const validOld = await verifyUserAppPassword(user, oldPwd);
    if (!validOld) {
      return { ok: false, message: 'Wrong Old Password' };
    }
  }

  if (!newPwd) {
    return { ok: false, message: 'New Password is required.' };
  }
  if (newPwd !== confirmPwd) {
    return { ok: false, message: 'New passwords do not match.' };
  }

  const targetMode: AppLockMode = current.hasPassword ? current.lockMode : 'lock';
  await setUserAppLockPassword(user.id, newPwd, targetMode);
  return { ok: true, message: 'Password Changed Successfully' };
};

// Backward-compatible wrappers (kept for safety)
export const hasCustomAppPassword = (user?: AppLockUserLike | null): boolean => {
  if (user?.id) {
    const records = readAllUserLockRecords();
    const rec = records[user.id];
    return Boolean(rec && rec.hash && rec.salt);
  }
  return Boolean(readLegacyRecord());
};

export const verifyAppPassword = async (
  candidate: string,
  user?: AppLockUserLike | null
): Promise<boolean> => {
  if (user?.id) {
    return verifyUserAppPassword(user, candidate);
  }
  const input = candidate.trim();
  if (!input) return false;
  const legacy = readLegacyRecord();
  if (legacy) {
    return constantTimeHashMatch(legacy.salt, legacy.hash, input);
  }
  return input === DEFAULT_ADMIN_PASSWORD;
};

export const changeAppPassword = async (
  params: {
    oldPassword: string;
    newPassword: string;
    confirmPassword: string;
  },
  user?: AppLockUserLike | null
): Promise<{ ok: boolean; message: string }> => {
  if (user?.id) {
    return changeUserAppPassword(user, params);
  }
  return { ok: false, message: 'User session not found.' };
};
