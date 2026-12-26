import express, { Request, Response, NextFunction } from "express";
import path from "path";
import fs from "fs";
import crypto from "node:crypto";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

// Disable Express fingerprinting header and trust Cloud Run reverse proxy IP
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Load Firebase Project ID & Database ID from firebase-applet-config.json
let FIREBASE_PROJECT_ID = "";
let FIREBASE_DATABASE_ID = "(default)";
try {
  const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
  const rawCfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
  if (typeof rawCfg.projectId === "string") {
    FIREBASE_PROJECT_ID = rawCfg.projectId.trim();
  }
  if (typeof rawCfg.firestoreDatabaseId === "string" && rawCfg.firestoreDatabaseId.trim()) {
    FIREBASE_DATABASE_ID = rawCfg.firestoreDatabaseId.trim();
  }
} catch (err) {
  console.warn("Could not read firebase-applet-config.json:", err);
}

// Baseline HTTP security headers (iframe-compatible for AI Studio preview)
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=()"
  );
  next();
});

// Bounded JSON payload size to prevent resource exhaustion
app.use(express.json({ limit: "512kb" }));

// =========================================================================
// Server-Side HMAC-SHA256 Session Tokens + PBKDF2-SHA256 (v2) Admin Auth
// - Zero hardcoded passwords
// - Optional process.env.ADMIN_PASSCODE always takes precedence when set
// - First-run claim atomically derives salted PBKDF2-SHA256 hash & locks setup
// - Compatible with Web Crypto PBKDF2-SHA256 for static Netlify deployments
// =========================================================================
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString("hex");

const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const PBKDF2_ITERATIONS = 120_000;
const PBKDF2_KEYLEN = 32;
const ADMIN_PASS_KDF_TAG = "admin_pip_v2";
const DEFAULT_ADMIN_EMAIL_META = "martinherickcahuanamendoza@gmail.com";

interface AdminStoredCreds {
  hashHex: string;
  saltHex: string;
}

let cachedAdminCreds: AdminStoredCreds | null = null;

