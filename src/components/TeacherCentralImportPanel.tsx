import React, { useEffect, useMemo, useState } from "react";
import {
  Database,
  Search,
  Check,
  Edit3,
  RotateCcw,
  Users,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  UserCheck
} from "lucide-react";
import {
  Docente,
  GRADOS_LIST,
  SECCIONES_LIST,
  ESPECIALIDADES_LIST,
  CONDICIONES_LIST,
  ESCALAS_LIST,
  JORNADAS_LIST
} from "../types";
import { getDocentesOnce, LEGACY_ARCHIVE_YEAR } from "../firebase";

interface TeacherCentralImportPanelProps {
  targetYear: number;
  availableYears: number[];
  existingDocentesInTarget: Docente[];
  onImportDocentes: (editedDocentes: Docente[], sourceYear: number) => Promise<void>;
  onCancel: () => void;
}

type StatusFilter = "todos" | "pendientes" | "existentes";

function hasTeacherChanged(orig: Docente, edited: Docente): boolean {
  return (
    orig.apellidosNombres.trim() !== edited.apellidosNombres.trim() ||
    orig.grado !== edited.grado ||
    orig.seccion !== edited.seccion ||
    orig.especialidad.trim() !== edited.especialidad.trim() ||
    orig.condicion !== edited.condicion ||
    orig.escala !== edited.escala ||
    Number(orig.jornadaLaboral) !== Number(edited.jornadaLaboral) ||
    orig.celular.trim() !== edited.celular.trim() ||
    orig.correo.trim().toLowerCase() !== edited.correo.trim().toLowerCase() ||
    orig.fechaNacimiento !== edited.fechaNacimiento
  );
}

function validateEditedDocente(d: Docente): string | null {
  if (!/^[0-9]{8}$/.test(d.dni)) {
    return "El DNI debe tener 8 dígitos.";
  }
  if (!d.apellidosNombres || d.apellidosNombres.trim().length < 5) {
    return "Ingrese apellidos y nombres completos (mínimo 5 caracteres).";
  }
  if (!/^9[0-9]{8}$/.test(d.celular.replace(/\D/g, ""))) {
    return "El celular debe tener 9 dígitos e iniciar con 9.";
  }
  const cleanEmail = (d.correo || "").trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return "Ingrese un correo electrónico válido.";
  }
  if (!d.especialidad || !d.especialidad.trim()) {
    return "Especifique la especialidad académica.";
  }
  return null;
}

