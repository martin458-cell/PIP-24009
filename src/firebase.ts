import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  signOut as fbSignOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  collection,
  onSnapshot,
  getDocFromServer,
  query,
  where,
  limit,
  orderBy
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  Docente,
  RegistroAip,
  RegistroBiblioteca,
  LibroStock,
  FechaEspecial,
  AuthUser,
  SecurityConfig,
  FichaTrayectoriaDoc,
  TrayectoriaAulaConfig,
  GestionEscolar,
  GestionActivaConfig,
  AccesoAutorizado,
  SolicitudAcceso,
  AuditEventType,
  AuditLogEntry
} from './types';
import { INITIAL_LIBROS_STOCK } from './initialLibrosStock';
import {
  hashSecretPBKDF2,
  verifySecretPBKDF2,
  isValidEmailFormat,
  normalizeEmailKey,
  sanitizeBoundedText
} from './utils/security';

export { INITIAL_LIBROS_STOCK };

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export { onAuthStateChanged };

// Google Auth Provider configured for institutional account selection
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Institutional Constants (No hardcoded passwords or secret PINs)
export const DEFAULT_ADMIN_EMAIL = 'martinherickcahuanamendoza@gmail.com';
export const ADMIN_PASS_KDF_TAG = 'admin_pip_v2';
export const LEGACY_ARCHIVE_YEAR = 2026;
export const DEFAULT_ACTIVE_YEAR = 2027;
export const DEFAULT_TRANSICION_DNI_HASTA = '2027-01-15';

export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  id: 'seguridad',
  adminEmail: DEFAULT_ADMIN_EMAIL,
  sessionTimeoutMinutes: 30,
  requireSecondaryPinForArchiveUnlock: false,
  updatedAt: new Date().toISOString()
};

export const DEFAULT_GESTION_ACTIVA: GestionActivaConfig = {
  id: 'gestion_activa',
  anioActivo: DEFAULT_ACTIVE_YEAR,
  aniosDisponibles: [LEGACY_ARCHIVE_YEAR, DEFAULT_ACTIVE_YEAR],
  aniosArchivados: [LEGACY_ARCHIVE_YEAR],
  transicionDniHabilitada: true,
  transicionDniHasta: DEFAULT_TRANSICION_DNI_HASTA,
  updatedAt: new Date().toISOString()
};

