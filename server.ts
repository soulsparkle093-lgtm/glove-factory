import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import nodemailer from 'nodemailer';
import { GoogleGenAI } from '@google/genai';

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

let _aiClient: GoogleGenAI | null = null;
let _audioAiClient: GoogleGenAI | null = null;
let _cachedGeminiKey = '';

function getGeminiClients(): { ai: GoogleGenAI; audioAi: GoogleGenAI } {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!_aiClient || !_audioAiClient || _cachedGeminiKey !== apiKey) {
    _cachedGeminiKey = apiKey;
    _aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    _audioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { ai: _aiClient, audioAi: _audioAiClient };
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/heic',
  'image/heif',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/aac',
  'audio/flac',
]);

const BILL_EXTRACT_SCHEMA = {
  type: 'object',
  properties: {
    billNo: {
      type: 'string',
      description: 'Invoice or bill number found on the bill or spoken (e.g. 4516). Empty string if not found.',
    },
    billDate: {
      type: 'string',
      description: 'Bill date normalized strictly to YYYY-MM-DD (assume DD/MM/YYYY for ambiguous slash/dash dates like 20/07/2026). Empty string if not found.',
    },
    partyName: {
      type: 'string',
      description: 'Customer, Buyer, Supplier, or M/s party name printed/written/spoken on the bill. Empty string if unclear.',
    },
    notes: {
      type: 'string',
      description: 'Short remarks, reference, or description if clearly present. Empty string if none.',
    },
    totalAmount: {
      type: 'number',
      description: 'Grand total bill amount in numbers (0 if unreadable or not present).',
    },
    direction: {
      type: 'string',
      description: 'One of "give", "take", or "" if unclear.',
    },
    transcript: {
      type: 'string',
      description: 'Clean summary/transcript of spoken audio (empty for image mode).',
    },
    items: {
      type: 'array',
      description: 'Line items extracted from the bill. Empty array if no clear line items.',
      items: {
        type: 'object',
        properties: {
          rowType: { type: 'string', description: '"plus" or "minus"' },
          article: { type: 'string', description: 'Article / Item / Product name & description' },
          size: { type: 'string', description: 'Size or Unit (e.g. Standard, L, Pairs, Kg, Dozen). Empty string if not stated.' },
          qty: { type: 'number', description: 'Quantity (0 if unreadable or not stated)' },
          rate: { type: 'number', description: 'Unit rate (0 if unreadable or not stated)' },
          amount: { type: 'number', description: 'Line total amount (0 if unreadable or not stated)' },
        },
        required: ['article', 'qty', 'rate', 'amount'],
      },
    },
    unreadableFields: {
      type: 'array',
      items: { type: 'string' },
      description: 'Names of fields that could not be clearly read (e.g. "billDate", "rate").',
    },
  },
  required: ['billNo', 'billDate', 'partyName', 'totalAmount', 'items', 'unreadableFields'],
};

function sanitizeMimeType(rawMime: string): string {
  const base = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  return base;
}

function parseJsonSafe(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return {};
  return JSON.parse(cleaned) as Record<string, unknown>;
}

function normalizeExtractedBillPayload(raw: Record<string, unknown>) {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : 0;
  };
  let billDate = str(raw.billDate);
  // Ensure YYYY-MM-DD
  if (billDate && !/^\d{4}-\d{2}-\d{2}$/.test(billDate)) {
    const dmy = billDate.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
    if (dmy) {
      const dd = dmy[1].padStart(2, '0');
      const mm = dmy[2].padStart(2, '0');
      const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
      const dayN = Number(dd);
      const monN = Number(mm);
      if (monN >= 1 && monN <= 12 && dayN >= 1 && dayN <= 31) {
        billDate = `${yyyy}-${mm}-${dd}`;
      } else {
        billDate = '';
      }
    } else {
      billDate = '';
    }
  }
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems
    .map((entry) => {
      const it = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const article = str(it.article);
      const size = str(it.size);
      let qty = num(it.qty);
      let rate = num(it.rate);
      let amount = num(it.amount);
      if (qty > 0 && rate > 0 && amount === 0) {
        amount = Number((qty * rate).toFixed(2));
      } else if (qty > 0 && amount > 0 && rate === 0) {
        rate = Number((amount / qty).toFixed(2));
      } else if (rate > 0 && amount > 0 && qty === 0) {
        qty = Number((amount / rate).toFixed(2));
      }
      const rowType = str(it.rowType).toLowerCase() === 'minus' ? ('minus' as const) : ('plus' as const);
      return { rowType, article, size, qty, rate, amount };
    })
    .filter((it) => it.article || it.qty > 0 || it.rate > 0 || it.amount > 0);

  let totalAmount = num(raw.totalAmount);
  if (totalAmount === 0 && items.length > 0) {
    const sum = items.reduce((s, it) => s + (it.rowType === 'minus' ? -it.amount : it.amount), 0);
    if (sum > 0) totalAmount = Number(sum.toFixed(2));
  }

  const dirRaw = str(raw.direction).toLowerCase();
  const direction = dirRaw === 'give' || dirRaw === 'take' ? dirRaw : '';
  const unreadableFields = Array.isArray(raw.unreadableFields)
    ? raw.unreadableFields.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : [];

  return {
    billNo: str(raw.billNo),
    billDate,
    partyName: str(raw.partyName),
    notes: str(raw.notes),
    totalAmount,
    direction,
    transcript: str(raw.transcript),
    items,
    unreadableFields,
  };
}

