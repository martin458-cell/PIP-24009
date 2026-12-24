import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  CloudOff,
  Maximize2,
  Minimize2,
  RefreshCw,
  Save,
  Search,
  Users,
  FileCheck2,
  AlertCircle,
  ExternalLink,
  Activity
} from "lucide-react";
import {
  AuthUser,
  Docente,
  FichaTrayectoriaDoc,
  TrayectoriaAulaConfig,
  TrayectoriaInstConfig
} from "../types";
import {
  deleteFichaTrayectoriaFromFirebase,
  patchFichaTrayectoriaAreaToFirebase,
  saveFichaTrayectoriaToFirebase,
  saveTrayectoriaAulaToFirebase,
  subscribeTrayectoriaAula
} from "../firebase";
import { SCHOOL_LOGO_PNG_BASE64 } from "../assets/schoolLogo";

interface TrayectoriaModuleProps {
  docentes: Docente[];
  aulasDirectory?: TrayectoriaAulaConfig[];
  fichas: FichaTrayectoriaDoc[];
  fichasLoaded: boolean;
  fichasError?: string | null;
  currentUser: AuthUser;
  selectedYear: number;
  isReadOnlyYear: boolean;
  onNotify?: (text: string, type?: "success" | "info" | "error") => void;
}

type WorkspaceMode = "tutor" | "ef_primaria";
type SyncStatusState = {
  state: "idle" | "loading" | "saving" | "saved" | "error";
  label: string;
};

const OFFICIAL_YEAR_NAME = "Año de la Esperanza y el Fortalecimiento de la Democracia";

