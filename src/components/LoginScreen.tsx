import React, { useState } from "react";
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  Send,
  Lock,
  UserCheck,
  Calendar
} from "lucide-react";
import { User as FirebaseUser } from "firebase/auth";
import { SCHOOL_LOGO_PATH } from "../assets/schoolLogo";
import {
  signInWithGoogle,
  signOutFirebase,
  submitSolicitudAcceso,
  recordAuditEvent,
  DEFAULT_ACTIVE_YEAR
} from "../firebase";

interface LoginScreenProps {
  isCheckingAuth?: boolean;
  pendingFirebaseUser?: FirebaseUser | null;
  rejectionReason?: string | null;
  canRequestAccess?: boolean;
  activeYear?: number;
  onRetryVerification?: () => void;
}

export default function LoginScreen({
  isCheckingAuth = false,
  pendingFirebaseUser = null,
  rejectionReason = null,
  canRequestAccess = false,
  activeYear = DEFAULT_ACTIVE_YEAR,
  onRetryVerification
}: LoginScreenProps) {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Access request form state (when signed in with Google but not yet linked in accesos_autorizados)
  const [dniInput, setDniInput] = useState("");
  const [mensajeInput, setMensajeInput] = useState("");
  const [isSendingRequest, setIsSendingRequest] = useState(false);
  const [requestSent, setRequestSent] = useState(false);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setLocalError(null);
    setRequestSent(false);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("popup-closed-by-user") || msg.includes("cancelled-popup-request")) {
        setLocalError("Se canceló la ventana de inicio de sesión con Google.");
      } else if (msg.includes("popup-blocked")) {
        setLocalError("El navegador bloqueó la ventana emergente de Google. Permita ventanas emergentes e intente nuevamente.");
      } else {
        setLocalError("No se pudo iniciar sesión con Google. Verifique su conexión e intente nuevamente.");
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSwitchAccount = async () => {
    setLocalError(null);
    setRequestSent(false);
    try {
      await signOutFirebase();
    } catch {
      // Ignore signout error
    }
  };

  const handleSendAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFirebaseUser) return;
    setIsSendingRequest(true);
    setLocalError(null);
    try {
      await submitSolicitudAcceso(pendingFirebaseUser, dniInput, mensajeInput);
      await recordAuditEvent({
        eventType: "ACCESS_REQUESTED",
        actorRole: "solicitante",
        targetPath: `solicitudes_acceso/${pendingFirebaseUser.uid}`,
        details: `Solicitud de acceso enviada (DNI ref: ${dniInput || "no indicado"})`,
        anioGestion: activeYear
      });
      setRequestSent(true);
    } catch {
      setLocalError("No se pudo enviar la solicitud en este momento. Contacte directamente al Administrador PIP.");
    } finally {
      setIsSendingRequest(false);
    }
  };

  const displayedError = localError || rejectionReason;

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
                Puquio, Lucanas · Plataforma Institucional AIP & Trayectoria Educativa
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
              <span className="text-[11px] font-semibold">Acceso Protegido</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-10">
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
                    Acceso Institucional Seguro
                  </h1>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Autenticación verificada con Google para el Administrador PIP, Directivos y Docentes de la I.E.P.M. N° 24009.
                  </p>
                </div>
              </div>

              {/* Checking Session Spinner */}
              {isCheckingAuth ? (
                <div className="py-6 flex flex-col items-center justify-center gap-3 text-slate-300">
                  <div className="w-7 h-7 rounded-full border-2 border-slate-700 border-t-red-500 animate-spin" />
                  <p className="text-xs font-semibold">
                    Verificando credenciales y permisos institucionales...
                  </p>
                </div>
              ) : pendingFirebaseUser ? (
                /* Signed-in Google User Pending Authorization */
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">
                        {pendingFirebaseUser.displayName || "Usuario Google"}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 truncate">
                        {pendingFirebaseUser.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleSwitchAccount}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Cambiar
                    </button>
                  </div>

                  {displayedError && (
                    <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-800/80 flex items-start gap-2.5 text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <p className="text-xs leading-relaxed">{displayedError}</p>
                    </div>
                  )}

                  {requestSent ? (
                    <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-800/80 space-y-2 text-emerald-200">
                      <div className="flex items-center gap-2 font-bold text-xs text-emerald-300">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Solicitud enviada al Administrador PIP
                      </div>
                      <p className="text-xs leading-relaxed">
                        Su solicitud quedó registrada. Una vez que el Administrador PIP apruebe su correo en el Centro de Seguridad, haga clic en &quot;Verificar acceso nuevamente&quot;.
                      </p>
                      {onRetryVerification && (
                        <button
                          type="button"
                          onClick={onRetryVerification}
                          className="mt-2 w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                          Verificar acceso nuevamente
                        </button>
                      )}
                    </div>
                  ) : canRequestAccess ? (
                    <form onSubmit={handleSendAccessRequest} className="space-y-3 pt-1">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          Su DNI (8 dígitos, opcional)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={8}
                          value={dniInput}
                          onChange={(e) => setDniInput(e.target.value.replace(/\D/g, "").slice(0, 8))}
                          placeholder="Ej. 45892147"
                          className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm font-mono focus:outline-hidden focus:border-red-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          Grado / Cargo para verificación
                        </label>
                        <input
                          type="text"
                          maxLength={200}
                          value={mensajeInput}
                          onChange={(e) => setMensajeInput(e.target.value)}
                          placeholder="Ej. Docente 3° B - Primaria"
                          className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-hidden focus:border-red-500"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isSendingRequest}
                        className="w-full py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isSendingRequest ? "Enviando solicitud..." : "Solicitar activación de acceso"}</span>
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : (
                /* Primary Google Sign-In Flow */
                <div className="space-y-4">
                  {displayedError && (
                    <div className="p-3 rounded-xl bg-red-950/70 border border-red-800/80 flex items-start gap-2.5 text-red-200">
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <p className="text-xs leading-relaxed">{displayedError}</p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isSigningIn}
                    className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-extrabold text-sm shadow-lg flex items-center justify-center gap-3 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSigningIn ? (
                      <>
                        <div className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-red-600 animate-spin" />
                        <span>Conectando con Google...</span>
                      </>
                    ) : (
                      <>
                        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.88-3c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.76-2.11-6.7-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.3 14.29A7.22 7.22 0 0 1 4.92 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4.01-3.1Z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4.01 3.1C6.24 6.87 8.88 4.76 12 4.76Z"
                          />
                        </svg>
                        <span>Continuar con Google</span>
                      </>
                    )}
                  </button>

                  {/* Security Assurance Notes */}
                  <div className="pt-2 border-t border-slate-800/90 space-y-2">
                    <div className="flex items-start gap-2 text-[11px] text-slate-400">
                      <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <span>
                        Protección por roles en servidor: los datos docentes y fichas de estudiantes solo son visibles para cuentas autorizadas.
                      </span>
                    </div>
                    <div className="flex items-start gap-2 text-[11px] text-slate-400">
                      <UserCheck className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
                      <span>
                        Los docentes ingresan con el correo Gmail registrado por el Administrador PIP en el directorio de la gestión escolar.
                      </span>
                    </div>
                  </div>
                </div>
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
        Sistema Institucional AIP · Gestión Escolar {activeYear} · Acceso Privado Verificado
      </footer>
    </div>
  );
}