async function runWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const transient = /429|503|timeout|network|econnreset|unavailable/i.test(msg);
    if (!transient) throw err;
    await new Promise((resolve) => setTimeout(resolve, 800));
    return await fn();
  }
}

async function startServer() {
  const app = express();
  app.use('/api/ai', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/ai/extract-bill', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(503).json({
          error: 'AI bill reader is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const { ai, audioAi } = getGeminiClients();

      const mode = req.body?.mode === 'voice' ? 'voice' : req.body?.mode === 'image' ? 'image' : '';
      const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
      const rawData = typeof req.body?.data === 'string' ? req.body.data.trim() : '';
      const contextHint =
        req.body?.contextHint && typeof req.body.contextHint === 'object' ? req.body.contextHint : {};

      if (!mode || !rawData) {
        res.status(400).json({ error: 'Please select a bill image/PDF or record a voice note first.' });
        return;
      }

      const cleanBase64 = rawData.replace(/^data:[^;]+;base64,/, '').trim();
      if (!cleanBase64 || cleanBase64.length > 14_000_000) {
        res.status(400).json({ error: 'File or audio recording is too large or empty.' });
        return;
      }

      const cleanMime = sanitizeMimeType(rawMime);
      const isPdf = cleanMime === 'application/pdf';
      const isImg = ALLOWED_IMAGE_MIMES.has(cleanMime);
      const isAudio = ALLOWED_AUDIO_MIMES.has(cleanMime);

      if (mode === 'image' && !isImg && !isPdf) {
        res.status(400).json({ error: `Unsupported bill file type (${cleanMime || 'unknown'}). Use JPG, PNG, WebP, or PDF.` });
        return;
      }
      if (mode === 'voice' && !isAudio) {
        res.status(400).json({ error: `Unsupported audio format (${cleanMime || 'unknown'}).` });
        return;
      }

      const knownParties: string[] = Array.isArray(contextHint.knownParties)
        ? contextHint.knownParties
            .filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 0)
            .slice(0, 60)
        : [];
      const currency = typeof contextHint.currency === 'string' && contextHint.currency.trim() ? contextHint.currency.trim() : 'Rs.';
      const ledgerScope = typeof contextHint.ledgerScope === 'string' ? contextHint.ledgerScope : 'local';
      const entryKind = contextHint.entryKind === 'random_entry' ? 'random_entry' : 'bill';

      const systemInstruction = [
        'You are an accurate Pakistani/South Asian factory & wholesale invoice/khata OCR and voice-entry parser.',
        'Extract bill/entry fields strictly as JSON matching the schema.',
        'Rules:',
        '1. NEVER invent, guess, or hallucinate unreadable handwritten numbers or names. If a field is unclear or missing, leave string fields as "" and numeric fields as 0, and add its name to unreadableFields.',
        '2. Dates on bills follow DD/MM/YYYY (day first, then month, then year). Convert extracted date to YYYY-MM-DD.',
        '3. Look for Party / Customer / Supplier name after labels like M/s, Messers, Name, Party, Customer, To, From, or header buyer box.',
        '4. Extract every legible line item (article/description, size/unit, qty, rate, line amount). If handwritten item is only "Item Name" and "Amount" without qty/rate, set article and amount, leaving qty=0 and rate=0.',
        '5. If the bill or voice specifies a grand total (e.g., Total 6,630 or amount 6630), put it in totalAmount.',
        knownParties.length > 0
          ? `6. Existing ${ledgerScope} parties in this ERP (match spelling when clearly the same party, otherwise keep what is written/spoken): ${knownParties.join(' | ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const promptText =
        mode === 'image'
          ? `Read this ${entryKind === 'random_entry' ? 'voucher/receipt/bill' : 'bill/invoice'} carefully (printed or handwritten, English or Urdu numerals/text, currency ${currency}). Extract Bill No., Bill Date (DD/MM/YYYY -> YYYY-MM-DD), Party (M/s) name, line items (article, size/unit, qty, rate, amount), and Grand Total. Leave unclear fields blank.`
          : `Listen carefully to this voice note (supports English, Urdu, and Roman Urdu, e.g. "Bill number 4516, party ATRACTION GRAPHICS, amount 6630"). Transcribe what was spoken into "transcript" and extract billNo, billDate (YYYY-MM-DD), partyName, items, totalAmount, and notes. Leave unmentioned fields blank/0.`;

      let interactionText: string | undefined;

      if (mode === 'voice') {
        try {
          const voiceInteraction = await runWithRetry(() =>
            ai.interactions.create({
              model: 'gemini-4-hydrogen',
              system_instruction: systemInstruction,
              input: [
                {
                  type: 'audio',
                  mime_type: cleanMime,
                  data: cleanBase64,
                },
                {
                  type: 'text',
                  text: promptText,
                },
              ],
              generation_config: { thinking_level: 'low' },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: BILL_EXTRACT_SCHEMA,
              },
              store: false,
            })
          );
          interactionText = voiceInteraction.output_text;
        } catch {
          // Fallback: transcribe via dedicated audioAi model then structure via gemini-4-hydrogen
          const transcribed = await runWithRetry(() =>
            audioAi.interactions.create({
              model: 'gemini-3.5-transcribe',
              input: [
                {
                  type: 'audio',
                  mime_type: cleanMime,
                  data: cleanBase64,
                },
                {
                  type: 'text',
                  text: 'Transcribe this voice note verbatim. It may mix English, Urdu, Roman Urdu, party names, bill numbers, and amounts.',
                },
              ],
              store: false,
            })
          );
          const transcript = transcribed.output_text?.trim() || '';
          if (!transcript) {
            throw new Error('Could not hear clear speech in the voice note. Please try speaking closer to the mic.');
          }
          const structured = await runWithRetry(() =>
            ai.interactions.create({
              model: 'gemini-4-hydrogen',
              system_instruction: systemInstruction,
              input: `Voice transcript: "${transcript}"\n\n${promptText}`,
              generation_config: { thinking_level: 'low' },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: BILL_EXTRACT_SCHEMA,
              },
              store: false,
            })
          );
          interactionText = structured.output_text;
          if (interactionText) {
            const parsed = parseJsonSafe(interactionText);
            if (!parsed.transcript) parsed.transcript = transcript;
            res.json({ ok: true, data: normalizeExtractedBillPayload(parsed) });
            return;
          }
        }
      } else {
        const mediaBlock = isPdf
          ? {
              type: 'document' as const,
              mime_type: 'application/pdf',
              data: cleanBase64,
            }
          : {
              type: 'image' as const,
              mime_type: cleanMime,
              data: cleanBase64,
            };

        const imageInteraction = await runWithRetry(() =>
          ai.interactions.create({
            model: 'gemini-4-hydrogen',
            system_instruction: systemInstruction,
            input: [
              mediaBlock,
              {
                type: 'text',
                text: promptText,
              },
            ],
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: BILL_EXTRACT_SCHEMA,
            },
            store: false,
          })
        );
        interactionText = imageInteraction.output_text;
      }

      const rawJsonStr = interactionText?.trim() || '{}';
      const parsed = parseJsonSafe(rawJsonStr);
      res.json({ ok: true, data: normalizeExtractedBillPayload(parsed) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'AI could not read this bill right now.';
      const isKeyErr = /API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(msg);
      const isQuotaErr = /RESOURCE_EXHAUSTED|429/i.test(msg);
      const status = isKeyErr ? 403 : isQuotaErr ? 429 : 500;
      res.status(status).json({
        error: isKeyErr
          ? 'Gemini API key error. Please verify GEMINI_API_KEY in Settings > Secrets.'
          : isQuotaErr
            ? 'AI rate limit reached temporarily. Please wait a few seconds and try again.'
            : msg,
      });
    }
  });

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
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(currentDir, 'dist');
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

void startServer().catch((err) => {
  console.error('Failed to start Gloves Factory ERP server:', err);
  process.exit(1);
});
