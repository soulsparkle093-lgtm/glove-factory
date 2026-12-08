import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import nodemailer from 'nodemailer';

const portArgIdx = process.argv.indexOf('--port');
const cliPort = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : NaN;
const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

// SHA-256 digest of the Manager Key (never stored in plaintext in source code)
const DEFAULT_MANAGER_KEY_SHA256 =
  '5d8d5f6cc2bf90e2c3d5f683b5f84284c2b03bef0eedb884ba14e15bebaccbbb';

const OTP_SECRET =
  process.env.OTP_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const EMAILJS_OTP_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
const OTP_RESEND_MS = 60 * 1000; // 60 seconds
const OTP_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes after 3 wrong attempts

interface ServerOtpRecord {
  otpHash: string;
  expiresAt: number;
  resendAvailableAt: number;
  wrongAttempts: number;
  lockedUntil: number;
}

const otpStore = new Map<string, ServerOtpRecord>();

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmacOtpHex(email: string, code: string): string {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`${email}::${code}`, 'utf8')
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isMatchingManagerKey(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const envKey = process.env.LOCAL_MANAGER_KEY?.trim();
  const expectedHash = envKey ? sha256Hex(envKey) : DEFAULT_MANAGER_KEY_SHA256;
  const candidateHash = sha256Hex(trimmed);
  return timingSafeHexEqual(candidateHash, expectedHash);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const consumedResetNonces = new Map<string, number>();

function issueResetToken(normEmail: string): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const exp = Date.now() + 10 * 60 * 1000; // 10 minutes
  const sig = crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`reset::${normEmail}::${nonce}::${exp}`, 'utf8')
    .digest('hex');
  return `${nonce}.${exp}.${sig}`;
}

function verifyAndConsumeResetToken(normEmail: string, token: string): boolean {
  const parts = (token || '').trim().split('.');
  if (parts.length !== 3) return false;
  const [nonce, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!nonce || !Number.isFinite(exp) || Date.now() > exp) return false;
  if (consumedResetNonces.has(nonce)) return false;
  const expectedSig = crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`reset::${normEmail}::${nonce}::${exp}`, 'utf8')
    .digest('hex');
  if (!timingSafeHexEqual(sig, expectedSig)) return false;
  consumedResetNonces.set(nonce, exp);
  for (const [k, expiry] of consumedResetNonces.entries()) {
    if (Date.now() > expiry) consumedResetNonces.delete(k);
  }
  return true;
}