export const DEFAULT_GESTIONES: Record<number, GestionEscolar> = {
  2026: {
    anio: 2026,
    nombre: 'Gestión Escolar 2026',
    denominacionOficial: 'Año de la Esperanza y el Fortalecimiento de la Democracia',
    estado: 'cerrada',
    soloLectura: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-12-31T23:59:59.000Z'
  },
  2027: {
    anio: 2027,
    nombre: 'Gestión Escolar 2027',
    denominacionOficial: 'Año Escolar 2027 — Norma Técnica MINEDU',
    estado: 'activa',
    soloLectura: false,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: new Date().toISOString()
  }
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection validation against test/connection per Firebase SDK standard
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

// =========================================================================
// Multi-Year Collection Path Resolver
// - Year 2026 uses root collections (preserving 100% of existing 2026 data intact)
// - Year 2027+ uses isolated subcollections under gestiones/{year}/...
// =========================================================================
export type YearScopedCollection =
  | 'docentes'
  | 'registros_aip'
  | 'registros_biblioteca'
  | 'fechas_especiales'
  | 'fichas_trayectoria'
  | 'trayectoria_aulas';

export function getYearCollectionPath(baseCollection: YearScopedCollection, year: number = DEFAULT_ACTIVE_YEAR): string {
  const safeYear = Number.isInteger(year) && year >= 2026 && year <= 2099 ? year : DEFAULT_ACTIVE_YEAR;
  if (safeYear === LEGACY_ARCHIVE_YEAR) {
    return baseCollection;
  }
  return `gestiones/${safeYear}/${baseCollection}`;
}

export function isEducacionFisicaEspecialidad(especialidad?: string): boolean {
  return /educaci[oó]n\s*f[ií]sica/i.test(especialidad || '');
}

// In-memory session credentials (NEVER stored in localStorage or sessionStorage)
let serverSessionToken: string | null = null;
let activeSessionActor: { uid: string; email: string } | null = null;

export function setActiveSessionContext(user: AuthUser | null, bearerToken?: string | null): void {
  if (!user) {
    serverSessionToken = null;
    activeSessionActor = null;
    return;
  }
  activeSessionActor = {
    uid: user.uid,
    email: user.email || `${user.uid}@iepm24009.local`
  };
  if (typeof bearerToken === 'string' && bearerToken.trim()) {
    serverSessionToken = bearerToken.trim();
  }
}

export function clearServerSessionToken(): void {
  serverSessionToken = null;
  activeSessionActor = null;
}

/**
 * Returns Authorization Bearer header with the active in-memory server session token
 * (or Firebase ID Token if present) for authenticating Express backend routes (/api/ai/*).
 */
export async function getAuthBearerHeaders(): Promise<Record<string, string>> {
  if (serverSessionToken) {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${serverSessionToken}`
    };
  }
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    };
  }
  throw new Error('Sesión expirada. Vuelva a iniciar sesión.');
}

// =========================================================================
// Server-Verified Admin Passcode Auth (Zero Email / Google Requirement)
// =========================================================================
export interface AdminAuthStatus {
  configured: boolean;
  mode: 'env' | 'stored' | 'unconfigured';
}

function buildAdminAuthUser(): AuthUser {
  return {
    uid: 'admin_pip',
    email: DEFAULT_ADMIN_EMAIL,
    displayName: 'Prof. Martin Herick Cahuana Mendoza',
    photoURL: null,
    role: 'admin',
    cargo: 'Profesor de Innovación Pedagógica - PIP / Administrador',
    especialidad: 'Profesor de Innovación Pedagógica - PIP',
    authMethod: 'admin_clave',
    loginAt: new Date().toISOString()
  };
}

/**
 * Detects static SPA hosts (e.g. Netlify) where Express /api/* routes do not exist
 * and return 404/405 or an HTML fallback instead of JSON.
 */
function isStaticHostApiMissing(resp: Response): boolean {
  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  return resp.status === 404 || resp.status === 405 || !contentType.includes('application/json');
}

export async function getAdminAuthStatus(): Promise<AdminAuthStatus> {
  try {
    const resp = await fetch('/api/auth/admin-status', { method: 'GET' });
    if (resp.ok && !isStaticHostApiMissing(resp)) {
      const data = (await resp.json()) as Partial<AdminAuthStatus>;
      if (
        typeof data.configured === 'boolean' &&
        (data.mode === 'env' || data.mode === 'stored' || data.mode === 'unconfigured')
      ) {
        return { configured: data.configured, mode: data.mode };
      }
    }
  } catch {
    // Fallback check against Firestore config doc on static hosting
  }

  try {
    const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
    if (snap.exists()) {
      const raw = snap.data() as Partial<SecurityConfig>;
      if (raw.updatedBy === ADMIN_PASS_KDF_TAG && raw.adminPassHash && raw.adminPassSalt) {
        return { configured: true, mode: 'stored' };
      }
    }
  } catch {
    // Ignore read error and let UI prompt setup/retry
  }

  return { configured: false, mode: 'unconfigured' };
}

export async function setupInitialAdminPassword(password: string): Promise<AuthResolutionResult> {
  const cleanPass = (password || '').trim();
  if (cleanPass.length < 6 || cleanPass.length > 128) {
    return {
      isAuthorized: false,
      rejectionReason: 'La clave de Administrador PIP debe tener entre 6 y 128 caracteres.'
    };
  }

  let useStaticFirestoreFallback = false;
  try {
    const resp = await fetch('/api/auth/admin-setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: cleanPass })
    });

    if (isStaticHostApiMissing(resp)) {
      useStaticFirestoreFallback = true;
    } else {
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        persisted?: boolean;
        adminPassHash?: string;
        adminPassSalt?: string;
        error?: string;
      };

      if (!resp.ok || !data.token) {
        return {
          isAuthorized: false,
          rejectionReason: data.error || 'No se pudo configurar la clave de Administrador PIP.'
        };
      }

      if (!data.persisted && data.adminPassHash && data.adminPassSalt) {
        try {
          const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
          const existing = snap.exists() ? (snap.data() as Partial<SecurityConfig>) : {};
          await saveSecurityConfigToFirebase({
            ...DEFAULT_SECURITY_CONFIG,
            ...existing,
            id: 'seguridad',
            adminEmail: existing.adminEmail || DEFAULT_ADMIN_EMAIL,
            adminPassHash: data.adminPassHash,
            adminPassSalt: data.adminPassSalt,
            updatedAt: new Date().toISOString(),
            updatedBy: ADMIN_PASS_KDF_TAG
          });
        } catch (e) {
          console.warn('Could not mirror admin hash to Firestore:', e);
        }
      }

      const authUser = buildAdminAuthUser();
      setActiveSessionContext(authUser, data.token);
      return {
        isAuthorized: true,
        authUser
      };
    }
  } catch {
    useStaticFirestoreFallback = true;
  }

  if (useStaticFirestoreFallback) {
    try {
      const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
      const existing = snap.exists() ? (snap.data() as Partial<SecurityConfig>) : {};
      if (
        existing.updatedBy === ADMIN_PASS_KDF_TAG &&
        existing.adminPassHash &&
        existing.adminPassSalt
      ) {
        return {
          isAuthorized: false,
          rejectionReason:
            'La clave de Administrador PIP ya fue configurada previamente. Ingrese con su clave.'
        };
      }

      const derived = await hashSecretPBKDF2(cleanPass);
      await saveSecurityConfigToFirebase({
        ...DEFAULT_SECURITY_CONFIG,
        ...existing,
        id: 'seguridad',
        adminEmail: existing.adminEmail || DEFAULT_ADMIN_EMAIL,
        adminPassHash: derived.hashHex,
        adminPassSalt: derived.saltHex,
        updatedAt: new Date().toISOString(),
        updatedBy: ADMIN_PASS_KDF_TAG
      });

      const authUser = buildAdminAuthUser();
      setActiveSessionContext(authUser, null);
      return {
        isAuthorized: true,
        authUser
      };
    } catch {
      return {
        isAuthorized: false,
        rejectionReason: 'No se pudo guardar la nueva clave de Administrador PIP en la base de datos.'
      };
    }
  }

  return {
    isAuthorized: false,
    rejectionReason: 'Error de conexión al configurar la clave de Administrador.'
  };
}

export async function authenticateAdminWithPassword(password: string): Promise<AuthResolutionResult> {
  const cleanPass = (password || '').trim();
  if (!cleanPass) {
    return {
      isAuthorized: false,
      rejectionReason: 'Ingrese su clave de Administrador PIP.'
    };
  }

  let useStaticFirestoreFallback = false;
  try {
    const resp = await fetch('/api/auth/admin-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: cleanPass })
    });

    if (isStaticHostApiMissing(resp)) {
      useStaticFirestoreFallback = true;
    } else {
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };

      if (!resp.ok || !data.token) {
        return {
          isAuthorized: false,
          rejectionReason: data.error || 'Clave de Administrador PIP incorrecta.'
        };
      }

      const authUser = buildAdminAuthUser();
      setActiveSessionContext(authUser, data.token);
      return {
        isAuthorized: true,
        authUser
      };
    }
  } catch {
    useStaticFirestoreFallback = true;
  }

  if (useStaticFirestoreFallback) {
    try {
      const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
      if (!snap.exists()) {
        return {
          isAuthorized: false,
          rejectionReason:
            'Aún no se ha configurado la clave de Administrador PIP. Recargue la página para crearla.'
        };
      }
      const raw = snap.data() as Partial<SecurityConfig>;
      if (raw.updatedBy !== ADMIN_PASS_KDF_TAG || !raw.adminPassHash || !raw.adminPassSalt) {
        return {
          isAuthorized: false,
          rejectionReason:
            'Las credenciales fueron restablecidas. Recargue la página para crear su nueva clave de Administrador PIP.'
        };
      }

      const isValid = await verifySecretPBKDF2(cleanPass, raw.adminPassHash, raw.adminPassSalt);
      if (!isValid) {
        return {
          isAuthorized: false,
          rejectionReason: 'Clave de Administrador PIP incorrecta.'
        };
      }

      const authUser = buildAdminAuthUser();
      setActiveSessionContext(authUser, null);
      return {
        isAuthorized: true,
        authUser
      };
    } catch {
      return {
        isAuthorized: false,
        rejectionReason: 'No se pudo verificar su clave en la base de datos. Intente nuevamente.'
      };
    }
  }

  return {
    isAuthorized: false,
    rejectionReason: 'No se pudo conectar con el servidor para verificar su clave. Intente nuevamente.'
  };
}

export async function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string; adminPassHash?: string; adminPassSalt?: string }> {
  const cleanCurrent = (currentPassword || '').trim();
  const cleanNew = (newPassword || '').trim();
  if (cleanNew.length < 6 || cleanNew.length > 128) {
    return {
      ok: false,
      error: 'La nueva clave debe tener entre 6 y 128 caracteres.'
    };
  }

  let useStaticFirestoreFallback = false;
  try {
    const headers = await getAuthBearerHeaders();
    const resp = await fetch('/api/auth/admin-change-password', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        currentPassword: cleanCurrent,
        newPassword: cleanNew
      })
    });

    if (isStaticHostApiMissing(resp)) {
      useStaticFirestoreFallback = true;
    } else {
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        persisted?: boolean;
        adminPassHash?: string;
        adminPassSalt?: string;
        error?: string;
      };

      if (!resp.ok || !data.ok) {
        return {
          ok: false,
          error: data.error || 'No se pudo actualizar la clave de Administrador PIP.'
        };
      }

      if (!data.persisted && data.adminPassHash && data.adminPassSalt) {
        try {
          const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
          const existing = snap.exists() ? (snap.data() as Partial<SecurityConfig>) : {};
          await saveSecurityConfigToFirebase({
            ...DEFAULT_SECURITY_CONFIG,
            ...existing,
            id: 'seguridad',
            adminEmail: existing.adminEmail || DEFAULT_ADMIN_EMAIL,
            adminPassHash: data.adminPassHash,
            adminPassSalt: data.adminPassSalt,
            updatedAt: new Date().toISOString(),
            updatedBy: ADMIN_PASS_KDF_TAG
          });
        } catch (e) {
          console.warn('Could not mirror rotated admin hash to Firestore:', e);
        }
      }

      return {
        ok: true,
        adminPassHash: data.adminPassHash,
        adminPassSalt: data.adminPassSalt
      };
    }
  } catch {
    useStaticFirestoreFallback = true;
  }

  if (useStaticFirestoreFallback) {
    try {
      const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
      const existing = snap.exists() ? (snap.data() as Partial<SecurityConfig>) : {};
      if (
        existing.updatedBy === ADMIN_PASS_KDF_TAG &&
        existing.adminPassHash &&
        existing.adminPassSalt
      ) {
        const matches = await verifySecretPBKDF2(
          cleanCurrent,
          existing.adminPassHash,
          existing.adminPassSalt
        );
        if (!matches) {
          return {
            ok: false,
            error: 'La clave actual de Administrador PIP es incorrecta.'
          };
        }
      }

      const derived = await hashSecretPBKDF2(cleanNew);
      await saveSecurityConfigToFirebase({
        ...DEFAULT_SECURITY_CONFIG,
        ...existing,
        id: 'seguridad',
        adminEmail: existing.adminEmail || DEFAULT_ADMIN_EMAIL,
        adminPassHash: derived.hashHex,
        adminPassSalt: derived.saltHex,
        updatedAt: new Date().toISOString(),
        updatedBy: ADMIN_PASS_KDF_TAG
      });

      return {
        ok: true,
        adminPassHash: derived.hashHex,
        adminPassSalt: derived.saltHex
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'No se pudo actualizar la clave en Firestore.'
      };
    }
  }

  return {
    ok: false,
    error: 'No se pudo actualizar la clave de Administrador PIP.'
  };
}

export async function resetAdminPasswordWithOwnerVerification(
  newPassword: string
): Promise<AuthResolutionResult> {
  const cleanPass = (newPassword || '').trim();
  if (cleanPass.length < 6 || cleanPass.length > 128) {
    return {
      isAuthorized: false,
      rejectionReason: 'La nueva clave de Administrador PIP debe tener entre 6 y 128 caracteres.'
    };
  }

  let idToken = '';
  let signedInUser: FirebaseUser | null = null;
  try {
    googleProvider.setCustomParameters({
      prompt: 'select_account',
      login_hint: DEFAULT_ADMIN_EMAIL
    });
    const result = await signInWithPopup(auth, googleProvider);
    signedInUser = result.user;
    idToken = await result.user.getIdToken(true);
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return {
        isAuthorized: false,
        rejectionReason: 'Verificación cancelada. Complete el inicio con su cuenta propietaria para guardar la nueva clave.'
      };
    }
    if (code === 'auth/popup-blocked') {
      return {
        isAuthorized: false,
        rejectionReason:
          'El navegador bloqueó la ventana de verificación. Permita ventanas emergentes o defina el secreto ADMIN_PASSCODE en Settings → Secrets.'
      };
    }
    if (code === 'auth/unauthorized-domain') {
      return {
        isAuthorized: false,
        rejectionReason:
          'Este dominio externo aún no está autorizado en Firebase Authentication (Authorized domains). Agregue el dominio en Firebase Console para usar la verificación con Google.'
      };
    }
    return {
      isAuthorized: false,
      rejectionReason:
        'No se pudo abrir la verificación de propietario. Si está en una vista previa sin popups, puede definir ADMIN_PASSCODE en Settings → Secrets.'
    };
  }

  let useStaticFirestoreFallback = false;
  try {
    const resp = await fetch('/api/auth/admin-reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({ newPassword: cleanPass })
    });

    if (isStaticHostApiMissing(resp)) {
      useStaticFirestoreFallback = true;
    } else {
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        persisted?: boolean;
        adminPassHash?: string;
        adminPassSalt?: string;
        error?: string;
      };

      if (!resp.ok || !data.token) {
        await fbSignOut(auth).catch(() => undefined);
        return {
          isAuthorized: false,
          rejectionReason:
            data.error || 'No se pudo restablecer la clave de Administrador PIP.'
        };
      }

      if (!data.persisted && data.adminPassHash && data.adminPassSalt) {
        try {
          const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
          const existing = snap.exists() ? (snap.data() as Partial<SecurityConfig>) : {};
          await saveSecurityConfigToFirebase({
            ...DEFAULT_SECURITY_CONFIG,
            ...existing,
            id: 'seguridad',
            adminEmail: existing.adminEmail || DEFAULT_ADMIN_EMAIL,
            adminPassHash: data.adminPassHash,
            adminPassSalt: data.adminPassSalt,
            updatedAt: new Date().toISOString(),
            updatedBy: ADMIN_PASS_KDF_TAG
          });
        } catch (e) {
          console.warn('Could not mirror reset admin hash to Firestore:', e);
        }
      }

      await fbSignOut(auth).catch(() => undefined);

      const authUser = buildAdminAuthUser();
      setActiveSessionContext(authUser, data.token);
      return {
        isAuthorized: true,
        authUser
      };
    }
  } catch {
    useStaticFirestoreFallback = true;
  }

  if (useStaticFirestoreFallback) {
    try {
      const snap = await getDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID));
      const existing = snap.exists() ? (snap.data() as Partial<SecurityConfig>) : {};
      const allowedOwnerEmail = normalizeEmailKey(existing.adminEmail || DEFAULT_ADMIN_EMAIL);
      const signedInEmail = normalizeEmailKey(signedInUser?.email || '');

      if (!signedInUser?.emailVerified || signedInEmail !== allowedOwnerEmail) {
        await fbSignOut(auth).catch(() => undefined);
        return {
          isAuthorized: false,
          rejectionReason:
            'La cuenta seleccionada no corresponde al propietario Administrador PIP autorizado para restablecer la clave.'
        };
      }

      const derived = await hashSecretPBKDF2(cleanPass);
      await saveSecurityConfigToFirebase({
        ...DEFAULT_SECURITY_CONFIG,
        ...existing,
        id: 'seguridad',
        adminEmail: existing.adminEmail || DEFAULT_ADMIN_EMAIL,
        adminPassHash: derived.hashHex,
        adminPassSalt: derived.saltHex,
        updatedAt: new Date().toISOString(),
        updatedBy: ADMIN_PASS_KDF_TAG
      });

      await fbSignOut(auth).catch(() => undefined);

      const authUser = buildAdminAuthUser();
      setActiveSessionContext(authUser, null);
      return {
        isAuthorized: true,
        authUser
      };
    } catch {
      await fbSignOut(auth).catch(() => undefined);
      return {
        isAuthorized: false,
        rejectionReason: 'No se pudo guardar la nueva clave de Administrador PIP.'
      };
    }
  }

  await fbSignOut(auth).catch(() => undefined);
  return {
    isAuthorized: false,
    rejectionReason: 'Error de conexión al restablecer la clave de Administrador PIP.'
  };
}

// =========================================================================
// Firebase Auth (Google Sign-In Only — Cryptographically Verified)
// =========================================================================
export async function signInWithGoogle(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await fbSignOut(auth);
}

export interface AuthResolutionResult {
  isAuthorized: boolean;
  authUser?: AuthUser;
  canRequestAccess?: boolean;
  rejectionReason?: string;
}

/**
 * Resolves a Firebase-authenticated user's verified role from Firestore without
 * reading any unauthorized PII or relying on client-side storage.
 */
export async function resolveFirebaseAuthorization(
  fbUser: FirebaseUser,
  selectedYear: number = DEFAULT_ACTIVE_YEAR
): Promise<AuthResolutionResult> {
  const email = normalizeEmailKey(fbUser.email || '');

  if (!email || !fbUser.emailVerified) {
    return {
      isAuthorized: false,
      canRequestAccess: false,
      rejectionReason: 'Su cuenta de Google debe tener un correo electrónico verificado para ingresar a la plataforma.'
    };
  }

  // 1. Bootstrap Super Admin (verified server-side in firestore.rules)
  if (email === DEFAULT_ADMIN_EMAIL.toLowerCase()) {
    return {
      isAuthorized: true,
      authUser: {
        uid: fbUser.uid,
        email,
        displayName: fbUser.displayName || 'Prof. Martin Herick Cahuana Mendoza',
        photoURL: fbUser.photoURL || null,
        role: 'admin',
        cargo: 'Profesor de Innovación Pedagógica - PIP / Administrador',
        especialidad: 'Profesor de Innovación Pedagógica - PIP',
        authMethod: 'google',
        loginAt: new Date().toISOString()
      }
    };
  }

  // 2. Look up ONLY the caller's own /accesos_autorizados/{email} doc (zero collection scan)
  try {
    const accessSnap = await getDoc(doc(db, 'accesos_autorizados', email));
    if (!accessSnap.exists()) {
      return {
        isAuthorized: false,
        canRequestAccess: true,
        rejectionReason: `La cuenta (${email}) aún no está vinculada al padrón autorizado de la I.E.P.M. N° 24009. Puede enviar una solicitud al Administrador PIP para activar su acceso.`
      };
    }

    const access = accessSnap.data() as AccesoAutorizado;
    if (!access.activo) {
      return {
        isAuthorized: false,
        canRequestAccess: false,
        rejectionReason: `El acceso para la cuenta (${email}) se encuentra temporalmente suspendido por la administración.`
      };
    }

    if (access.role === 'admin' || access.role === 'directivo') {
      return {
        isAuthorized: true,
        authUser: {
          uid: fbUser.uid,
          email,
          displayName: access.docenteNombre || fbUser.displayName || email.split('@')[0],
          photoURL: fbUser.photoURL || null,
          role: access.role,
          dni: access.docenteDni || undefined,
          cargo: access.role === 'admin' ? 'Administrador PIP' : 'Personal Directivo Autorizado',
          authMethod: 'google',
          loginAt: new Date().toISOString()
        }
      };
    }

    // 3. Role === 'docente': fetch ONLY this teacher's own record (if linked by DNI)
    let docenteRecord: Docente | null = null;
    if (access.docenteDni && /^[0-9]{8}$/.test(access.docenteDni)) {
      try {
        const yearDocSnap = await getDoc(
          doc(db, getYearCollectionPath('docentes', selectedYear), access.docenteDni)
        );
        if (yearDocSnap.exists()) {
          docenteRecord = yearDocSnap.data() as Docente;
        } else if (selectedYear !== LEGACY_ARCHIVE_YEAR) {
          const legacySnap = await getDoc(
            doc(db, getYearCollectionPath('docentes', LEGACY_ARCHIVE_YEAR), access.docenteDni)
          );
          if (legacySnap.exists()) {
            docenteRecord = legacySnap.data() as Docente;
          }
        }
      } catch {
        // Teacher record may not exist in the selected year yet; still allow authenticated access with access doc info
      }
    }

    const isEf = Boolean(
      access.isEducacionFisica || isEducacionFisicaEspecialidad(docenteRecord?.especialidad)
    );

    return {
      isAuthorized: true,
      authUser: {
        uid: fbUser.uid,
        email,
        displayName: docenteRecord?.apellidosNombres || access.docenteNombre || fbUser.displayName || email.split('@')[0],
        photoURL: fbUser.photoURL || null,
        role: 'docente',
        dni: docenteRecord?.dni || access.docenteDni || undefined,
        cargo: docenteRecord
          ? `Docente (${docenteRecord.grado} "${docenteRecord.seccion}")`
          : 'Docente Autorizado I.E. 24009',
        especialidad: docenteRecord?.especialidad || (isEf ? 'Educación Física' : 'Educación Primaria'),
        grado: docenteRecord?.grado,
        seccion: docenteRecord?.seccion,
        isEducacionFisica: isEf,
        authMethod: 'google',
        loginAt: new Date().toISOString()
      }
    };
  } catch (err) {
    console.error('Error verifying Google authorization:', err);
    return {
      isAuthorized: false,
      canRequestAccess: true,
      rejectionReason: 'No se pudo verificar sus permisos en este momento. Intente nuevamente o contacte al Administrador PIP.'
    };
  }
}

// =========================================================================
// Temporary Teacher Transition Login (DNI + Celular until Jan 15, 2027)
// - Enforced both client-side and server-side (firestore.rules cutoff & flag)
// - Single-document lookup by exact 8-digit DNI (zero directory listing)
// - Admin/Directivo remain strictly Google-verified
// =========================================================================
function getTodayPeruIsoDate(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to local ISO date
  }
  return new Date().toISOString().slice(0, 10);
}

function normalizePeruPhone(raw: string): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('519')) {
    digits = digits.slice(2);
  }
  return digits;
}

function constantTimeEqualDigits(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isTransitionLoginCurrentlyActive(config: GestionActivaConfig): boolean {
  if (config.transicionDniHabilitada === false) return false;
  const configuredHasta =
    typeof config.transicionDniHasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(config.transicionDniHasta)
      ? config.transicionDniHasta
      : DEFAULT_TRANSICION_DNI_HASTA;
  // Never exceed the hard server-side Firestore cutoff date (2027-01-15)
  const effectiveCutoff =
    configuredHasta <= DEFAULT_TRANSICION_DNI_HASTA ? configuredHasta : DEFAULT_TRANSICION_DNI_HASTA;
  return getTodayPeruIsoDate() <= effectiveCutoff;
}

export async function getGestionActivaOnce(): Promise<GestionActivaConfig> {
  try {
    const snap = await getDoc(doc(db, CONFIG_COLL, GESTION_ACTIVA_DOC_ID));
    if (snap.exists()) {
      const raw = snap.data() as Partial<GestionActivaConfig>;
      const disponibles =
        Array.isArray(raw.aniosDisponibles) && raw.aniosDisponibles.length > 0
          ? Array.from(new Set([...raw.aniosDisponibles, LEGACY_ARCHIVE_YEAR, DEFAULT_ACTIVE_YEAR])).sort(
              (a, b) => b - a
            )
          : [DEFAULT_ACTIVE_YEAR, LEGACY_ARCHIVE_YEAR];
      const archivados = Array.isArray(raw.aniosArchivados) ? raw.aniosArchivados : [LEGACY_ARCHIVE_YEAR];
      return {
        id: 'gestion_activa',
        anioActivo: typeof raw.anioActivo === 'number' ? raw.anioActivo : DEFAULT_ACTIVE_YEAR,
        aniosDisponibles: disponibles,
        aniosArchivados: archivados,
        transicionDniHabilitada: raw.transicionDniHabilitada !== false,
        transicionDniHasta:
          typeof raw.transicionDniHasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.transicionDniHasta)
            ? raw.transicionDniHasta
            : DEFAULT_TRANSICION_DNI_HASTA,
        updatedAt: raw.updatedAt || new Date().toISOString(),
        updatedBy: raw.updatedBy
      };
    }
  } catch {
    // If deadline passed or offline, default safely based on current date
  }
  return DEFAULT_GESTION_ACTIVA;
}

export async function authenticateDocenteWithDniCelular(
  dniRaw: string,
  celularRaw: string,
  targetYear: number = DEFAULT_ACTIVE_YEAR
): Promise<AuthResolutionResult> {
  const GENERIC_AUTH_ERROR =
    'DNI o número de celular incorrecto, o el docente no figura registrado en el padrón institucional.';

  const dni = (dniRaw || '').replace(/\D/g, '');
  const celular = normalizePeruPhone(celularRaw);

  if (!/^[0-9]{8}$/.test(dni) || !/^9[0-9]{8}$/.test(celular)) {
    return {
      isAuthorized: false,
      rejectionReason: GENERIC_AUTH_ERROR
    };
  }

  try {
    let docenteRecord: Docente | null = null;

    // 1. Check active year directory first (exact single-doc get — NEVER lists collection)
    try {
      const activeSnap = await getDoc(doc(db, getYearCollectionPath('docentes', targetYear), dni));
      if (activeSnap.exists()) {
        docenteRecord = activeSnap.data() as Docente;
      }
    } catch {
      // Continue to 2026 fallback
    }

    // 2. Fallback to 2026 directory for existing teachers not yet copied into 2027
    if (!docenteRecord && targetYear !== LEGACY_ARCHIVE_YEAR) {
      const legacySnap = await getDoc(doc(db, getYearCollectionPath('docentes', LEGACY_ARCHIVE_YEAR), dni));
      if (legacySnap.exists()) {
        docenteRecord = legacySnap.data() as Docente;
      }
    }

    if (!docenteRecord) {
      return {
        isAuthorized: false,
        rejectionReason: GENERIC_AUTH_ERROR
      };
    }

    const storedCelular = normalizePeruPhone(docenteRecord.celular || '');
    if (!/^9[0-9]{8}$/.test(storedCelular) || !constantTimeEqualDigits(celular, storedCelular)) {
      return {
        isAuthorized: false,
        rejectionReason: GENERIC_AUTH_ERROR
      };
    }

    const normalizedCorreo = docenteRecord.correo ? normalizeEmailKey(docenteRecord.correo) : '';
    if (normalizedCorreo === DEFAULT_ADMIN_EMAIL.toLowerCase()) {
      return {
        isAuthorized: false,
        rejectionReason:
          'Sus datos corresponden al Administrador PIP. Ingrese por la pestaña "Administrador PIP" con su clave de administrador para acceder con control total.'
      };
    }

    const isEf = isEducacionFisicaEspecialidad(docenteRecord.especialidad);
    const authUser: AuthUser = {
      uid: `dni_${docenteRecord.dni}`,
      email: docenteRecord.correo ? normalizeEmailKey(docenteRecord.correo) : null,
      displayName: docenteRecord.apellidosNombres,
      photoURL: null,
      role: 'docente',
      dni: docenteRecord.dni,
      cargo: `Docente (${docenteRecord.grado} "${docenteRecord.seccion}")`,
      especialidad: docenteRecord.especialidad || (isEf ? 'Educación Física' : 'Educación Primaria'),
      grado: docenteRecord.grado,
      seccion: docenteRecord.seccion,
      isEducacionFisica: isEf,
      authMethod: 'dni_transicion',
      loginAt: new Date().toISOString()
    };
    setActiveSessionContext(authUser);

    return {
      isAuthorized: true,
      authUser
    };
  } catch (err) {
    console.error('Error verifying DNI+Celular login:', err);
    return {
      isAuthorized: false,
      rejectionReason:
        'No se pudo verificar sus credenciales en este momento. Intente nuevamente.'
    };
  }
}

// =========================================================================
// Security Access Management (Admin RBAC, Requests & Immutable Audit Log)
// =========================================================================
const ACCESOS_COLL = 'accesos_autorizados';
const SOLICITUDES_COLL = 'solicitudes_acceso';
const AUDITORIA_COLL = 'auditoria_seguridad';
const CONFIG_COLL = 'configuracion_sistema';
const SECURITY_DOC_ID = 'seguridad';
const GESTION_ACTIVA_DOC_ID = 'gestion_activa';
const GESTIONES_COLL = 'gestiones';

export function subscribeAccesosAutorizados(
  onUpdate: (list: AccesoAutorizado[]) => void,
  onError?: (error: Error) => void
) {
  const q = query(collection(db, ACCESOS_COLL), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AccesoAutorizado[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as AccesoAutorizado);
      });
      list.sort((a, b) => a.email.localeCompare(b.email));
      onUpdate(list);
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function saveAccesoAutorizado(acceso: AccesoAutorizado): Promise<void> {
  const emailKey = normalizeEmailKey(acceso.email);
  if (!isValidEmailFormat(emailKey)) {
    throw new Error('Correo electrónico inválido para autorización.');
  }
  const clean: AccesoAutorizado = {
    email: emailKey,
    role: acceso.role,
    docenteDni: acceso.docenteDni && /^[0-9]{8}$/.test(acceso.docenteDni) ? acceso.docenteDni : '',
    docenteNombre: sanitizeBoundedText(acceso.docenteNombre || '', 140),
    isEducacionFisica: Boolean(acceso.isEducacionFisica),
    activo: Boolean(acceso.activo),
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeEmailKey(auth.currentUser?.email || DEFAULT_ADMIN_EMAIL)
  };
  const path = `${ACCESOS_COLL}/${emailKey}`;
  try {
    await setDoc(doc(db, ACCESOS_COLL, emailKey), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAccesoAutorizado(email: string): Promise<void> {
  const emailKey = normalizeEmailKey(email);
  const path = `${ACCESOS_COLL}/${emailKey}`;
  try {
    await deleteDoc(doc(db, ACCESOS_COLL, emailKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Automatically links a teacher's Gmail address into /accesos_autorizados so they can
 * authenticate securely via Google Sign-In.
 */
export async function syncDocenteAccessRecord(docente: Docente): Promise<void> {
  const emailKey = normalizeEmailKey(docente.correo || '');
  if (!isValidEmailFormat(emailKey)) return;
  if (emailKey === DEFAULT_ADMIN_EMAIL.toLowerCase()) return;

  await saveAccesoAutorizado({
    email: emailKey,
    role: 'docente',
    docenteDni: docente.dni,
    docenteNombre: docente.apellidosNombres,
    isEducacionFisica: isEducacionFisicaEspecialidad(docente.especialidad),
    activo: true,
    updatedAt: new Date().toISOString()
  });
}

export function subscribeSolicitudesAcceso(
  onUpdate: (list: SolicitudAcceso[]) => void,
  onError?: (error: Error) => void
) {
  const q = query(collection(db, SOLICITUDES_COLL), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SolicitudAcceso[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as SolicitudAcceso);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function submitSolicitudAcceso(
  fbUser: FirebaseUser,
  dniSolicitado?: string,
  mensaje?: string
): Promise<void> {
  const email = normalizeEmailKey(fbUser.email || '');
  const cleanDni = (dniSolicitado || '').replace(/\D/g, '').slice(0, 8);
  const solicitud: SolicitudAcceso = {
    uid: fbUser.uid,
    email,
    displayName: sanitizeBoundedText(fbUser.displayName || email.split('@')[0], 140),
    photoURL: fbUser.photoURL ? sanitizeBoundedText(fbUser.photoURL, 500) : '',
    dniSolicitado: cleanDni,
    mensaje: sanitizeBoundedText(mensaje || 'Solicito activación de acceso institucional.', 300),
    estado: 'pendiente',
    createdAt: new Date().toISOString()
  };
  const path = `${SOLICITUDES_COLL}/${fbUser.uid}`;
  try {
    await setDoc(doc(db, SOLICITUDES_COLL, fbUser.uid), solicitud);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function reviewSolicitudAcceso(
  uid: string,
  estado: 'aprobada' | 'rechazada'
): Promise<void> {
  const path = `${SOLICITUDES_COLL}/${uid}`;
  try {
    await updateDoc(doc(db, SOLICITUDES_COLL, uid), {
      estado,
      reviewedAt: new Date().toISOString(),
      reviewedBy: normalizeEmailKey(auth.currentUser?.email || DEFAULT_ADMIN_EMAIL)
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSolicitudAcceso(uid: string): Promise<void> {
  const path = `${SOLICITUDES_COLL}/${uid}`;
  try {
    await deleteDoc(doc(db, SOLICITUDES_COLL, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Append-only security & administrative audit logger.
 * Best-effort: never blocks primary workflow if audit write fails.
 */
export async function recordAuditEvent(params: {
  eventType: AuditEventType;
  actorRole: string;
  targetPath: string;
  details: string;
  anioGestion: number;
  actorUid?: string;
  actorEmail?: string;
}): Promise<void> {
  const fbUser = auth.currentUser;
  const resolvedUid = sanitizeBoundedText(
    params.actorUid || activeSessionActor?.uid || fbUser?.uid || 'admin_pip',
    128
  );
  const resolvedEmail = sanitizeBoundedText(
    params.actorEmail || activeSessionActor?.email || fbUser?.email || DEFAULT_ADMIN_EMAIL,
    120
  );

  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const entry: AuditLogEntry = {
    id,
    eventType: params.eventType,
    actorUid: resolvedUid.length >= 2 ? resolvedUid : 'admin_pip',
    actorEmail: resolvedEmail,
    actorRole: sanitizeBoundedText(params.actorRole || 'admin', 30),
    targetPath: sanitizeBoundedText(params.targetPath, 180),
    details: sanitizeBoundedText(params.details, 350),
    anioGestion: params.anioGestion,
    createdAt: new Date().toISOString()
  };

  try {
    await setDoc(doc(db, AUDITORIA_COLL, id), entry);
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

export function subscribeAuditLogs(
  onUpdate: (logs: AuditLogEntry[]) => void,
  onError?: (error: Error) => void
) {
  const q = query(collection(db, AUDITORIA_COLL), orderBy('createdAt', 'desc'), limit(120));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AuditLogEntry[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as AuditLogEntry);
      });
      onUpdate(list);
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

// =========================================================================
// Security Config (Admin-only) & Active School Year Config (Staff-readable)
// =========================================================================
export function subscribeSecurityConfig(
  onUpdate: (config: SecurityConfig) => void,
  onError?: (error: Error) => void
) {
  return onSnapshot(
    doc(db, CONFIG_COLL, SECURITY_DOC_ID),
    (snapshot) => {
      if (snapshot.exists()) {
        const raw = snapshot.data() as Partial<SecurityConfig>;
        onUpdate({
          id: 'seguridad',
          adminEmail: raw.adminEmail || DEFAULT_ADMIN_EMAIL,
          adminPassHash: raw.adminPassHash,
          adminPassSalt: raw.adminPassSalt,
          sessionTimeoutMinutes:
            typeof raw.sessionTimeoutMinutes === 'number' ? raw.sessionTimeoutMinutes : 30,
          requireSecondaryPinForArchiveUnlock: Boolean(raw.requireSecondaryPinForArchiveUnlock),
          secondaryPinHash: raw.secondaryPinHash,
          secondaryPinSalt: raw.secondaryPinSalt,
          updatedAt: raw.updatedAt || new Date().toISOString(),
          updatedBy: raw.updatedBy
        });
      } else {
        onUpdate(DEFAULT_SECURITY_CONFIG);
      }
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function saveSecurityConfigToFirebase(config: SecurityConfig): Promise<void> {
  const path = `${CONFIG_COLL}/${SECURITY_DOC_ID}`;
  const hasScryptAdminCreds =
    Boolean(config.adminPassHash && config.adminPassSalt) &&
    config.updatedBy === ADMIN_PASS_KDF_TAG;
  const clean: SecurityConfig = {
    id: 'seguridad',
    adminEmail: normalizeEmailKey(config.adminEmail || DEFAULT_ADMIN_EMAIL),
    sessionTimeoutMinutes: Math.max(0, Math.min(480, Math.round(Number(config.sessionTimeoutMinutes) || 0))),
    requireSecondaryPinForArchiveUnlock: Boolean(config.requireSecondaryPinForArchiveUnlock),
    updatedAt: new Date().toISOString(),
    updatedBy: hasScryptAdminCreds
      ? ADMIN_PASS_KDF_TAG
      : sanitizeBoundedText(activeSessionActor?.uid || auth.currentUser?.email || 'admin_pip', 120)
  };
  if (config.adminPassHash && config.adminPassSalt) {
    clean.adminPassHash = config.adminPassHash;
    clean.adminPassSalt = config.adminPassSalt;
  }
  if (config.secondaryPinHash && config.secondaryPinSalt) {
    clean.secondaryPinHash = config.secondaryPinHash;
    clean.secondaryPinSalt = config.secondaryPinSalt;
  }
  try {
    await setDoc(doc(db, CONFIG_COLL, SECURITY_DOC_ID), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeGestionActiva(
  onUpdate: (config: GestionActivaConfig) => void,
  onError?: (error: Error) => void
) {
  return onSnapshot(
    doc(db, CONFIG_COLL, GESTION_ACTIVA_DOC_ID),
    (snapshot) => {
      if (snapshot.exists()) {
        const raw = snapshot.data() as Partial<GestionActivaConfig>;
        const disponibles = Array.isArray(raw.aniosDisponibles) && raw.aniosDisponibles.length > 0
          ? Array.from(new Set([...raw.aniosDisponibles, LEGACY_ARCHIVE_YEAR, DEFAULT_ACTIVE_YEAR])).sort((a, b) => b - a)
          : [DEFAULT_ACTIVE_YEAR, LEGACY_ARCHIVE_YEAR];
        const archivados = Array.isArray(raw.aniosArchivados)
          ? raw.aniosArchivados
          : [LEGACY_ARCHIVE_YEAR];
        onUpdate({
          id: 'gestion_activa',
          anioActivo: typeof raw.anioActivo === 'number' ? raw.anioActivo : DEFAULT_ACTIVE_YEAR,
          aniosDisponibles: disponibles,
          aniosArchivados: archivados,
          transicionDniHabilitada: raw.transicionDniHabilitada !== false,
          transicionDniHasta:
            typeof raw.transicionDniHasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.transicionDniHasta)
              ? raw.transicionDniHasta
              : DEFAULT_TRANSICION_DNI_HASTA,
          updatedAt: raw.updatedAt || new Date().toISOString(),
          updatedBy: raw.updatedBy
        });
      } else {
        onUpdate(DEFAULT_GESTION_ACTIVA);
      }
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function saveGestionActivaToFirebase(config: GestionActivaConfig): Promise<void> {
  const path = `${CONFIG_COLL}/${GESTION_ACTIVA_DOC_ID}`;
  const rawHasta =
    typeof config.transicionDniHasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(config.transicionDniHasta)
      ? config.transicionDniHasta
      : DEFAULT_TRANSICION_DNI_HASTA;
  const boundedHasta = rawHasta <= DEFAULT_TRANSICION_DNI_HASTA ? rawHasta : DEFAULT_TRANSICION_DNI_HASTA;

  const clean: GestionActivaConfig = {
    id: 'gestion_activa',
    anioActivo: config.anioActivo,
    aniosDisponibles: Array.from(new Set(config.aniosDisponibles)).sort((a, b) => b - a).slice(0, 20),
    aniosArchivados: Array.from(new Set(config.aniosArchivados)).sort((a, b) => b - a).slice(0, 20),
    transicionDniHabilitada: config.transicionDniHabilitada !== false,
    transicionDniHasta: boundedHasta,
    updatedAt: new Date().toISOString(),
    updatedBy: normalizeEmailKey(auth.currentUser?.email || DEFAULT_ADMIN_EMAIL)
  };
  try {
    await setDoc(doc(db, CONFIG_COLL, GESTION_ACTIVA_DOC_ID), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeGestiones(
  onUpdate: (gestiones: Record<number, GestionEscolar>) => void,
  onError?: (error: Error) => void
) {
  const q = query(collection(db, GESTIONES_COLL), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<number, GestionEscolar> = { ...DEFAULT_GESTIONES };
      snapshot.forEach((docSnap) => {
        const g = docSnap.data() as GestionEscolar;
        if (typeof g.anio === 'number') {
          map[g.anio] = g;
        }
      });
      onUpdate(map);
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function saveGestionEscolarToFirebase(gestion: GestionEscolar): Promise<void> {
  const yearId = String(gestion.anio);
  const path = `${GESTIONES_COLL}/${yearId}`;
  const clean: GestionEscolar = {
    anio: gestion.anio,
    nombre: sanitizeBoundedText(gestion.nombre, 100),
    denominacionOficial: sanitizeBoundedText(gestion.denominacionOficial, 220),
    estado: gestion.estado,
    soloLectura: Boolean(gestion.soloLectura),
    createdAt: gestion.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  try {
    await setDoc(doc(db, GESTIONES_COLL, yearId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// Year-Scoped: Teachers Collection (docentes / gestiones/{year}/docentes)
// =========================================================================
export async function getDocentesOnce(year: number = DEFAULT_ACTIVE_YEAR): Promise<Docente[]> {
  const collPath = getYearCollectionPath('docentes', year);
  try {
    const querySnapshot = await getDocs(query(collection(db, collPath), limit(500)));
    const list: Docente[] = [];
    querySnapshot.forEach((docSnap) => {
      list.push(docSnap.data() as Docente);
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collPath);
  }
}

export function subscribeDocentes(
  onUpdate: (docentes: Docente[]) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR
) {
  const collPath = getYearCollectionPath('docentes', year);
  return onSnapshot(
    query(collection(db, collPath), limit(500)),
    (snapshot) => {
      const list: Docente[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as Docente);
      });
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collPath);
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

/**
 * PII-isolated listener for a signed-in Docente reading ONLY their own teacher profile.
 */
export function subscribeOwnDocente(
  dni: string,
  onUpdate: (docente: Docente | null) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR
) {
  const collPath = getYearCollectionPath('docentes', year);
  const path = `${collPath}/${dni}`;
  return onSnapshot(
    doc(db, collPath, dni),
    (snapshot) => {
      onUpdate(snapshot.exists() ? (snapshot.data() as Docente) : null);
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function saveDocenteToFirebase(
  docente: Docente,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('docentes', year);
  const path = `${collPath}/${docente.dni}`;
  const cleanDocente: Docente = {
    dni: docente.dni.trim(),
    apellidosNombres: sanitizeBoundedText(docente.apellidosNombres, 120),
    grado: sanitizeBoundedText(docente.grado, 40),
    seccion: sanitizeBoundedText(docente.seccion, 40),
    correo: sanitizeBoundedText(docente.correo, 100).toLowerCase(),
    celular: docente.celular.replace(/\D/g, '').slice(0, 9),
    fechaNacimiento: sanitizeBoundedText(docente.fechaNacimiento, 10),
    especialidad: sanitizeBoundedText(docente.especialidad, 100),
    ...(docente.condicion ? { condicion: docente.condicion } : {}),
    ...(docente.escala ? { escala: docente.escala } : {}),
    ...(typeof docente.jornadaLaboral === 'number' ? { jornadaLaboral: docente.jornadaLaboral } : {})
  };
  try {
    await setDoc(doc(db, collPath, cleanDocente.dni), cleanDocente);
    // Keep Google RBAC access record synced automatically for the teacher
    if (isValidEmailFormat(cleanDocente.correo)) {
      await syncDocenteAccessRecord(cleanDocente).catch((e) =>
        console.warn('Could not sync teacher access record:', e)
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDocenteFromFirebase(
  dni: string,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('docentes', year);
  const path = `${collPath}/${dni}`;
  try {
    await deleteDoc(doc(db, collPath, dni));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Explicit Admin-triggered action to copy selected real teachers from one school year
 * (e.g., 2026) to another (e.g., 2027). Never executed automatically.
 */
export async function copyDocentesToYear(
  docentesToCopy: Docente[],
  targetYear: number
): Promise<number> {
  let count = 0;
  for (const d of docentesToCopy) {
    await saveDocenteToFirebase(d, targetYear);
    count += 1;
  }
  return count;
}

// =========================================================================
// Year-Scoped: AIP Records (registros_aip / gestiones/{year}/registros_aip)
// =========================================================================
export function subscribeRegistrosAip(
  onUpdate: (registros: RegistroAip[]) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR,
  onlyDocenteDni?: string
) {
  const collPath = getYearCollectionPath('registros_aip', year);
  const q = onlyDocenteDni
    ? query(collection(db, collPath), where('docenteDni', '==', onlyDocenteDni), limit(500))
    : query(collection(db, collPath), limit(1000));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: RegistroAip[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as RegistroAip);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collPath);
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export async function saveRegistroAipToFirebase(
  registro: RegistroAip,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('registros_aip', year);
  const path = `${collPath}/${registro.id}`;
  try {
    await setDoc(doc(db, collPath, registro.id), registro);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRegistroAipFromFirebase(
  id: string,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('registros_aip', year);
  const path = `${collPath}/${id}`;
  try {
    await deleteDoc(doc(db, collPath, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// Year-Scoped: Biblioteca Escolar (registros_biblioteca)
// =========================================================================
export function subscribeRegistrosBiblioteca(
  onUpdate: (registros: RegistroBiblioteca[]) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR,
  onlyDocenteDni?: string
) {
  const collPath = getYearCollectionPath('registros_biblioteca', year);
  const q = onlyDocenteDni
    ? query(collection(db, collPath), where('docenteDni', '==', onlyDocenteDni), limit(500))
    : query(collection(db, collPath), limit(1000));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: RegistroBiblioteca[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as RegistroBiblioteca);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collPath);
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export async function saveRegistroBibliotecaToFirebase(
  registro: RegistroBiblioteca,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('registros_biblioteca', year);
  const path = `${collPath}/${registro.id}`;
  try {
    const cleanData = JSON.parse(JSON.stringify(registro));
    await setDoc(doc(db, collPath, registro.id), cleanData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRegistroBibliotecaFromFirebase(
  id: string,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('registros_biblioteca', year);
  const path = `${collPath}/${id}`;
  try {
    await deleteDoc(doc(db, collPath, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// Shared Global Inventory: Libros en Stock (persists across school years)
// =========================================================================
const LIBROS_STOCK_COLL = 'libros_stock';

export function subscribeLibrosStock(
  onUpdate: (libros: LibroStock[]) => void,
  onError?: (error: Error) => void
) {
  return onSnapshot(
    query(collection(db, LIBROS_STOCK_COLL), limit(1000)),
    (snapshot) => {
      const list: LibroStock[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as LibroStock);
      });
      list.sort((a, b) => (a.titulo || '').localeCompare(b.titulo || ''));
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, LIBROS_STOCK_COLL);
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export async function saveLibroStockToFirebase(libro: LibroStock): Promise<void> {
  const path = `${LIBROS_STOCK_COLL}/${libro.id}`;
  try {
    const cleanData = JSON.parse(JSON.stringify(libro));
    await setDoc(doc(db, LIBROS_STOCK_COLL, libro.id), cleanData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteLibroStockFromFirebase(id: string): Promise<void> {
  const path = `${LIBROS_STOCK_COLL}/${id}`;
  try {
    await deleteDoc(doc(db, LIBROS_STOCK_COLL, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export const INITIAL_BIBLIOTECA_RECORDS: RegistroBiblioteca[] = [];

// =========================================================================
// Year-Scoped: Fechas Especiales (fechas_especiales)
// =========================================================================
export function subscribeFechasEspeciales(
  onUpdate: (fechas: FechaEspecial[]) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR
) {
  const collPath = getYearCollectionPath('fechas_especiales', year);
  return onSnapshot(
    query(collection(db, collPath), limit(500)),
    (snapshot) => {
      const list: FechaEspecial[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as FechaEspecial);
      });
      list.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collPath);
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export async function saveFechaEspecialToFirebase(
  fecha: FechaEspecial,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('fechas_especiales', year);
  const path = `${collPath}/${fecha.id}`;
  try {
    const cleanData = JSON.parse(JSON.stringify(fecha));
    await setDoc(doc(db, collPath, fecha.id), cleanData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteFechaEspecialFromFirebase(
  id: string,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('fechas_especiales', year);
  const path = `${collPath}/${id}`;
  try {
    await deleteDoc(doc(db, collPath, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// Year-Scoped: Ficha de Trayectoria Educativa (Anexo N.° 3)
// =========================================================================
export function subscribeAllFichasTrayectoria(
  onUpdate: (fichas: FichaTrayectoriaDoc[]) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR
) {
  const collPath = getYearCollectionPath('fichas_trayectoria', year);
  return onSnapshot(
    query(collection(db, collPath), limit(1500)),
    (snapshot) => {
      const list: FichaTrayectoriaDoc[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as FichaTrayectoriaDoc);
      });
      list.sort((a, b) => (a.nombres || '').localeCompare(b.nombres || '', 'es'));
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collPath);
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export function subscribeFichasTrayectoriaByDocente(
  docenteDni: string,
  onUpdate: (fichas: FichaTrayectoriaDoc[]) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR
) {
  const collPath = getYearCollectionPath('fichas_trayectoria', year);
  const q = query(
    collection(db, collPath),
    where('docenteDni', '==', docenteDni),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: FichaTrayectoriaDoc[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as FichaTrayectoriaDoc);
      });
      list.sort((a, b) => (a.nombres || '').localeCompare(b.nombres || '', 'es'));
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `${collPath}?docenteDni=${docenteDni}`);
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function saveFichaTrayectoriaToFirebase(
  ficha: FichaTrayectoriaDoc,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('fichas_trayectoria', year);
  const path = `${collPath}/${ficha.id}`;
  try {
    const cleanData = JSON.parse(JSON.stringify(ficha));
    await setDoc(doc(db, collPath, ficha.id), cleanData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function patchFichaTrayectoriaAreaToFirebase(
  fichaId: string,
  areaId: string,
  areaData: Record<string, unknown>,
  porcentajeAvance: number,
  updatedAt: string,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('fichas_trayectoria', year);
  const path = `${collPath}/${fichaId}`;
  try {
    const cleanArea = JSON.parse(JSON.stringify(areaData));
    await updateDoc(doc(db, collPath, fichaId), {
      [`fichaData.areas.${areaId}`]: cleanArea,
      'fichaData.actualizado': Date.now(),
      porcentajeAvance,
      updatedByRole: 'ef_primaria',
      updatedAt
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFichaTrayectoriaFromFirebase(
  fichaId: string,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('fichas_trayectoria', year);
  const path = `${collPath}/${fichaId}`;
  try {
    await deleteDoc(doc(db, collPath, fichaId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeTrayectoriaAula(
  docenteDni: string,
  onUpdate: (aula: TrayectoriaAulaConfig | null) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR
) {
  const collPath = getYearCollectionPath('trayectoria_aulas', year);
  const path = `${collPath}/${docenteDni}`;
  return onSnapshot(
    doc(db, collPath, docenteDni),
    (snapshot) => {
      if (snapshot.exists()) {
        onUpdate(snapshot.data() as TrayectoriaAulaConfig);
      } else {
        onUpdate(null);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

/**
 * PII-safe classroom directory subscription for Ed. Física teachers (lists only classroom metadata).
 */
export function subscribeAllTrayectoriaAulas(
  onUpdate: (aulas: TrayectoriaAulaConfig[]) => void,
  onError?: (error: Error) => void,
  year: number = DEFAULT_ACTIVE_YEAR
) {
  const collPath = getYearCollectionPath('trayectoria_aulas', year);
  return onSnapshot(
    query(collection(db, collPath), limit(200)),
    (snapshot) => {
      const list: TrayectoriaAulaConfig[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as TrayectoriaAulaConfig);
      });
      onUpdate(list);
    },
    (error) => {
      if (onError) onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function saveTrayectoriaAulaToFirebase(
  aula: TrayectoriaAulaConfig,
  year: number = DEFAULT_ACTIVE_YEAR
): Promise<void> {
  const collPath = getYearCollectionPath('trayectoria_aulas', year);
  const path = `${collPath}/${aula.docenteDni}`;
  try {
    const cleanData = JSON.parse(JSON.stringify(aula));
    await setDoc(doc(db, collPath, aula.docenteDni), cleanData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
