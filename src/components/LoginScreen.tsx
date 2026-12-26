import React, { useState, useRef, useEffect } from "react";
import {
  ShieldCheck,
  AlertTriangle,
  Lock,
  UserCheck,
  Calendar,
  CreditCard,
  Smartphone,
  Eye,
  EyeOff,
  KeyRound,
  CheckCircle2,
  RotateCcw,
  ArrowLeft
} from "lucide-react";
import { SCHOOL_LOGO_PATH } from "../assets/schoolLogo";
import { AuthUser } from "../types";
import {
  getAdminAuthStatus,
  setupInitialAdminPassword,
  authenticateAdminWithPassword,
  resetAdminPasswordWithOwnerVerification,
  authenticateDocenteWithDniCelular,
  DEFAULT_ACTIVE_YEAR
} from "../firebase";
import { ActionRateLimiter } from "../utils/security";

interface LoginScreenProps {
  activeYear?: number;
  onLoginSuccess: (user: AuthUser) => void;
}

export default function LoginScreen({
  activeYear = DEFAULT_ACTIVE_YEAR,
  onLoginSuccess
}: LoginScreenProps) {
  const [loginMode, setLoginMode] = useState<"admin" | "docente">("admin");
  const [localError, setLocalError] = useState<string | null>(null);

  // Admin passcode status & form state
  const [isCheckingStatus, setIsCheckingStatus] = useState(true);
  const [adminConfigured, setAdminConfigured] = useState<boolean>(true);
  const [adminAuthMode, setAdminAuthMode] = useState<"env" | "stored" | "unconfigured">("stored");
  const [showResetForm, setShowResetForm] = useState(false);
  const [adminPassword, setAdminPassword] = useState("");
  const [confirmAdminPassword, setConfirmAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [isVerifyingAdmin, setIsVerifyingAdmin] = useState(false);

  // Docente DNI + Celular form state
  const [teacherDni, setTeacherDni] = useState("");
  const [teacherCelular, setTeacherCelular] = useState("");
  const [showCelular, setShowCelular] = useState(false);
  const [isVerifyingDni, setIsVerifyingDni] = useState(false);

  const adminRateLimiterRef = useRef(new ActionRateLimiter(5, 30_000));
  const teacherRateLimiterRef = useRef(new ActionRateLimiter(5, 30_000));

  useEffect(() => {
    let active = true;
    void getAdminAuthStatus()
      .then((status) => {
        if (!active) return;
        setAdminConfigured(status.configured);
        setAdminAuthMode(status.mode);
      })
      .finally(() => {
        if (active) setIsCheckingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAdminSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const pass = adminPassword.trim();
    const confirm = confirmAdminPassword.trim();
    if (pass.length < 6) {
      setLocalError("La clave de Administrador PIP debe tener al menos 6 caracteres.");
      return;
    }
    if (pass !== confirm) {
      setLocalError("La confirmación de la clave no coincide. Verifique ambos campos.");
      return;
    }

    setIsVerifyingAdmin(true);
    try {
      const res = await setupInitialAdminPassword(pass);
      if (res.isAuthorized && res.authUser) {
        adminRateLimiterRef.current.reset();
        setAdminPassword("");
        setConfirmAdminPassword("");
        setAdminConfigured(true);
        onLoginSuccess(res.authUser);
      } else {
        setLocalError(res.rejectionReason || "No se pudo configurar la clave de Administrador PIP.");
      }
    } catch {
      setLocalError("Error de conexión al guardar la clave de Administrador PIP.");
    } finally {
      setIsVerifyingAdmin(false);
    }
  };

  const handleAdminLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const blockCheck = adminRateLimiterRef.current.checkBlocked();
    if (blockCheck.blocked) {
      setLocalError(
        `Demasiados intentos fallidos. Por seguridad, espere ${blockCheck.remainingSeconds} segundos antes de intentar nuevamente.`
      );
      return;
    }

    const pass = adminPassword.trim();
    if (!pass) {
      setLocalError("Ingrese su clave de Administrador PIP.");
      return;
    }

    setIsVerifyingAdmin(true);
    try {
      const res = await authenticateAdminWithPassword(pass);
      if (res.isAuthorized && res.authUser) {
        adminRateLimiterRef.current.reset();
        setAdminPassword("");
        onLoginSuccess(res.authUser);
      } else {
        const failState = adminRateLimiterRef.current.recordFailure();
        if (failState.blocked) {
          setLocalError(
            `Clave incorrecta. Acceso bloqueado temporalmente por ${failState.remainingSeconds} segundos.`
          );
        } else {
          setLocalError(res.rejectionReason || "Clave de Administrador PIP incorrecta.");
        }
      }
    } catch {
      setLocalError("No se pudo verificar la clave en este momento. Intente nuevamente.");
    } finally {
      setIsVerifyingAdmin(false);
    }
  };

  const handleAdminResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const pass = adminPassword.trim();
    const confirm = confirmAdminPassword.trim();
    if (pass.length < 6) {
      setLocalError("La nueva clave de Administrador PIP debe tener al menos 6 caracteres.");
      return;
    }
    if (pass !== confirm) {
      setLocalError("La confirmación de la nueva clave no coincide. Verifique ambos campos.");
      return;
    }

    setIsVerifyingAdmin(true);
    try {
      const res = await resetAdminPasswordWithOwnerVerification(pass);
      if (res.isAuthorized && res.authUser) {
        adminRateLimiterRef.current.reset();
        setAdminPassword("");
        setConfirmAdminPassword("");
        setShowResetForm(false);
        setAdminConfigured(true);
        setAdminAuthMode("stored");
        onLoginSuccess(res.authUser);
      } else {
        setLocalError(
          res.rejectionReason || "No se pudo restablecer la clave de Administrador PIP."
        );
      }
    } catch {
      setLocalError("Error de conexión al intentar restablecer la clave de Administrador PIP.");
    } finally {
      setIsVerifyingAdmin(false);
    }
  };

  const handleTeacherDniLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const blockCheck = teacherRateLimiterRef.current.checkBlocked();
    if (blockCheck.blocked) {
      setLocalError(
        `Demasiados intentos fallidos. Por seguridad, espere ${blockCheck.remainingSeconds} segundos antes de intentar nuevamente.`
      );
      return;
    }

    const cleanDni = teacherDni.replace(/\D/g, "");
    const cleanCelular = teacherCelular.replace(/\D/g, "");
    if (cleanDni.length !== 8) {
      setLocalError("Ingrese su DNI completo de 8 dígitos.");
      return;
    }
    if (cleanCelular.length < 9) {
      setLocalError("Ingrese su número de celular registrado de 9 dígitos.");
      return;
    }

    setIsVerifyingDni(true);
    try {
      const res = await authenticateDocenteWithDniCelular(cleanDni, cleanCelular, activeYear);
      if (res.isAuthorized && res.authUser) {
        teacherRateLimiterRef.current.reset();
        setTeacherDni("");
        setTeacherCelular("");
        onLoginSuccess(res.authUser);
      } else {
        const failState = teacherRateLimiterRef.current.recordFailure();
        if (failState.blocked) {
          setLocalError(
            `Credenciales incorrectas. Acceso bloqueado temporalmente por ${failState.remainingSeconds} segundos.`
          );
        } else {
          setLocalError(
            res.rejectionReason ||
              "DNI o número de celular incorrecto, o el docente no figura registrado en el padrón."
          );
        }
      }
    } catch {
      setLocalError("No se pudo verificar sus credenciales en este momento. Intente nuevamente.");
    } finally {
      setIsVerifyingDni(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between relative selection:bg-red-600 selection:text-white">
      {/* Subtle Architectural Grid Backdrop */}
      <div
        className="absolute inset-0 opacity-10 pointer-events-none"
        style={{
          backgroundImage: `radial-gradient(circle at 1px 1px, rgba(255,255,255,0.16) 1px, transparent 0)`,
          backgroundSize: "28px 28px"
        }}
      />

      {/* Top Institutional Ribbon */}
      <header className="relative z-10 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md px-4 py-3 sm:px-8">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-9 rounded-lg bg-white p-0.5 border border-slate-700 shadow-sm flex items-center justify-center shrink-0">
              <img
                src={SCHOOL_LOGO_PATH}
                alt="Insignia 24009"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <p className="text-xs font-black tracking-wider uppercase text-white">
                I.E.P.M. N° 24009 TÚPAC AMARU II
              </p>
              <p className="text-[10px] text-slate-400">
                Puquio, Lucanas · Plataforma Institucional AIP &amp; Trayectoria Educativa
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-mono font-bold text-emerald-400">
              <Calendar className="w-3.5 h-3.5" />
              Gestión {activeYear}
            </span>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span className="text-[11px] font-semibold">Acceso Directo</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8 sm:py-10">
        <div className="w-full max-w-md">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            {/* Peruvian Crimson Top Accent */}
            <div className="h-1.5 bg-linear-to-r from-red-600 via-red-500 to-amber-500 w-full" />

            <div className="p-6 sm:p-8 space-y-5">
              {/* Institutional Crest & Title */}
              <div className="text-center space-y-3">
                <div className="w-16 h-18 rounded-xl bg-white p-1.5 shadow-lg border border-slate-700/60 mx-auto flex items-center justify-center">
                  <img
                    src={SCHOOL_LOGO_PATH}
                    alt="Escudo Institucional"
                    className="w-full h-full object-contain"
                  />
                </div>

                <div className="space-y-1">
                  <h1 className="text-xl font-black text-white tracking-tight">
                    Acceso Institucional
                  </h1>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Ingreso directo sin validación por correo electrónico para el Administrador PIP y personal docente.
                  </p>
                </div>
              </div>

              {/* Clean 2-Tab Role Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setLoginMode("admin");
                    setLocalError(null);
                  }}
                  className={`py-2.5 px-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    loginMode === "admin"
                      ? "bg-red-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Administrador PIP</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginMode("docente");
                    setShowResetForm(false);
                    setLocalError(null);
                  }}
                  className={`py-2.5 px-2 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    loginMode === "docente"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <CreditCard className="w-4 h-4 shrink-0" />
                  <span>Docente (DNI)</span>
                </button>
              </div>

              {localError && (
                <div className="p-3 rounded-xl bg-red-950/70 border border-red-800/80 flex items-start gap-2.5 text-red-200">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <p className="text-xs leading-relaxed">{localError}</p>
                </div>
              )}

              {loginMode === "admin" ? (
                isCheckingStatus ? (
                  <div className="py-6 flex flex-col items-center justify-center gap-3 text-slate-300">
                    <div className="w-7 h-7 rounded-full border-2 border-slate-700 border-t-red-500 animate-spin" />
                    <p className="text-xs font-semibold">Preparando acceso de Administrador...</p>
                  </div>
                ) : !adminConfigured ? (
                  /* First-Run Admin Password Setup Form */
                  <form onSubmit={handleAdminSetupSubmit} className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-700/60 flex items-start gap-2.5 text-emerald-200">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <p className="text-[11px] leading-relaxed">
                        <span className="font-bold text-emerald-300">Credenciales listas para restablecer:</span>{" "}
                        cree su nueva clave personal de Administrador PIP (mínimo 6 caracteres) para ingresar directamente sin correo.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-new-pass"
                        className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                        <span>Crear Clave de Administrador PIP</span>
                      </label>
                      <div className="relative">
                        <input
                          id="admin-new-pass"
                          type={showAdminPassword ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={6}
                          maxLength={128}
                          required
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          placeholder="Mínimo 6 caracteres"
                          className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-hidden focus:border-red-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                          aria-label={showAdminPassword ? "Ocultar clave" : "Mostrar clave"}
                        >
                          {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-confirm-pass"
                        className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5"
                      >
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                        <span>Confirmar Clave de Administrador</span>
                      </label>
                      <input
                        id="admin-confirm-pass"
                        type={showAdminPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={6}
                        maxLength={128}
                        required
                        value={confirmAdminPassword}
                        onChange={(e) => setConfirmAdminPassword(e.target.value)}
                        placeholder="Repita su clave"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-hidden focus:border-red-500"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isVerifyingAdmin}
                      className="w-full py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-extrabold text-sm shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isVerifyingAdmin ? (
                        <>
                          <div className="w-4 h-4 rounded-full border-2 border-red-300 border-t-white animate-spin" />
                          <span>Guardando clave cifrada...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Guardar Clave e Ingresar</span>
                        </>
                      )}
                    </button>
                  </form>
                ) : showResetForm && adminAuthMode !== "env" ? (
                  /* Owner-Verified Admin Password Reset Form */
                  <form onSubmit={handleAdminResetSubmit} className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-700/60 flex items-start gap-2.5 text-amber-100">
                      <RotateCcw className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="text-[11px] leading-relaxed space-y-1">
                        <p>
                          <span className="font-bold text-amber-300">Restablecer clave de Administrador PIP:</span>{" "}
                          defina su nueva clave personal. Solo para este restablecimiento se verificará una sola vez que usted es el propietario institucional; luego volverá a ingresar únicamente con esta clave.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-reset-pass"
                        className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                        <span>Nueva Clave de Administrador PIP</span>
                      </label>
                      <div className="relative">
                        <input
                          id="admin-reset-pass"
                          type={showAdminPassword ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={6}
                          maxLength={128}
                          required
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          placeholder="Mínimo 6 caracteres"
                          className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-hidden focus:border-red-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                          aria-label={showAdminPassword ? "Ocultar clave" : "Mostrar clave"}
                        >
                          {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-reset-confirm"
                        className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5"
                      >
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                        <span>Confirmar Nueva Clave</span>
                      </label>
                      <input
                        id="admin-reset-confirm"
                        type={showAdminPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={6}
                        maxLength={128}
                        required
                        value={confirmAdminPassword}
                        onChange={(e) => setConfirmAdminPassword(e.target.value)}
                        placeholder="Repita su nueva clave"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-hidden focus:border-red-500"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isVerifyingAdmin}
                      className="w-full py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-extrabold text-sm shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isVerifyingAdmin ? (
                        <>
                          <div className="w-4 h-4 rounded-full border-2 border-amber-200 border-t-white animate-spin" />
                          <span>Verificando propietario y guardando...</span>
                        </>
                      ) : (
                        <>
                          <RotateCcw className="w-4 h-4" />
                          <span>Verificar Propietario y Guardar Nueva Clave</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowResetForm(false);
                        setAdminPassword("");
                        setConfirmAdminPassword("");
                        setLocalError(null);
                      }}
                      className="w-full py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Volver al ingreso con clave</span>
                    </button>

                    <div className="pt-2 border-t border-slate-800/90 text-[11px] text-slate-400 leading-relaxed">
                      <span className="font-semibold text-slate-300">Alternativa sin ventana emergente:</span>{" "}
                      también puede definir el secreto <span className="font-mono text-slate-200">ADMIN_PASSCODE</span> en{" "}
                      <span className="font-semibold text-slate-300">Settings → Secrets</span> para fijar su clave inmediatamente.
                    </div>
                  </form>
                ) : (
                  /* Standard Admin Password Sign-In Form */
                  <form onSubmit={handleAdminLoginSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-password"
                        className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                        <span>Clave de Administrador PIP</span>
                      </label>
                      <div className="relative">
                        <input
                          id="admin-password"
                          type={showAdminPassword ? "text" : "password"}
                          autoComplete="current-password"
                          maxLength={128}
                          required
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          placeholder="Ingrese su clave de administrador"
                          className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-hidden focus:border-red-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                          aria-label={showAdminPassword ? "Ocultar clave" : "Mostrar clave"}
                        >
                          {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isVerifyingAdmin}
                      className="w-full py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-extrabold text-sm shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isVerifyingAdmin ? (
                        <>
                          <div className="w-4 h-4 rounded-full border-2 border-red-300 border-t-white animate-spin" />
                          <span>Verificando clave...</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Ingresar como Administrador PIP</span>
                        </>
                      )}
                    </button>

                    {adminAuthMode !== "env" && (
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setShowResetForm(true);
                            setAdminPassword("");
                            setConfirmAdminPassword("");
                            setLocalError(null);
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300 underline underline-offset-4 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>¿No recuerda su clave o no puede ingresar? Restablecer clave</span>
                        </button>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-800/90 flex items-start gap-2 text-[11px] text-slate-400">
                      <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <span>
                        {adminAuthMode === "env"
                          ? "Clave administrada mediante el secreto ADMIN_PASSCODE en Settings → Secrets."
                          : "Clave verificada en el servidor con cifrado criptográfico. Puede cambiarla en cualquier momento desde el Centro de Seguridad."}
                      </span>
                    </div>
                  </form>
                )
              ) : (
                /* Docente Login with DNI + Celular (No Email Needed) */
                <form onSubmit={handleTeacherDniLogin} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="teacher-dni"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5"
                    >
                      <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                      <span>Número de DNI (8 dígitos)</span>
                    </label>
                    <input
                      id="teacher-dni"
                      type="text"
                      inputMode="numeric"
                      autoComplete="username"
                      maxLength={8}
                      required
                      value={teacherDni}
                      onChange={(e) => setTeacherDni(e.target.value.replace(/\D/g, "").slice(0, 8))}
                      placeholder="Ej. 45892147"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm font-mono tracking-wider focus:outline-hidden focus:border-red-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="teacher-celular"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                      <span>Número de Celular registrado (9 dígitos)</span>
                    </label>
                    <div className="relative">
                      <input
                        id="teacher-celular"
                        type={showCelular ? "text" : "password"}
                        inputMode="numeric"
                        autoComplete="current-password"
                        maxLength={11}
                        required
                        value={teacherCelular}
                        onChange={(e) => setTeacherCelular(e.target.value.replace(/\D/g, "").slice(0, 11))}
                        placeholder="Ej. 987654321"
                        className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm font-mono tracking-wider focus:outline-hidden focus:border-red-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCelular((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                        aria-label={showCelular ? "Ocultar celular" : "Mostrar celular"}
                      >
                        {showCelular ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isVerifyingDni}
                    className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-extrabold text-sm shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isVerifyingDni ? (
                      <>
                        <div className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-red-600 animate-spin" />
                        <span>Verificando padrón docente...</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-4 h-4" />
                        <span>Ingresar como Docente</span>
                      </>
                    )}
                  </button>

                  <div className="pt-2 border-t border-slate-800/90 flex items-start gap-2 text-[11px] text-slate-400">
                    <UserCheck className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                    <span>
                      Acceso exclusivo para docentes registrados en el padrón de la I.E.P.M. N° 24009 (solo visualizan sus aulas y registros).
                    </span>
                  </div>
                </form>
              )}
            </div>
          </div>

          {/* Institutional Credits */}
          <div className="text-center mt-6 text-xs text-slate-500 space-y-1">
            <p className="font-semibold text-slate-400">
              I.E.P.M. N° 24009 &quot;Túpac Amaru II&quot; — Puquio
            </p>
            <p className="text-[11px] text-slate-400">
              Derechos de autor: <span className="font-bold text-slate-300">Bach. Martín H. Cahuana Mendoza</span>
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-900 bg-slate-950 px-4 py-2.5 text-center text-[11px] text-slate-500">
        Sistema Institucional AIP · Gestión Escolar {activeYear} · Acceso Privado Protegido
      </footer>
    </div>
  );
}
