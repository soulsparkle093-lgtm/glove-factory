import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  ArrowRight,
  Lock,
  Mail,
  User,
  Phone,
  Building2,
  Briefcase,
  MapPin,
  Eye,
  EyeOff,
  CheckCircle2,
  Clock,
  RefreshCw,
  ArrowLeft,
  KeyRound,
  AlertTriangle
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import { ErpUserRole } from '../../types/factory';

type AuthScreen = 'splash' | 'get_started' | 'login' | 'signup' | 'otp' | 'forgot_password' | 'pending_approval';

export const AuthFlow: React.FC = () => {
  const {
    settings,
    isAuthLoading,
    signupAdminWithOtpCheck,
    signupManagerWithOtpCheck,
    verifySignupOtpAndCreateAccount,
    resendSignupOtp,
    loginUserAccount,
    requestPasswordResetOtp,
    verifyResetOtpAndChangePassword,
    showToast
  } = useFactory();

  const [screen, setScreen] = useState<AuthScreen>('splash');
  const [splashProgress, setSplashProgress] = useState(0);

  // Login State
  const [loginTab, setLoginTab] = useState<'admin' | 'manager'>('admin');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPwd, setShowLoginPwd] = useState(false);

  // Signup State
  const [signupType, setSignupType] = useState<'admin' | 'manager'>('admin');
  const [signupFullName, setSignupFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupFactoryName, setSignupFactoryName] = useState(settings.factoryName || 'Glove Factory ERP');
  const [signupRole, setSignupRole] = useState<Exclude<ErpUserRole, 'admin'>>('manager');
  const [signupProfession, setSignupProfession] = useState('');
  const [signupAddress, setSignupAddress] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');
  const [showSignupPwd, setShowSignupPwd] = useState(false);

  // OTP Modal / Screen State
  const [otpTargetEmail, setOtpTargetEmail] = useState('');
  const [otpMode, setOtpMode] = useState<'signup_admin' | 'signup_manager' | 'reset_password'>('signup_admin');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpNotice, setOtpNotice] = useState('');
  const [otpExpiresAt, setOtpExpiresAt] = useState<number>(0);
  const [resendAvailableAt, setResendAvailableAt] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(Date.now());
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Forgot Password State
  const [forgotStep, setForgotStep] = useState<'email' | 'verify'>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // 5-second Splash Screen timer
  useEffect(() => {
    if (screen !== 'splash') return;
    const start = Date.now();
    const duration = 5000;
    const tick = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      setSplashProgress(pct);
      if (elapsed >= duration && !isAuthLoading) {
        window.clearInterval(tick);
        setScreen('get_started');
      }
    }, 100);
    return () => window.clearInterval(tick);
  }, [screen, isAuthLoading]);

  // Countdown tick during OTP / reset
  useEffect(() => {
    if (screen !== 'otp' && !(screen === 'forgot_password' && forgotStep === 'verify')) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [screen, forgotStep]);

  const expirySecondsLeft = useMemo(() => Math.max(0, Math.ceil((otpExpiresAt - nowMs) / 1000)), [otpExpiresAt, nowMs]);
  const resendSecondsLeft = useMemo(() => Math.max(0, Math.ceil((resendAvailableAt - nowMs) / 1000)), [resendAvailableAt, nowMs]);

  const formatMmSs = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const resetOtpBoxes = () => {
    setOtpDigits(['', '', '', '', '', '']);
    window.setTimeout(() => otpInputRefs.current[0]?.focus(), 50);
  };

  const handleOtpDigitChange = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      setOtpDigits(prev => prev.map((d, i) => (i === idx ? '' : d)));
      return;
    }
    if (clean.length > 1) {
      const chars = clean.slice(0, 6).split('');
      setOtpDigits(prev => prev.map((d, i) => chars[i] ?? (i === idx ? chars[0] : d)));
      const nextFocus = Math.min(5, chars.length - 1);
      otpInputRefs.current[nextFocus]?.focus();
      return;
    }
    setOtpDigits(prev => prev.map((d, i) => (i === idx ? clean : d)));
    if (idx < 5) {
      otpInputRefs.current[idx + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      otpInputRefs.current[idx - 1]?.focus();
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      await loginUserAccount({
        email: loginEmail,
        password: loginPassword,
        expectedTab: loginTab,
        rememberMe
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to sign in. Check your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    if (signupPassword !== signupConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      if (signupType === 'admin') {
        const res = await signupAdminWithOtpCheck({
          fullName: signupFullName,
          email: signupEmail,
          phone: signupPhone,
          factoryName: signupFactoryName,
          password: signupPassword
        });
        setOtpMode('signup_admin');
        setOtpTargetEmail(res.email);
        setOtpNotice(res.otpCodeNotice);
        setOtpExpiresAt(res.expiresAt);
        setResendAvailableAt(Date.now() + 60000);
        resetOtpBoxes();
        setScreen('otp');
      } else {
        const res = await signupManagerWithOtpCheck({
          fullName: signupFullName,
          role: signupRole,
          profession: signupProfession,
          phone: signupPhone,
          address: signupAddress,
          email: signupEmail,
          password: signupPassword
        });
        setOtpMode('signup_manager');
        setOtpTargetEmail(res.email);
        setOtpNotice(res.otpCodeNotice);
        setOtpExpiresAt(res.expiresAt);
        setResendAvailableAt(Date.now() + 60000);
        resetOtpBoxes();
        setScreen('otp');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not start registration.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    const code = otpDigits.join('');
    if (code.length !== 6) {
      setErrorMsg('Enter the complete 6-digit verification code.');
      return;
    }
    setIsSubmitting(true);
    try {
      const created = await verifySignupOtpAndCreateAccount(otpTargetEmail, code);
      if (created.role !== 'admin' && created.status === 'pending') {
        setScreen('pending_approval');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid verification code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (isSubmitting || resendSecondsLeft > 0) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const res = await resendSignupOtp(otpTargetEmail);
      setOtpNotice(res.otpCodeNotice);
      setOtpExpiresAt(res.expiresAt);
      setResendAvailableAt(Date.now() + 60000);
      resetOtpBoxes();
      showToast('A new 6-digit verification code has been generated.', 'info');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to resend code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    setIsSubmitting(true);
    try {
      const res = await requestPasswordResetOtp(forgotEmail);
      setOtpMode('reset_password');
      setOtpTargetEmail(res.email);
      setOtpNotice(res.otpCodeNotice);
      setOtpExpiresAt(res.expiresAt);
      setResendAvailableAt(Date.now() + 60000);
      resetOtpBoxes();
      setForgotStep('verify');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to generate password reset code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');
    const code = otpDigits.join('');
    if (code.length !== 6) {
      setErrorMsg('Enter the 6-digit verification code.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      await verifyResetOtpAndChangePassword({
        email: otpTargetEmail,
        enteredOtp: code,
        newPassword: forgotNewPassword
      });
      setLoginEmail(otpTargetEmail);
      setForgotStep('email');
      setForgotEmail('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setScreen('login');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reset password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (screen === 'splash') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="mx-auto w-20 h-20 rounded-3xl bg-white/10 border border-white/20 backdrop-blur-md flex items-center justify-center shadow-2xl">
            <ShieldCheck className="w-11 h-11 text-blue-300" />
          </div>
          <div className="space-y-2">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight">Glove Factory ERP</h1>
            <p className="text-blue-200 text-sm font-semibold">
              {settings.factoryName || 'Industrial Safety & Leather Gloves Manufacturing'}
            </p>
            <p className="text-xs text-slate-300">
              Production, Cutting, Stock Control &amp; Financial Ledger System
            </p>
          </div>
          <div className="space-y-2">
            <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-blue-400 transition-all duration-150"
                style={{ width: `${splashProgress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-blue-200">
              <span>Initializing Secure Workspace...</span>
              <span>{splashProgress}%</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-between p-4 sm:p-6">
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6 text-blue-200" />
              </div>
              <div className="min-w-0">
                <h1 className="font-black text-lg leading-tight truncate">Glove Factory ERP</h1>
                <p className="text-xs text-blue-200 truncate">{settings.factoryName}</p>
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

            {/* GET STARTED */}
            {screen === 'get_started' && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <h2 className="text-xl font-black text-slate-900">Welcome to Your Factory Portal</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Sign in as Factory Admin for full system control, or access as approved Manager / Staff with role-based permissions.
                  </p>
                </div>

                <div className="space-y-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold text-slate-900">Real-Time Order &amp; Cutting Tracking</div>
                      <div className="text-slate-500">Live size matrices, gate passes, returns, and worker ledgers.</div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold text-slate-900">Role-Based Access &amp; Daily Cloud Backups</div>
                      <div className="text-slate-500">Protected settings, Admin approval workflow, and auto restore.</div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setScreen('login');
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer transition active:scale-95"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* LOGIN SCREEN (2 TABS) */}
            {screen === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginTab('admin');
                      setErrorMsg('');
                    }}
                    className={`py-2 px-2 rounded-lg text-xs font-black transition cursor-pointer ${
                      loginTab === 'admin' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Admin Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginTab('manager');
                      setErrorMsg('');
                    }}
                    className={`py-2 px-2 rounded-lg text-xs font-black transition cursor-pointer ${
                      loginTab === 'manager' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Manager / Staff Login
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={e => setLoginEmail(e.target.value)}
                      placeholder="name@company.com"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm"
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
                      value={loginPassword}
                      onChange={e => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPwd(prev => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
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
                      className="rounded border-slate-300"
                    />
                    <span>Remember Me</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setForgotStep('email');
                      setForgotEmail(loginEmail);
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
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Signing In...' : `Sign In as ${loginTab === 'admin' ? 'Admin' : 'Manager / Staff'}`}
                </button>

                <div className="pt-3 border-t border-slate-100 text-center text-xs text-slate-600">
                  Do not have an account yet?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setSignupType(loginTab);
                      setScreen('signup');
                    }}
                    className="font-black text-blue-600 hover:underline cursor-pointer"
                  >
                    Create Account
                  </button>
                </div>
              </form>
            )}

            {/* SIGNUP SCREEN */}
            {screen === 'signup' && (
              <form onSubmit={handleSignupSubmit} className="space-y-3.5">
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
                    <span>Back to Login</span>
                  </button>
                  <span className="text-xs font-black text-blue-700 uppercase">Create Account</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSignupType('admin');
                      setErrorMsg('');
                    }}
                    className={`py-2 px-2 rounded-lg text-xs font-black transition cursor-pointer ${
                      signupType === 'admin' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Admin Signup
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSignupType('manager');
                      setErrorMsg('');
                    }}
                    className={`py-2 px-2 rounded-lg text-xs font-black transition cursor-pointer ${
                      signupType === 'manager' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Manager / Staff Signup
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 max-h-[55vh] overflow-y-auto pr-1">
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
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  {signupType === 'admin' ? (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Factory Name *</label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={signupFactoryName}
                          onChange={e => setSignupFactoryName(e.target.value)}
                          placeholder="Factory legal name"
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Staff Role *</label>
                          <select
                            value={signupRole}
                            onChange={e => setSignupRole(e.target.value as Exclude<ErpUserRole, 'admin'>)}
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                          >
                            <option value="manager">Factory Manager</option>
                            <option value="cutting_manager">Cutting Manager</option>
                            <option value="delivery_staff">Delivery Staff</option>
                            <option value="accountant">Accountant</option>
                            <option value="other">Other Staff</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Profession / Dept</label>
                          <div className="relative">
                            <Briefcase className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={signupProfession}
                              onChange={e => setSignupProfession(e.target.value)}
                              placeholder="e.g. Dispatch Lead"
                              className="w-full pl-8 pr-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                            />
                          </div>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Address</label>
                        <div className="relative">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={signupAddress}
                            onChange={e => setSignupAddress(e.target.value)}
                            placeholder="Street & city"
                            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number *</label>
                      <div className="relative">
                        <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          value={signupPhone}
                          onChange={e => setSignupPhone(e.target.value)}
                          placeholder="+92..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
                      <div className="relative">
                        <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          value={signupEmail}
                          onChange={e => setSignupEmail(e.target.value)}
                          placeholder="name@company.com"
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Password *</label>
                      <div className="relative">
                        <input
                          type={showSignupPwd ? 'text' : 'password'}
                          required
                          value={signupPassword}
                          onChange={e => setSignupPassword(e.target.value)}
                          placeholder="Min 8 chars, 1 upper, 1 symbol"
                          className="w-full pl-3 pr-8 py-2 rounded-xl border border-slate-300 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPwd(prev => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                        >
                          {showSignupPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password *</label>
                      <input
                        type={showSignupPwd ? 'text' : 'password'}
                        required
                        value={signupConfirmPassword}
                        onChange={e => setSignupConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Password must be at least 8 characters and include 1 uppercase letter, 1 number, and 1 special character.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Sending Verification Code...' : 'Continue to OTP Verification'}
                </button>
              </form>
            )}

            {/* 6-BOX OTP VERIFICATION */}
            {screen === 'otp' && (
              <form onSubmit={handleVerifySignupOtp} className="space-y-4">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setScreen('signup');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>
                  <span className="text-xs font-mono font-bold text-blue-700">
                    Expires in {formatMmSs(expirySecondsLeft)}
                  </span>
                </div>

                <div className="text-center space-y-1">
                  <h2 className="text-base font-black text-slate-900">Enter 6-Digit Verification Code</h2>
                  <p className="text-xs text-slate-500">
                    Verification generated for <strong>{otpTargetEmail}</strong>
                  </p>
                </div>

                {otpNotice && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-center text-xs text-blue-900">
                    Verification Code: <span className="font-mono font-black text-base tracking-widest ml-1">{otpNotice}</span>
                  </div>
                )}

                <div className="grid grid-cols-6 gap-2">
                  {otpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={el => {
                        otpInputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={digit}
                      onChange={e => handleOtpDigitChange(idx, e.target.value)}
                      onKeyDown={e => handleOtpKeyDown(idx, e)}
                      className="h-12 text-center font-mono text-lg font-black rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:outline-hidden"
                    />
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting
                    ? 'Verifying...'
                    : otpMode === 'signup_admin'
                      ? 'Verify & Enter ERP'
                      : 'Verify & Submit Approval Request'}
                </button>

                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    disabled={resendSecondsLeft > 0 || isSubmitting}
                    onClick={handleResendOtp}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 disabled:text-slate-400 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>
                      {resendSecondsLeft > 0 ? `Resend Code in ${resendSecondsLeft}s` : 'Resend Code'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            {/* FORGOT PASSWORD */}
            {screen === 'forgot_password' && (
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
                    <span>Back to Login</span>
                  </button>
                  <span className="text-xs font-black text-blue-700 uppercase">Reset Password</span>
                </div>

                {forgotStep === 'email' ? (
                  <form onSubmit={handleRequestResetOtp} className="space-y-3.5">
                    <p className="text-xs text-slate-600">
                      Enter your registered email address to receive a 6-digit reset verification code.
                    </p>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Registered Email *</label>
                      <input
                        type="email"
                        required
                        value={forgotEmail}
                        onChange={e => setForgotEmail(e.target.value)}
                        placeholder="name@company.com"
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? 'Generating Code...' : 'Send Reset Code'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleConfirmResetPassword} className="space-y-3.5">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>Code for <strong>{otpTargetEmail}</strong></span>
                      <span className="font-mono font-bold text-blue-700">{formatMmSs(expirySecondsLeft)}</span>
                    </div>
                    {otpNotice && (
                      <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-center text-xs text-blue-900">
                        Verification Code: <span className="font-mono font-black text-base tracking-widest ml-1">{otpNotice}</span>
                      </div>
                    )}
                    <div className="grid grid-cols-6 gap-2">
                      {otpDigits.map((digit, idx) => (
                        <input
                          key={idx}
                          ref={el => {
                            otpInputRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={digit}
                          onChange={e => handleOtpDigitChange(idx, e.target.value)}
                          onKeyDown={e => handleOtpKeyDown(idx, e)}
                          className="h-11 text-center font-mono text-base font-black rounded-xl border-2 border-slate-300 focus:border-blue-600 focus:outline-hidden"
                        />
                      ))}
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">New Strong Password *</label>
                      <input
                        type="password"
                        required
                        value={forgotNewPassword}
                        onChange={e => setForgotNewPassword(e.target.value)}
                        placeholder="Min 8 chars, 1 upper, 1 number, 1 symbol"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password *</label>
                      <input
                        type="password"
                        required
                        value={forgotConfirmPassword}
                        onChange={e => setForgotConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm cursor-pointer disabled:opacity-50"
                    >
                      {isSubmitting ? 'Updating Password...' : 'Verify & Update Password'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* PENDING APPROVAL PAGE */}
            {screen === 'pending_approval' && (
              <div className="text-center space-y-4 py-2">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center border border-amber-200">
                  <Clock className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-black text-slate-900">Pending Admin Approval</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Your Manager / Staff account for <strong>{otpTargetEmail}</strong> is verified and awaiting approval from the Factory Admin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setLoginTab('manager');
                    setLoginEmail(otpTargetEmail);
                    setScreen('login');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs cursor-pointer"
                >
                  Back to Login
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Security Footer */}
      <footer className="mt-6 text-center text-[11px] text-slate-500 flex flex-wrap items-center justify-center gap-2">
        <KeyRound className="w-3.5 h-3.5 text-slate-400" />
        <span>PBKDF2-SHA256 Encrypted Authentication</span>
        <span>&bull;</span>
        <span>Role-Based Access Control</span>
        <span>&bull;</span>
        <span>Glove Factory ERP</span>
      </footer>
    </div>
  );
};
