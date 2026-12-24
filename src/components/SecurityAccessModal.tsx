import React, { useState, useEffect } from "react";
import {
  X,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Save,
  Users,
  Lock,
  History,
  UserPlus,
  Trash2,
  RefreshCw,
  Check,
  Ban,
  Clock,
  Key,
  Smartphone
} from "lucide-react";
import {
  SecurityConfig,
  AuthUser,
  Docente,
  AccesoAutorizado,
  SolicitudAcceso,
  AuditLogEntry,
  UserRole,
  GestionActivaConfig
} from "../types";
import {
  saveSecurityConfigToFirebase,
  saveGestionActivaToFirebase,
  subscribeAccesosAutorizados,
  saveAccesoAutorizado,
  deleteAccesoAutorizado,
  subscribeSolicitudesAcceso,
  reviewSolicitudAcceso,
  deleteSolicitudAcceso,
  subscribeAuditLogs,
  syncDocenteAccessRecord,
  recordAuditEvent,
  isTransitionLoginCurrentlyActive,
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_GESTION_ACTIVA,
  DEFAULT_TRANSICION_DNI_HASTA
} from "../firebase";
import { hashSecretPBKDF2, isValidEmailFormat, normalizeEmailKey } from "../utils/security";

interface SecurityAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  securityConfig: SecurityConfig;
  onUpdateSecurityConfig: (updated: SecurityConfig) => void;
  gestionActiva?: GestionActivaConfig;
  onUpdateGestionActiva?: (updated: GestionActivaConfig) => void;
  currentUser: AuthUser | null;
  docentes?: Docente[];
  selectedYear: number;
}