function constantTimeEqualSecret(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function deriveAdminPassHashHex(password: string, saltHex: string): string {
  const saltBuf = Buffer.from(saltHex, "hex");
  return crypto
    .pbkdf2Sync(password.trim(), saltBuf, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, "sha256")
    .toString("hex");
}

function isValidHex64(val: unknown): val is string {
  return typeof val === "string" && /^[0-9a-f]{64}$/.test(val);
}

function isValidHex32(val: unknown): val is string {
  return typeof val === "string" && /^[0-9a-f]{32}$/.test(val);
}

function getFirestoreSecurityDocUrl(): string | null {
  if (!FIREBASE_PROJECT_ID || !FIREBASE_DATABASE_ID) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents/configuracion_sistema/seguridad`;
}

interface FirestoreSecurityDoc {
  fields?: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }>;
}

type FirestoreSecurityFetchResult =
  | { status: "ok"; doc: FirestoreSecurityDoc }
  | { status: "not_found" }
  | { status: "error" };

async function fetchFirestoreSecurityDocResult(): Promise<FirestoreSecurityFetchResult> {
  const url = getFirestoreSecurityDocUrl();
  if (!url) return { status: "error" };
  try {
    const resp = await fetch(url, { method: "GET" });
    if (resp.status === 404) return { status: "not_found" };
    if (!resp.ok) return { status: "error" };
    return { status: "ok", doc: (await resp.json()) as FirestoreSecurityDoc };
  } catch {
    return { status: "error" };
  }
}

async function fetchFirestoreSecurityDoc(): Promise<FirestoreSecurityDoc | null> {
  const result = await fetchFirestoreSecurityDocResult();
  return result.status === "ok" ? result.doc : null;
}

async function getStoredAdminCreds(): Promise<AdminStoredCreds | null> {
  const result = await fetchFirestoreSecurityDocResult();
  if (result.status === "error") {
    return cachedAdminCreds;
  }
  if (result.status === "not_found") {
    cachedAdminCreds = null;
    return null;
  }
  const hashHex = result.doc.fields?.adminPassHash?.stringValue;
  const saltHex = result.doc.fields?.adminPassSalt?.stringValue;
  const kdfTag = result.doc.fields?.updatedBy?.stringValue;
  if (kdfTag === ADMIN_PASS_KDF_TAG && isValidHex64(hashHex) && isValidHex32(saltHex)) {
    cachedAdminCreds = { hashHex, saltHex };
    return cachedAdminCreds;
  }
  cachedAdminCreds = null;
  return null;
}

async function getConfiguredAdminEmail(): Promise<string> {
  const docData = await fetchFirestoreSecurityDoc();
  const configured = docData?.fields?.adminEmail?.stringValue?.trim().toLowerCase();
  return configured || DEFAULT_ADMIN_EMAIL_META;
}

async function persistAdminCredsToFirestore(hashHex: string, saltHex: string): Promise<boolean> {
  const url = getFirestoreSecurityDocUrl();
  if (!url) return false;

  const existingDoc = await fetchFirestoreSecurityDoc();
  const existingFields = existingDoc?.fields || {};

  const fields: Record<string, unknown> = {
    id: { stringValue: "seguridad" },
    adminEmail: {
      stringValue: existingFields.adminEmail?.stringValue || DEFAULT_ADMIN_EMAIL_META,
    },
    adminPassHash: { stringValue: hashHex },
    adminPassSalt: { stringValue: saltHex },
    sessionTimeoutMinutes:
      existingFields.sessionTimeoutMinutes?.integerValue !== undefined
        ? { integerValue: existingFields.sessionTimeoutMinutes.integerValue }
        : typeof existingFields.sessionTimeoutMinutes?.doubleValue === "number"
        ? { integerValue: String(Math.round(existingFields.sessionTimeoutMinutes.doubleValue)) }
        : { integerValue: "30" },
    requireSecondaryPinForArchiveUnlock: {
      booleanValue: Boolean(existingFields.requireSecondaryPinForArchiveUnlock?.booleanValue),
    },
    updatedAt: { stringValue: new Date().toISOString() },
    updatedBy: { stringValue: ADMIN_PASS_KDF_TAG },
  };

  const secHash = existingFields.secondaryPinHash?.stringValue;
  const secSalt = existingFields.secondaryPinSalt?.stringValue;
  if (isValidHex64(secHash) && isValidHex32(secSalt)) {
    fields.secondaryPinHash = { stringValue: secHash };
    fields.secondaryPinSalt = { stringValue: secSalt };
  }

  try {
    const resp = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

function getEnvAdminPasscode(): string {
  const val = process.env.ADMIN_PASSCODE;
  return typeof val === "string" ? val.trim() : "";
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

function issueSessionToken(uid: string, role: "admin" | "directivo" | "docente"): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payloadObj = {
    sub: uid,
    role,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payloadObj));
  const sigB64 = base64UrlEncode(
    crypto.createHmac("sha256", SESSION_SIGNING_KEY).update(`v1.${payloadB64}`).digest()
  );
  return `v1.${payloadB64}.${sigB64}`;
}

interface VerifiedSessionUser {
  uid: string;
  email: string;
  role: string;
}

function verifySessionToken(token: string): VerifiedSessionUser | null {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;

  const [, payloadB64, sigB64] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac("sha256", SESSION_SIGNING_KEY).update(`v1.${payloadB64}`).digest()
  );
  if (!constantTimeEqualSecret(sigB64, expectedSig)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf-8")) as {
      sub?: string;
      role?: string;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      typeof payload.role !== "string" ||
      typeof payload.exp !== "number" ||
      payload.exp <= nowSec
    ) {
      return null;
    }
    return {
      uid: payload.sub,
      email: payload.role === "admin" ? DEFAULT_ADMIN_EMAIL_META : `${payload.sub}@iepm24009.local`,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

// =========================================================================
// Cryptographic Firebase ID Token Verification (Optional Back-Compat)
// =========================================================================
const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new Error("Could not fetch Google public signing certificates");
  }
  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(3600, parseInt(maxAgeMatch[1], 10)) : 300;
  cachedCerts = certs;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

interface AuthenticatedRequest extends Request {
  verifiedUser?: VerifiedSessionUser;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedSessionUser | null> {
  if (!FIREBASE_PROJECT_ID || typeof idToken !== "string") return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString("utf-8"));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf-8"));
  } catch {
    return null;
  }

  if (header.alg !== "RS256" || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== expectedIss ||
    typeof payload.sub !== "string" ||
    payload.sub.length === 0 ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSec ||
    typeof payload.iat !== "number" ||
    payload.iat > nowSec + 300 ||
    payload.email_verified !== true ||
    typeof payload.email !== "string"
  ) {
    return null;
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlDecode(sigB64);
  const isValid = verifier.verify(certPem, signature);
  if (!isValid) return null;

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase().trim(),
    role: "verified",
  };
}

async function requireAppAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Se requiere iniciar sesión institucional para utilizar este servicio.",
      });
    }

    const token = authHeader.slice(7).trim();
    const sessionUser = verifySessionToken(token);
    if (sessionUser) {
      req.verifiedUser = sessionUser;
      return next();
    }

    const fbVerified = await verifyFirebaseIdToken(token);
    if (fbVerified) {
      req.verifiedUser = fbVerified;
      return next();
    }

    return res.status(401).json({
      error: "Sesión inválida o expirada. Vuelva a iniciar sesión.",
    });
  } catch {
    return res.status(401).json({
      error: "No se pudo verificar la autenticación de la solicitud.",
    });
  }
}

function requireAdminSession(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Sesión de administrador requerida." });
  }
  const token = authHeader.slice(7).trim();
  const sessionUser = verifySessionToken(token);
  if (!sessionUser || sessionUser.role !== "admin") {
    return res.status(403).json({ error: "Solo el Administrador PIP puede realizar esta acción." });
  }
  req.verifiedUser = sessionUser;
  return next();
}

// =========================================================================
// Sliding-Window Rate Limiters (Auth & AI Endpoints)
// =========================================================================
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_REQUESTS = 20;
const AUTH_MAX_REQUESTS = 15;
const rateBuckets = new Map<string, number[]>();
const authBuckets = new Map<string, number[]>();

function authRateLimiter(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || "unknown";
  const now = Date.now();
  const timestamps = (authBuckets.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);

  if (timestamps.length >= AUTH_MAX_REQUESTS) {
    return res.status(429).json({
      error: "Demasiados intentos en poco tiempo. Espere unos minutos antes de intentar nuevamente.",
    });
  }

  timestamps.push(now);
  authBuckets.set(key, timestamps);
  return next();
}

function aiRateLimiter(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const key = req.verifiedUser?.uid || req.ip || "unknown";
  const now = Date.now();
  const timestamps = (rateBuckets.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);

  if (timestamps.length >= RATE_MAX_REQUESTS) {
    return res.status(429).json({
      error: "Demasiadas solicitudes de redacción en poco tiempo. Espere unos minutos e intente nuevamente.",
    });
  }

  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  return next();
}

// =========================================================================
// API ROUTES: Admin Passcode Auth (No Email / Google Validation Required)
// =========================================================================
app.get("/api/auth/admin-status", async (_req: Request, res: Response) => {
  try {
    if (getEnvAdminPasscode()) {
      return res.json({ configured: true, mode: "env" });
    }
    const stored = await getStoredAdminCreds();
    return res.json({
      configured: Boolean(stored),
      mode: stored ? "stored" : "unconfigured",
    });
  } catch {
    return res.json({
      configured: Boolean(cachedAdminCreds),
      mode: cachedAdminCreds ? "stored" : "unconfigured",
    });
  }
});

app.post("/api/auth/admin-setup", authRateLimiter, async (req: Request, res: Response) => {
  try {
    if (getEnvAdminPasscode()) {
      return res.status(403).json({
        error: "La clave de administrador ya está configurada en el servidor.",
      });
    }

    const existing = await getStoredAdminCreds();
    if (existing) {
      return res.status(409).json({
        error: "La clave de Administrador PIP ya fue configurada previamente. Ingrese con su clave.",
      });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const password = typeof body.password === "string" ? body.password.trim() : "";
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({
        error: "La clave de Administrador PIP debe tener entre 6 y 128 caracteres.",
      });
    }

    const saltHex = crypto.randomBytes(16).toString("hex");
    const hashHex = deriveAdminPassHashHex(password, saltHex);
    cachedAdminCreds = { hashHex, saltHex };

    const persisted = await persistAdminCredsToFirestore(hashHex, saltHex);
    const token = issueSessionToken("admin_pip", "admin");

    return res.json({
      token,
      persisted,
      adminPassHash: hashHex,
      adminPassSalt: saltHex,
      mode: "stored",
    });
  } catch (err) {
    console.error("Error in /api/auth/admin-setup:", err);
    return res.status(500).json({
      error: "No se pudo configurar la clave de Administrador PIP.",
    });
  }
});

app.post("/api/auth/admin-login", authRateLimiter, async (req: Request, res: Response) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const password = typeof body.password === "string" ? body.password.trim() : "";
    if (!password || password.length > 128) {
      return res.status(400).json({
        error: "Ingrese su clave de Administrador PIP.",
      });
    }

    const envPasscode = getEnvAdminPasscode();
    if (envPasscode) {
      if (!constantTimeEqualSecret(password, envPasscode)) {
        return res.status(401).json({
          error: "Clave de Administrador PIP incorrecta.",
        });
      }
      authBuckets.delete(req.ip || "unknown");
      const token = issueSessionToken("admin_pip", "admin");
      return res.json({ token, mode: "env" });
    }

    const stored = await getStoredAdminCreds();
    if (!stored) {
      return res.status(409).json({
        error: "Aún no se ha creado una clave de Administrador PIP. Configúrela primero.",
        needsSetup: true,
      });
    }

    const candidateHash = deriveAdminPassHashHex(password, stored.saltHex);
    if (!constantTimeEqualSecret(candidateHash, stored.hashHex)) {
      return res.status(401).json({
        error: "Clave de Administrador PIP incorrecta.",
      });
    }

    authBuckets.delete(req.ip || "unknown");
    const token = issueSessionToken("admin_pip", "admin");
    return res.json({ token, mode: "stored" });
  } catch (err) {
    console.error("Error in /api/auth/admin-login:", err);
    return res.status(500).json({
      error: "No se pudo verificar la clave de Administrador PIP.",
    });
  }
});

app.post(
  "/api/auth/admin-change-password",
  requireAdminSession,
  authRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (getEnvAdminPasscode()) {
        return res.status(400).json({
          error:
            "La clave de administrador está gestionada mediante la variable segura ADMIN_PASSCODE en Secrets.",
        });
      }

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const currentPassword =
        typeof body.currentPassword === "string" ? body.currentPassword.trim() : "";
      const newPassword = typeof body.newPassword === "string" ? body.newPassword.trim() : "";

      if (newPassword.length < 6 || newPassword.length > 128) {
        return res.status(400).json({
          error: "La nueva clave debe tener entre 6 y 128 caracteres.",
        });
      }

      const stored = await getStoredAdminCreds();
      if (stored) {
        const currentHash = deriveAdminPassHashHex(currentPassword, stored.saltHex);
        if (!constantTimeEqualSecret(currentHash, stored.hashHex)) {
          return res.status(401).json({
            error: "La clave actual de Administrador PIP es incorrecta.",
          });
        }
      }

      const saltHex = crypto.randomBytes(16).toString("hex");
      const hashHex = deriveAdminPassHashHex(newPassword, saltHex);
      cachedAdminCreds = { hashHex, saltHex };

      const persisted = await persistAdminCredsToFirestore(hashHex, saltHex);
      return res.json({
        ok: true,
        persisted,
        adminPassHash: hashHex,
        adminPassSalt: saltHex,
      });
    } catch (err) {
      console.error("Error in /api/auth/admin-change-password:", err);
      return res.status(500).json({
        error: "No se pudo actualizar la clave de Administrador PIP.",
      });
    }
  }
);

app.post("/api/auth/admin-reset", authRateLimiter, async (req: Request, res: Response) => {
  try {
    if (getEnvAdminPasscode()) {
      return res.status(400).json({
        error:
          "La clave de administrador está controlada por la variable ADMIN_PASSCODE en Settings → Secrets. Actualícela o elimínela allí.",
      });
    }

    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error:
          "Se requiere verificar su identidad de propietario institucional para restablecer la clave.",
      });
    }

    const idToken = authHeader.slice(7).trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified || !verified.email) {
      return res.status(401).json({
        error:
          "No se pudo verificar la credencial de propietario. Intente nuevamente con su cuenta de Google institucional.",
      });
    }

    const allowedOwnerEmail = await getConfiguredAdminEmail();
    if (verified.email.toLowerCase().trim() !== allowedOwnerEmail.toLowerCase().trim()) {
      return res.status(403).json({
        error:
          "La cuenta seleccionada no corresponde al propietario Administrador PIP autorizado para restablecer la clave.",
      });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const newPassword = typeof body.newPassword === "string" ? body.newPassword.trim() : "";
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({
        error: "La nueva clave de Administrador PIP debe tener entre 6 y 128 caracteres.",
      });
    }

    const saltHex = crypto.randomBytes(16).toString("hex");
    const hashHex = deriveAdminPassHashHex(newPassword, saltHex);
    cachedAdminCreds = { hashHex, saltHex };

    const persisted = await persistAdminCredsToFirestore(hashHex, saltHex);
    authBuckets.delete(req.ip || "unknown");
    const token = issueSessionToken("admin_pip", "admin");

    return res.json({
      token,
      persisted,
      adminPassHash: hashHex,
      adminPassSalt: saltHex,
      mode: "stored",
    });
  } catch (err) {
    console.error("Error in /api/auth/admin-reset:", err);
    return res.status(500).json({
      error: "No se pudo restablecer la clave de Administrador PIP.",
    });
  }
});

function cleanBoundedString(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

// Helper to initialize Gemini SDK safely
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  try {
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  } catch (err) {
    console.warn("Could not instantiate Gemini client:", err);
    return null;
  }
}

// =========================================================================
// API ROUTE: Proponer Objetivo Pedagógico a partir de la Descripción
// =========================================================================
app.post(
  "/api/ai/generate-objectives",
  requireAppAuth,
  aiRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const cleanDesc = cleanBoundedString(body.descripcion, 2000);
      const cleanTitle = cleanBoundedString(body.titulo, 300);
      const cleanBeneficiarios =
        cleanBoundedString(body.beneficiarios, 200) || "Docentes y Estudiantes";
      const cleanMes = cleanBoundedString(body.mes, 40) || "este periodo";

      if (!cleanDesc && !cleanTitle) {
        return res.status(400).json({
          error:
            "Se requiere al menos el título o la descripción de las actividades realizadas.",
        });
      }

      const ai = getGeminiClient();

      if (ai) {
        try {
          const prompt = `Actúa como un Especialista en Tecnologías Educativas del Ministerio de Educación del Perú (MINEDU) y Profesor de Innovación Pedagógica (PIP) de la IEPM N° 24009 "Túpac Amaru II" de Puquio, Lucanas.
A partir de la siguiente actividad pedagógica/tecnológica realizada en el mes de ${cleanMes}:

Título: "${cleanTitle}"
Acciones/Descripción de lo realizado por el docente: "${cleanDesc}"
Beneficiarios: "${cleanBeneficiarios}"

Formula UN único objetivo general claro, formal, pedagógico y conciso (entre 15 y 30 palabras).
Debe comenzar con un verbo en infinitivo (por ejemplo: Fortalecer, Promover, Garantizar, Desarrollar, Optimizar, Capacitar, Implementar, Fomentar).
Responde únicamente con el texto del objetivo, sin comillas, sin introducciones ni explicaciones adicionales.`;

          const response = await ai.models.generateContent({
            model: "gemini-3.8-flash",
            contents: prompt,
          });

          const generatedText = (response.text || "").trim();
          if (generatedText) {
            return res.json({ objetivo: generatedText });
          }
        } catch (geminiError) {
          console.warn(
            "Gemini call failed, switching to smart rule fallback:",
            geminiError
          );
        }
      }

      // Smart pedagogical fallback if AI key unavailable or error
      let fallbackObjetivo = "";
      const lower = (cleanDesc + " " + cleanTitle).toLowerCase();

      if (
        lower.includes("capacit") ||
        lower.includes("taller") ||
        lower.includes("colegiado") ||
        lower.includes("formaci")
      ) {
        fallbackObjetivo =
          "Fortalecer las competencias digitales y el uso pedagógico de herramientas tecnológicas e inteligencia artificial en la plana docente para optimizar la planificación y ejecución curricular.";
      } else if (
        lower.includes("aip") ||
        lower.includes("sesion") ||
        lower.includes("acompañ") ||
        lower.includes("estudiante") ||
        lower.includes("niño")
      ) {
        fallbackObjetivo =
          "Facilitar el acceso y dinamizar el aprendizaje de los estudiantes mediante la mediación de recursos tecnológicos interactivos en las áreas curriculares fundamentales dentro del Aula de Innovación Pedagógica.";
      } else if (
        lower.includes("manten") ||
        lower.includes("soporte") ||
        lower.includes("laptop") ||
        lower.includes("computador") ||
        lower.includes("equipo")
      ) {
        fallbackObjetivo =
          "Garantizar la operatividad continua, seguridad y óptimo funcionamiento del parque informático y periféricos del Aula de Innovación Pedagógica para beneficio de la comunidad escolar.";
      } else if (
        lower.includes("padre") ||
        lower.includes("familia") ||
        lower.includes("apafa")
      ) {
        fallbackObjetivo =
          "Sensibilizar y orientar a los padres de familia sobre la importancia del acompañamiento responsable y el uso seguro de las tecnologías digitales en el hogar para apoyar el aprendizaje de sus hijos.";
      } else {
        fallbackObjetivo =
          "Promover la integración efectiva de recursos y entornos digitales en los procesos educativos para potenciar el desarrollo de las competencias del Currículo Nacional en los estudiantes.";
      }

      return res.json({ objetivo: fallbackObjetivo });
    } catch (err) {
      console.error("Error in /api/ai/generate-objectives:", err);
      return res
        .status(500)
        .json({ error: "Error al procesar la propuesta de objetivos." });
    }
  }
);

// =========================================================================
// API ROUTE: Redacción Automática de Logros, Dificultades y Sugerencias
// =========================================================================
app.post(
  "/api/ai/generate-balance",
  requireAppAuth,
  aiRateLimiter,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const {
        actividades,
        beneficiariosGlobales,
        mes,
        ano,
        estadisticasAip,
        docentesDetalle,
        fechasEspecialesMes,
      } = body;

      const seccionRaw = cleanBoundedString(body.seccion, 30);
      const seccion = ["todos", "logros", "dificultades", "sugerencias"].includes(
        seccionRaw
      )
        ? seccionRaw
        : "todos";
      const mesNombre = cleanBoundedString(mes, 40) || "el mes";
      const parsedYear = Number(ano);
      const anoNum =
        Number.isInteger(parsedYear) && parsedYear >= 2020 && parsedYear <= 2099
          ? parsedYear
          : 2027;
      const safeBeneficiarios =
        cleanBoundedString(beneficiariosGlobales, 200) ||
        "Profesores, Estudiantes y Padres de Familia";

      // Resumen de Actividades Realizadas por el PIP (bounded to 12 items)
      const actSummaries =
        Array.isArray(actividades) && actividades.length > 0
          ? actividades
              .slice(0, 12)
              .map((a: Record<string, unknown>, idx: number) => {
                const tareasArr = Array.isArray(a?.tareas) ? a.tareas.slice(0, 10) : [];
                const tareasList = tareasArr
                  .map((t: Record<string, unknown>) =>
                    `• ${cleanBoundedString(t?.subtitulo, 120)}: ${cleanBoundedString(
                      t?.detalle,
                      300
                    )}`
                  )
                  .join(" ");
                const desc =
                  cleanBoundedString(a?.descripcionTexto, 600) ||
                  tareasList ||
                  "Ejecución regular de actividades";
                return `Actividad ${idx + 1}: ${
                  cleanBoundedString(a?.titulo, 200) || "Actividad PIP"
                }. Descripción y Acciones: ${desc}. Objetivo: ${
                  cleanBoundedString(a?.objetivo, 300) ||
                  "Desarrollo de competencias digitales"
                }. Beneficiarios: ${
                  cleanBoundedString(a?.metasBeneficiarios, 180) || safeBeneficiarios
                }.`;
              })
              .join("\n")
          : "Actividades de soporte técnico pedagógico, mantenimiento del equipamiento informático y capacitación en recursos TIC.";

      const stats =
        estadisticasAip && typeof estadisticasAip === "object"
          ? estadisticasAip
          : {};
      const totalSes = Math.max(0, Math.min(5000, Number(stats.totalSesiones) || 0));
      const totalEst = Math.max(0, Math.min(200000, Number(stats.totalEstudiantes) || 0));
      const totalDocAtendidos = Math.max(
        0,
        Math.min(500, Number(stats.docentesAtendidos) || 0)
      );
      const pctSesion = Math.max(0, Math.min(100, Number(stats.pctConSesion) || 0));

      const docInfo =
        docentesDetalle && typeof docentesDetalle === "object"
          ? docentesDetalle
          : {};
      const totalDocentesColegio = Math.max(
        0,
        Math.min(500, Number(docInfo.totalDocentesColegio) || 0)
      );
      const asistenciaDocentesList =
        Array.isArray(docInfo.docentesAsistieronDetalle) &&
        docInfo.docentesAsistieronDetalle.length > 0
          ? docInfo.docentesAsistieronDetalle
              .slice(0, 10)
              .map((s: unknown) => cleanBoundedString(s, 180))
              .join("; ")
          : "Docentes de diversos grados y secciones de primaria";

      const docentesSinAsistencia =
        Array.isArray(docInfo.docentesSinVisita) &&
        docInfo.docentesSinVisita.length > 0
          ? docInfo.docentesSinVisita
              .slice(0, 8)
              .map((s: unknown) => cleanBoundedString(s, 140))
              .join("; ")
          : "Ninguno reportado o todos asistieron";

      const areasDesarrolladas =
        cleanBoundedString(docInfo.resumenAreas, 350) ||
        "Matemática, Comunicación, Ciencia y Tecnología, Personal Social";
      const recursosUtilizados =
        cleanBoundedString(docInfo.resumenRecursos, 350) ||
        "Laptops XO, computadoras de escritorio, software educativo interactivo, proyectores";

      const fechasEspList =
        Array.isArray(fechasEspecialesMes) && fechasEspecialesMes.length > 0
          ? fechasEspecialesMes
              .slice(0, 15)
              .map(
                (f: Record<string, unknown>) =>
                  `${cleanBoundedString(f?.fecha, 40)}: ${cleanBoundedString(
                    f?.titulo,
                    120
                  )} (${cleanBoundedString(f?.tipo, 60)}) - ${
                    cleanBoundedString(f?.motivoJustificacion, 200) ||
                    "Sin atención en AIP"
                  }`
              )
              .join("; ")
          : "No hubo suspensiones ni feriados reportados en el periodo";

      const ai = getGeminiClient();

      if (ai) {
        try {
          const prompt = `Actúa como el Profesor de Innovación Pedagógica (PIP) de la IEPM N° 24009 "Túpac Amaru II" de Puquio, Lucanas, Ayacucho, Perú.
Debes evaluar y redactar la sección "IV. BALANCE GENERAL DE LA EXPERIENCIA EN EL MES" del Informe Mensual de Actividades del mes de ${mesNombre} de ${anoNum}.

LA EVALUACIÓN DEBE EVALUAR OBLIGATORIAMENTE DOS EJES FUNDAMENTALES EN LOS TRES PUNTOS SOLICITADOS (LOGROS ALCANZADOS, DIFICULTADES Y SUGERENCIAS DE MEJORA):

EJE 1: ASISTENCIA DE LOS DOCENTES Y SUS ACTIVIDADES PEDAGÓGICAS EN EL AIP:
- Asistencia y puntualidad de los docentes con sus secciones al AIP (${totalDocAtendidos} de ${totalDocentesColegio || totalDocAtendidos} docentes asistieron, totalizando ${totalSes} sesiones de aprendizaje y ${totalEst} estudiantes atendidos).
- Detalle de docentes con sesiones realizadas en el AIP: ${asistenciaDocentesList}.
- Docentes de aula con menor concurrencia o sin asistencia en el mes: ${docentesSinAsistencia}.
- Actividades curriculares que los docentes desarrollaron con sus estudiantes en el AIP: Áreas trabajadas (${areasDesarrolladas}) y recursos TIC utilizados (${recursosUtilizados}).
- Cumplimiento de la presentación previa de su sesión de aprendizaje integrada con TIC: ${pctSesion}% de sesiones contaron con sesión presentada oportunamente.
- Justificación de fechas sin atención en el AIP (feriados de calendario escolar, semanas de gestión o vacaciones de medio año): ${fechasEspList}.

EJE 2: ACTIVIDADES REALIZADAS POR EL PIP:
- Ejecución de las actividades del PIP programadas en el plan de trabajo del mes:
${actSummaries}
- Beneficiarios atendidos: ${safeBeneficiarios}.
- Soporte técnico y pedagógico continuo brindado por el PIP en el AIP y en las aulas de clase.
- Mantenimiento preventivo y correctivo de computadoras, laptops XO y conectividad.

INSTRUCCIÓN ESPECÍFICA PARA LA REDACCIÓN:
Para cada uno de los 3 puntos (o el solicitado "${seccion}"):
Debes formular entre 4 y 6 ítems equilibrados (al menos 2 sobre la Asistencia y Actividades Docentes en AIP, y al menos 2 sobre las Actividades Realizadas por el PIP).
Cada ítem DEBE comenzar obligatoriamente con una de estas dos etiquetas exactas:
- "[Asistencia y Sesiones Docentes en AIP] ..." para lo referente a los docentes de aula, su asistencia y sus sesiones con estudiantes en el AIP.
- "[Actividades y Soporte PIP] ..." para lo referente a las actividades planificadas, talleres, mantenimiento técnico y gestión del PIP.

Genera una respuesta en formato JSON exacto:
{
  "logros": ["lista de 4 a 6 logros con las etiquetas [Asistencia y Sesiones Docentes en AIP] y [Actividades y Soporte PIP]"],
  "dificultades": ["lista de 4 a 6 dificultades con las etiquetas [Asistencia y Sesiones Docentes en AIP] y [Actividades y Soporte PIP]"],
  "sugerencias": ["lista de 4 a 6 sugerencias con las etiquetas [Asistencia y Sesiones Docentes en AIP] y [Actividades y Soporte PIP]"]
}`;

          const response = await ai.models.generateContent({
            model: "gemini-3.8-flash",
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  logros: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description:
                      "Lista de 4 a 6 logros alcanzados, etiquetados por eje evaluado",
                  },
                  dificultades: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description:
                      "Lista de 4 a 6 dificultades presentadas, etiquetadas por eje evaluado",
                  },
                  sugerencias: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description:
                      "Lista de 4 a 6 sugerencias de mejora, etiquetadas por eje evaluado",
                  },
                },
                required: ["logros", "dificultades", "sugerencias"],
              },
            },
          });

          const jsonStr = (response.text || "").trim();
          if (jsonStr) {
            const parsed = JSON.parse(jsonStr);
            if (
              Array.isArray(parsed.logros) &&
              Array.isArray(parsed.dificultades) &&
              Array.isArray(parsed.sugerencias)
            ) {
              return res.json(parsed);
            }
          }
        } catch (geminiError) {
          console.warn(
            "Gemini balance call failed, using intelligent fallback:",
            geminiError
          );
        }
      }

      const fallbackBalance = {
        logros: [
          `[Asistencia y Sesiones Docentes en AIP] Asistencia activa y comprometida de ${
            totalDocAtendidos > 0 ? totalDocAtendidos : "la mayoría de"
          } docentes de aula, quienes desarrollaron ${
            totalSes > 0 ? totalSes : "múltiples"
          } sesiones pedagógicas en el AIP beneficiando a más de ${
            totalEst > 0 ? totalEst : "centenares de"
          } estudiantes en áreas como ${areasDesarrolladas}.`,
          `[Asistencia y Sesiones Docentes en AIP] Se alcanzó un ${pctSesion}% de cumplimiento en la entrega oportuna de sesiones de aprendizaje articuladas con recursos interactivos y laptops XO, garantizando una mediación pedagógica estructurada.`,
          `[Actividades y Soporte PIP] Cumplimiento satisfactorio del cronograma de actividades del PIP durante el mes de ${mesNombre}, ejecutando capacitaciones colegiadas y brindando acompañamiento técnico-pedagógico permanente a la comunidad educativa.`,
          `[Actividades y Soporte PIP] Mantenimiento preventivo, desinfección digital y optimización operativa del 100% de los equipos de cómputo y periféricos del Aula de Innovación, previniendo incidentes técnicos durante las clases.`,
        ],
        dificultades: [
          `[Asistencia y Sesiones Docentes en AIP] Algunos docentes de aula presentaron dificultades para asistir puntualmente según el horario asignado al AIP debido a actividades extracurriculares imprevistas y suspensiones por feriados/semanas de gestión.`,
          `[Asistencia y Sesiones Docentes en AIP] Persistencia de brechas en el dominio de plataformas digitales interactivas por parte de ciertos docentes, requiriendo mayor tiempo de inducción previa antes de iniciar su sesión con los alumnos.`,
          `[Actividades y Soporte PIP] Intermitencia y caídas temporales en la señal de internet institucional durante las horas punta, lo que retrasó la descarga de contenidos multimedia pesados y recursos educativos en la nube.`,
          `[Actividades y Soporte PIP] Tiempo limitado en las reuniones de trabajo colegiado para profundizar en talleres de Inteligencia Artificial aplicada a la educación y robótica pedagógica debido a la recarga de actividades escolares.`,
        ],
        sugerencias: [
          `[Asistencia y Sesiones Docentes en AIP] Establecer un mecanismo de reprogramación inmediata de turnos en el AIP para aquellos docentes cuyas sesiones coincidieron con feriados calendario o jornadas institucionales de gestión.`,
          `[Asistencia y Sesiones Docentes en AIP] Reforzar el compromiso de los docentes para presentar con 24 horas de antelación su sesión de aprendizaje con TIC, permitiendo al PIP preparar el software y equipamiento requerido.`,
          `[Actividades y Soporte PIP] Gestionar ante la Dirección de la IE y la UGEL Lucanas el aumento del ancho de banda y la dotación de nuevos componentes de repuesto para el parque tecnológico del AIP.`,
          `[Actividades y Soporte PIP] Continuar con los microtalleres prácticos quincenales de interaprendizaje docente sobre aplicaciones de IA educativa y herramientas interactivas adaptadas al Currículo Nacional.`,
        ],
      };

      return res.json(fallbackBalance);
    } catch (err) {
      console.error("Error in /api/ai/generate-balance:", err);
      return res.status(500).json({
        error:
          "Error al redactar el balance de logros, dificultades y sugerencias.",
      });
    }
  }
);

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// =========================================================================
// Vite Middleware / Static Assets serving
// =========================================================================
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`IEPM 24009 Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