export default function TeacherCentralImportPanel({
  targetYear,
  availableYears,
  existingDocentesInTarget,
  onImportDocentes,
  onCancel
}: TeacherCentralImportPanelProps) {
  const sourceYears = useMemo(() => {
    const uniq = Array.from(new Set([...availableYears, LEGACY_ARCHIVE_YEAR]))
      .filter((y) => y !== targetYear)
      .sort((a, b) => a - b);
    return uniq;
  }, [availableYears, targetYear]);

  const defaultSource = sourceYears.includes(LEGACY_ARCHIVE_YEAR)
    ? LEGACY_ARCHIVE_YEAR
    : sourceYears[sourceYears.length - 1] ?? LEGACY_ARCHIVE_YEAR;

  const [sourceYear, setSourceYear] = useState<number>(defaultSource);
  const [sourceDocentes, setSourceDocentes] = useState<Docente[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("todos");

  const [selectedDnis, setSelectedDnis] = useState<Set<string>>(new Set());
  const [draftsByDni, setDraftsByDni] = useState<Record<string, Docente>>({});
  const [expandedDnis, setExpandedDnis] = useState<Set<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [isImporting, setIsImporting] = useState(false);

  const existingTargetDniSet = useMemo(
    () => new Set(existingDocentesInTarget.map((d) => d.dni)),
    [existingDocentesInTarget]
  );

  const loadSourceTeachers = async (yearToLoad: number) => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await getDocentesOnce(yearToLoad);
      list.sort((a, b) =>
        (a.apellidosNombres || "").localeCompare(b.apellidosNombres || "", "es")
      );
      setSourceDocentes(list);
      setSelectedDnis(new Set());
      setDraftsByDni({});
      setExpandedDnis(new Set());
      setRowErrors({});
    } catch {
      setLoadError(`No se pudo cargar la base central de docentes de la Gestión ${yearToLoad}.`);
      setSourceDocentes([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!sourceYears.includes(sourceYear) && sourceYears.length > 0) {
      setSourceYear(defaultSource);
      return;
    }
    void loadSourceTeachers(sourceYear);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceYear, targetYear]);

  const getDraft = (orig: Docente): Docente => draftsByDni[orig.dni] || orig;

  const updateDraftField = <K extends keyof Docente>(
    orig: Docente,
    field: K,
    value: Docente[K]
  ) => {
    const current = getDraft(orig);
    const updated: Docente = { ...current, [field]: value };
    setDraftsByDni((prev) => ({ ...prev, [orig.dni]: updated }));
    setSelectedDnis((prev) => {
      if (prev.has(orig.dni)) return prev;
      const next = new Set(prev);
      next.add(orig.dni);
      return next;
    });
    setRowErrors((prev) => {
      if (!prev[orig.dni]) return prev;
      const copy = { ...prev };
      delete copy[orig.dni];
      return copy;
    });
  };

  const resetDraft = (dni: string) => {
    setDraftsByDni((prev) => {
      const copy = { ...prev };
      delete copy[dni];
      return copy;
    });
    setRowErrors((prev) => {
      const copy = { ...prev };
      delete copy[dni];
      return copy;
    });
  };

  const toggleSelect = (dni: string) => {
    setSelectedDnis((prev) => {
      const next = new Set(prev);
      if (next.has(dni)) {
        next.delete(dni);
      } else {
        next.add(dni);
      }
      return next;
    });
  };

  const toggleExpand = (orig: Docente) => {
    setExpandedDnis((prev) => {
      const next = new Set(prev);
      if (next.has(orig.dni)) {
        next.delete(orig.dni);
      } else {
        next.add(orig.dni);
        setSelectedDnis((sel) => {
          if (sel.has(orig.dni)) return sel;
          const nextSel = new Set(sel);
          nextSel.add(orig.dni);
          return nextSel;
        });
      }
      return next;
    });
  };

  const filteredDocentes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return sourceDocentes.filter((d) => {
      const alreadyInTarget = existingTargetDniSet.has(d.dni);
      if (statusFilter === "pendientes" && alreadyInTarget) return false;
      if (statusFilter === "existentes" && !alreadyInTarget) return false;
      if (!q) return true;
      const draft = draftsByDni[d.dni] || d;
      return (
        draft.apellidosNombres.toLowerCase().includes(q) ||
        draft.dni.includes(q) ||
        draft.grado.toLowerCase().includes(q) ||
        draft.especialidad.toLowerCase().includes(q)
      );
    });
  }, [sourceDocentes, searchTerm, statusFilter, existingTargetDniSet, draftsByDni]);

  const pendingCount = useMemo(
    () => sourceDocentes.filter((d) => !existingTargetDniSet.has(d.dni)).length,
    [sourceDocentes, existingTargetDniSet]
  );

  const modifiedSelectedCount = useMemo(() => {
    let count = 0;
    for (const orig of sourceDocentes) {
      if (!selectedDnis.has(orig.dni)) continue;
      const draft = draftsByDni[orig.dni];
      if (draft && hasTeacherChanged(orig, draft)) count += 1;
    }
    return count;
  }, [sourceDocentes, selectedDnis, draftsByDni]);

  const handleSelectPending = () => {
    const next = new Set(selectedDnis);
    filteredDocentes.forEach((d) => {
      if (!existingTargetDniSet.has(d.dni)) next.add(d.dni);
    });
    setSelectedDnis(next);
  };

  const handleSelectVisible = () => {
    const next = new Set(selectedDnis);
    filteredDocentes.forEach((d) => next.add(d.dni));
    setSelectedDnis(next);
  };

  const handleClearSelection = () => {
    setSelectedDnis(new Set());
    setRowErrors({});
  };

  const handleConfirmImport = async () => {
    if (selectedDnis.size === 0 || isImporting) return;

    const chosen: Docente[] = [];
    const newErrors: Record<string, string> = {};
    const expandInvalid = new Set(expandedDnis);

    for (const orig of sourceDocentes) {
      if (!selectedDnis.has(orig.dni)) continue;
      const draft = getDraft(orig);
      const cleanDocente: Docente = {
        ...draft,
        dni: orig.dni,
        apellidosNombres: draft.apellidosNombres.trim(),
        celular: draft.celular.replace(/\D/g, "").slice(0, 9),
        correo: draft.correo.trim().toLowerCase(),
        especialidad: draft.especialidad.trim(),
        jornadaLaboral: Number(draft.jornadaLaboral) || 30
      };
      const err = validateEditedDocente(cleanDocente);
      if (err) {
        newErrors[orig.dni] = err;
        expandInvalid.add(orig.dni);
      } else {
        chosen.push(cleanDocente);
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setRowErrors(newErrors);
      setExpandedDnis(expandInvalid);
      return;
    }

    setIsImporting(true);
    try {
      await onImportDocentes(chosen, sourceYear);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-[#0B1E36] text-white px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-blue-500/20 border border-blue-400/30 text-blue-300 shrink-0 mt-0.5">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-amber-300 font-mono">
              Incorporación Selectiva · Base de Datos Central
            </p>
            <h4 className="text-sm sm:text-base font-black text-white">
              Importar Docentes que Continúan hacia la Gestión {targetYear}
            </h4>
            <p className="text-xs text-slate-300 mt-0.5">
              Seleccione varios docentes de la base central ({sourceYear}), modifique su nuevo grado, sección, condición o datos de contacto si cambiaron, e incorpórelos a {targetYear} sin alterar los registros de {sourceYear}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {sourceYears.length > 1 && (
            <div className="flex items-center gap-1.5 bg-white/10 border border-white/15 rounded-xl px-2.5 py-1.5">
              <span className="text-[10px] font-bold uppercase text-slate-300">Origen:</span>
              <select
                value={sourceYear}
                onChange={(e) => setSourceYear(Number(e.target.value))}
                className="bg-transparent text-white text-xs font-mono font-bold focus:outline-none cursor-pointer"
              >
                {sourceYears.map((y) => (
                  <option key={y} value={y} className="text-slate-900 bg-white">
                    Gestión {y}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            onClick={() => void loadSourceTeachers(sourceYear)}
            disabled={loading}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-colors cursor-pointer disabled:opacity-50"
            title="Recargar docentes desde la base central"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Filter & Bulk Selection Toolbar */}
      <div className="p-4 bg-slate-50 border-b border-slate-200 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por apellidos, DNI, grado o especialidad..."
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>

          {/* Status Filter Buttons */}
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setStatusFilter("todos")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                statusFilter === "todos"
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              Todos ({sourceDocentes.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("pendientes")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                statusFilter === "pendientes"
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              Pendientes ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("existentes")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                statusFilter === "existentes"
                  ? "bg-emerald-600 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              Ya en {targetYear} ({sourceDocentes.length - pendingCount})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectPending}
              disabled={pendingCount === 0}
              className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-[11px] font-bold cursor-pointer disabled:opacity-45"
            >
              Seleccionar pendientes ({pendingCount})
            </button>
            <button
              type="button"
              onClick={handleSelectVisible}
              disabled={filteredDocentes.length === 0}
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold cursor-pointer disabled:opacity-45"
            >
              Seleccionar visibles ({filteredDocentes.length})
            </button>
            {selectedDnis.size > 0 && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-red-50 text-red-700 border border-red-200 text-[11px] font-bold cursor-pointer"
              >
                Limpiar selección
              </button>
            )}
          </div>

          <span className="text-[11px] font-semibold text-slate-500">
            Haga clic en <span className="font-bold text-slate-700">«Editar datos {targetYear}»</span> en cualquier docente para actualizar su aula, condición o contacto antes de guardar.
          </span>
        </div>
      </div>

      {/* Main List */}
      <div className="p-4 max-h-[58vh] overflow-y-auto space-y-2.5 bg-slate-50/40">
        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-500">
            <div className="w-7 h-7 rounded-full border-2 border-slate-300 border-t-blue-600 animate-spin" />
            <p className="text-xs font-semibold">
              Cargando docentes desde la Base Central {sourceYear}...
            </p>
          </div>
        ) : loadError ? (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        ) : filteredDocentes.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-slate-500">
            <Users className="w-8 h-8 mx-auto text-slate-300" />
            <p className="text-xs font-bold text-slate-700">
              {sourceDocentes.length === 0
                ? `No hay docentes registrados todavía en la Gestión ${sourceYear}.`
                : "No se encontraron docentes con ese filtro o búsqueda."}
            </p>
          </div>
        ) : (
          filteredDocentes.map((orig) => {
            const isSelected = selectedDnis.has(orig.dni);
            const isExpanded = expandedDnis.has(orig.dni);
            const alreadyInTarget = existingTargetDniSet.has(orig.dni);
            const draft = getDraft(orig);
            const isModified = hasTeacherChanged(orig, draft);
            const errMsg = rowErrors[orig.dni];
            const isPredefinedSpec = (ESPECIALIDADES_LIST as string[]).includes(draft.especialidad);

            return (
              <div
                key={orig.dni}
                className={`rounded-xl border transition-all bg-white ${
                  errMsg
                    ? "border-red-400 ring-2 ring-red-500/15"
                    : isSelected
                    ? "border-blue-400 ring-2 ring-blue-500/10 shadow-xs"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                {/* Row Summary */}
                <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(orig.dni)}
                      className="mt-1 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-xs sm:text-sm font-black text-slate-900 truncate">
                          {draft.apellidosNombres}
                        </p>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                          DNI {orig.dni}
                        </span>
                        {alreadyInTarget && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            Ya en {targetYear}
                          </span>
                        )}
                        {isModified && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                            Modificado para {targetYear}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-bold text-slate-700">
                          {draft.grado} &quot;{draft.seccion}&quot;
                        </span>
                        <span>·</span>
                        <span>{draft.especialidad}</span>
                        <span>·</span>
                        <span>{draft.condicion}</span>
                        <span>·</span>
                        <span className="font-mono">{draft.celular}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 pl-7 sm:pl-0">
                    {isModified && (
                      <button
                        type="button"
                        onClick={() => resetDraft(orig.dni)}
                        className="px-2 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 flex items-center gap-1 cursor-pointer"
                        title={`Restaurar datos originales de ${sourceYear}`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span className="hidden md:inline">Restaurar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleExpand(orig)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isExpanded
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white hover:bg-blue-50 text-blue-800 border-blue-200"
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Editar datos {targetYear}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Row Validation Error */}
                {errMsg && (
                  <div className="mx-3.5 mb-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{errMsg}</span>
                  </div>
                )}

                {/* Inline Editor for Target Year Customization */}
                {isExpanded && (
                  <div className="px-4 pb-4 pt-3 border-t border-slate-100 bg-blue-50/35 space-y-3">
                    <p className="text-[11px] font-bold text-blue-900">
                      Ajuste los datos del docente para la Gestión {targetYear} (no modifica su ficha de {sourceYear}):
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Apellidos y Nombres
                        </label>
                        <input
                          type="text"
                          value={draft.apellidosNombres}
                          onChange={(e) =>
                            updateDraftField(orig, "apellidosNombres", e.target.value)
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Nuevo Grado ({targetYear})
                        </label>
                        <select
                          value={draft.grado}
                          onChange={(e) => updateDraftField(orig, "grado", e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          {GRADOS_LIST.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Nueva Sección ({targetYear})
                        </label>
                        <select
                          value={draft.seccion}
                          onChange={(e) => updateDraftField(orig, "seccion", e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          {SECCIONES_LIST.map((s) => (
                            <option key={s} value={s}>
                              Sección {s}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Especialidad
                        </label>
                        <select
                          value={isPredefinedSpec ? draft.especialidad : "Otra"}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateDraftField(
                              orig,
                              "especialidad",
                              val === "Otra" ? "" : val
                            );
                          }}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          {ESPECIALIDADES_LIST.map((spec) => (
                            <option key={spec} value={spec}>
                              {spec}
                            </option>
                          ))}
                        </select>
                        {!isPredefinedSpec && (
                          <input
                            type="text"
                            value={draft.especialidad}
                            onChange={(e) =>
                              updateDraftField(orig, "especialidad", e.target.value)
                            }
                            placeholder="Escriba especialidad..."
                            className="mt-1.5 w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Condición
                        </label>
                        <select
                          value={draft.condicion}
                          onChange={(e) => updateDraftField(orig, "condicion", e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          {CONDICIONES_LIST.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Escala Magisterial
                        </label>
                        <select
                          value={draft.escala}
                          onChange={(e) => updateDraftField(orig, "escala", e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          {ESCALAS_LIST.map((esc) => (
                            <option key={esc} value={esc}>
                              {esc === "Sin Escala" ? esc : `Escala ${esc}`}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Jornada Laboral
                        </label>
                        <select
                          value={draft.jornadaLaboral}
                          onChange={(e) =>
                            updateDraftField(orig, "jornadaLaboral", Number(e.target.value))
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          {JORNADAS_LIST.map((j) => (
                            <option key={j} value={j}>
                              {j} Horas
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Celular (9 dígitos)
                        </label>
                        <input
                          type="text"
                          maxLength={9}
                          value={draft.celular}
                          onChange={(e) =>
                            updateDraftField(
                              orig,
                              "celular",
                              e.target.value.replace(/\D/g, "").slice(0, 9)
                            )
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Correo Electrónico
                        </label>
                        <input
                          type="email"
                          value={draft.correo}
                          onChange={(e) => updateDraftField(orig, "correo", e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Fecha de Nacimiento
                        </label>
                        <input
                          type="date"
                          value={draft.fechaNacimiento}
                          onChange={(e) =>
                            updateDraftField(orig, "fechaNacimiento", e.target.value)
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer Action Bar */}
      <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-slate-600 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-blue-600 shrink-0" />
          <span>
            <span className="font-black text-slate-900">{selectedDnis.size}</span> docente(s) seleccionados
            {modifiedSelectedCount > 0 && (
              <span className="text-amber-700 font-bold">
                {" "}
                · {modifiedSelectedCount} con datos ajustados para {targetYear}
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            Volver al Directorio
          </button>
          <button
            type="button"
            disabled={selectedDnis.size === 0 || isImporting}
            onClick={() => void handleConfirmImport()}
            className="px-4 py-2 rounded-xl bg-[#D92323] hover:bg-red-600 text-white text-xs font-extrabold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isImporting ? (
              <>
                <div className="w-3.5 h-3.5 rounded-full border-2 border-red-200 border-t-white animate-spin" />
                <span>Incorporando a Gestión {targetYear}...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>
                  Incorporar {selectedDnis.size > 0 ? `${selectedDnis.size} ` : ""}a Gestión {targetYear}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