export default function SecurityAccessModal({
  isOpen,
  onClose,
  securityConfig,
  onUpdateSecurityConfig,
  gestionActiva = DEFAULT_GESTION_ACTIVA,
  onUpdateGestionActiva,
  currentUser,
  docentes = [],
  selectedYear
}: SecurityAccessModalProps) {
  const [activeTab, setActiveTab] = useState<"accesos" | "politicas" | "auditoria">("accesos");
  const [accesos, setAccesos] = useState<AccesoAutorizado[]>([]);
  const [solicitudes, setSolicitudes] = useState<SolicitudAcceso[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // Add new authorized user form
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("docente");
  const [newDni, setNewDni] = useState("");
  const [newNombre, setNewNombre] = useState("");
  const [newIsEf, setNewIsEf] = useState(false);

  // Policies tab state
  const [sessionTimeoutMinutes, setSessionTimeoutMinutes] = useState<number>(
    securityConfig.sessionTimeoutMinutes ?? 30
  );
  const [requirePinForArchive, setRequirePinForArchive] = useState<boolean>(
    Boolean(securityConfig.requireSecondaryPinForArchiveUnlock)
  );
  const [newSecondaryPin, setNewSecondaryPin] = useState("");
  const [confirmSecondaryPin, setConfirmSecondaryPin] = useState("");

  // Temporary Teacher DNI+Celular Transition state
  const [transicionHabilitada, setTransicionHabilitada] = useState<boolean>(
    gestionActiva.transicionDniHabilitada !== false
  );
  const [transicionHasta, setTransicionHasta] = useState<string>(
    gestionActiva.transicionDniHasta || DEFAULT_TRANSICION_DNI_HASTA
  );

  const [statusMessage, setStatusMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingDocentes, setIsSyncingDocentes] = useState(false);

  const isAdmin = currentUser?.role === "admin";

  // Sync local policy state whenever modal opens or config changes
  useEffect(() => {
    if (isOpen) {
      setSessionTimeoutMinutes(securityConfig.sessionTimeoutMinutes ?? 30);
      setRequirePinForArchive(Boolean(securityConfig.requireSecondaryPinForArchiveUnlock));
      setNewSecondaryPin("");
      setConfirmSecondaryPin("");
      setTransicionHabilitada(gestionActiva.transicionDniHabilitada !== false);
      setTransicionHasta(gestionActiva.transicionDniHasta || DEFAULT_TRANSICION_DNI_HASTA);
      setStatusMessage(null);
    }
  }, [isOpen, securityConfig, gestionActiva]);

  // Subscribe to RBAC collections only when modal is open and caller is Admin
  useEffect(() => {
    if (!isOpen || !isAdmin) return;

    const unsubAccesos = subscribeAccesosAutorizados(setAccesos);
    const unsubSolicitudes = subscribeSolicitudesAcceso(setSolicitudes);
    const unsubAudit = subscribeAuditLogs(setAuditLogs);

    return () => {
      unsubAccesos();
      unsubSolicitudes();
      unsubAudit();
    };
  }, [isOpen, isAdmin]);

  if (!isOpen) return null;

  const pendingSolicitudes = solicitudes.filter((s) => s.estado === "pendiente");

  const handleAddAcceso = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = normalizeEmailKey(newEmail);
    if (!isValidEmailFormat(cleanEmail)) {
      setStatusMessage({ type: "error", text: "Ingrese un correo electrónico válido (ej. docente@gmail.com)." });
      return;
    }

    const cleanDni = newDni.replace(/\D/g, "").slice(0, 8);
    if (newRole === "docente" && cleanDni && cleanDni.length !== 8) {
      setStatusMessage({ type: "error", text: "El DNI vinculado debe tener exactamente 8 dígitos." });
      return;
    }

    setIsSaving(true);
    setStatusMessage(null);
    try {
      const matchedDoc = docentes.find((d) => d.dni === cleanDni);
      await saveAccesoAutorizado({
        email: cleanEmail,
        role: newRole,
        docenteDni: cleanDni,
        docenteNombre: newNombre.trim() || matchedDoc?.apellidosNombres || "",
        isEducacionFisica: newIsEf || /educaci[oó]n\s*f[ií]sica/i.test(matchedDoc?.especialidad || ""),
        activo: true,
        updatedAt: new Date().toISOString()
      });

      await recordAuditEvent({
        eventType: "ACCESS_GRANTED",
        actorRole: currentUser?.role || "admin",
        targetPath: `accesos_autorizados/${cleanEmail}`,
        details: `Acceso autorizado (${newRole}) para ${cleanEmail}${cleanDni ? ` · DNI ${cleanDni}` : ""}`,
        anioGestion: selectedYear
      });

      setNewEmail("");
      setNewDni("");
      setNewNombre("");
      setNewIsEf(false);
      setStatusMessage({ type: "success", text: `Acceso autorizado correctamente para ${cleanEmail}.` });
    } catch {
      setStatusMessage({ type: "error", text: "No se pudo guardar el acceso autorizado." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleAccesoActive = async (item: AccesoAutorizado) => {
    try {
      await saveAccesoAutorizado({
        ...item,
        activo: !item.activo,
        updatedAt: new Date().toISOString()
      });
      await recordAuditEvent({
        eventType: item.activo ? "ACCESS_REVOKED" : "ACCESS_GRANTED",
        actorRole: currentUser?.role || "admin",
        targetPath: `accesos_autorizados/${item.email}`,
        details: `${item.activo ? "Suspendido" : "Reactivado"} el acceso de ${item.email}`,
        anioGestion: selectedYear
      });
      setStatusMessage({
        type: "success",
        text: `Acceso ${item.activo ? "suspendido" : "reactivado"} para ${item.email}.`
      });
    } catch {
      setStatusMessage({ type: "error", text: "No se pudo actualizar el estado del usuario." });
    }
  };

  const handleDeleteAcceso = async (email: string) => {
    if (normalizeEmailKey(email) === DEFAULT_ADMIN_EMAIL.toLowerCase()) return;
    try {
      await deleteAccesoAutorizado(email);
      await recordAuditEvent({
        eventType: "ACCESS_REVOKED",
        actorRole: currentUser?.role || "admin",
        targetPath: `accesos_autorizados/${email}`,
        details: `Acceso eliminado permanentemente para ${email}`,
        anioGestion: selectedYear
      });
      setStatusMessage({ type: "success", text: `Se revocó el acceso de ${email}.` });
    } catch {
      setStatusMessage({ type: "error", text: "No se pudo revocar el acceso." });
    }
  };

  const handleApproveSolicitud = async (sol: SolicitudAcceso, role: UserRole) => {
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const matchedDoc = sol.dniSolicitado
        ? docentes.find((d) => d.dni === sol.dniSolicitado)
        : undefined;

      await saveAccesoAutorizado({
        email: sol.email,
        role,
        docenteDni: matchedDoc?.dni || sol.dniSolicitado || "",
        docenteNombre: matchedDoc?.apellidosNombres || sol.displayName,
        isEducacionFisica: /educaci[oó]n\s*f[ií]sica/i.test(matchedDoc?.especialidad || ""),
        activo: true,
        updatedAt: new Date().toISOString()
      });
      await reviewSolicitudAcceso(sol.uid, "aprobada");
      await recordAuditEvent({
        eventType: "ACCESS_GRANTED",
        actorRole: currentUser?.role || "admin",
        targetPath: `solicitudes_acceso/${sol.uid}`,
        details: `Solicitud aprobada (${role}) para ${sol.email}`,
        anioGestion: selectedYear
      });
      setStatusMessage({ type: "success", text: `Solicitud aprobada para ${sol.email} como ${role}.` });
    } catch {
      setStatusMessage({ type: "error", text: "No se pudo aprobar la solicitud." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRejectSolicitud = async (sol: SolicitudAcceso) => {
    try {
      await reviewSolicitudAcceso(sol.uid, "rechazada");
      await deleteSolicitudAcceso(sol.uid);
      await recordAuditEvent({
        eventType: "ACCESS_REVOKED",
        actorRole: currentUser?.role || "admin",
        targetPath: `solicitudes_acceso/${sol.uid}`,
        details: `Solicitud rechazada para ${sol.email}`,
        anioGestion: selectedYear
      });
      setStatusMessage({ type: "success", text: `Solicitud rechazada y eliminada (${sol.email}).` });
    } catch {
      setStatusMessage({ type: "error", text: "No se pudo rechazar la solicitud." });
    }
  };

  const handleSyncAllDocentesAccess = async () => {
    setIsSyncingDocentes(true);
    setStatusMessage(null);
    let synced = 0;
    try {
      for (const docItem of docentes) {
        if (isValidEmailFormat(docItem.correo)) {
          await syncDocenteAccessRecord(docItem);
          synced += 1;
        }
      }
      await recordAuditEvent({
        eventType: "ACCESS_GRANTED",
        actorRole: currentUser?.role || "admin",
        targetPath: `accesos_autorizados`,
        details: `Sincronización masiva de ${synced} correos docentes (Gestión ${selectedYear})`,
        anioGestion: selectedYear
      });
      setStatusMessage({
        type: "success",
        text: `Se sincronizaron ${synced} correos del padrón docente ${selectedYear} para acceso con Google.`
      });
    } catch {
      setStatusMessage({ type: "error", text: "Error al sincronizar el padrón docente." });
    } finally {
      setIsSyncingDocentes(false);
    }
  };

  const handleSavePolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    if (newSecondaryPin.trim()) {
      if (newSecondaryPin.trim().length < 6) {
        setStatusMessage({
          type: "error",
          text: "El PIN secundario debe tener al menos 6 caracteres para una protección adecuada."
        });
        return;
      }
      if (newSecondaryPin.trim() !== confirmSecondaryPin.trim()) {
        setStatusMessage({
          type: "error",
          text: "La confirmación del PIN secundario no coincide."
        });
        return;
      }
    }

    if (requirePinForArchive && !newSecondaryPin.trim() && !securityConfig.secondaryPinHash) {
      setStatusMessage({
        type: "error",
        text: "Defina un PIN secundario antes de exigir PIN para desbloquear años archivados."
      });
      return;
    }

    setIsSaving(true);
    try {
      let secondaryPinHash = securityConfig.secondaryPinHash;
      let secondaryPinSalt = securityConfig.secondaryPinSalt;

      if (newSecondaryPin.trim()) {
        const derived = await hashSecretPBKDF2(newSecondaryPin.trim());
        secondaryPinHash = derived.hashHex;
        secondaryPinSalt = derived.saltHex;
      }

      const updated: SecurityConfig = {
        ...securityConfig,
        id: "seguridad",
        adminEmail: securityConfig.adminEmail || DEFAULT_ADMIN_EMAIL,
        sessionTimeoutMinutes,
        requireSecondaryPinForArchiveUnlock: requirePinForArchive,
        secondaryPinHash,
        secondaryPinSalt,
        updatedAt: new Date().toISOString()
      };

      await saveSecurityConfigToFirebase(updated);
      onUpdateSecurityConfig(updated);

      // Persist temporary DNI+Celular transition setting in gestion_activa
      const boundedHasta =
        transicionHasta && /^\d{4}-\d{2}-\d{2}$/.test(transicionHasta) && transicionHasta <= DEFAULT_TRANSICION_DNI_HASTA
          ? transicionHasta
          : DEFAULT_TRANSICION_DNI_HASTA;
      const updatedGestion: GestionActivaConfig = {
        ...gestionActiva,
        transicionDniHabilitada: transicionHabilitada,
        transicionDniHasta: boundedHasta,
        updatedAt: new Date().toISOString()
      };
      await saveGestionActivaToFirebase(updatedGestion);
      if (onUpdateGestionActiva) {
        onUpdateGestionActiva(updatedGestion);
      }

      await recordAuditEvent({
        eventType: "SECURITY_CONFIG_UPDATED",
        actorRole: currentUser?.role || "admin",
        targetPath: "configuracion_sistema/seguridad",
        details: `Políticas actualizadas (inactividad: ${sessionTimeoutMinutes} min, PIN archivo: ${requirePinForArchive ? "sí" : "no"}, transición DNI: ${transicionHabilitada ? `activa hasta ${boundedHasta}` : "desactivada"}${newSecondaryPin.trim() ? ", PIN rotado con hash PBKDF2" : ""})`,
        anioGestion: selectedYear
      });

      setNewSecondaryPin("");
      setConfirmSecondaryPin("");
      setStatusMessage({
        type: "success",
        text: "Políticas de seguridad y acceso temporal docente actualizados correctamente."
      });
    } catch {
      setStatusMessage({ type: "error", text: "Error al guardar la configuración de seguridad." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickToggleTransicion = async () => {
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const nextEnabled = !transicionHabilitada;
      const boundedHasta =
        transicionHasta && /^\d{4}-\d{2}-\d{2}$/.test(transicionHasta) && transicionHasta <= DEFAULT_TRANSICION_DNI_HASTA
          ? transicionHasta
          : DEFAULT_TRANSICION_DNI_HASTA;
      const updatedGestion: GestionActivaConfig = {
        ...gestionActiva,
        transicionDniHabilitada: nextEnabled,
        transicionDniHasta: boundedHasta,
        updatedAt: new Date().toISOString()
      };
      await saveGestionActivaToFirebase(updatedGestion);
      setTransicionHabilitada(nextEnabled);
      if (onUpdateGestionActiva) {
        onUpdateGestionActiva(updatedGestion);
      }
      await recordAuditEvent({
        eventType: "SECURITY_CONFIG_UPDATED",
        actorRole: currentUser?.role || "admin",
        targetPath: "configuracion_sistema/gestion_activa",
        details: nextEnabled
          ? `Reactivado acceso temporal docente DNI+Celular hasta ${boundedHasta}.`
          : "Desactivado acceso temporal docente DNI+Celular. Solo ingreso por Google autorizado.",
        anioGestion: selectedYear
      });
      setStatusMessage({
        type: "success",
        text: nextEnabled
          ? `Acceso temporal con DNI y celular activado hasta el ${boundedHasta}.`
          : "Acceso temporal con DNI desactivado inmediatamente. Ahora todos los docentes ingresan solo con Google."
      });
    } catch {
      setStatusMessage({ type: "error", text: "No se pudo cambiar el modo de transición docente." });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-600 text-white font-mono">
                Centro de Seguridad
              </span>
              <h2 className="text-base font-black text-white mt-0.5">
                Control de Acceso, Políticas y Auditoría
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-5 pt-3 bg-slate-50 border-b border-slate-200 flex items-center gap-2 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("accesos")}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "accesos"
                ? "border-red-600 text-slate-900 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Accesos Autorizados</span>
            {pendingSolicitudes.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-mono">
                {pendingSolicitudes.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("politicas")}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "politicas"
                ? "border-red-600 text-slate-900 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Políticas y Cifrado</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("auditoria")}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "auditoria"
                ? "border-red-600 text-slate-900 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Bitácora de Auditoría ({auditLogs.length})</span>
          </button>
        </div>

        {/* Status Toast inside Modal */}
        {statusMessage && (
          <div className="px-5 pt-4 shrink-0">
            <div
              className={`p-3 rounded-xl border flex items-center gap-2 text-xs ${
                statusMessage.type === "success"
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                  : "bg-red-50 border-red-300 text-red-800"
              }`}
            >
              {statusMessage.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span className="font-semibold">{statusMessage.text}</span>
            </div>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!isAdmin ? (
            <div className="p-6 rounded-xl bg-amber-50 border border-amber-200 text-center space-y-2">
              <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
              <p className="text-sm font-bold text-amber-900">
                Acceso restringido al Administrador PIP
              </p>
              <p className="text-xs text-amber-800">
                Solo el Administrador principal puede gestionar roles, políticas de seguridad y la bitácora de auditoría.
              </p>
            </div>
          ) : activeTab === "accesos" ? (
            <>
              {/* Pending Access Requests */}
              {pendingSolicitudes.length > 0 && (
                <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-amber-900">
                      Solicitudes de Acceso Pendientes ({pendingSolicitudes.length})
                    </h3>
                  </div>
                  <div className="space-y-2">
                    {pendingSolicitudes.map((sol) => (
                      <div
                        key={sol.uid}
                        className="p-3 rounded-xl bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {sol.displayName} — <span className="font-mono text-slate-600">{sol.email}</span>
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {sol.dniSolicitado ? `DNI: ${sol.dniSolicitado} · ` : ""}
                            {sol.mensaje || "Solicita acceso docente"}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleApproveSolicitud(sol, "docente")}
                            disabled={isSaving}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Docente
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApproveSolicitud(sol, "directivo")}
                            disabled={isSaving}
                            className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Directivo
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRejectSolicitud(sol)}
                            className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 cursor-pointer"
                            title="Rechazar solicitud"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Add Authorized Account Form */}
              <form onSubmit={handleAddAcceso} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <UserPlus className="w-4 h-4 text-red-600" />
                    Autorizar Nueva Cuenta Google
                  </h3>
                  <button
                    type="button"
                    onClick={handleSyncAllDocentesAccess}
                    disabled={isSyncingDocentes || docentes.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingDocentes ? "animate-spin" : ""}`} />
                    Sincronizar {docentes.length} docentes ({selectedYear})
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Correo Google *</label>
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="profesor@gmail.com"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-mono text-slate-900 focus:outline-hidden focus:border-red-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Rol Institucional *</label>
                    <select
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as UserRole)}
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-hidden focus:border-red-500"
                    >
                      <option value="docente">Docente (Solo sus aulas y registros)</option>
                      <option value="directivo">Directivo (Supervisión institucional)</option>
                      <option value="admin">Administrador PIP (Control total)</option>
                    </select>
                  </div>

                  {newRole === "docente" && (
                    <>
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-600">Vincular con Docente (DNI)</label>
                        <select
                          value={newDni}
                          onChange={(e) => {
                            const val = e.target.value;
                            setNewDni(val);
                            const docFound = docentes.find((d) => d.dni === val);
                            if (docFound) {
                              setNewNombre(docFound.apellidosNombres);
                              if (!newEmail && docFound.correo) setNewEmail(docFound.correo);
                              setNewIsEf(/educaci[oó]n\s*f[ií]sica/i.test(docFound.especialidad || ""));
                            }
                          }}
                          className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs text-slate-800 focus:outline-hidden focus:border-red-500"
                        >
                          <option value="">-- Seleccionar docente del padrón {selectedYear} --</option>
                          {docentes.map((d) => (
                            <option key={d.dni} value={d.dni}>
                              {d.dni} — {d.apellidosNombres} ({d.grado} {d.seccion})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-600">O ingresar DNI manual</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={8}
                          value={newDni}
                          onChange={(e) => setNewDni(e.target.value.replace(/\D/g, "").slice(0, 8))}
                          placeholder="8 dígitos"
                          className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-mono text-slate-900 focus:outline-hidden focus:border-red-500"
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {newRole === "docente" ? (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newIsEf}
                        onChange={(e) => setNewIsEf(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>Es docente de Educación Física (acceso al área EF en todas las aulas)</span>
                    </label>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      El usuario ingresará directamente con su cuenta de Google verificada.
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Autorizar Acceso</span>
                  </button>
                </div>
              </form>

              {/* Authorized Accounts Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                    Cuentas Autorizadas ({accesos.length + 1})
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Super Admin principal protegido en reglas de Firebase
                  </span>
                </div>
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {/* Bootstrap Admin row */}
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-emerald-50/40">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate font-mono">
                        {DEFAULT_ADMIN_EMAIL}
                      </p>
                      <p className="text-[11px] text-emerald-700 font-semibold">
                        Super Administrador PIP (Principal)
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold font-mono shrink-0">
                      ACTIVO
                    </span>
                  </div>

                  {accesos.map((item) => (
                    <div
                      key={item.email}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate font-mono">
                          {item.email}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          <span className="uppercase font-bold text-slate-700">{item.role}</span>
                          {item.docenteNombre ? ` · ${item.docenteNombre}` : ""}
                          {item.docenteDni ? ` · DNI ${item.docenteDni}` : ""}
                          {item.isEducacionFisica ? " · Ed. Física" : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAccesoActive(item)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer border ${
                            item.activo
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                              : "bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200"
                          }`}
                        >
                          {item.activo ? "Activo" : "Suspendido"}
                        </button>
                        {normalizeEmailKey(item.email) !== DEFAULT_ADMIN_EMAIL.toLowerCase() && (
                          <button
                            type="button"
                            onClick={() => handleDeleteAcceso(item.email)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            title="Revocar acceso"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : activeTab === "politicas" ? (
            <form onSubmit={handleSavePolicies} className="space-y-4">
              {/* Temporary Teacher DNI + Celular Transition Mode */}
              <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-amber-700" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-amber-950">
                      Periodo de Transición Docente (DNI + Celular)
                    </h3>
                  </div>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
                      isTransitionLoginCurrentlyActive({
                        ...gestionActiva,
                        transicionDniHabilitada: transicionHabilitada,
                        transicionDniHasta: transicionHasta
                      })
                        ? "bg-amber-200 text-amber-950"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {isTransitionLoginCurrentlyActive({
                      ...gestionActiva,
                      transicionDniHabilitada: transicionHabilitada,
                      transicionDniHasta: transicionHasta
                    })
                      ? `ACTIVO HASTA ${transicionHasta}`
                      : "SOLO GOOGLE"}
                  </span>
                </div>

                <p className="text-xs text-amber-900 leading-relaxed">
                  Permite a los docentes ingresar temporalmente con su <strong>DNI y número de celular</strong> mientras culmina la capacitación y autorización de sus correos Google. El Administrador y Directivos siempre ingresan únicamente con Google.
                </p>

                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-1">
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={transicionHabilitada}
                        onChange={(e) => setTransicionHabilitada(e.target.checked)}
                        className="rounded border-amber-400"
                      />
                      <span>Habilitar acceso temporal con DNI y Celular para docentes</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-bold text-slate-700">
                        Fecha límite automática (máx. 15/01/2027):
                      </label>
                      <input
                        type="date"
                        value={transicionHasta}
                        min="2026-12-24"
                        max={DEFAULT_TRANSICION_DNI_HASTA}
                        onChange={(e) => setTransicionHasta(e.target.value)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs font-mono text-slate-800 focus:outline-hidden focus:border-red-500"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleQuickToggleTransicion}
                    disabled={isSaving}
                    className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                      transicionHabilitada
                        ? "bg-slate-900 hover:bg-slate-800 text-white"
                        : "bg-amber-600 hover:bg-amber-700 text-white"
                    }`}
                  >
                    {transicionHabilitada ? "Cerrar transición ahora (Solo Google)" : "Reactivar transición DNI"}
                  </button>
                </div>

                <p className="text-[11px] text-amber-800">
                  Cierre automático en servidor: pasada la quincena de enero (15/01/2027) o al desactivar este control, las reglas de Firebase bloquean el ingreso por DNI automáticamente.
                </p>
              </div>

              {/* Session Inactivity Timeout */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-700" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Cierre Automático por Inactividad
                  </h3>
                </div>
                <p className="text-xs text-slate-600">
                  Cierra la sesión automáticamente si el equipo del AIP o aula queda sin actividad, protegiendo las fichas de estudiantes y registros.
                </p>
                <select
                  value={sessionTimeoutMinutes}
                  onChange={(e) => setSessionTimeoutMinutes(Number(e.target.value))}
                  className="w-full sm:w-64 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-800 focus:outline-hidden focus:border-red-500"
                >
                  <option value={15}>15 minutos (Alta seguridad)</option>
                  <option value={30}>30 minutos (Recomendado)</option>
                  <option value={60}>60 minutos</option>
                  <option value={120}>2 horas</option>
                  <option value={0}>Desactivado</option>
                </select>
              </div>

              {/* Secondary PBKDF2-Hashed PIN for Archive Unlock */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Key className="w-4 h-4 text-red-600" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      PIN Secundario Cifrado (Protección de Histórico 2026)
                    </h3>
                  </div>
                  {securityConfig.secondaryPinHash && (
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      Hash PBKDF2 configurado
                    </span>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requirePinForArchive}
                    onChange={(e) => setRequirePinForArchive(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Exigir PIN secundario antes de desbloquear la edición de años archivados (ej. 2026)</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">
                      {securityConfig.secondaryPinHash ? "Nuevo PIN (opcional para cambiar)" : "Definir PIN (mín. 6 caracteres)"}
                    </label>
                    <input
                      type="password"
                      value={newSecondaryPin}
                      onChange={(e) => setNewSecondaryPin(e.target.value)}
                      placeholder="••••••"
                      autoComplete="new-password"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-mono focus:outline-hidden focus:border-red-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Confirmar PIN</label>
                    <input
                      type="password"
                      value={confirmSecondaryPin}
                      onChange={(e) => setConfirmSecondaryPin(e.target.value)}
                      placeholder="••••••"
                      autoComplete="new-password"
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-mono focus:outline-hidden focus:border-red-500"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  El PIN nunca se guarda en texto plano: se cifra con PBKDF2-SHA256 y sal criptográfica aleatoria antes de almacenarse.
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? "Guardando..." : "Guardar Políticas de Seguridad"}</span>
                </button>
              </div>
            </form>
          ) : (
            /* Immutable Security Audit Log Tab */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600">
                  Registro inmutable de inicios de sesión, cambios de permisos, gestiones escolares y eliminaciones. Nadie puede editar ni borrar esta bitácora.
                </p>
              </div>

              {auditLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 border border-slate-200 rounded-xl">
                  Aún no hay eventos registrados en la bitácora de auditoría.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden max-h-96 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                      <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-3">Fecha / Hora</th>
                        <th className="py-2.5 px-3">Evento</th>
                        <th className="py-2.5 px-3">Usuario</th>
                        <th className="py-2.5 px-3">Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 whitespace-nowrap font-mono text-[10px] text-slate-500 tabular-nums">
                            {new Date(log.createdAt).toLocaleString("es-PE", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit"
                            })}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                log.eventType.includes("DENIED") || log.eventType.includes("REVOKED") || log.eventType.includes("DELETED")
                                  ? "bg-red-100 text-red-700"
                                  : log.eventType.includes("GESTION") || log.eventType.includes("CONFIG")
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-700"
                              }`}
                            >
                              {log.eventType}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-700 max-w-[160px] truncate">
                            {log.actorEmail}
                          </td>
                          <td className="py-2 px-3 text-[11px] text-slate-600">
                            {log.details} <span className="text-slate-400 font-mono">({log.anioGestion})</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-500">
            Reglas Zero-Trust activas en Firebase Firestore
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