function sanitizeStudentId(rawId: unknown): string {
  const cleaned = String(rawId || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 70);
  if (cleaned.length > 0) return cleaned;
  return `est_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function buildFichaDocId(docenteDni: string, rawStudentId: unknown): string {
  const cleanId = sanitizeStudentId(rawStudentId);
  return `${docenteDni}_${cleanId}`.slice(0, 128);
}

function isEducacionFisicaDocente(especialidad?: string): boolean {
  return /educaci[oó]n\s*f[ií]sica/i.test(especialidad || "");
}

function isNonClassroomRole(docente: Docente): boolean {
  const g = (docente.grado || "").toLowerCase();
  const esp = (docente.especialidad || "").toLowerCase();
  return (
    g.includes("direcci") ||
    g.includes("subdirecci") ||
    g.includes("innovaci") ||
    g.includes("todas") ||
    g.includes("no aplica") ||
    esp.includes("director") ||
    esp.includes("subdirector") ||
    esp.includes("innovaci") ||
    isEducacionFisicaDocente(docente.especialidad)
  );
}

function formatGradoForAnexo3(grado?: string, seccion?: string): string {
  const g = (grado || "").trim();
  const s = (seccion || "").trim();
  if (!g) return "";
  const lower = g.toLowerCase();
  const cleanSec =
    s && !["unica", "única", "no aplica", "-", "todas"].includes(s.toLowerCase())
      ? ` "${s}"`
      : "";

  if (lower.includes("inicial")) {
    return `${g}${cleanSec}`;
  }
  const numMatch = g.match(/^([1-6])/);
  if (numMatch) {
    return `${numMatch[1]}.° de Primaria${cleanSec}`;
  }
  return `${g}${cleanSec}`;
}

function buildDefaultInstConfig(
  docente: Docente,
  mode: WorkspaceMode
): TrayectoriaInstConfig {
  return {
    dre: "Dirección Regional de Educación de Ayacucho",
    ugel: "UGEL Lucanas",
    ie: 'I.E.P.M. N° 24009 "Túpac Amaru II"',
    codigo_modular: "0361493",
    distrito: "Puquio",
    provincia: "Lucanas",
    region: "Ayacucho",
    denominacion: OFFICIAL_YEAR_NAME,
    incluir_norma: true,
    eib: true,
    lengua: "quechua chanka",
    forma_eib: "EIB de fortalecimiento",
    docente: docente.apellidosNombres,
    docente_dni: docente.dni,
    director: "Mag. Félix Venegas Guerrero",
    logo: SCHOOL_LOGO_PNG_BASE64,
    firma_receptor: false,
    grado_def: formatGradoForAnexo3(docente.grado, docente.seccion),
    rol: mode === "ef_primaria" ? "ef_primaria" : "tutor",
    rol_area: mode === "ef_primaria" ? "educacion_fisica" : ""
  };
}

function formatRelativeDate(iso?: string): string {
  if (!iso) return "Sin ediciones";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Sin ediciones";
  return date.toLocaleString("es-PE", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function hasPendingSiagie(student: Record<string, unknown>): boolean {
  const imp = student?.importados;
  if (!imp || typeof imp !== "object") return false;
  return Object.values(imp as Record<string, unknown>).some(Boolean);
}

export default function TrayectoriaModule({
  docentes,
  aulasDirectory = [],
  fichas,
  fichasLoaded,
  fichasError,
  currentUser,
  selectedYear,
  isReadOnlyYear,
  onNotify
}: TrayectoriaModuleProps) {
  const isAdmin = currentUser.role === "admin" || currentUser.role === "directivo";
  const isEfUser =
    currentUser.role === "docente" &&
    (currentUser.isEducacionFisica === true || isEducacionFisicaDocente(currentUser.especialidad));
  const isTutorUser = currentUser.role === "docente" && !isEfUser;

  // Build PII-safe effective classroom directory:
  // Admin/Directivo use full docentes; Ed. Física uses non-PII aulasDirectory + ficha metadata
  const effectiveDocentes = useMemo<Docente[]>(() => {
    const byDni = new Map<string, Docente>();
    docentes.forEach((d) => byDni.set(d.dni, d));

    if (isEfUser) {
      aulasDirectory.forEach((a) => {
        if (!byDni.has(a.docenteDni)) {
          byDni.set(a.docenteDni, {
            dni: a.docenteDni,
            apellidosNombres: a.docenteNombre || `Aula ${a.grado}`,
            grado: a.grado || "Primaria",
            seccion: a.seccion || "",
            correo: "",
            celular: "",
            fechaNacimiento: "",
            especialidad: "Educación Primaria"
          });
        }
      });
      fichas.forEach((f) => {
        if (f.docenteDni && !byDni.has(f.docenteDni)) {
          byDni.set(f.docenteDni, {
            dni: f.docenteDni,
            apellidosNombres: f.docenteNombre || `Aula ${f.grado}`,
            grado: f.grado || "Primaria",
            seccion: f.seccion || "",
            correo: "",
            celular: "",
            fechaNacimiento: "",
            especialidad: "Educación Primaria"
          });
        }
      });
    }
    return Array.from(byDni.values());
  }, [docentes, aulasDirectory, fichas, isEfUser]);

  // Classroom teachers sorted cleanly by grade then section then name
  const sortedDocentes = useMemo(() => {
    return [...effectiveDocentes].sort((a, b) => {
      const aNon = isNonClassroomRole(a) ? 1 : 0;
      const bNon = isNonClassroomRole(b) ? 1 : 0;
      if (aNon !== bNon) return aNon - bNon;
      const gCmp = (a.grado || "").localeCompare(b.grado || "", "es", { numeric: true });
      if (gCmp !== 0) return gCmp;
      const sCmp = (a.seccion || "").localeCompare(b.seccion || "", "es");
      if (sCmp !== 0) return sCmp;
      return (a.apellidosNombres || "").localeCompare(b.apellidosNombres || "", "es");
    });
  }, [effectiveDocentes]);

  const classroomDocentes = useMemo(() => {
    const withRoom = sortedDocentes.filter((d) => !isNonClassroomRole(d));
    return withRoom.length > 0 ? withRoom : sortedDocentes;
  }, [sortedDocentes]);

  // Selected teacher DNI & mode
  const [selectedDocenteDni, setSelectedDocenteDni] = useState<string | null>(() => {
    if (isTutorUser && currentUser.dni) return currentUser.dni;
    return null;
  });
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(
    isEfUser ? "ef_primaria" : "tutor"
  );

  // Admin dashboard filters
  const [searchQuery, setSearchQuery] = useState("");
  const [gradeFilter, setGradeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "empty">("all");
  const [showAllStaff, setShowAllStaff] = useState(false);

  // Iframe workspace state
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [iframeReady, setIframeReady] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>({
    state: "idle",
    label: "Listo"
  });

  // Per-teacher institutional config loaded from Firestore
  const [aulaConfig, setAulaConfig] = useState<TrayectoriaAulaConfig | null>(null);
  const [aulaLoadedForDni, setAulaLoadedForDni] = useState<string | null>(null);

  // Track last hydrated workspace key so Firestore write echoes don't reset the editor
  const hydratedKeyRef = useRef<string | null>(null);

  // Auto-select classroom for Tutor or Ed. Física users when docentes list arrives
  useEffect(() => {
    if (isTutorUser && currentUser.dni) {
      setSelectedDocenteDni(currentUser.dni);
      setWorkspaceMode("tutor");
    } else if (isEfUser) {
      setWorkspaceMode("ef_primaria");
      if (!selectedDocenteDni && classroomDocentes.length > 0) {
        setSelectedDocenteDni(classroomDocentes[0].dni);
      }
    }
  }, [isTutorUser, isEfUser, currentUser.dni, classroomDocentes, selectedDocenteDni]);

  const activeDocente = useMemo<Docente | null>(() => {
    if (!selectedDocenteDni) return null;
    const found = effectiveDocentes.find((d) => d.dni === selectedDocenteDni);
    if (found) return found;
    if (isTutorUser && currentUser.dni === selectedDocenteDni) {
      return {
        dni: currentUser.dni,
        apellidosNombres: currentUser.displayName,
        grado: currentUser.grado || "Primaria",
        seccion: currentUser.seccion || "A",
        correo: currentUser.email || "",
        celular: "",
        fechaNacimiento: "",
        especialidad: currentUser.especialidad || "Educación Primaria"
      };
    }
    return null;
  }, [selectedDocenteDni, effectiveDocentes, isTutorUser, currentUser]);

  // Group fichas by teacher DNI for fast lookup and KPI calculation
  const fichasByDocente = useMemo(() => {
    const map = new Map<string, FichaTrayectoriaDoc[]>();
    fichas.forEach((f) => {
      const list = map.get(f.docenteDni) || [];
      list.push(f);
      map.set(f.docenteDni, list);
    });
    return map;
  }, [fichas]);

  const activeTeacherFichas = useMemo(() => {
    if (!activeDocente) return [];
    return fichasByDocente.get(activeDocente.dni) || [];
  }, [activeDocente, fichasByDocente]);

  const activeTeacherFichasRef = useRef<FichaTrayectoriaDoc[]>(activeTeacherFichas);
  useEffect(() => {
    activeTeacherFichasRef.current = activeTeacherFichas;
  }, [activeTeacherFichas]);

  // Subscribe to selected teacher's aula institutional config (year-scoped)
  useEffect(() => {
    if (!activeDocente) {
      setAulaConfig(null);
      setAulaLoadedForDni(null);
      return;
    }
    const targetDni = activeDocente.dni;
    setAulaLoadedForDni(null);
    hydratedKeyRef.current = null;
    const unsub = subscribeTrayectoriaAula(
      targetDni,
      (cfg) => {
        setAulaConfig(cfg);
        setAulaLoadedForDni(targetDni);
      },
      () => {
        setAulaConfig(null);
        setAulaLoadedForDni(targetDni);
      },
      selectedYear
    );
    return () => unsub();
  }, [activeDocente?.dni, selectedYear]);

  // Reset iframe readiness when leaving workspace view
  useEffect(() => {
    if (!activeDocente) {
      setIframeReady(false);
      hydratedKeyRef.current = null;
    }
  }, [activeDocente]);

  // Escape key exits fullscreen cleanly
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen]);

  // Hydrate iframe whenever teacher / mode / reload changes and data is ready
  const postToEngine = useCallback((type: string, payload?: unknown) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage({ type, payload }, window.location.origin);
  }, []);

  useEffect(() => {
    if (!activeDocente || !iframeReady || !fichasLoaded) return;
    if (aulaLoadedForDni !== activeDocente.dni) return;

    const hydrationKey = `${selectedYear}::${isReadOnlyYear ? "ro" : "rw"}::${activeDocente.dni}::${workspaceMode}::${reloadToken}`;
    if (hydratedKeyRef.current === hydrationKey) return;

    const defaults = buildDefaultInstConfig(activeDocente, workspaceMode);
    const savedInst = aulaConfig?.instConfig || {};
    const mergedInst: TrayectoriaInstConfig = {
      ...defaults,
      ...savedInst,
      rol: workspaceMode === "ef_primaria" ? "ef_primaria" : savedInst.rol || defaults.rol,
      rol_area: workspaceMode === "ef_primaria" ? "educacion_fisica" : savedInst.rol_area || "",
      logo: savedInst.logo || SCHOOL_LOGO_PNG_BASE64,
      denominacion: savedInst.denominacion || OFFICIAL_YEAR_NAME,
      docente:
        workspaceMode === "ef_primaria" && isEfUser
          ? currentUser.displayName
          : savedInst.docente || activeDocente.apellidosNombres,
      docente_dni:
        workspaceMode === "ef_primaria" && isEfUser
          ? currentUser.dni || ""
          : savedInst.docente_dni || activeDocente.dni
    };

    const studentsPayload = activeTeacherFichasRef.current.map((doc) => ({
      ...(doc.fichaData || {}),
      id: doc.studentId
    }));

    postToEngine("ANEXO3_INIT_SPACE", {
      inst: mergedInst,
      students: studentsPayload,
      areaOnlyId: workspaceMode === "ef_primaria" ? "educacion_fisica" : null,
      readOnly: isReadOnlyYear,
      year: selectedYear
    });

    hydratedKeyRef.current = hydrationKey;
    setSyncStatus({
      state: "saved",
      label: isReadOnlyYear
        ? `Histórico ${selectedYear} (${studentsPayload.length} fichas · Solo lectura)`
        : `${studentsPayload.length} ${studentsPayload.length === 1 ? "ficha" : "fichas"} en nube (${selectedYear})`
    });
  }, [
    activeDocente,
    iframeReady,
    fichasLoaded,
    aulaLoadedForDni,
    aulaConfig,
    workspaceMode,
    reloadToken,
    isEfUser,
    currentUser.displayName,
    selectedYear,
    isReadOnlyYear,
    postToEngine
  ]);

  // Listen for postMessage events from the same-origin Anexo N.° 3 iframe
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;

      const msg = event.data;
      if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

      if (msg.type === "ANEXO3_READY") {
        setIframeReady(true);
        return;
      }

      if (!activeDocente) return;

      if (msg.type === "ANEXO3_SYNC_STUDENTS") {
        if (isReadOnlyYear) {
          postToEngine("ANEXO3_SYNC_ACK", {
            ok: false,
            error: `El año ${selectedYear} está en modo histórico de solo lectura.`
          });
          onNotify?.(`Modo histórico ${selectedYear}: no se permiten modificaciones.`, "info");
          return;
        }
        const payload = (msg.payload || {}) as {
          upserted?: Array<{ student: Record<string, unknown>; porcentajeAvance?: number }>;
          deletedIds?: string[];
        };
        const upserted = Array.isArray(payload.upserted) ? payload.upserted : [];
        const deletedIds = Array.isArray(payload.deletedIds) ? payload.deletedIds : [];
        if (upserted.length === 0 && deletedIds.length === 0) return;

        setSyncStatus({ state: "saving", label: "Guardando en Firebase..." });
        const nowIso = new Date().toISOString();
        const existingMap = new Map<string, FichaTrayectoriaDoc>();
        activeTeacherFichasRef.current.forEach((f) => {
          existingMap.set(f.studentId, f);
          existingMap.set(sanitizeStudentId(f.studentId), f);
        });

        try {
          const ops: Promise<void>[] = [];

          for (const item of upserted) {
            if (!item || !item.student) continue;
            const rawStudent = item.student;
            const cleanStudentId = sanitizeStudentId(rawStudent.id);
            const existing = existingMap.get(String(rawStudent.id)) || existingMap.get(cleanStudentId);
            const docId = existing ? existing.id : buildFichaDocId(activeDocente.dni, cleanStudentId);
            const pct = Math.max(0, Math.min(100, Math.round(Number(item.porcentajeAvance) || 0)));

            const fichaDoc: FichaTrayectoriaDoc = {
              id: docId,
              studentId: existing ? existing.studentId : cleanStudentId,
              docenteDni: activeDocente.dni,
              docenteNombre: (activeDocente.apellidosNombres || "Docente").slice(0, 140),
              grado: String(rawStudent.grado || activeDocente.grado || "").slice(0, 60),
              seccion: (activeDocente.seccion || "").slice(0, 40),
              anio: String(rawStudent.anio || selectedYear).slice(0, 10),
              nombres: String(rawStudent.nombres || "Estudiante sin nombre").slice(0, 160),
              porcentajeAvance: pct,
              tieneImportadosPendientes: hasPendingSiagie(rawStudent),
              updatedByRole: isAdmin ? "admin" : "tutor",
              fichaData: {
                ...rawStudent,
                id: existing ? existing.studentId : cleanStudentId
              },
              createdAt: existing?.createdAt || nowIso,
              updatedAt: nowIso
            };
            ops.push(saveFichaTrayectoriaToFirebase(fichaDoc, selectedYear));
          }

          for (const delId of deletedIds) {
            const cleanDelId = sanitizeStudentId(delId);
            const existing = existingMap.get(String(delId)) || existingMap.get(cleanDelId);
            const docId = existing ? existing.id : buildFichaDocId(activeDocente.dni, cleanDelId);
            ops.push(deleteFichaTrayectoriaFromFirebase(docId, selectedYear));
          }

          await Promise.all(ops);
          const timeLabel = new Date().toLocaleTimeString("es-PE", {
            hour: "2-digit",
            minute: "2-digit"
          });
          setSyncStatus({ state: "saved", label: `Sincronizado ${timeLabel}` });
          postToEngine("ANEXO3_SYNC_ACK", { ok: true, timeLabel });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : "No se pudo guardar en Firebase.";
          setSyncStatus({ state: "error", label: "Error al guardar" });
          postToEngine("ANEXO3_SYNC_ACK", { ok: false, error: errMsg });
          onNotify?.("No se pudo guardar los cambios de Trayectoria en Firebase.", "error");
        }
        return;
      }

      if (msg.type === "ANEXO3_SYNC_AREA") {
        if (isReadOnlyYear) {
          postToEngine("ANEXO3_SYNC_ACK", {
            ok: false,
            error: `El año ${selectedYear} está en modo histórico de solo lectura.`
          });
          return;
        }
        const payload = (msg.payload || {}) as {
          areaId?: string;
          updates?: Array<{
            id: string;
            areaId: string;
            areaData: Record<string, unknown>;
            porcentajeAvance?: number;
          }>;
        };
        const updates = Array.isArray(payload.updates) ? payload.updates : [];
        if (updates.length === 0) return;

        setSyncStatus({ state: "saving", label: "Guardando Ed. Física..." });
        const nowIso = new Date().toISOString();
        const existingMap = new Map<string, FichaTrayectoriaDoc>();
        activeTeacherFichasRef.current.forEach((f) => {
          existingMap.set(f.studentId, f);
          existingMap.set(sanitizeStudentId(f.studentId), f);
        });

        try {
          const ops = updates.map((u) => {
            const cleanId = sanitizeStudentId(u.id);
            const existing = existingMap.get(String(u.id)) || existingMap.get(cleanId);
            const docId = existing ? existing.id : buildFichaDocId(activeDocente.dni, cleanId);
            const pct = Math.max(0, Math.min(100, Math.round(Number(u.porcentajeAvance) || 0)));
            return patchFichaTrayectoriaAreaToFirebase(
              docId,
              u.areaId || payload.areaId || "educacion_fisica",
              u.areaData || {},
              pct,
              nowIso,
              selectedYear
            );
          });
          await Promise.all(ops);
          const timeLabel = new Date().toLocaleTimeString("es-PE", {
            hour: "2-digit",
            minute: "2-digit"
          });
          setSyncStatus({ state: "saved", label: `Ed. Física guardada ${timeLabel}` });
          postToEngine("ANEXO3_SYNC_ACK", { ok: true, timeLabel });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : "No se pudo guardar el área.";
          setSyncStatus({ state: "error", label: "Error al guardar área" });
          postToEngine("ANEXO3_SYNC_ACK", { ok: false, error: errMsg });
          onNotify?.("Error al guardar Educación Física en Firebase.", "error");
        }
        return;
      }

      if (msg.type === "ANEXO3_SYNC_INST") {
        if (isReadOnlyYear) return;
        // Avoid overwriting classroom tutor metadata when an Ed. Física specialist is visiting
        if (workspaceMode === "ef_primaria" && isEfUser) return;

        const payload = (msg.payload || {}) as { inst?: TrayectoriaInstConfig };
        if (!payload.inst) return;
        const nowIso = new Date().toISOString();
        const aulaDoc: TrayectoriaAulaConfig = {
          docenteDni: activeDocente.dni,
          docenteNombre: (activeDocente.apellidosNombres || "Docente").slice(0, 140),
          grado: (activeDocente.grado || "").slice(0, 60),
          seccion: (activeDocente.seccion || "").slice(0, 40),
          instConfig: payload.inst,
          updatedAt: nowIso
        };
        try {
          await saveTrayectoriaAulaToFirebase(aulaDoc, selectedYear);
          const timeLabel = new Date().toLocaleTimeString("es-PE", {
            hour: "2-digit",
            minute: "2-digit"
          });
          setSyncStatus({ state: "saved", label: `Datos aula guardados ${timeLabel}` });
          postToEngine("ANEXO3_SYNC_ACK", { ok: true, timeLabel });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : "No se pudo guardar datos del aula.";
          postToEngine("ANEXO3_SYNC_ACK", { ok: false, error: errMsg });
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [activeDocente, isAdmin, isEfUser, workspaceMode, selectedYear, isReadOnlyYear, postToEngine, onNotify]);

  // Admin supervision metrics & filtered teacher rows
  const uniqueGrades = useMemo(() => {
    const set = new Set<string>();
    sortedDocentes.forEach((d) => {
      if (d.grado && !isNonClassroomRole(d)) set.add(d.grado);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  }, [sortedDocentes]);

  const teacherProgressRows = useMemo(() => {
    const baseList = showAllStaff
      ? sortedDocentes
      : sortedDocentes.filter(
          (d) => !isNonClassroomRole(d) || (fichasByDocente.get(d.dni)?.length || 0) > 0
        );

    return baseList.map((docente) => {
      const list = fichasByDocente.get(docente.dni) || [];
      const total = list.length;
      const completed = list.filter((f) => (f.porcentajeAvance || 0) >= 80).length;
      const pendingSiagie = list.filter((f) => f.tieneImportadosPendientes).length;
      const avgPct =
        total > 0
          ? Math.round(list.reduce((acc, f) => acc + (f.porcentajeAvance || 0), 0) / total)
          : 0;
      const lastUpdated = list.reduce<string | undefined>((latest, f) => {
        if (!f.updatedAt) return latest;
        if (!latest || f.updatedAt > latest) return f.updatedAt;
        return latest;
      }, undefined);

      return {
        docente,
        total,
        completed,
        pendingSiagie,
        avgPct,
        lastUpdated
      };
    });
  }, [sortedDocentes, showAllStaff, fichasByDocente]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return teacherProgressRows.filter((row) => {
      if (gradeFilter !== "all" && row.docente.grado !== gradeFilter) return false;
      if (statusFilter === "active" && row.total === 0) return false;
      if (statusFilter === "empty" && row.total > 0) return false;
      if (q) {
        const hay = `${row.docente.apellidosNombres} ${row.docente.dni} ${row.docente.grado} ${row.docente.seccion}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [teacherProgressRows, searchQuery, gradeFilter, statusFilter]);

  const summaryKpis = useMemo(() => {
    const totalTeachers = classroomDocentes.length;
    const activeTeachers = classroomDocentes.filter(
      (d) => (fichasByDocente.get(d.dni)?.length || 0) > 0
    ).length;
    const totalFichas = fichas.length;
    const completedFichas = fichas.filter((f) => (f.porcentajeAvance || 0) >= 80).length;
    const pendingSiagie = fichas.filter((f) => f.tieneImportadosPendientes).length;
    const avgInstitutional =
      totalFichas > 0
        ? Math.round(fichas.reduce((acc, f) => acc + (f.porcentajeAvance || 0), 0) / totalFichas)
        : 0;
    return {
      totalTeachers,
      activeTeachers,
      totalFichas,
      completedFichas,
      pendingSiagie,
      avgInstitutional
    };
  }, [classroomDocentes, fichasByDocente, fichas]);

  const openTeacherWorkspace = (dni: string, mode: WorkspaceMode = "tutor") => {
    hydratedKeyRef.current = null;
    setWorkspaceMode(mode);
    setSelectedDocenteDni(dni);
    setSyncStatus({ state: "loading", label: "Cargando espacio..." });
  };

  // =========================================================================
  // VIEW 1: ADMIN / PIP SUPERVISION PANEL
  // =========================================================================
  if (isAdmin && !activeDocente) {
    return (
      <div className="space-y-5 animate-fadeIn">
        {/* Page Header */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500">
              Anexo N.° 3 · Norma Técnica Año Escolar {selectedYear} · MINEDU Perú
            </p>
            <h2 className="text-xl font-black text-slate-900 mt-0.5 tracking-tight">
              Ficha de Trayectoria Educativa por Docente
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Supervise el llenado en tiempo real de cada aula y abra el espacio de trabajo de cualquier docente para asistir, revisar o exportar fichas oficiales.
            </p>
          </div>

          {classroomDocentes.length > 0 && (
            <button
              type="button"
              onClick={() => openTeacherWorkspace(classroomDocentes[0].dni, "tutor")}
              className="shrink-0 whitespace-nowrap inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Abrir primer aula</span>
            </button>
          )}
        </div>

        {/* Firestore error notice if any */}
        {fichasError && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span className="font-semibold">
              No se pudo sincronizar las fichas de trayectoria: {fichasError}
            </span>
          </div>
        )}

        {/* 4-Column Flat KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">Aulas con fichas</span>
              <Users className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-2xl font-black text-slate-900 mt-2 tabular-nums">
              {summaryKpis.activeTeachers}
              <span className="text-sm font-semibold text-slate-400">
                {" "}
                / {summaryKpis.totalTeachers}
              </span>
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Docentes de aula en padrón
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">Fichas registradas</span>
              <FileCheck2 className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-2xl font-black text-slate-900 mt-2 tabular-nums">
              {summaryKpis.totalFichas}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {summaryKpis.pendingSiagie > 0
                ? `${summaryKpis.pendingSiagie} con revisión SIAGIE pendiente`
                : "Sin alertas SIAGIE pendientes"}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">Completas (≥ 80%)</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-2 tabular-nums">
              {summaryKpis.completedFichas}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {summaryKpis.totalFichas > 0
                ? `${Math.round((summaryKpis.completedFichas / summaryKpis.totalFichas) * 100)}% del total registrado`
                : "Aún sin fichas"}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider">Avance promedio</span>
              <Activity className="w-4 h-4 text-slate-400" />
            </div>
            <p className="text-2xl font-black text-slate-900 mt-2 tabular-nums">
              {summaryKpis.avgInstitutional}%
            </p>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-[#0B1E36] rounded-full transition-all"
                style={{ width: `${summaryKpis.avgInstitutional}%` }}
              />
            </div>
          </div>
        </div>

        {/* Supervision Table Container */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {/* Toolbar */}
          <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar docente por nombre o DNI..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-hidden focus:border-slate-400 focus:bg-white transition-colors"
                />
              </div>

              <select
                value={gradeFilter}
                onChange={(e) => setGradeFilter(e.target.value)}
                aria-label="Filtrar por grado"
                className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-hidden focus:border-slate-400 cursor-pointer"
              >
                <option value="all">Todos los grados</option>
                {uniqueGrades.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                {(
                  [
                    { id: "all", label: "Todos" },
                    { id: "active", label: "Con fichas" },
                    { id: "empty", label: "Sin iniciar" }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      statusFilter === tab.id
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-medium cursor-pointer pl-1">
                <input
                  type="checkbox"
                  checked={showAllStaff}
                  onChange={(e) => setShowAllStaff(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Incluir directivos / especialistas</span>
              </label>
            </div>
          </div>

          {/* Table */}
          {!fichasLoaded ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Cargando avance de fichas desde Firebase...
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">
                No se encontraron docentes con los filtros seleccionados
              </p>
              <p className="text-xs text-slate-500">
                Pruebe limpiando el buscador o seleccionando todos los grados.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Docente</th>
                    <th className="py-3 px-4">Grado y Sección</th>
                    <th className="py-3 px-4 text-right">Estudiantes</th>
                    <th className="py-3 px-4 text-right">Completas</th>
                    <th className="py-3 px-4 w-44">Avance</th>
                    <th className="py-3 px-4">Última edición</th>
                    <th className="py-3 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRows.map(({ docente, total, completed, pendingSiagie, avgPct, lastUpdated }) => (
                    <tr
                      key={docente.dni}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900 leading-snug">
                          {docente.apellidosNombres}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          DNI {docente.dni} · {docente.especialidad}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700 font-semibold">
                        {docente.grado}
                        {docente.seccion && docente.seccion !== "No aplica"
                          ? ` "${docente.seccion}"`
                          : ""}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {total}
                        {pendingSiagie > 0 && (
                          <span className="block text-[10px] font-sans font-semibold text-amber-700">
                            {pendingSiagie} por revisar
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                        {completed}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                avgPct >= 80
                                  ? "bg-emerald-600"
                                  : avgPct > 0
                                  ? "bg-[#0B1E36]"
                                  : "bg-slate-200"
                              }`}
                              style={{ width: `${avgPct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] font-bold text-slate-700 tabular-nums w-9 text-right">
                            {avgPct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[11px] text-slate-500 tabular-nums">
                        {formatRelativeDate(lastUpdated)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openTeacherWorkspace(docente.dni, "tutor")}
                            className="px-3 py-1.5 rounded-lg bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            Abrir fichas
                          </button>
                          {total > 0 && (
                            <button
                              type="button"
                              onClick={() => openTeacherWorkspace(docente.dni, "ef_primaria")}
                              title="Abrir solo el área de Educación Física de esta aula"
                              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Ed. Física
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: ACTIVE ANEXO N.° 3 CLOUD WORKSPACE (DOCENTE / ED. FÍSICA / ADMIN)
  // =========================================================================
  const containerClass = isFullscreen
    ? "fixed inset-0 z-50 bg-slate-100 p-3 flex flex-col gap-2.5"
    : "space-y-3 animate-fadeIn";

  return (
    <div className={containerClass}>
      {/* Compact Contextual Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setIsFullscreen(false);
                setSelectedDocenteDni(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Panel de docentes</span>
            </button>
          )}

          {isAdmin || isEfUser ? (
            <div className="flex items-center gap-2 flex-wrap">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                {isEfUser ? "Aula a evaluar:" : "Docente:"}
              </label>
              <select
                value={activeDocente?.dni || ""}
                onChange={(e) => {
                  if (e.target.value) {
                    openTeacherWorkspace(
                      e.target.value,
                      isEfUser ? "ef_primaria" : workspaceMode
                    );
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900 focus:outline-hidden focus:border-slate-400 cursor-pointer max-w-[320px]"
              >
                {(isEfUser ? classroomDocentes : sortedDocentes).map((d) => {
                  const cnt = fichasByDocente.get(d.dni)?.length || 0;
                  const sec =
                    d.seccion && d.seccion !== "No aplica" ? ` "${d.seccion}"` : "";
                  return (
                    <option key={d.dni} value={d.dni}>
                      {d.grado}
                      {sec} — {d.apellidosNombres} ({cnt})
                    </option>
                  );
                })}
              </select>

              {isAdmin && activeDocente && (
                <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => openTeacherWorkspace(activeDocente.dni, "tutor")}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                      workspaceMode === "tutor"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Tutor completo
                  </button>
                  <button
                    type="button"
                    onClick={() => openTeacherWorkspace(activeDocente.dni, "ef_primaria")}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                      workspaceMode === "ef_primaria"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Solo Ed. Física
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="min-w-0">
              <p className="text-sm font-black text-slate-900 truncate">
                {activeDocente?.apellidosNombres || currentUser.displayName}
              </p>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                {activeDocente?.grado || currentUser.grado}
                {activeDocente?.seccion && activeDocente.seccion !== "No aplica"
                  ? ` "${activeDocente.seccion}"`
                  : ""}{" "}
                · DNI {activeDocente?.dni || currentUser.dni} · Anexo N.° 3 ({selectedYear})
              </p>
            </div>
          )}
        </div>

        {/* Right Controls: Sync status + Flush + Reload + Fullscreen */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-slate-600 pr-2 border-r border-slate-200 tabular-nums">
            {syncStatus.state === "error" ? (
              <CloudOff className="w-4 h-4 text-red-600" />
            ) : (
              <Cloud
                className={`w-4 h-4 ${
                  syncStatus.state === "saving" ? "text-amber-600" : "text-emerald-600"
                }`}
              />
            )}
            <span
              className={
                syncStatus.state === "error"
                  ? "text-red-700"
                  : syncStatus.state === "saving"
                  ? "text-amber-700"
                  : "text-slate-700"
              }
            >
              {syncStatus.label}
            </span>
          </div>

          {!isReadOnlyYear && (
            <button
              type="button"
              onClick={() => postToEngine("ANEXO3_FORCE_FLUSH")}
              title="Forzar guardado inmediato en la nube"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Guardar ahora</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              hydratedKeyRef.current = null;
              setReloadToken((t) => t + 1);
            }}
            title="Recargar datos más recientes desde Firebase"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            title={isFullscreen ? "Salir de pantalla completa" : "Ampliar espacio de trabajo"}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Reducir</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Pantalla completa</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Informative notice when Ed. Física picks a classroom with no students yet */}
      {workspaceMode === "ef_primaria" && fichasLoaded && activeTeacherFichas.length === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-900 flex items-center gap-2 shrink-0">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            El docente tutor de esta aula aún no ha registrado ni importado estudiantes desde SIAGIE. Seleccione otra aula o espere a que el tutor cree la lista de estudiantes.
          </span>
        </div>
      )}

      {/* Full-Fidelity Bridged Anexo N.° 3 Engine */}
      <div
        className={`bg-white rounded-2xl border border-slate-200 overflow-hidden relative ${
          isFullscreen ? "flex-1 min-h-0" : "h-[calc(100vh-165px)] min-h-[780px]"
        }`}
      >
        {!iframeReady && (
          <div className="absolute inset-0 z-10 bg-white flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
            <div className="w-6 h-6 border-2 border-slate-300 border-t-[#0B1E36] rounded-full animate-spin" />
            <span>Iniciando Ficha de Trayectoria Educativa (Anexo N.° 3)...</span>
          </div>
        )}
        <iframe
          ref={iframeRef}
          src="/anexo3-engine.html"
          title="Ficha de Trayectoria Educativa Anexo N.° 3 — MINEDU"
          className="w-full h-full border-0 block bg-white"
        />
      </div>
    </div>
  );
}
