import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Calendar,
  Archive,
  Lock,
  Unlock,
  Plus,
  Users,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check
} from "lucide-react";
import {
  AuthUser,
  Docente,
  GestionActivaConfig,
  GestionEscolar,
  SecurityConfig
} from "../types";
import {
  copyDocentesToYear,
  getDocentesOnce,
  LEGACY_ARCHIVE_YEAR,
  recordAuditEvent,
  saveGestionActivaToFirebase,
  saveGestionEscolarToFirebase
} from "../firebase";
import { ActionRateLimiter, verifySecretPBKDF2 } from "../utils/security";

interface GestionEscolarModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedYear: number;
  onSelectYear: (year: number) => void;
  gestionActiva: GestionActivaConfig;
  gestionesMap: Record<number, GestionEscolar>;
  currentUser: AuthUser;
  securityConfig: SecurityConfig;
  onNotify: (text: string, type?: "success" | "info" | "error") => void;
}

export default function GestionEscolarModal({
  isOpen,
  onClose,
  selectedYear,
  onSelectYear,
  gestionActiva,
  gestionesMap,
  currentUser,
  securityConfig,
  onNotify
}: GestionEscolarModalProps) {
  const isAdmin = currentUser.role === "admin";
  const pinLimiterRef = useRef(new ActionRateLimiter(5, 30_000));

  const [newYearNum, setNewYearNum] = useState<number>(() => {
    const maxYear = Math.max(...gestionActiva.aniosDisponibles, 2027);
    return maxYear + 1;
  });
  const [newYearDenom, setNewYearDenom] = useState("");
  const [isCreatingYear, setIsCreatingYear] = useState(false);

  // Archive unlock PIN verification prompt
  const [pinPromptYear, setPinPromptYear] = useState<number | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  // Selective teacher import from 2026 -> active target year (explicit, never automatic)
  const [showCopyPanel, setShowCopyPanel] = useState(false);
  const [sourceYear, setSourceYear] = useState<number>(LEGACY_ARCHIVE_YEAR);
  const [sourceDocentes, setSourceDocentes] = useState<Docente[]>([]);
  const [selectedDnis, setSelectedDnis] = useState<Set<string>>(new Set());
  const [loadingSource, setLoadingSource] = useState(false);
  const [copyingDocentes, setCopyingDocentes] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const maxYear = Math.max(...gestionActiva.aniosDisponibles, 2027);
      setNewYearNum(maxYear + 1);
      setPinPromptYear(null);
      setPinInput("");
      setPinError(null);
      setShowCopyPanel(false);
    }
  }, [isOpen, gestionActiva.aniosDisponibles]);

  if (!isOpen) return null;

  const sortedYears = Array.from(
    new Set([...gestionActiva.aniosDisponibles, 2027, 2026])
  ).sort((a, b) => b - a);

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (newYearNum < 2026 || newYearNum > 2099) {
      onNotify("Ingrese un año escolar válido entre 2026 y 2099.", "error");
      return;
    }
    if (gestionActiva.aniosDisponibles.includes(newYearNum)) {
      onNotify(`La Gestión Escolar ${newYearNum} ya existe.`, "info");
      return;
    }

    setIsCreatingYear(true);
    try {
      const nowIso = new Date().toISOString();
      const nuevaGestion: GestionEscolar = {
        anio: newYearNum,
        nombre: `Gestión Escolar ${newYearNum}`,
        denominacionOficial:
          newYearDenom.trim() || `Año Escolar ${newYearNum} — I.E.P.M. N° 24009`,
        estado: "activa",
        soloLectura: false,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      await saveGestionEscolarToFirebase(nuevaGestion);
      await saveGestionActivaToFirebase({
        ...gestionActiva,
        aniosDisponibles: [...gestionActiva.aniosDisponibles, newYearNum],
        updatedAt: nowIso
      });
      await recordAuditEvent({
        eventType: "GESTION_CREATED",
        actorRole: currentUser.role,
        targetPath: `gestiones/${newYearNum}`,
        details: `Aperturada nueva Gestión Escolar ${newYearNum}`,
        anioGestion: newYearNum
      });
      setNewYearDenom("");
      onSelectYear(newYearNum);
      onNotify(`Gestión Escolar ${newYearNum} aperturada con registros propios.`, "success");
    } catch {
      onNotify("No se pudo crear la nueva gestión escolar.", "error");
    } finally {
      setIsCreatingYear(false);
    }
  };

  const applyArchiveToggle = async (year: number, nextSoloLectura: boolean) => {
    const existing = gestionesMap[year];
    const nowIso = new Date().toISOString();
    const updatedGestion: GestionEscolar = {
      anio: year,
      nombre: existing?.nombre || `Gestión Escolar ${year}`,
      denominacionOficial:
        existing?.denominacionOficial || `Año Escolar ${year} — I.E.P.M. N° 24009`,
      estado: nextSoloLectura ? "cerrada" : "activa",
      soloLectura: nextSoloLectura,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    };
    const nextArchivados = nextSoloLectura
      ? Array.from(new Set([...gestionActiva.aniosArchivados, year]))
      : gestionActiva.aniosArchivados.filter((y) => y !== year);

    let nextAnioActivo = gestionActiva.anioActivo;
    if (nextSoloLectura && year === gestionActiva.anioActivo) {
      const openCandidate = sortedYears.find((y) => y !== year && !nextArchivados.includes(y));
      if (openCandidate) {
        nextAnioActivo = openCandidate;
      }
    }

    await saveGestionEscolarToFirebase(updatedGestion);
    await saveGestionActivaToFirebase({
      ...gestionActiva,
      anioActivo: nextAnioActivo,
      aniosArchivados: nextArchivados,
      updatedAt: nowIso
    });
    await recordAuditEvent({
      eventType: "GESTION_ARCHIVE_TOGGLED",
      actorRole: currentUser.role,
      targetPath: `gestiones/${year}`,
      details: `Gestión ${year} cambiada a ${nextSoloLectura ? "Cerrada (Solo Lectura)" : "Abierta (Edición Activa)"}`,
      anioGestion: year
    });
    onNotify(
      nextSoloLectura
        ? `Gestión ${year} cerrada en modo Archivo Histórico (solo lectura).`
        : `Gestión ${year} reabierta: edición habilitada para docentes y administrador.`,
      "info"
    );
  };

  const handleToggleReadOnly = async (year: number) => {
    if (!isAdmin) return;
    const isCurrentlyArchived =
      gestionActiva.aniosArchivados.includes(year) || gestionesMap[year]?.soloLectura;

    // If unlocking an archived year and secondary PIN protection is enabled, verify PIN first
    if (
      isCurrentlyArchived &&
      securityConfig.requireSecondaryPinForArchiveUnlock &&
      securityConfig.secondaryPinHash &&
      securityConfig.secondaryPinSalt
    ) {
      setPinPromptYear(year);
      setPinInput("");
      setPinError(null);
      return;
    }

    try {
      await applyArchiveToggle(year, !isCurrentlyArchived);
    } catch {
      onNotify("No se pudo actualizar el estado de protección de la gestión.", "error");
    }
  };

  const handleConfirmPinUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinPromptYear === null) return;

    const rateStatus = pinLimiterRef.current.checkBlocked();
    if (rateStatus.blocked) {
      setPinError(
        `Demasiados intentos fallidos. Espere ${rateStatus.remainingSeconds} segundos antes de reintentar.`
      );
      return;
    }

    const ok = await verifySecretPBKDF2(
      pinInput,
      securityConfig.secondaryPinHash,
      securityConfig.secondaryPinSalt
    );

    if (!ok) {
      const fail = pinLimiterRef.current.recordFailure();
      setPinError(
        fail.blocked
          ? `PIN incorrecto. Bloqueado por ${fail.remainingSeconds} segundos.`
          : `PIN incorrecto. Intentos restantes: ${fail.attemptsLeft}.`
      );
      return;
    }

    pinLimiterRef.current.reset();
    try {
      await applyArchiveToggle(pinPromptYear, false);
      setPinPromptYear(null);
      setPinInput("");
      setPinError(null);
    } catch {
      setPinError("No se pudo desbloquear el archivo.");
    }
  };

  const handleSetDefaultActiveYear = async (year: number) => {
    if (!isAdmin) return;
    try {
      await saveGestionActivaToFirebase({
        ...gestionActiva,
        anioActivo: year,
        updatedAt: new Date().toISOString()
      });
      onSelectYear(year);
      onNotify(`Gestión ${year} establecida como año escolar predeterminado del portal.`, "success");
    } catch {
      onNotify("No se pudo actualizar el año predeterminado.", "error");
    }
  };

  const handleOpenCopyDocentes = async (fromYear: number) => {
    setSourceYear(fromYear);
    setShowCopyPanel(true);
    setLoadingSource(true);
    setSelectedDnis(new Set());
    try {
      const list = await getDocentesOnce(fromYear);
      list.sort((a, b) => (a.apellidosNombres || "").localeCompare(b.apellidosNombres || "", "es"));
      setSourceDocentes(list);
    } catch {
      onNotify(`No se pudo cargar el padrón docente de ${fromYear}.`, "error");
      setSourceDocentes([]);
    } finally {
      setLoadingSource(false);
    }
  };

  const handleCopySelectedDocentes = async () => {
    if (selectedDnis.size === 0) return;
    setCopyingDocentes(true);
    try {
      const chosen = sourceDocentes.filter((d) => selectedDnis.has(d.dni));
      const count = await copyDocentesToYear(chosen, selectedYear);
      await recordAuditEvent({
        eventType: "DOCENTES_COPIED_YEAR",
        actorRole: currentUser.role,
        targetPath: `gestiones/${selectedYear}/docentes`,
        details: `Copiados ${count} docentes seleccionados desde ${sourceYear} hacia Gestión ${selectedYear}`,
        anioGestion: selectedYear
      });
      onNotify(
        `Se copiaron ${count} docentes seleccionados a la Gestión ${selectedYear} (los registros de ${sourceYear} permanecen intactos).`,
        "success"
      );
      setShowCopyPanel(false);
    } catch {
      onNotify("Ocurrió un error al copiar los docentes seleccionados.", "error");
    } finally {
      setCopyingDocentes(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 bg-[#0B1E36] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-300">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-600 text-white font-mono">
                Histórico & Gestiones Anuales
              </span>
              <h2 className="text-base font-black text-white mt-0.5">
                Administración de Años Escolares (2026 / 2027+)
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* PIN Unlock Prompt if triggered */}
          {pinPromptYear !== null && (
            <form
              onSubmit={handleConfirmPinUnlock}
              className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-black text-amber-900">
                <Lock className="w-4 h-4 text-amber-700" />
                Verificación de PIN Secundario — Desbloquear Histórico {pinPromptYear}
              </div>
              {pinError && (
                <p className="text-xs text-red-700 font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {pinError}
                </p>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Ingrese su PIN secundario"
                  required
                  className="flex-1 px-3 py-2 rounded-lg bg-white border border-amber-300 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setPinPromptYear(null)}
                  className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {/* Available School Years List */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-600">
              Gestiones Escolares Disponibles
            </h3>

            <div className="space-y-2.5">
              {sortedYears.map((year) => {
                const meta = gestionesMap[year];
                const isSelected = selectedYear === year;
                const isDefaultActive = gestionActiva.anioActivo === year;
                const isArchived =
                  gestionActiva.aniosArchivados.includes(year) || Boolean(meta?.soloLectura);

                return (
                  <div
                    key={year}
                    className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isSelected
                        ? "bg-slate-900 text-white border-slate-900 shadow-md"
                        : "bg-slate-50 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-black font-mono">
                          Gestión {year}
                        </span>
                        {isDefaultActive && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white">
                            Vigente
                          </span>
                        )}
                        {isArchived ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                            <Archive className="w-3 h-3" />
                            Histórico (Solo Lectura)
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isSelected
                                ? "bg-white/15 text-slate-200"
                                : "bg-blue-100 text-blue-800"
                            }`}
                          >
                            Edición Activa
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-[11px] truncate ${
                          isSelected ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        {isArchived
                          ? `Gestión ${year} cerrada en solo lectura (docentes, AIP, biblioteca, calendario y fichas preservados intactos).`
                          : year === LEGACY_ARCHIVE_YEAR
                          ? "Gestión escolar 2026 abierta y editable (docentes, AIP, biblioteca, calendario y fichas) hasta su cierre manual."
                          : meta?.denominacionOficial || `Administración y registros propios del año escolar ${year}.`}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      {!isSelected ? (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectYear(year);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                        >
                          Cambiar a {year}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          En pantalla
                        </span>
                      )}

                      {isAdmin && !isDefaultActive && !isArchived && (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultActiveYear(year)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border ${
                            isSelected
                              ? "border-white/20 text-slate-200 hover:bg-white/10"
                              : "border-slate-300 text-slate-700 bg-white hover:bg-slate-100"
                          }`}
                          title="Establecer como gestión predeterminada al iniciar sesión"
                        >
                          Fijar vigente
                        </button>
                      )}

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleToggleReadOnly(year)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border ${
                            isArchived
                              ? isSelected
                                ? "border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/20"
                                : "border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100"
                              : isSelected
                              ? "border-amber-400/40 text-amber-300 hover:bg-amber-500/20"
                              : "border-amber-300 text-amber-900 bg-amber-50 hover:bg-amber-100"
                          }`}
                          title={
                            isArchived
                              ? "Reabrir esta gestión para permitir edición nuevamente"
                              : "Cerrar esta gestión y pasarla a modo Histórico (solo lectura)"
                          }
                        >
                          {isArchived ? (
                            <>
                              <Unlock className="w-3.5 h-3.5" />
                              <span>Reabrir edición</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              <span>Cerrar gestión</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Admin Tool: Optional Selective Teacher Import from 2026 to Current Active Year */}
          {isAdmin && selectedYear !== LEGACY_ARCHIVE_YEAR && (
            <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-black text-blue-950 flex items-center gap-1.5">
                    <Copy className="w-4 h-4 text-blue-700" />
                    Traslado Selectivo de Docentes a Gestión {selectedYear}
                  </h3>
                  <p className="text-[11px] text-blue-800 mt-0.5">
                    Opcional: elija solo los docentes reales del Histórico 2026 que continúan en {selectedYear} sin copiar datos de prueba.
                  </p>
                </div>
                {!showCopyPanel && (
                  <button
                    type="button"
                    onClick={() => handleOpenCopyDocentes(LEGACY_ARCHIVE_YEAR)}
                    className="shrink-0 px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Elegir desde 2026
                  </button>
                )}
              </div>

              {showCopyPanel && (
                <div className="bg-white rounded-xl border border-blue-200 p-3 space-y-3">
                  {loadingSource ? (
                    <p className="text-xs text-slate-500 text-center py-4">
                      Cargando docentes del Histórico {sourceYear}...
                    </p>
                  ) : sourceDocentes.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">
                      No se encontraron docentes en la gestión {sourceYear}.
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-xs pb-1 border-b border-slate-100">
                        <span className="font-bold text-slate-700">
                          Seleccione los docentes a copiar ({selectedDnis.size} de {sourceDocentes.length})
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedDnis(new Set(sourceDocentes.map((d) => d.dni)))}
                            className="text-[11px] text-blue-700 font-bold hover:underline cursor-pointer"
                          >
                            Todos
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedDnis(new Set())}
                            className="text-[11px] text-slate-500 font-bold hover:underline cursor-pointer"
                          >
                            Ninguno
                          </button>
                        </div>
                      </div>

                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                        {sourceDocentes.map((d) => {
                          const checked = selectedDnis.has(d.dni);
                          return (
                            <label
                              key={d.dni}
                              className="flex items-center gap-2.5 py-2 px-1.5 hover:bg-slate-50 cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  const next = new Set(selectedDnis);
                                  if (checked) next.delete(d.dni);
                                  else next.add(d.dni);
                                  setSelectedDnis(next);
                                }}
                                className="rounded border-slate-300"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="font-bold text-slate-800 truncate">{d.apellidosNombres}</p>
                                <p className="text-[10px] text-slate-500 font-mono">
                                  DNI {d.dni} · {d.grado} &quot;{d.seccion}&quot; · {d.especialidad}
                                </p>
                              </div>
                            </label>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setShowCopyPanel(false)}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={selectedDnis.size === 0 || copyingDocentes}
                          onClick={handleCopySelectedDocentes}
                          className="px-4 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>
                            {copyingDocentes
                              ? "Copiando..."
                              : `Copiar ${selectedDnis.size} a Gestión ${selectedYear}`}
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Admin Tool: Open a New Future School Year */}
          {isAdmin && (
            <form
              onSubmit={handleCreateYear}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
            >
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-red-600" />
                Aperturar Futura Gestión Escolar
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="number"
                  min={2027}
                  max={2099}
                  value={newYearNum}
                  onChange={(e) => setNewYearNum(Number(e.target.value))}
                  required
                  className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold text-slate-900"
                />
                <input
                  type="text"
                  maxLength={200}
                  value={newYearDenom}
                  onChange={(e) => setNewYearDenom(e.target.value)}
                  placeholder="Denominación oficial del año (opcional)"
                  className="sm:col-span-2 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs text-slate-800"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isCreatingYear}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isCreatingYear ? "Aperturando..." : `Crear Gestión ${newYearNum}`}</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-500">
            El catálogo físico de libros en stock se mantiene compartido entre años.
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