async function sendOtpEmail(toEmail: string, code: string, purposeLabel: string): Promise<void> {
  const subject = `Glove Factory ERP — ${purposeLabel} Verification Code`;
  const textBody = [
    `Your Glove Factory ERP 6-digit verification code is: ${code}`,
    '',
    'This code will expire in 5 minutes.',
    'Do not share this code with anyone.',
  ].join('\n');
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px;">
      <h2 style="margin: 0 0 8px; color: #1e3a8a;">Glove Factory ERP</h2>
      <p style="margin: 0 0 16px; color: #475569; font-size: 14px;">
        Use the 6-digit verification code below to complete your <strong>${purposeLabel}</strong>:
      </p>
      <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 16px;">
        <span style="font-family: monospace; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #1d4ed8;">${code}</span>
      </div>
      <p style="margin: 0; color: #64748b; font-size: 12px;">
        This code expires in 5 minutes. If you did not request this code, you can safely ignore this email.
      </p>
    </div>
  `;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const fromAddr = process.env.SMTP_FROM?.trim() || 'Glove Factory ERP <onboarding@resend.dev>';
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddr,
        to: [toEmail],
        subject,
        text: textBody,
        html: htmlBody,
      }),
    });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new Error(`Email service error (${resp.status}): ${errBody || 'Failed to deliver OTP email.'}`);
    }
    return;
  }

  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpHost && smtpUser && smtpPass) {
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });
    const fromAddr = process.env.SMTP_FROM?.trim() || smtpUser;
    await transporter.sendMail({
      from: fromAddr,
      to: toEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return;
  }

  const configErr = new Error(
    'Email OTP service is not configured. Please add RESEND_API_KEY or SMTP credentials in environment variables.'
  ) as Error & { statusCode?: number };
  configErr.statusCode = 503;
  throw configErr;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/ledger/verify-local-key', (req: Request, res: Response) => {
    const rawKey = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    const adminKeys: string[] = Array.isArray(req.body?.adminKeys)
      ? req.body.adminKeys.filter((k: unknown): k is string => typeof k === 'string' && k.trim().length > 0).map((k: string) => k.trim())
      : [];

    if (!rawKey) {
      res.status(400).json({ valid: false, error: 'Wrong Manager Key' });
      return;
    }

    // Ensure Admin Key NEVER works for Local Ledger / Manager login
    if (adminKeys.includes(rawKey) && !isMatchingManagerKey(rawKey)) {
      res.status(401).json({ valid: false, error: 'Wrong Manager Key' });
      return;
    }

    if (isMatchingManagerKey(rawKey)) {
      res.json({ valid: true });
      return;
    }

    res.status(401).json({ valid: false, error: 'Wrong Manager Key' });
  });

  app.post('/api/ledger/is-manager-key', (req: Request, res: Response) => {
    const rawKey = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    res.json({ isManagerKey: isMatchingManagerKey(rawKey) });
  });

  app.post('/api/auth/send-otp', async (req: Request, res: Response) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const normEmail = rawEmail.toLowerCase();
      const purpose = typeof req.body?.purpose === 'string' ? req.body.purpose : 'admin_login';

      if (!normEmail || !isValidEmail(normEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      const now = Date.now();
      const existing = otpStore.get(normEmail);
      if (existing) {
        if (existing.lockedUntil > now) {
          res.status(429).json({ error: 'Too many attempts. Try again later.' });
          return;
        }
        if (existing.resendAvailableAt > now) {
          const waitSec = Math.max(1, Math.ceil((existing.resendAvailableAt - now) / 1000));
          res.status(429).json({
            error: `Please wait ${waitSec}s before requesting another code.`,
            resendAvailableAt: existing.resendAvailableAt,
          });
          return;
        }
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const otpHash = hmacOtpHex(normEmail, code);
      const expiresAt = now + OTP_EXPIRY_MS;
      const resendAvailableAt = now + OTP_RESEND_MS;

      const purposeLabel =
        purpose === 'admin_signup'
          ? 'Admin Account Registration'
          : purpose === 'manager_signup'
            ? 'Staff Registration'
            : purpose === 'reset_password' || purpose === 'forgot_code'
              ? 'Verification Code Recovery'
              : 'Admin Login';

      await sendOtpEmail(rawEmail, code, purposeLabel);

      otpStore.set(normEmail, {
        otpHash,
        expiresAt,
        resendAvailableAt,
        wrongAttempts: 0,
        lockedUntil: 0,
      });

      res.json({
        ok: true,
        email: rawEmail,
        expiresAt,
        resendAvailableAt,
        message: 'We have sent a 6-digit code to your Email. Check Inbox and Spam folder. Code will expire in 5 minutes.',
      });
    } catch (err: unknown) {
      const e = err as Error & { statusCode?: number };
      const status = e.statusCode || 500;
      res.status(status).json({
        error: e.message || 'Unable to send verification code to email.',
      });
    }
  });

  app.post('/api/auth/register-emailjs-otp', (req: Request, res: Response) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const normEmail = rawEmail.toLowerCase();
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!normEmail || !isValidEmail(normEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Invalid 6-digit OTP code.' });
      return;
    }

    const now = Date.now();
    const existing = otpStore.get(normEmail);
    if (existing) {
      if (existing.lockedUntil > now) {
        res.status(429).json({ error: 'Too many attempts. Try again later.' });
        return;
      }
      if (existing.resendAvailableAt > now) {
        const waitSec = Math.max(1, Math.ceil((existing.resendAvailableAt - now) / 1000));
        res.status(429).json({
          error: `Please wait ${waitSec}s before requesting another code.`,
          resendAvailableAt: existing.resendAvailableAt,
        });
        return;
      }
    }

    const otpHash = hmacOtpHex(normEmail, code);
    const expiresAt = now + EMAILJS_OTP_EXPIRY_MS;
    const resendAvailableAt = now + OTP_RESEND_MS;

    otpStore.set(normEmail, {
      otpHash,
      expiresAt,
      resendAvailableAt,
      wrongAttempts: 0,
      lockedUntil: 0,
    });

    res.json({
      ok: true,
      email: rawEmail,
      expiresAt,
      resendAvailableAt,
    });
  });

  app.post('/api/auth/verify-otp', (req: Request, res: Response) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const normEmail = rawEmail.toLowerCase();
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!normEmail || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Wrong OTP code, please try again' });
      return;
    }

    const now = Date.now();
    const record = otpStore.get(normEmail);
    if (!record) {
      res.status(400).json({ error: 'Verification session expired. Click Resend Code.' });
      return;
    }

    if (record.lockedUntil > now) {
      res.status(429).json({ error: 'Too many attempts. Try again later.' });
      return;
    }

    if (now > record.expiresAt) {
      res.status(400).json({ error: 'Verification code expired. Click Resend Code.' });
      return;
    }

    const candidateHash = hmacOtpHex(normEmail, code);
    if (!timingSafeHexEqual(candidateHash, record.otpHash)) {
      record.wrongAttempts += 1;
      if (record.wrongAttempts >= 3) {
        record.lockedUntil = now + OTP_LOCKOUT_MS;
        otpStore.set(normEmail, record);
        res.status(429).json({ error: 'Too many attempts. Try again later.' });
        return;
      }
      otpStore.set(normEmail, record);
      res.status(400).json({ error: 'Wrong OTP code, please try again' });
      return;
    }

    otpStore.delete(normEmail);
    const resetToken = issueResetToken(normEmail);
    res.json({ ok: true, verified: true, email: rawEmail, resetToken });
  });

  app.post('/api/auth/consume-reset-token', (req: Request, res: Response) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const normEmail = rawEmail.toLowerCase();
    const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';

    if (!normEmail || !resetToken || !verifyAndConsumeResetToken(normEmail, resetToken)) {
      res.status(400).json({ error: 'Verification session expired. Please request a new code.' });
      return;
    }

    res.json({ ok: true, verified: true });
  });

  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(import.meta.dirname, 'dist');
  const disableHmr = process.env.DISABLE_HMR === 'true';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: disableHmr
        ? [
            {
              name: 'disable-vite-ws-when-hmr-off',
              transform(code, id) {
                const cleanId = id.split('?')[0];
                if (cleanId.endsWith('/vite/dist/client/client.mjs')) {
                  return code.replace(
                    /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?send\(data\)\s*\{\s*wsTransport\.send\(data\);\s*\}\s*\};\s*\}\)\(\)\);/,
                    'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });'
                  );
                }
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ...(disableHmr ? { ws: false } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`Gloves Factory ERP server running on http://${HOST}:${PORT}`);
  });
}

void startServer();
