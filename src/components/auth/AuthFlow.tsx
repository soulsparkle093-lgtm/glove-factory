import React, { useEffect, useState } from 'react';
import {
  Lock,
  Mail,
  User,
  Eye,
  EyeOff,
  Clock,
  ArrowLeft,
  AlertTriangle,
  KeyRound,
  Ban,
  XCircle,
  LogOut,
  ShieldCheck,
  Building2,
  Briefcase,
  UserCog,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { ErpUserRole } from '../../types/factory';
import { setUserAppLockPassword } from '../../utils/appLock';

type AuthScreen = 'login' | 'signup' | 'forgot_password' | 'change_app_password';
type RolePortal = 'admin' | 'manager';
type ForgotStep = 'email' | 'otp' | 'new_password';

export const AuthFlow: React.FC = () => {
  const {
    settings,
    authGateUser,
    createAccountDirect,
    submitCompanyKeyForUser,
    loginUserAccount,
    requestForgotPasswordCode,
    verifyForgotPasswordOtp,
    saveForgotPasswordNewPassword,
    changeLoginAppPassword,
    logoutUserAccount
  } = useFactory();

  const [screen, setScreen] = useState<AuthScreen>('login');
  const [loginRoleTab, setLoginRoleTab] = useState<RolePortal | null>(null);

  // Login State (Both Admin & Manager: Username/Email + Password + Access Key)
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginAccessKey, setLoginAccessKey] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showLoginKey, setShowLoginKey] = useState(false);

  // Create Account State
  // Admin: Admin Username, Email, Password, Admin Access Key
  // Manager/Staff: Username, Email, Password, Role (text), Manager Access Key
  const [signupAccountType, setSignupAccountType] = useState<'admin' | 'manager_staff' | null>(null);
  const [signupUsername, setSignupUsername] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupRoleText, setSignupRoleText] = useState('');
  const [signupAccessKey, setSignupAccessKey] = useState('');
  const [showSignupPwd, setShowSignupPwd] = useState(false);
  const [showSignupKey, setShowSignupKey] = useState(false);
  const [wantsCustomAppPwd, setWantsCustomAppPwd] = useState(false);
  const [signupCustomAppPwd, setSignupCustomAppPwd] = useState('');
  const [showSignupCustomAppPwd, setShowSignupCustomAppPwd] = useState(false);

  // Access Key Gate State (for accounts pending key verification)
  const [companyKeyInput, setCompanyKeyInput] = useState('');
  const [showCompanyKey, setShowCompanyKey] = useState(false);

  // Forgot Password State (Instagram-style Email-only OTP flow)
  const [forgotStep, setForgotStep] = useState<ForgotStep>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotAccountEmail, setForgotAccountEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [forgotInfoMsg, setForgotInfoMsg] = useState('');
  const [forgotResendAt, setForgotResendAt] = useState(0);
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotPwd, setShowForgotPwd] = useState(false);
  const [showForgotConfirmPwd, setShowForgotConfirmPwd] = useState(false);

  // Change App Password from Login Screen
  const [appPwdChangeIdentifier, setAppPwdChangeIdentifier] = useState('');
  const [appPwdChangeCurrent, setAppPwdChangeCurrent] = useState('');
  const [appPwdChangeNew, setAppPwdChangeNew] = useState('');
  const [appPwdChangeConfirm, setAppPwdChangeConfirm] = useState('');
  const [showAppPwdChangeCurr, setShowAppPwdChangeCurr] = useState(false);
  const [showAppPwdChangeNew, setShowAppPwdChangeNew] = useState(false);
  const [showAppPwdChangeConf, setShowAppPwdChangeConf] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!forgotResendAt) {
      setResendSecondsLeft(0);
      return;
    }
    const updateCountdown = () => {
      const diff = Math.max(0, Math.ceil((forgotResendAt - Date.now()) / 1000));
      setResendSecondsLeft(diff);
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [forgotResendAt]);

  const resetForgotState = () => {
    setForgotStep('email');
    setForgotEmail('');
    setForgotAccountEmail('');
    setForgotOtp('');
    setForgotResetToken('');
    setForgotInfoMsg('');
    setForgotResendAt(0);
    setForgotNewPassword('');
    setForgotConfirmPassword('');
    setShowForgotPwd(false);
    setShowForgotConfirmPwd(false);
  };

  const resetSignupForm = () => {
    setSignupUsername('');
    setSignupEmail('');
    setSignupPassword('');
    setSignupRoleText('');
    setSignupAccessKey('');
    setShowSignupPwd(false);
    setShowSignupKey(false);
    setWantsCustomAppPwd(false);
    setSignupCustomAppPwd('');
    setShowSignupCustomAppPwd(false);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !loginRoleTab) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (!loginIdentifier.trim() || !loginPassword || !loginAccessKey.trim()) {
      setErrorMsg('Wrong Username/Email, Password or Key. Please try again.');
      return;
    }

    setIsSubmitting(true);
    try {
      await loginUserAccount({
        identifier: loginIdentifier,
        password: loginPassword,
        companyKey: loginAccessKey,
        expectedTab: loginRoleTab,
        rememberMe
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Wrong Username/Email, Password or Key. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !signupAccountType) return;
    setErrorMsg('');

    if (signupAccountType === 'admin') {
      if (
        !signupUsername.trim() ||
        !signupEmail.trim() ||
        !signupPassword ||
        !signupAccessKey.trim()
      ) {
        setErrorMsg('Admin Username, Email, Password, and Admin Access Key are required.');
        return;
      }
    } else {
      if (
        !signupUsername.trim() ||
        !signupEmail.trim() ||
        !signupPassword ||
        !signupRoleText.trim() ||
        !signupAccessKey.trim()
      ) {
        setErrorMsg('Username, Email, Password, Role, and Manager Access Key are required.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const created = await createAccountDirect({
        role: signupAccountType === 'admin' ? 'admin' : 'staff',
        accountType: signupAccountType,
        username: signupUsername,
        fullName: signupUsername,
        name: signupUsername,
        email: signupEmail,
        password: signupPassword,
        companyKey: signupAccessKey,
        ...(signupAccountType === 'manager_staff'
          ? {
              customRole: signupRoleText,
              profession: signupRoleText,
              category: signupRoleText
            }
          : {
              category: 'Owner / Admin',
              profession: 'Owner / Admin'
            })
      });
      if (signupAccountType !== 'admin' && wantsCustomAppPwd && signupCustomAppPwd.trim()) {
        await setUserAppLockPassword(created.id, signupCustomAppPwd.trim(), 'lock');
      }
      setLoginIdentifier(created.email || created.username || '');
      setLoginPassword('');
      setLoginAccessKey('');
      resetSignupForm();
      setCompanyKeyInput('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to create account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangeLoginAppPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const res = await changeLoginAppPassword({
        identifier: appPwdChangeIdentifier,
        currentPassword: appPwdChangeCurrent,
        newAppPassword: appPwdChangeNew,
        confirmAppPassword: appPwdChangeConfirm
      });
      if (res.identifier) {
        setLoginIdentifier(res.identifier);
      }
      setAppPwdChangeCurrent('');
      setAppPwdChangeNew('');
      setAppPwdChangeConfirm('');
      setSuccessMsg('App Password changed successfully. You can now sign in.');
      setScreen('login');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to update App Password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompanyKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !authGateUser) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      await submitCompanyKeyForUser(authGateUser.id, companyKeyInput);
      setCompanyKeyInput('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Wrong Access Key');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Forgot Password Step 1 -> Step 2: Send 6-digit OTP via EmailJS
  const handleSendForgotCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsSubmitting(true);
    try {
      const res = await requestForgotPasswordCode({ email: forgotEmail });
      setForgotAccountEmail(res.email);
      setForgotInfoMsg('OTP code sent to your email. Please check your email.');
      setForgotOtp('');
      setForgotResendAt(res.resendAvailableAt || Date.now() + 60 * 1000);
      setForgotStep('otp');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to send OTP code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Forgot Password Step 3: Verify 6-digit OTP
  const handleVerifyForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    if (!/^\d{6}$/.test(forgotOtp.trim())) {
      setErrorMsg('Wrong OTP code, please try again');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await verifyForgotPasswordOtp({
        email: forgotAccountEmail,
        code: forgotOtp.trim()
      });
      setForgotResetToken(res.resetToken);
      setForgotStep('new_password');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Wrong OTP code, please try again');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendForgotOtp = async () => {
    if (isSubmitting || resendSecondsLeft > 0) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const targetEmail = forgotEmail || forgotAccountEmail;
      const res = await requestForgotPasswordCode({ email: targetEmail });
      setForgotAccountEmail(res.email);
      setForgotInfoMsg('OTP code sent to your email. Please check your email.');
      setForgotResendAt(res.resendAvailableAt || Date.now() + 60 * 1000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to resend OTP code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Forgot Password Step 4 & 5: Save New Password & return to Login
  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    if (forgotNewPassword.length < 6) {
      setErrorMsg('New Password must be at least 6 characters long.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setErrorMsg('Passwords do not match');
      return;
    }
    setIsSubmitting(true);
    try {
      await saveForgotPasswordNewPassword({
        email: forgotAccountEmail,
        resetToken: forgotResetToken,
        newPassword: forgotNewPassword
      });
      if (forgotEmail.trim()) setLoginIdentifier(forgotEmail.trim());
      setLoginPassword('');
      setLoginAccessKey('');
      resetForgotState();
      setSuccessMsg('Your password has been reset successfully. Please login with your new password.');
      setScreen('login');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reset password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const gateCompanyName = settings.factoryName;

  const roleDisplay = (role?: ErpUserRole, customRole?: string) => {
    if (customRole && customRole.trim()) return customRole.trim();
    if (role === 'admin') return 'Owner / Admin';
    if (role === 'manager') return 'Manager';
    return 'Staff';
  };

  const activeGateStatus = authGateUser?.status;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-between p-4 sm:p-6">
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <span className="text-sm font-black tracking-wider text-white">ERP</span>
              </div>
              <div className="min-w-0">
                <h1 className="font-black text-lg leading-tight truncate">Gloves Factory ERP</h1>
                <p className="text-xs text-blue-200 truncate">
                  {authGateUser?.companyId ? gateCompanyName : 'Factory Access Portal'}
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {successMsg && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* GATE STEP 1: ENTER ACCESS KEY (IF NEEDED) */}
            {authGateUser && activeGateStatus === 'needs_company_key' && (
              <form onSubmit={handleCompanyKeySubmit} className="space-y-4">
                <div className="text-center space-y-2">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center">
                    <KeyRound className="w-7 h-7" />
                  </div>
                  <h2 className="text-lg font-black text-slate-900">
                    {authGateUser.role === 'admin' ? 'Enter Admin Access Key' : 'Enter Manager Access Key'}
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Welcome <strong className="text-slate-900">{authGateUser.username || authGateUser.fullName}</strong> ({roleDisplay(authGateUser.role, authGateUser.customRole)}).
                    Enter your {authGateUser.role === 'admin' ? 'Admin Access Key' : 'Manager Access Key'} to continue.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {authGateUser.role === 'admin' ? 'Admin Access Key *' : 'Manager Access Key *'}
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showCompanyKey ? 'text' : 'password'}
                      required
                      autoFocus
                      value={companyKeyInput}
                      onChange={e => {
                        setCompanyKeyInput(e.target.value);
                        if (errorMsg) setErrorMsg('');
                      }}
                      placeholder={authGateUser.role === 'admin' ? 'Enter Admin Access Key' : 'Enter Manager Access Key'}
                      className="w-full pl-9 pr-10 py-3 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCompanyKey(prev => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={showCompanyKey ? 'Hide key' : 'Show key'}
                    >
                      {showCompanyKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Verifying Key...' : 'Verify Key & Continue'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setCompanyKeyInput('');
                    logoutUserAccount();
                    setScreen('login');
                  }}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout / Back to Sign In</span>
                </button>
              </form>
            )}

            {/* GATE STEP 2: WAITING FOR ADMIN APPROVAL (MANAGER / STAFF ONLY) */}
            {authGateUser && activeGateStatus === 'pending' && authGateUser.role !== 'admin' && (
              <div className="text-center space-y-4 py-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center border border-amber-200">
                  <Clock className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-black text-slate-900">
                    Please Wait - Waiting For Admin Approval
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Your account (<strong>{authGateUser.username || authGateUser.fullName}</strong>) is registered as{' '}
                    <strong>{roleDisplay(authGateUser.role, authGateUser.customRole || authGateUser.profession)}</strong> and is currently{' '}
                    <span className="font-black text-amber-700 uppercase">Pending</span>.
                  </p>
                  <div className="text-left rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700 space-y-1">
                    <div><span className="font-bold">Username:</span> {authGateUser.username || authGateUser.name || authGateUser.fullName}</div>
                    <div><span className="font-bold">Email:</span> {authGateUser.email}</div>
                    <div><span className="font-bold">Role:</span> {roleDisplay(authGateUser.role, authGateUser.customRole || authGateUser.profession)}</div>
                  </div>
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 font-semibold">
                    Owner / Admin must approve your account from the Admin Panel before you can sign in.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    logoutUserAccount();
                    setScreen('login');
                  }}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout / Switch Account</span>
                </button>
              </div>
            )}

            {/* GATE STEP 3: BLOCKED BY ADMIN */}
            {authGateUser && activeGateStatus === 'blocked' && (
              <div className="text-center space-y-4 py-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center border border-rose-200">
                  <Ban className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-black text-rose-700">
                    You Are Blocked By Admin
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Access for <strong>{authGateUser.username || authGateUser.email}</strong> on{' '}
                    <strong>{gateCompanyName}</strong> has been suspended by the Admin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    logoutUserAccount();
                    setScreen('login');
                  }}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout</span>
                </button>
              </div>
            )}

            {/* GATE STEP 4: REJECTED BY ADMIN */}
            {authGateUser && activeGateStatus === 'rejected' && (
              <div className="text-center space-y-4 py-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center border border-rose-200">
                  <XCircle className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-black text-rose-700">
                    Request Rejected By Admin
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Your access request for <strong>{gateCompanyName}</strong> was rejected by the Admin. You cannot access factory data.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    logoutUserAccount();
                    setScreen('login');
                  }}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Back to Login</span>
                </button>
              </div>
            )}

            {/* LOGIN SCREEN */}
            {!authGateUser && screen === 'login' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setScreen('login');
                    }}
                    className="min-h-[40px] py-2 px-2 rounded-lg text-xs font-black bg-white text-blue-700 shadow-xs cursor-pointer"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSignupAccountType(loginRoleTab === 'admin' ? 'admin' : loginRoleTab === 'manager' ? 'manager_staff' : null);
                      resetSignupForm();
                      setScreen('signup');
                    }}
                    className="min-h-[40px] py-2 px-2 rounded-lg text-xs font-black text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Create Account
                  </button>
                </div>

                {/* 2 BIG ROLE LOGIN BUTTONS */}
                <div className="space-y-2">
                  <label className="block text-xs font-black uppercase tracking-wide text-slate-600">
                    Choose Login Portal
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setSuccessMsg('');
                        setLoginPassword('');
                        setLoginAccessKey('');
                        setLoginRoleTab('admin');
                      }}
                      className={`min-h-[54px] px-3 py-3 rounded-2xl border-2 font-black text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition cursor-pointer ${
                        loginRoleTab === 'admin'
                          ? 'border-blue-600 bg-blue-600 text-white shadow-md'
                          : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-blue-300 hover:bg-blue-50'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>ADMIN LOGIN</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setSuccessMsg('');
                        setLoginPassword('');
                        setLoginAccessKey('');
                        setLoginRoleTab('manager');
                      }}
                      className={`min-h-[54px] px-3 py-3 rounded-2xl border-2 font-black text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition cursor-pointer ${
                        loginRoleTab === 'manager'
                          ? 'border-indigo-600 bg-indigo-600 text-white shadow-md'
                          : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50'
                      }`}
                    >
                      <UserCog className="w-4 h-4 shrink-0" />
                      <span>MANAGER / STAFF LOGIN</span>
                    </button>
                  </div>
                </div>

                {!loginRoleTab ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-6 text-center space-y-3">
                    <p className="text-xs font-semibold text-slate-600">
                      Click <strong>ADMIN LOGIN</strong> or <strong>MANAGER / STAFF LOGIN</strong> above to sign in with your Access Key.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setSignupAccountType(null);
                        resetSignupForm();
                        setScreen('signup');
                      }}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs sm:text-sm transition cursor-pointer"
                    >
                      Create New Account
                    </button>
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-xs text-left">
                      <span className="font-semibold text-slate-700">App Password change karna hai?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          setSuccessMsg('');
                          setAppPwdChangeIdentifier(loginIdentifier.trim());
                          setAppPwdChangeCurrent('');
                          setAppPwdChangeNew('');
                          setAppPwdChangeConfirm('');
                          setScreen('change_app_password');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-200 text-blue-700 hover:bg-blue-50 font-black whitespace-nowrap cursor-pointer"
                      >
                        Change App Password
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                      <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between text-[11px]">
                        <span className="font-black text-slate-800 uppercase">
                          {loginRoleTab === 'admin' ? 'Owner / Admin Portal' : 'Manager / Staff Portal'}
                        </span>
                        <span className="font-semibold text-slate-500">
                          {loginRoleTab === 'admin' ? 'Direct Dashboard Access' : 'Requires Admin Approval'}
                        </span>
                      </div>

                      {/* Box 1: Username / Email */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Username / Email *</label>
                        <div className="relative">
                          <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            autoComplete="username"
                            value={loginIdentifier}
                            onChange={e => setLoginIdentifier(e.target.value)}
                            placeholder="Enter your username or email"
                            className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                          />
                        </div>
                      </div>

                      {/* Box 2: Password */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Password *</label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type={showLoginPassword ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            value={loginPassword}
                            onChange={e => setLoginPassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLoginPassword(prev => !prev)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                          >
                            {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      {/* Box 3: Access Key */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {loginRoleTab === 'admin' ? 'Admin Access Key *' : 'Manager Access Key *'}
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type={showLoginKey ? 'text' : 'password'}
                            required
                            value={loginAccessKey}
                            onChange={e => setLoginAccessKey(e.target.value)}
                            placeholder={loginRoleTab === 'admin' ? 'Enter admin access key' : 'Enter manager access key'}
                            className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLoginKey(prev => !prev)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label={showLoginKey ? 'Hide key' : 'Show key'}
                          >
                            {showLoginKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={e => setRememberMe(e.target.checked)}
                            className="rounded border-slate-300 w-4 h-4"
                          />
                          <span>Keep me logged in</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg('');
                            setSuccessMsg('');
                            resetForgotState();
                            if (loginIdentifier.trim().includes('@')) {
                              setForgotEmail(loginIdentifier.trim());
                            }
                            setScreen('forgot_password');
                          }}
                          className="font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm shadow-sm cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting
                          ? 'Signing In...'
                          : loginRoleTab === 'admin'
                            ? 'Sign In as Admin'
                            : 'Sign In as Manager / Staff'}
                      </button>
                    </form>

                    <div className="pt-3 border-t border-slate-200 text-center space-y-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          setSignupAccountType(loginRoleTab === 'admin' ? 'admin' : 'manager_staff');
                          resetSignupForm();
                          setScreen('signup');
                        }}
                        className="w-full min-h-[42px] py-2 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs transition cursor-pointer"
                      >
                        {loginRoleTab === 'admin'
                          ? 'Create New Owner / Admin Account'
                          : 'Create New Manager / Staff Account'}
                      </button>

                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-left">
                        <span className="font-semibold text-slate-700">App Password change karna hai?</span>
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg('');
                            setSuccessMsg('');
                            setAppPwdChangeIdentifier(loginIdentifier.trim());
                            setAppPwdChangeCurrent('');
                            setAppPwdChangeNew('');
                            setAppPwdChangeConfirm('');
                            setScreen('change_app_password');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-blue-200 text-blue-700 hover:bg-blue-50 font-black whitespace-nowrap cursor-pointer"
                        >
                          Change App Password
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* SIGNUP SCREEN */}
            {!authGateUser && screen === 'signup' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSignupAccountType(null);
                      setScreen('login');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Sign In</span>
                  </button>
                  <span className="text-xs font-black text-blue-700 uppercase">Create Account</span>
                </div>

                {/* 2 Role Selection Buttons */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Select Account Type *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setSignupAccountType('admin');
                        resetSignupForm();
                      }}
                      className={`min-h-[48px] py-2.5 px-3 rounded-xl border-2 text-xs sm:text-sm font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
                        signupAccountType === 'admin'
                          ? 'border-blue-600 bg-blue-50 text-blue-800 shadow-xs'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Owner / Admin</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setSignupAccountType('manager_staff');
                        resetSignupForm();
                      }}
                      className={`min-h-[48px] py-2.5 px-3 rounded-xl border-2 text-xs sm:text-sm font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
                        signupAccountType === 'manager_staff'
                          ? 'border-blue-600 bg-blue-50 text-blue-800 shadow-xs'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <User className="w-4 h-4 shrink-0" />
                      <span>Manager / Staff</span>
                    </button>
                  </div>
                </div>

                {!signupAccountType && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs text-slate-600">
                    Please choose <strong>Owner / Admin</strong> or <strong>Manager / Staff</strong> above to open the registration form.
                  </div>
                )}

                {/* FORM A: ADMIN CREATE ACCOUNT (Admin Username, Email, Password, Admin Access Key ONLY) */}
                {signupAccountType === 'admin' && (
                  <form onSubmit={handleCreateAccountSubmit} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Admin Username *</label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={signupUsername}
                          onChange={e => setSignupUsername(e.target.value)}
                          placeholder="Enter admin username"
                          className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Email *</label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          value={signupEmail}
                          onChange={e => setSignupEmail(e.target.value)}
                          placeholder="example@gmail.com"
                          className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Password *</label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showSignupPwd ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={signupPassword}
                          onChange={e => setSignupPassword(e.target.value)}
                          placeholder="Minimum 6 characters"
                          className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPwd(prev => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={showSignupPwd ? 'Hide password' : 'Show password'}
                        >
                          {showSignupPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Admin Access Key *</label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showSignupKey ? 'text' : 'password'}
                          required
                          value={signupAccessKey}
                          onChange={e => setSignupAccessKey(e.target.value)}
                          placeholder="Enter Admin Access Key"
                          className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupKey(prev => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={showSignupKey ? 'Hide key' : 'Show key'}
                        >
                          {showSignupKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? 'Creating Admin Account...' : 'Create Owner / Admin Account'}
                    </button>
                  </form>
                )}

                {/* FORM B: MANAGER / STAFF CREATE ACCOUNT (Username, Email, Password, Role [text], Manager Access Key ONLY) */}
                {signupAccountType === 'manager_staff' && (
                  <form onSubmit={handleCreateAccountSubmit} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Username *</label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={signupUsername}
                          onChange={e => setSignupUsername(e.target.value)}
                          placeholder="Enter username"
                          className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Email *</label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          value={signupEmail}
                          onChange={e => setSignupEmail(e.target.value)}
                          placeholder="example@gmail.com"
                          className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Password *</label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showSignupPwd ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={signupPassword}
                          onChange={e => setSignupPassword(e.target.value)}
                          placeholder="Minimum 6 characters"
                          className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPwd(prev => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={showSignupPwd ? 'Hide password' : 'Show password'}
                        >
                          {showSignupPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Role *</label>
                      <div className="relative">
                        <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={signupRoleText}
                          onChange={e => setSignupRoleText(e.target.value)}
                          placeholder="Type your role - Manager, Staff, Cutter"
                          className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Manager Access Key *</label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showSignupKey ? 'text' : 'password'}
                          required
                          value={signupAccessKey}
                          onChange={e => setSignupAccessKey(e.target.value)}
                          placeholder="Enter Manager Access Key"
                          className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupKey(prev => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={showSignupKey ? 'Hide key' : 'Show key'}
                        >
                          {showSignupKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={wantsCustomAppPwd}
                          onChange={e => {
                            const checked = e.target.checked;
                            setWantsCustomAppPwd(checked);
                            if (!checked) setSignupCustomAppPwd('');
                          }}
                          className="rounded border-slate-300 w-4 h-4"
                        />
                        <span>Set a separate App Password?</span>
                      </label>

                      {wantsCustomAppPwd && (
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            App Password <span className="text-slate-400 font-normal">(Optional)</span>
                          </label>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type={showSignupCustomAppPwd ? 'text' : 'password'}
                              autoComplete="new-password"
                              value={signupCustomAppPwd}
                              onChange={e => setSignupCustomAppPwd(e.target.value)}
                              placeholder="Optional custom App Password"
                              className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
                            />
                            <button
                              type="button"
                              onClick={() => setShowSignupCustomAppPwd(prev => !prev)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                              aria-label={showSignupCustomAppPwd ? 'Hide app password' : 'Show app password'}
                            >
                              {showSignupCustomAppPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      )}

                      <p className="text-[11px] text-slate-600 leading-snug">
                        Note: If left blank, your Account Password will automatically be used as your App Password.
                      </p>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? 'Submitting Request...' : 'Create Manager / Staff Account'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* FORGOT PASSWORD SCREEN - INSTAGRAM-STYLE EMAIL-ONLY OTP FLOW */}
            {!authGateUser && screen === 'forgot_password' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      if (forgotStep === 'otp') {
                        setForgotStep('email');
                      } else {
                        resetForgotState();
                        setScreen('login');
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{forgotStep === 'otp' ? 'Back' : 'Back to Sign In'}</span>
                  </button>
                  <span className="text-xs font-black text-blue-700 uppercase">Forgot Password</span>
                </div>

                {/* Step 1: ONLY Email Address + Send Code */}
                {forgotStep === 'email' && (
                  <form onSubmit={handleSendForgotCode} className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Email Address *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          autoFocus
                          value={forgotEmail}
                          onChange={e => setForgotEmail(e.target.value)}
                          placeholder="Enter your email"
                          className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? 'Sending Code...' : 'Send Code'}
                    </button>
                  </form>
                )}

                {/* Step 3: Enter OTP Code Page */}
                {forgotStep === 'otp' && (
                  <form onSubmit={handleVerifyForgotOtp} className="space-y-4">
                    <div className="text-center space-y-1">
                      <h2 className="text-lg font-black text-slate-900">Enter OTP Code</h2>
                    </div>

                    <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-xs text-blue-900 flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="font-black">
                          {forgotInfoMsg || 'OTP code sent to your email. Please check your email.'}
                        </div>
                        <div className="text-[11px] text-blue-800">
                          Code sent to <strong>{forgotAccountEmail}</strong>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        6-Digit OTP Code *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        autoFocus
                        value={forgotOtp}
                        onChange={e => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full px-4 py-3 min-h-[48px] rounded-xl border border-slate-300 text-center text-lg font-mono font-black tracking-[0.4em] text-slate-900"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || forgotOtp.trim().length !== 6}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? 'Verifying...' : 'Verify'}
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        disabled={isSubmitting || resendSecondsLeft > 0}
                        onClick={() => void handleResendForgotOtp()}
                        className="inline-flex items-center gap-1 font-bold text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>
                          {resendSecondsLeft > 0 ? `Resend Code (${resendSecondsLeft}s)` : 'Resend Code'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          resetForgotState();
                          setScreen('login');
                        }}
                        className="font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Back to Login
                      </button>
                    </div>
                  </form>
                )}

                {/* Step 4: Create New Password Page */}
                {forgotStep === 'new_password' && (
                  <form onSubmit={handleSaveNewPassword} className="space-y-3.5">
                    <div className="text-center space-y-1">
                      <h2 className="text-lg font-black text-slate-900">Create New Password</h2>
                    </div>

                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>OTP verified. Create your new password below.</span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Create New Password *</label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showForgotPwd ? 'text' : 'password'}
                          required
                          autoFocus
                          minLength={6}
                          value={forgotNewPassword}
                          onChange={e => setForgotNewPassword(e.target.value)}
                          placeholder="Enter new password"
                          className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowForgotPwd(prev => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={showForgotPwd ? 'Hide password' : 'Show password'}
                        >
                          {showForgotPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password *</label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showForgotConfirmPwd ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={forgotConfirmPassword}
                          onChange={e => setForgotConfirmPassword(e.target.value)}
                          placeholder="Confirm new password"
                          className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowForgotConfirmPwd(prev => !prev)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={showForgotConfirmPwd ? 'Hide password' : 'Show password'}
                        >
                          {showForgotConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? 'Resetting Password...' : 'Reset Password'}
                    </button>
                  </form>
                )}
              </div>
            )}
            {/* CHANGE APP PASSWORD SCREEN (PER USER FROM LOGIN) */}
            {!authGateUser && screen === 'change_app_password' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setScreen('login');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Sign In</span>
                  </button>
                  <span className="text-xs font-black text-blue-700 uppercase">Change App Password</span>
                </div>

                <form onSubmit={handleChangeLoginAppPasswordSubmit} className="space-y-3.5">
                  <div className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] text-blue-900 font-medium">
                    Each user has their own App Password. Enter your Username/Email and Current Password to update your App Password.
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Username / Email *</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        autoFocus
                        autoComplete="username"
                        value={appPwdChangeIdentifier}
                        onChange={e => setAppPwdChangeIdentifier(e.target.value)}
                        placeholder="Enter your username or email"
                        className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Current Password *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showAppPwdChangeCurr ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={appPwdChangeCurrent}
                        onChange={e => setAppPwdChangeCurrent(e.target.value)}
                        placeholder="Account Password or Current App Password"
                        className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAppPwdChangeCurr(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showAppPwdChangeCurr ? 'Hide password' : 'Show password'}
                      >
                        {showAppPwdChangeCurr ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">New App Password *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showAppPwdChangeNew ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={appPwdChangeNew}
                        onChange={e => setAppPwdChangeNew(e.target.value)}
                        placeholder="Enter new App Password"
                        className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAppPwdChangeNew(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showAppPwdChangeNew ? 'Hide password' : 'Show password'}
                      >
                        {showAppPwdChangeNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New App Password *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showAppPwdChangeConf ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={appPwdChangeConfirm}
                        onChange={e => setAppPwdChangeConfirm(e.target.value)}
                        placeholder="Confirm new App Password"
                        className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAppPwdChangeConf(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showAppPwdChangeConf ? 'Hide password' : 'Show password'}
                      >
                        {showAppPwdChangeConf ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                  >
                    {isSubmitting ? 'Saving...' : 'Save App Password'}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className="mt-6 text-center text-[11px] text-slate-500 flex flex-wrap items-center justify-center gap-2">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
          Gloves Factory ERP
        </span>
        <span>&middot;</span>
        <span>Factory Role-Based Access</span>
      </footer>
    </div>
  );
};
