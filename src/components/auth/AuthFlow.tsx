import React, { useState } from 'react';
import {
  Lock,
  Mail,
  User,
  Phone,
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
  Building2
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { ErpUserRole } from '../../types/factory';

type AuthScreen = 'login' | 'signup' | 'forgot_password';

export const AuthFlow: React.FC = () => {
  const {
    settings,
    authGateUser,
    companies,
    createAccountDirect,
    submitCompanyKeyForUser,
    loginUserAccount,
    resetPasswordDirect,
    logoutUserAccount
  } = useFactory();

  const [screen, setScreen] = useState<AuthScreen>('login');

  // Login State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPwd, setShowLoginPwd] = useState(false);

  // Create Account State (Email + Password + Role for Admin / Manager / Staff)
  const [signupFullName, setSignupFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupRole, setSignupRole] = useState<'admin' | 'manager' | 'staff'>('staff');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');
  const [showSignupPwd, setShowSignupPwd] = useState(false);

  // Company Key Gate State
  const [companyKeyInput, setCompanyKeyInput] = useState('');
  const [showCompanyKey, setShowCompanyKey] = useState(false);

  // Forgot Password State
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotPhone, setForgotPhone] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotPwd, setShowForgotPwd] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      await loginUserAccount({
        email: loginEmail,
        password: loginPassword,
        rememberMe
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to sign in. Check your email and password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    if (signupPassword !== signupConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      const created = await createAccountDirect({
        role: signupRole,
        accountType: signupRole,
        fullName: signupFullName,
        email: signupEmail,
        phone: signupPhone,
        password: signupPassword
      });
      setLoginEmail(created.email);
      setLoginPassword('');
      setSignupFullName('');
      setSignupEmail('');
      setSignupPhone('');
      setSignupPassword('');
      setSignupConfirmPassword('');
      setCompanyKeyInput('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to create account.');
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
      setErrorMsg(err?.message || 'Wrong Company Key');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    if (forgotNewPassword !== forgotConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      await resetPasswordDirect({
        email: forgotEmail,
        phone: forgotPhone,
        newPassword: forgotNewPassword
      });
      setLoginEmail(forgotEmail.trim());
      setLoginPassword('');
      setForgotEmail('');
      setForgotPhone('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setScreen('login');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reset password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const gateCompanyName =
    authGateUser?.companyName ||
    companies.find(c => c.id === authGateUser?.companyId)?.name ||
    settings.factoryName;

  const roleDisplay = (role?: ErpUserRole) => {
    if (role === 'admin') return 'Owner / Admin';
    if (role === 'manager') return 'Manager';
    return 'Staff';
  };

  // Active post-signup / post-login gate driven live by authGateUser state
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
                  {authGateUser?.companyId ? gateCompanyName : 'Multi-Company Access Portal'}
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {errorMsg && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* GATE STEP 1: ENTER COMPANY KEY (FIRST TIME ONLY AFTER SIGNUP) */}
            {authGateUser && activeGateStatus === 'needs_company_key' && (
              <form onSubmit={handleCompanyKeySubmit} className="space-y-4">
                <div className="text-center space-y-2">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center">
                    <KeyRound className="w-7 h-7" />
                  </div>
                  <h2 className="text-lg font-black text-slate-900">Enter Company Key</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Welcome <strong className="text-slate-900">{authGateUser.fullName}</strong> ({roleDisplay(authGateUser.role)}).
                    Enter your Company Key once to link your account.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Company Key *</label>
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
                      placeholder="Enter your Company Key"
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
                  {isSubmitting ? 'Verifying Key...' : 'Link Company & Continue'}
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

            {/* GATE STEP 2: WAITING FOR ADMIN APPROVAL */}
            {authGateUser && activeGateStatus === 'pending' && (
              <div className="text-center space-y-4 py-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center border border-amber-200">
                  <Clock className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-black text-slate-900">
                    Please Wait - Waiting For Admin Approval
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Your account (<strong>{authGateUser.email}</strong>) is linked to{' '}
                    <strong className="text-blue-700">{gateCompanyName}</strong> as{' '}
                    <strong>{roleDisplay(authGateUser.role)}</strong>.
                  </p>
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 font-semibold">
                    Once the Company Admin approves your request, this screen will open automatically.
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
                    Access for <strong>{authGateUser.email}</strong> on{' '}
                    <strong>{gateCompanyName}</strong> has been suspended by the Company Admin.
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
                    Your access request for <strong>{gateCompanyName}</strong> was rejected by the Admin. You cannot access company data.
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

            {/* NO ACTIVE GATE: LOGIN / SIGNUP / FORGOT PASSWORD */}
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
                      setScreen('signup');
                    }}
                    className="min-h-[40px] py-2 px-2 rounded-lg text-xs font-black text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Create Account
                  </button>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={loginEmail}
                        onChange={e => setLoginEmail(e.target.value)}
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
                        type={showLoginPwd ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={e => setLoginPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full pl-9 pr-10 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPwd(prev => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={showLoginPwd ? 'Hide password' : 'Show password'}
                      >
                        {showLoginPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
                        setForgotEmail(loginEmail);
                        setForgotPhone('');
                        setForgotNewPassword('');
                        setForgotConfirmPassword('');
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
                    {isSubmitting ? 'Signing In...' : 'Sign In'}
                  </button>
                </form>

                <div className="pt-4 border-t border-slate-200 text-center space-y-2">
                  <p className="text-xs text-slate-500">
                    New Admin, Manager, or Staff? Create your own account, enter your Company Key once, and await Admin approval.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setScreen('signup');
                    }}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-sm transition cursor-pointer"
                  >
                    Create New Account
                  </button>
                </div>
              </div>
            )}

            {/* SIGNUP SCREEN */}
            {!authGateUser && screen === 'signup' && (
              <form onSubmit={handleCreateAccountSubmit} className="space-y-4">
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
                  <span className="text-xs font-black text-blue-700 uppercase">Create Account</span>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Account Role *</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        { id: 'admin', label: 'Owner / Admin' },
                        { id: 'manager', label: 'Manager' },
                        { id: 'staff', label: 'Staff' }
                      ] as const).map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSignupRole(opt.id)}
                          className={`min-h-[40px] py-2 px-2 rounded-xl border text-xs font-black transition cursor-pointer ${
                            signupRole === opt.id
                              ? 'border-blue-600 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={signupFullName}
                        onChange={e => setSignupFullName(e.target.value)}
                        placeholder="Enter full name"
                        className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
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
                    <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number *</label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={signupPhone}
                        onChange={e => setSignupPhone(e.target.value)}
                        placeholder="+92..."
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
                    <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showSignupPwd ? 'text' : 'password'}
                        required
                        value={signupConfirmPassword}
                        onChange={e => setSignupConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Creating Account...' : 'Create Account & Continue'}
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD SCREEN */}
            {!authGateUser && screen === 'forgot_password' && (
              <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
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
                  <span className="text-xs font-black text-blue-700 uppercase">Reset Password</span>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Registered Email Address *</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={e => setForgotEmail(e.target.value)}
                        placeholder="example@gmail.com"
                        className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Registered Phone Number *</label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={forgotPhone}
                        onChange={e => setForgotPhone(e.target.value)}
                        placeholder="+92..."
                        className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">New Password *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showForgotPwd ? 'text' : 'password'}
                        required
                        value={forgotNewPassword}
                        onChange={e => setForgotNewPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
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
                    <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password *</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showForgotPwd ? 'text' : 'password'}
                        required
                        value={forgotConfirmPassword}
                        onChange={e => setForgotConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Updating Password...' : 'Reset Password'}
                </button>
              </form>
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
        <span>Multi-Company Role-Based Access</span>
      </footer>
    </div>
  );
};
