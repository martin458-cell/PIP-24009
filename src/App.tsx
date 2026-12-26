import { useState, useEffect, useMemo } from "react";
import {
  Docente,
  RegistroAip,
  RegistroBiblioteca,
  LibroStock,
  SystemModule,
  DEFAULT_MODULES,
  ActiveTabType,
  FechaEspecial,
  AuthUser,
  SecurityConfig,
  FichaTrayectoriaDoc,
  TrayectoriaAulaConfig,
  GestionActivaConfig,
  GestionEscolar
} from "./types";
import {
  DEFAULT_ACTIVE_YEAR,
  DEFAULT_GESTION_ACTIVA,
  DEFAULT_SECURITY_CONFIG,
  LEGACY_ARCHIVE_YEAR,
  signOutFirebase,
  clearServerSessionToken,
  testConnection,
  subscribeDocentes,
  subscribeOwnDocente,
  saveDocenteToFirebase,
  deleteDocenteFromFirebase,
  syncDocenteAccessRecord,
  subscribeRegistrosAip,
  saveRegistroAipToFirebase,
  deleteRegistroAipFromFirebase,
  subscribeRegistrosBiblioteca,
  saveRegistroBibliotecaToFirebase,
  deleteRegistroBibliotecaFromFirebase,
  subscribeLibrosStock,
  saveLibroStockToFirebase,
  deleteLibroStockFromFirebase,
  subscribeFechasEspeciales,
  saveFechaEspecialToFirebase,
  deleteFechaEspecialFromFirebase,
  subscribeSecurityConfig,
  subscribeGestionActiva,
  getGestionActivaOnce,
  subscribeGestiones,
  subscribeAllFichasTrayectoria,
  subscribeFichasTrayectoriaByDocente,
  subscribeAllTrayectoriaAulas,
  recordAuditEvent
} from "./firebase";
import TopNavbar from "./components/TopNavbar";
import Sidebar from "./components/Sidebar";
import GlobalSearchModal from "./components/GlobalSearchModal";
import ReportsCenter from "./components/ReportsCenter";
import InstitutionalMetrics from "./components/InstitutionalMetrics";
import TeacherStats from "./components/TeacherStats";
import TeacherForm from "./components/TeacherForm";
import TeacherTable from "./components/TeacherTable";
import TeacherDetailModal from "./components/TeacherDetailModal";
import TeacherBulkUpload from "./components/TeacherBulkUpload";
import TeacherCentralImportPanel from "./components/TeacherCentralImportPanel";
import AipForm from "./components/AipForm";
import AipTable from "./components/AipTable";
import AipStats from "./components/AipStats";
import AipPdfReportModal from "./components/AipPdfReportModal";
import MonthlyReportModule from "./components/MonthlyReportModule";
import SpecialDatesCalendar from "./components/SpecialDatesCalendar";
import BibliotecaModule from "./components/BibliotecaModule";
import TrayectoriaModule from "./components/TrayectoriaModule";
import LoginScreen from "./components/LoginScreen";
import SecurityAccessModal from "./components/SecurityAccessModal";
import GestionEscolarModal from "./components/GestionEscolarModal";
import { SCHOOL_LOGO_PATH } from "./assets/schoolLogo";
import {
  HelpCircle,
  School,
  BookOpen,
  ChevronRight,
  CheckCircle,
  Info,
  AlertTriangle,
  Monitor,
  Users,
  PlusCircle,
  ShieldCheck,
  FileText,
  Home,
  Layers,
  Calendar,
  Activity,
  FileSpreadsheet,
  GraduationCap,
  Archive,
  Lock,
  Database
} from "lucide-react";

function buildStandardPeruHolidaysForYear(year: number): FechaEspecial[] {
  const y = String(year);
  const now = new Date().toISOString();
  const base: Array<{ mmdd: string; titulo: string; motivo: string }> = [
    { mmdd: "01-01", titulo: "Año Nuevo", motivo: "Feriado nacional calendario (D.L. N° 713)." },
    { mmdd: "05-01", titulo: "Día del Trabajo", motivo: "Feriado nacional calendario (D.L. N° 713)." },
    { mmdd: "06-07", titulo: "Batalla de Arica y Día de la Bandera", motivo: "Feriado nacional oficial según Ley N° 31788." },
    { mmdd: "06-29", titulo: "Día de San Pedro y San Pablo", motivo: "Feriado nacional calendario (D.L. N° 713)." },
    { mmdd: "07-23", titulo: "Día de la Fuerza Aérea del Perú", motivo: "Feriado nacional oficial según Ley N° 31822." },
    { mmdd: "07-28", titulo: "Fiestas Patrias - Proclamación de la Independencia", motivo: "Feriado nacional calendario por Fiestas Patrias." },
    { mmdd: "07-29", titulo: "Fiestas Patrias - Gran Parada Militar", motivo: "Feriado nacional calendario por Fiestas Patrias." },
    { mmdd: "08-06", titulo: "Batalla de Junín", motivo: "Feriado nacional oficial según Ley N° 31530." },
    { mmdd: "08-30", titulo: "Santa Rosa de Lima", motivo: "Feriado nacional calendario (D.L. N° 713)." },
    { mmdd: "10-08", titulo: "Combate de Angamos", motivo: "Feriado nacional calendario (D.L. N° 713)." },
    { mmdd: "11-01", titulo: "Día de Todos los Santos", motivo: "Feriado nacional calendario (D.L. N° 713)." },
    { mmdd: "12-08", titulo: "Inmaculada Concepción", motivo: "Feriado nacional calendario (D.L. N° 713)." },
    { mmdd: "12-09", titulo: "Batalla de Ayacucho", motivo: "Feriado nacional oficial según Ley N° 31381." },
    { mmdd: "12-25", titulo: "Navidad", motivo: "Feriado nacional calendario (D.L. N° 713)." }
  ];

  return base.map((item) => ({
    id: `feriado-${y}-${item.mmdd}`,
    fecha: `${y}-${item.mmdd}`,
    titulo: item.titulo,
    tipo: "Feriado Calendario",
    sinActividadAip: true,
    motivoJustificacion: `${item.motivo} Justifica la no asistencia de docentes y estudiantes al AIP.`,
    activo: true,
    turno: "ambos",
    docentesAfectados: "Todos los docentes",
    createdAt: now
  }));
}

export default function App() {
  // Navigation State
  const [activeTab, setActiveTab] = useState<ActiveTabType>("dashboard");
  const [docenteSubTab, setDocenteSubTab] = useState<"directorio" | "registro" | "importar_central" | "excel">("directorio");
  const [aipSubTab, setAipSubTab] = useState<"historial" | "registro">("historial");

  // System Modules
  const [modules] = useState<SystemModule[]>(DEFAULT_MODULES);

  // Mobile and Global Modals
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isGestionModalOpen, setIsGestionModalOpen] = useState(false);

  // Annual School Management (Gestión Escolar 2027 Active + Histórico 2026 Preserved)
  const [selectedYear, setSelectedYear] = useState<number>(DEFAULT_ACTIVE_YEAR);
  const [gestionActiva, setGestionActiva] = useState<GestionActivaConfig>(DEFAULT_GESTION_ACTIVA);
  const [gestionesMap, setGestionesMap] = useState<Record<number, GestionEscolar>>({});

  // Main Data Source States (Year-Scoped when applicable, NEVER auto-seeded)
  const [docentes, setDocentes] = useState<Docente[]>([]);
  const [aulasDirectory, setAulasDirectory] = useState<TrayectoriaAulaConfig[]>([]);
  const [registros, setRegistros] = useState<RegistroAip[]>([]);
  const [bibliotecaRegistros, setBibliotecaRegistros] = useState<RegistroBiblioteca[]>([]);
  const [librosStock, setLibrosStock] = useState<LibroStock[]>([]);
  const [fechasEspeciales, setFechasEspeciales] = useState<FechaEspecial[]>([]);
  const [fichasTrayectoria, setFichasTrayectoria] = useState<FichaTrayectoriaDoc[]>([]);
  const [fichasTrayectoriaLoaded, setFichasTrayectoriaLoaded] = useState(false);
  const [fichasTrayectoriaError, setFichasTrayectoriaError] = useState<string | null>(null);

  // View/Edit Modal States
  const [selectedDocenteForFicha, setSelectedDocenteForFicha] = useState<Docente | null>(null);
  const [editingDocente, setEditingDocente] = useState<Docente | null>(null);
  const [editingRegistro, setEditingRegistro] = useState<RegistroAip | null>(null);

  // Toast notification state
  const [toast, setToast] = useState<{
    text: string;
    type: "success" | "info" | "error";
  } | null>(null);

  // In-memory Institutional Authentication State (NEVER localStorage)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [securityConfig, setSecurityConfig] = useState<SecurityConfig>(DEFAULT_SECURITY_CONFIG);

  // Custom Confirmation Modal state
  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  const showToast = (text: string, type: "success" | "info" | "error" = "success") => {
    setToast({ text, type });
    setTimeout(() => {
      setToast(null);
    }, 4500);
  };

  // Clear any legacy localStorage auth state & fetch public transition/active-year pointer once on mount
  useEffect(() => {
    try {
      localStorage.removeItem("iepm_auth_user");
    } catch {
      // ignore storage errors
    }
    testConnection();
    void getGestionActivaOnce().then((cfg) => {
      setGestionActiva(cfg);
      setSelectedYear(cfg.anioActivo);
    });
  }, []);

  // Compute read-only status for the currently viewed school year
  // A school year only enters read-only mode once the Administrator explicitly closes/archives it.
  const isReadOnlyYear = useMemo(() => {
    const yearDoc = gestionesMap[selectedYear];
    const archivedInConfig = gestionActiva.aniosArchivados.includes(selectedYear);

    if (yearDoc) {
      return yearDoc.soloLectura === true;
    }
    return archivedInConfig;
  }, [gestionesMap, gestionActiva.aniosArchivados, selectedYear]);

  // 1. Direct password / DNI session ready without mandatory email verification

  // 2. Global Authenticated Subscriptions (Gestión Activa, Gestiones, Libros Stock, Security Config)
  useEffect(() => {
    if (!currentUser) {
      setLibrosStock([]);
      setGestionesMap({});
      setSecurityConfig(DEFAULT_SECURITY_CONFIG);
      return;
    }

    const unsubGestionActiva = subscribeGestionActiva((cfg) => {
      setGestionActiva(cfg);
    });

    const unsubGestiones = subscribeGestiones((map) => {
      setGestionesMap(map);
    });

    const unsubLibrosStock = subscribeLibrosStock(
      (list) => setLibrosStock(list),
      (err) => console.warn("Error sincronizando stock de libros:", err.message)
    );

    const unsubSecurity =
      currentUser.role === "admin"
        ? subscribeSecurityConfig((cfg) => setSecurityConfig(cfg))
        : () => {};

    return () => {
      unsubGestionActiva();
      unsubGestiones();
      unsubLibrosStock();
      unsubSecurity();
    };
  }, [currentUser?.uid, currentUser?.role]);

  // 3. Year-Scoped & Role-Scoped Firestore Subscriptions (ZERO automatic seeding!)
  useEffect(() => {
    if (!currentUser) {
      setDocentes([]);
      setAulasDirectory([]);
      setRegistros([]);
      setBibliotecaRegistros([]);
      setFechasEspeciales([]);
      setFichasTrayectoria([]);
      setFichasTrayectoriaLoaded(false);
      setFichasTrayectoriaError(null);
      return;
    }

    setFichasTrayectoriaLoaded(false);
    setFichasTrayectoriaError(null);
    setEditingDocente(null);
    setEditingRegistro(null);

    const isStaff = currentUser.role === "admin" || currentUser.role === "directivo";
    const isEfDocente =
      currentUser.role === "docente" &&
      (currentUser.isEducacionFisica === true ||
        /educaci[oó]n\s*f[ií]sica/i.test(currentUser.especialidad || ""));

    // Docentes: Staff sees year directory; Docente reads ONLY their own record (PII isolation)
    const unsubDocentes = isStaff
      ? subscribeDocentes(
          (list) => setDocentes(list),
          (error) => showToast(`Error sincronizando docentes (${selectedYear}): ${error.message}`, "error"),
          selectedYear
        )
      : currentUser.dni
      ? subscribeOwnDocente(
          currentUser.dni,
          (own) => {
            if (own) {
              setDocentes([own]);
            } else {
              // Fallback synthetic own record from verified AuthUser so forms work cleanly even in 2027 before teacher profile is copied
              setDocentes([
                {
                  dni: currentUser.dni || "",
                  apellidosNombres: currentUser.displayName,
                  grado: currentUser.grado || "Primaria",
                  seccion: currentUser.seccion || "A",
                  correo: currentUser.email || "",
                  celular: "",
                  fechaNacimiento: "",
                  especialidad: currentUser.especialidad || "Educación Primaria"
                }
              ]);
            }
          },
          () => setDocentes([]),
          selectedYear
        )
      : (() => {
          setDocentes([]);
          return () => {};
        })();

    // PII-safe classroom directory for Ed. Física teachers
    const unsubAulas = isEfDocente
      ? subscribeAllTrayectoriaAulas(
          (list) => setAulasDirectory(list),
          () => setAulasDirectory([]),
          selectedYear
        )
      : (() => {
          setAulasDirectory([]);
          return () => {};
        })();

    // AIP records: Staff sees all for year; Docente sees own sessions
    const unsubAip = subscribeRegistrosAip(
      (list) => setRegistros(list),
      (error) => showToast(`Error sincronizando AIP (${selectedYear}): ${error.message}`, "error"),
      selectedYear,
      !isStaff ? currentUser.dni : undefined
    );

    // Biblioteca records: Staff sees all for year; Docente sees own loans
    const unsubBiblioteca = subscribeRegistrosBiblioteca(
      (list) => setBibliotecaRegistros(list),
      (error) => showToast(`Error sincronizando Biblioteca (${selectedYear}): ${error.message}`, "error"),
      selectedYear,
      !isStaff ? currentUser.dni : undefined
    );

    // Special Dates for selected year
    const unsubFechas = subscribeFechasEspeciales(
      (list) => setFechasEspeciales(list),
      (error) => console.warn(`Error sincronizando fechas especiales (${selectedYear}):`, error.message),
      selectedYear
    );

    // Fichas de Trayectoria Educativa for selected year
    const unsubTrayectoria =
      currentUser.role === "docente" && currentUser.dni && !isEfDocente
        ? subscribeFichasTrayectoriaByDocente(
            currentUser.dni,
            (list) => {
              setFichasTrayectoria(list);
              setFichasTrayectoriaLoaded(true);
            },
            (err) => {
              setFichasTrayectoriaError(err.message);
              setFichasTrayectoriaLoaded(true);
            },
            selectedYear
          )
        : subscribeAllFichasTrayectoria(
            (list) => {
              setFichasTrayectoria(list);
              setFichasTrayectoriaLoaded(true);
            },
            (err) => {
              setFichasTrayectoriaError(err.message);
              setFichasTrayectoriaLoaded(true);
            },
            selectedYear
          );

    return () => {
      unsubDocentes();
      unsubAulas();
      unsubAip();
      unsubBiblioteca();
      unsubFechas();
      unsubTrayectoria();
    };
  }, [
    currentUser?.uid,
    currentUser?.role,
    currentUser?.dni,
    currentUser?.isEducacionFisica,
    currentUser?.especialidad,
    selectedYear
  ]);

  // 4. Inactivity Auto-Logout Timer (enforces securityConfig.sessionTimeoutMinutes)
  useEffect(() => {
    if (!currentUser) return;
    const timeoutMin = Number(securityConfig.sessionTimeoutMinutes) || 0;
    if (timeoutMin <= 0) return;

    const timeoutMs = timeoutMin * 60 * 1000;
    let timerId: ReturnType<typeof setTimeout>;

    const triggerTimeout = async () => {
      void recordAuditEvent({
        eventType: "SESSION_TIMEOUT",
        actorRole: currentUser.role,
        targetPath: "auth/session",
        details: `Cierre automático de sesión tras ${timeoutMin} minutos de inactividad.`,
        anioGestion: selectedYear
      });
      try {
        await signOutFirebase();
      } catch {
        // ignore
      }
      clearServerSessionToken();
      setCurrentUser(null);
      showToast(`Sesión cerrada automáticamente por ${timeoutMin} min de inactividad.`, "info");
    };

    const resetTimer = () => {
      clearTimeout(timerId);
      timerId = setTimeout(triggerTimeout, timeoutMs);
    };

    const events: Array<keyof WindowEventMap> = ["mousemove", "keydown", "click", "touchstart", "scroll"];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser, securityConfig.sessionTimeoutMinutes, selectedYear]);

  // Lock body scroll on small screens when mobile sidebar drawer is open
  useEffect(() => {
    if (isSidebarOpen && window.innerWidth < 1024) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isSidebarOpen]);

  // Helper guard for read-only historical year
  const guardReadOnly = (): boolean => {
    if (!isReadOnlyYear) return false;
    showToast(
      `El año escolar ${selectedYear} está en modo histórico (solo lectura). Cambie a Gestión ${gestionActiva.anioActivo} para registrar o modificar datos.`,
      "info"
    );
    return true;
  };

  // Add or update handler for Docentes (year-scoped + auto-sync verified email access)
  const handleAddOrUpdate = async (docenteToSave: Docente) => {
    if (guardReadOnly()) return;
    const isEditingMode = docentes.some((d) => d.dni === docenteToSave.dni);

    try {
      await saveDocenteToFirebase(docenteToSave, selectedYear);
      if (currentUser?.role === "admin" && docenteToSave.correo?.trim()) {
        await syncDocenteAccessRecord(docenteToSave);
      }
      void recordAuditEvent({
        eventType: "DOCENTE_SAVED",
        actorRole: currentUser?.role || "admin",
        targetPath: `docentes/${docenteToSave.dni}`,
        details: `${isEditingMode ? "Actualizó" : "Registró"} docente ${docenteToSave.apellidosNombres} (DNI ${docenteToSave.dni}) en Gestión ${selectedYear}.`,
        anioGestion: selectedYear
      });

      if (isEditingMode) {
        showToast(`Docente ${docenteToSave.apellidosNombres} actualizado en Gestión ${selectedYear}.`, "success");
        setEditingDocente(null);
      } else {
        showToast(`Docente ${docenteToSave.apellidosNombres} registrado en Gestión ${selectedYear}.`, "success");
      }
      setActiveTab("docentes");
      setDocenteSubTab("directorio");
    } catch (e) {
      showToast(`Error al guardar en Firebase: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  // Bulk upload save handler (year-scoped)
  const handleBulkUpload = async (importedDocentes: Docente[]) => {
    if (guardReadOnly()) return;
    try {
      showToast(`Iniciando importación de ${importedDocentes.length} docentes en Gestión ${selectedYear}...`, "info");
      await Promise.all(
        importedDocentes.map(async (docente) => {
          await saveDocenteToFirebase(docente, selectedYear);
          if (currentUser?.role === "admin" && docente.correo?.trim()) {
            await syncDocenteAccessRecord(docente);
          }
        })
      );
      void recordAuditEvent({
        eventType: "DOCENTE_SAVED",
        actorRole: currentUser?.role || "admin",
        targetPath: `gestiones/${selectedYear}/docentes`,
        details: `Carga masiva de ${importedDocentes.length} docentes en Gestión ${selectedYear}.`,
        anioGestion: selectedYear
      });
      showToast(`¡Se importaron ${importedDocentes.length} docentes en Gestión ${selectedYear}!`, "success");
      setDocenteSubTab("directorio");
    } catch (e) {
      showToast(`Error durante la importación masiva: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  // Selective import from central database (e.g. 2026 -> 2027) with inline modifications
  const handleCentralImportDocentes = async (editedDocentes: Docente[], sourceYear: number) => {
    if (guardReadOnly()) return;
    if (editedDocentes.length === 0) return;
    try {
      await Promise.all(
        editedDocentes.map(async (docente) => {
          await saveDocenteToFirebase(docente, selectedYear);
          if (currentUser?.role === "admin" && docente.correo?.trim()) {
            await syncDocenteAccessRecord(docente);
          }
        })
      );
      void recordAuditEvent({
        eventType: "DOCENTES_COPIED_YEAR",
        actorRole: currentUser?.role || "admin",
        targetPath: `gestiones/${selectedYear}/docentes`,
        details: `Incorporados ${editedDocentes.length} docentes desde la Base Central (${sourceYear}) hacia Gestión ${selectedYear} (con datos actualizados).`,
        anioGestion: selectedYear
      });
      showToast(
        `¡Se incorporaron ${editedDocentes.length} docente(s) desde ${sourceYear} hacia Gestión ${selectedYear}! Los registros de ${sourceYear} permanecen intactos.`,
        "success"
      );
      setDocenteSubTab("directorio");
    } catch (e) {
      showToast(
        `Error al incorporar docentes desde la Base Central: ${e instanceof Error ? e.message : String(e)}`,
        "error"
      );
    }
  };

  // Delete handler for Docentes (year-scoped)
  const handleDelete = (dni: string) => {
    if (guardReadOnly()) return;
    const target = docentes.find((d) => d.dni === dni);
    const targetName = target ? target.apellidosNombres : `DNI ${dni}`;

    setConfirmConfig({
      isOpen: true,
      title: `Eliminar Docente (Gestión ${selectedYear})`,
      message: `¿Está seguro que desea eliminar al docente "${targetName}" de la Gestión ${selectedYear}? Los registros de otros años históricos no se verán afectados.`,
      confirmText: "Sí, Eliminar",
      onConfirm: async () => {
        if (editingDocente && editingDocente.dni === dni) {
          setEditingDocente(null);
        }

        try {
          await deleteDocenteFromFirebase(dni, selectedYear);
          void recordAuditEvent({
            eventType: "DOCENTE_DELETED",
            actorRole: currentUser?.role || "admin",
            targetPath: `docentes/${dni}`,
            details: `Eliminó docente ${targetName} (DNI ${dni}) de Gestión ${selectedYear}.`,
            anioGestion: selectedYear
          });
          showToast(`Docente ${targetName} removido de Gestión ${selectedYear}.`, "info");
        } catch (e) {
          showToast(`Error al eliminar de Firebase: ${e instanceof Error ? e.message : String(e)}`, "error");
        }
        setConfirmConfig(null);
      }
    });
  };

  // AIP Add or update handler (year-scoped)
  const handleAipAddOrUpdate = async (registroToSave: RegistroAip) => {
    if (guardReadOnly()) return;
    const isEditingMode = registros.some((r) => r.id === registroToSave.id);

    try {
      await saveRegistroAipToFirebase(registroToSave, selectedYear);
      if (isEditingMode) {
        showToast(`Registro de AIP de "${registroToSave.docenteNombre}" actualizado (${selectedYear}).`, "success");
        setEditingRegistro(null);
      } else {
        showToast(`Ingreso al AIP registrado para "${registroToSave.docenteNombre}" (${selectedYear}).`, "success");
      }
      setActiveTab("aip");
      setAipSubTab("historial");
    } catch (e) {
      showToast(`Error al guardar en Firebase: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  // AIP Delete handler (year-scoped)
  const handleAipDelete = (id: string) => {
    if (guardReadOnly()) return;
    const target = registros.find((r) => r.id === id);
    const targetName = target ? target.docenteNombre : `ID ${id}`;

    setConfirmConfig({
      isOpen: true,
      title: `Eliminar Entrada del AIP (${selectedYear})`,
      message: `¿Está seguro que desea eliminar permanentemente el registro de sesión al AIP de "${targetName}"?`,
      confirmText: "Sí, Eliminar de Firebase",
      onConfirm: async () => {
        if (editingRegistro && editingRegistro.id === id) {
          setEditingRegistro(null);
        }

        try {
          await deleteRegistroAipFromFirebase(id, selectedYear);
          void recordAuditEvent({
            eventType: "RECORD_DELETED",
            actorRole: currentUser?.role || "docente",
            targetPath: `registros_aip/${id}`,
            details: `Eliminó sesión AIP (${id}) de ${targetName} en Gestión ${selectedYear}.`,
            anioGestion: selectedYear
          });
          showToast("Registro de ingreso AIP eliminado con éxito.", "info");
        } catch (e) {
          showToast(`Error al eliminar registro AIP: ${e instanceof Error ? e.message : String(e)}`, "error");
        }
        setConfirmConfig(null);
      }
    });
  };

  // Biblioteca Add or update handler (year-scoped)
  const handleSaveRegistroBiblioteca = async (registroToSave: RegistroBiblioteca) => {
    if (guardReadOnly()) return;
    try {
      await saveRegistroBibliotecaToFirebase(registroToSave, selectedYear);
      showToast(`Registro de biblioteca guardado en Gestión ${selectedYear}.`, "success");
    } catch (e) {
      showToast(`Error al guardar en biblioteca: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  // Biblioteca Delete handler (year-scoped)
  const handleDeleteRegistroBiblioteca = async (id: string) => {
    if (guardReadOnly()) return;
    try {
      await deleteRegistroBibliotecaFromFirebase(id, selectedYear);
      showToast("Registro de biblioteca eliminado correctamente.", "info");
    } catch (e) {
      showToast(`Error al eliminar en biblioteca: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  // Libros en Stock (Global Physical Inventory) Handlers
  const handleSaveLibroStock = async (libro: LibroStock) => {
    try {
      await saveLibroStockToFirebase(libro);
      showToast(`Libro "${libro.titulo}" guardado en el inventario de biblioteca.`, "success");
    } catch (e) {
      showToast(`Error al guardar libro: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  const handleDeleteLibroStock = async (id: string) => {
    try {
      await deleteLibroStockFromFirebase(id);
      showToast("Libro eliminado del inventario de biblioteca.", "info");
    } catch (e) {
      showToast(`Error al eliminar libro: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  // Special Dates Handlers (year-scoped)
  const handleSaveFechaEspecial = async (fecha: FechaEspecial) => {
    if (guardReadOnly()) return;
    try {
      await saveFechaEspecialToFirebase(fecha, selectedYear);
      showToast(`Fecha "${fecha.titulo}" guardada en Gestión ${selectedYear}.`, "success");
    } catch (e) {
      showToast(`Error al guardar fecha especial: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  };

  const handleLoadStandardHolidaysForYear = () => {
    if (guardReadOnly()) return;
    setConfirmConfig({
      isOpen: true,
      title: `Cargar Feriados Nacionales ${selectedYear}`,
      message: `Se cargarán los 14 feriados nacionales oficiales del Perú para el año ${selectedYear} en el calendario AIP. Sus fechas personalizadas existentes no se borrarán.`,
      confirmText: `Cargar Feriados ${selectedYear}`,
      onConfirm: async () => {
        try {
          const holidays = buildStandardPeruHolidaysForYear(selectedYear);
          await Promise.all(holidays.map((f) => saveFechaEspecialToFirebase(f, selectedYear)));
          showToast(`Feriados nacionales oficiales ${selectedYear} cargados con éxito.`, "success");
        } catch (e) {
          showToast(`Error al cargar feriados: ${e instanceof Error ? e.message : String(e)}`, "error");
        }
        setConfirmConfig(null);
      }
    });
  };

  const handleDeleteFechaEspecial = (id: string) => {
    if (guardReadOnly()) return;
    const target = fechasEspeciales.find((f) => f.id === id);
    const targetTitle = target ? target.titulo : `ID ${id}`;

    setConfirmConfig({
      isOpen: true,
      title: `Eliminar Fecha Especial (${selectedYear})`,
      message: `¿Está seguro que desea eliminar la fecha especial "${targetTitle}"?`,
      confirmText: "Sí, Eliminar de Firebase",
      onConfirm: async () => {
        try {
          await deleteFechaEspecialFromFirebase(id, selectedYear);
          showToast("Fecha especial eliminada con éxito.", "info");
        } catch (e) {
          showToast(`Error al eliminar fecha especial: ${e instanceof Error ? e.message : String(e)}`, "error");
        }
        setConfirmConfig(null);
      }
    });
  };

  const existingDnis = docentes.map((d) => d.dni);

  const handleLogout = async () => {
    if (currentUser) {
      void recordAuditEvent({
        eventType: "LOGOUT",
        actorRole: currentUser.role,
        targetPath: "auth/logout",
        details: "Cierre manual de sesión institucional.",
        anioGestion: selectedYear
      });
    }
    try {
      await signOutFirebase();
    } catch (e) {
      console.warn("Error signing out:", e);
    }
    clearServerSessionToken();
    setCurrentUser(null);
    showToast("Sesión institucional finalizada.", "info");
  };

  // Direct institutional login (Admin PIP password or Docente DNI + Celular — no email validation)
  if (!currentUser) {
    return (
      <LoginScreen
        activeYear={gestionActiva.anioActivo}
        onLoginSuccess={(authUser) => {
          setCurrentUser(authUser);
          setSelectedYear(gestionActiva.anioActivo);
          setActiveTab(authUser.role === "docente" ? "trayectoria" : "dashboard");
          void recordAuditEvent({
            eventType: "LOGIN_SUCCESS",
            actorRole: authUser.role,
            actorUid: authUser.uid,
            actorEmail: authUser.email || `${authUser.uid}@iepm24009.local`,
            targetPath: authUser.authMethod === "admin_clave" ? "auth/admin_clave" : "auth/dni",
            details:
              authUser.role === "admin"
                ? "Inicio de sesión de Administrador PIP con clave personal."
                : `Inicio de sesión docente (${authUser.displayName}, DNI ${authUser.dni || ""}).`,
            anioGestion: gestionActiva.anioActivo
          });
          showToast(
            authUser.role === "admin"
              ? `Bienvenido, ${authUser.displayName}. Modo Administrador PIP activo.`
              : `Bienvenido(a), ${authUser.displayName}.`,
            "success"
          );
        }}
      />
    );
  }

  const isDocenteRole = currentUser.role === "docente";
  const docenteAllowedTabs: ActiveTabType[] = ["trayectoria", "aip", "biblioteca", "calendario"];
  const visibleModules = isDocenteRole
    ? modules.filter((m) => docenteAllowedTabs.includes(m.routeTab))
    : modules;
  const effectiveActiveTab: ActiveTabType =
    isDocenteRole && !docenteAllowedTabs.includes(activeTab) ? "trayectoria" : activeTab;

  const currentModule =
    visibleModules.find((m) => m.routeTab === effectiveActiveTab) || visibleModules[0] || modules[0];

  return (
    <div className="min-h-screen bg-slate-100/70 text-slate-900 flex flex-col font-sans relative">
      {/* Toast Notification HUD */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 p-4 rounded-xl shadow-2xl border border-slate-200/90 backdrop-blur-xl flex items-center gap-3 animate-slideIn bg-white/95 max-w-sm">
          <div className="shrink-0">
            {toast.type === "success" && (
              <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200">
                <CheckCircle className="w-5 h-5" />
              </div>
            )}
            {toast.type === "info" && (
              <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200">
                <Info className="w-5 h-5" />
              </div>
            )}
            {toast.type === "error" && (
              <div className="w-8 h-8 rounded-full bg-red-50 text-[#D92323] flex items-center justify-center border border-red-200">
                <AlertTriangle className="w-5 h-5" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              {toast.type === "success" ? "Operación Exitosa" : toast.type === "error" ? "Error Detectado" : "Aviso de Sistema"}
            </p>
            <p className="text-xs text-slate-600 mt-0.5 font-medium leading-relaxed">
              {toast.text}
            </p>
          </div>
        </div>
      )}

      {/* Top Navbar Header */}
      <TopNavbar
        totalDocentes={docentes.length}
        totalAip={registros.length}
        onOpenGlobalSearch={() => setIsGlobalSearchOpen(true)}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        isSidebarOpen={isSidebarOpen}
        isDesktopSidebarCollapsed={isDesktopSidebarCollapsed}
        onToggleDesktopSidebar={() => setIsDesktopSidebarCollapsed((prev) => !prev)}
        activeModuleName={currentModule.name}
        currentUser={currentUser}
        onLogout={handleLogout}
        onOpenSecurityModal={() => setIsSecurityModalOpen(true)}
        selectedYear={selectedYear}
        isReadOnlyYear={isReadOnlyYear}
        onOpenGestionModal={() => setIsGestionModalOpen(true)}
      />

      {/* Institutional Sub-Ribbon */}
      <div className="bg-white border-b border-slate-200/80 py-2 shadow-2xs hidden sm:block">
        <div className="w-full px-3 sm:px-5 lg:px-6 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <School className="w-4 h-4 text-[#D92323]" />
            <span className="font-extrabold text-[#0B1E36]">LEMA:</span>
            <span className="text-slate-600 italic">
              &quot;Educación de calidad con valores morales inspirados en el ejemplo del prócer Túpac Amaru II.&quot;
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Gestión Escolar {selectedYear} • Jr. Andamarca S/N - Barrio de Ccollana
          </div>
        </div>
      </div>

      {/* Main Workspace Frame (Sidebar + Content) */}
      <div className="flex-1 flex w-full px-3 sm:px-5 lg:px-6 py-4 gap-5 items-start">
        {/* Left Modular Sidebar */}
        <Sidebar
          isOpen={isSidebarOpen}
          isDesktopCollapsed={isDesktopSidebarCollapsed}
          onCloseMobile={() => setIsSidebarOpen(false)}
          activeTab={effectiveActiveTab}
          onChangeTab={(tab) => {
            setActiveTab(tab);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          docenteSubTab={docenteSubTab}
          onChangeDocenteSubTab={(sub) => setDocenteSubTab(sub)}
          aipSubTab={aipSubTab}
          onChangeAipSubTab={(sub) => setAipSubTab(sub)}
          totalDocentes={docentes.length}
          totalAip={registros.length}
          totalBiblioteca={bibliotecaRegistros.length}
          totalTrayectoria={fichasTrayectoria.length}
          modules={visibleModules}
          currentUser={currentUser}
          onLogout={handleLogout}
          onOpenSecurityModal={() => setIsSecurityModalOpen(true)}
          selectedYear={selectedYear}
          isReadOnlyYear={isReadOnlyYear}
          onOpenGestionModal={() => setIsGestionModalOpen(true)}
          onOpenNewDocente={() => {
            if (guardReadOnly()) return;
            setEditingDocente(null);
            setActiveTab("docentes");
            setDocenteSubTab("registro");
          }}
          onOpenNewAip={() => {
            if (guardReadOnly()) return;
            setEditingRegistro(null);
            setActiveTab("aip");
            setAipSubTab("registro");
          }}
          onOpenPdfReport={() => setIsPdfModalOpen(true)}
        />

        {/* Right Main Content Stage */}
        <main className="flex-1 min-w-0 space-y-6">
          {/* Historical Read-Only Archive Banner (ONLY when Administrator has closed this year) */}
          {isReadOnlyYear ? (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-start sm:items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-amber-950">
                    GESTIÓN {selectedYear} CERRADA — ARCHIVO HISTÓRICO (SOLO LECTURA)
                  </p>
                  <p className="text-[11px] text-amber-800 font-medium">
                    Esta gestión fue cerrada por el Administrador PIP. Sus registros están protegidos e intactos; cambie a una gestión abierta para registrar o editar.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {selectedYear !== gestionActiva.anioActivo && (
                  <button
                    type="button"
                    onClick={() => setSelectedYear(gestionActiva.anioActivo)}
                    className="px-3.5 py-2 rounded-xl bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-black transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Ir a Gestión {gestionActiva.anioActivo}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsGestionModalOpen(true)}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-amber-100 text-amber-950 border border-amber-300 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Gestionar años
                </button>
              </div>
            </div>
          ) : selectedYear !== gestionActiva.anioActivo ? (
            <div className="bg-blue-50 border border-blue-200 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
              <div className="flex items-start sm:items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-blue-950">
                    GESTIÓN {selectedYear} ABIERTA — EDICIÓN ACTIVA
                  </p>
                  <p className="text-[11px] text-blue-800 font-medium">
                    Los docentes y el administrador pueden registrar y editar normalmente en {selectedYear} hasta que el Administrador cierre esta gestión.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedYear(gestionActiva.anioActivo)}
                  className="px-3 py-1.5 rounded-xl bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Cambiar a {gestionActiva.anioActivo}
                </button>
                <button
                  type="button"
                  onClick={() => setIsGestionModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-blue-100 text-blue-950 border border-blue-200 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Gestionar años
                </button>
              </div>
            </div>
          ) : null}

          {/* Breadcrumb Navigation & Action Ribbon */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-600 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveTab(isDocenteRole ? "trayectoria" : "dashboard")}
                className="flex items-center gap-1.5 hover:text-[#D92323] transition-colors cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 text-slate-400" />
                <span>Portal {selectedYear}</span>
              </button>
              <ChevronRight className="w-3 h-3 text-slate-300" />
              <span className="text-[#0B1E36] font-extrabold uppercase font-mono tracking-wider">
                {currentModule.name}
              </span>
              {effectiveActiveTab === "trayectoria" && (
                <>
                  <ChevronRight className="w-3 h-3 text-slate-300" />
                  <span className="text-indigo-700 font-medium">
                    Anexo N.° 3 — Gestión {selectedYear}
                  </span>
                </>
              )}
              {effectiveActiveTab === "docentes" && (
                <>
                  <ChevronRight className="w-3 h-3 text-slate-300" />
                  <span className="text-[#D92323] font-medium capitalize">
                    {docenteSubTab === "directorio" ? "Directorio General" : docenteSubTab === "registro" ? "Formulario" : "Carga Masiva Excel"}
                  </span>
                </>
              )}
              {effectiveActiveTab === "aip" && (
                <>
                  <ChevronRight className="w-3 h-3 text-slate-300" />
                  <span className="text-[#D92323] font-medium capitalize">
                    {aipSubTab === "historial" ? "Libro Diario" : "Registro de Visita"}
                  </span>
                </>
              )}
              {effectiveActiveTab === "biblioteca" && (
                <>
                  <ChevronRight className="w-3 h-3 text-slate-300" />
                  <span className="text-emerald-700 font-medium capitalize">
                    Libros Físicos y Tabletas
                  </span>
                </>
              )}
            </div>

            {/* Quick Actions Shortcuts */}
            <div className="flex items-center gap-2 flex-wrap">
              {effectiveActiveTab !== "trayectoria" && (
                <button
                  type="button"
                  onClick={() => setActiveTab("trayectoria")}
                  className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Ficha Trayectoria</span>
                </button>
              )}

              {effectiveActiveTab !== "aip" && !isReadOnlyYear && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRegistro(null);
                    setActiveTab("aip");
                    setAipSubTab("registro");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-[#D92323] border border-red-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>+ Visita AIP</span>
                </button>
              )}

              {effectiveActiveTab !== "biblioteca" && (
                <button
                  type="button"
                  onClick={() => setActiveTab("biblioteca")}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Biblioteca / Tabletas</span>
                </button>
              )}

              {!isDocenteRole && !isReadOnlyYear && effectiveActiveTab !== "docentes" && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingDocente(null);
                    setActiveTab("docentes");
                    setDocenteSubTab("registro");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>+ Docente</span>
                </button>
              )}

              {!isDocenteRole && (
                <button
                  type="button"
                  onClick={() => setIsPdfModalOpen(true)}
                  className="px-3 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF Anexo 1</span>
                </button>
              )}
            </div>
          </div>

          {/* ========================================================================= */}
          {/* MÓDULO: FICHA DE TRAYECTORIA EDUCATIVA (ANEXO N.° 3 — GESTIÓN ACTUAL)    */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "trayectoria" && (
            <TrayectoriaModule
              docentes={docentes}
              aulasDirectory={aulasDirectory}
              fichas={fichasTrayectoria}
              fichasLoaded={fichasTrayectoriaLoaded}
              fichasError={fichasTrayectoriaError}
              currentUser={currentUser}
              selectedYear={selectedYear}
              isReadOnlyYear={isReadOnlyYear}
              onNotify={showToast}
            />
          )}

          {/* ========================================================================= */}
          {/* MÓDULO 1: DASHBOARD / TABLERO CENTRAL                                    */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "dashboard" && (
            <div className="space-y-6 animate-fadeIn">
              {/* Executive Welcome Hero */}
              <div className="bg-gradient-to-br from-white via-slate-50 to-red-50/40 border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 right-0 w-72 h-72 bg-red-100/30 rounded-bl-full pointer-events-none"></div>

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 z-10 relative">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 max-w-3xl">
                    <div className="relative shrink-0 group">
                      <div className="w-18 h-22 sm:w-20 sm:h-26 bg-white rounded-2xl p-2 border border-slate-200 shadow-md flex items-center justify-center group-hover:scale-105 transition-transform">
                        <img
                          src={SCHOOL_LOGO_PATH}
                          alt="Escudo Oficial I.E.P.M. N° 24009 Túpac Amaru II"
                          className="w-full h-full object-contain filter drop-shadow-xs"
                        />
                      </div>
                      <span className="absolute -bottom-1 -right-1 bg-[#0B1E36] text-white text-[9px] font-black px-1.5 py-0.5 rounded-full border border-white shadow-xs font-mono">
                        {selectedYear}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-50 border border-red-200 text-[#D92323] text-[10px] font-black uppercase tracking-widest font-mono">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        IEPM N° 24009 TÚPAC AMARU II • GESTIÓN ESCOLAR {selectedYear}
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-black text-slate-900 leading-tight">
                        Sistema Integrado de Gestión Escolar y Aula AIP
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600 font-medium leading-relaxed">
                        Bienvenido a la plataforma oficial de la <strong>I.E.P.M. N° 24009 Túpac Amaru II (Puquio, Lucanas)</strong>. Cada año lectivo mantiene su propio padrón docente y registros independientes, conservando el <strong>Histórico 2026</strong> intacto.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsGestionModalOpen(true)}
                      className="p-4 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200/90 shadow-2xs space-y-1 text-left cursor-pointer transition-colors"
                    >
                      <p className="text-[9px] font-mono font-bold text-slate-400 uppercase">Gestión Seleccionada</p>
                      <p className="text-sm font-black font-mono text-slate-800 flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${isReadOnlyYear ? "bg-amber-500" : "bg-emerald-500"}`}></span>
                        AÑO ESCOLAR {selectedYear}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono">
                        {isReadOnlyYear ? "Cerrada · Solo lectura" : "Abierta · Cambiar de gestión"}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsPdfModalOpen(true)}
                      className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#D92323] hover:bg-red-600 text-white text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-md"
                    >
                      <FileText className="w-4 h-4" />
                      <span>Generar Reporte Mensual</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Clean 2027+ onboarding helper when no teachers registered yet */}
              {selectedYear > LEGACY_ARCHIVE_YEAR && docentes.length === 0 && currentUser.role === "admin" && (
                <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-black uppercase tracking-wider text-blue-900">
                      Gestión {selectedYear} iniciada limpia (sin docentes de prueba)
                    </p>
                    <p className="text-xs text-blue-800">
                      La carga automática de docentes de ejemplo ha sido desactivada. Puede importar docentes reales desde la <strong>Base Central 2026</strong> o cargar su nuevo padrón {selectedYear} por Excel / formulario.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("docentes");
                        setDocenteSubTab("importar_central");
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-black cursor-pointer"
                    >
                      Importar desde 2026
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("docentes");
                        setDocenteSubTab("excel");
                      }}
                      className="px-3.5 py-2 rounded-xl bg-white hover:bg-blue-100 text-blue-900 border border-blue-300 text-xs font-bold cursor-pointer"
                    >
                      Cargar padrón Excel
                    </button>
                  </div>
                </div>
              )}

              {/* Quick Module Cards Grid */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase text-slate-600 tracking-widest flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#D92323]" />
                    Sectores & Módulos Operativos — Gestión {selectedYear}
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {/* Module 0: Ficha de Trayectoria Educativa */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-indigo-500/60 transition-all flex flex-col justify-between group">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold">
                          <GraduationCap className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-100 tabular-nums">
                          {fichasTrayectoria.length} Fichas
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-slate-900 group-hover:text-indigo-700 transition-colors">
                        Ficha de Trayectoria (Anexo 3)
                      </h4>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Espacio individual por docente en Firebase con importador SIAGIE, asistente CNEB y exportación oficial MINEDU {selectedYear}.
                      </p>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("trayectoria");
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="w-full py-2 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-700 text-indigo-800 hover:text-white text-xs font-bold transition-all cursor-pointer text-center"
                      >
                        Abrir Panel de Trayectoria
                      </button>
                    </div>
                  </div>

                  {/* Module 1: AIP */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-[#D92323]/60 transition-all flex flex-col justify-between group">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="w-10 h-10 rounded-xl bg-red-50 text-[#D92323] flex items-center justify-center font-bold">
                          <Monitor className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-red-50 text-[#D92323] border border-red-100">
                          {registros.length} Sesiones
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-slate-900 group-hover:text-[#D92323] transition-colors">
                        Aula AIP (Anexo 1)
                      </h4>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Control del libro diario de visitas, registro pedagógico de temas, laptops XO y asistencia.
                      </p>
                    </div>

                    <div className="flex gap-2 pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("aip");
                          setAipSubTab("historial");
                        }}
                        className="flex-1 py-2 px-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-all cursor-pointer text-center"
                      >
                        Libro Diario
                      </button>
                      {!isReadOnlyYear && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRegistro(null);
                            setActiveTab("aip");
                            setAipSubTab("registro");
                          }}
                          className="flex-1 py-2 px-2.5 rounded-xl bg-red-50 hover:bg-[#D92323] text-[#D92323] hover:text-white text-xs font-bold transition-all cursor-pointer text-center"
                        >
                          + Ingreso
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Module 2: Docentes */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-blue-500/60 transition-all flex flex-col justify-between group">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                          <Users className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
                          {docentes.length} Docentes
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-slate-900 group-hover:text-blue-600 transition-colors">
                        Personal Docente
                      </h4>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Directorio institucional {selectedYear}, asignación de grados, carpetas individuales y carga masiva Excel.
                      </p>
                    </div>

                    <div className="flex gap-2 pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("docentes");
                          setDocenteSubTab("directorio");
                        }}
                        className="flex-1 py-2 px-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-all cursor-pointer text-center"
                      >
                        Directorio
                      </button>
                      {!isReadOnlyYear && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDocente(null);
                            setActiveTab("docentes");
                            setDocenteSubTab("registro");
                          }}
                          className="flex-1 py-2 px-2.5 rounded-xl bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white text-xs font-bold transition-all cursor-pointer text-center"
                        >
                          + Docente
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Module 3: Fechas Especiales & Justificaciones AIP */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-amber-500/60 transition-all flex flex-col justify-between group">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                          <Calendar className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                          {fechasEspeciales.length} Fechas
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-slate-900 group-hover:text-amber-600 transition-colors">
                        Fechas Especiales AIP
                      </h4>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Calendario de feriados, semanas de gestión y justificación formal de no asistencia de docentes.
                      </p>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("calendario");
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="w-full py-2 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-600 text-amber-900 hover:text-white text-xs font-bold transition-all cursor-pointer text-center"
                      >
                        Ver Calendario & Justificaciones
                      </button>
                    </div>
                  </div>

                  {/* Module 4: Informe Mensual Word */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-teal-500/60 transition-all flex flex-col justify-between group">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold">
                          <FileSpreadsheet className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-100">
                          Word .docx
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-slate-900 group-hover:text-teal-600 transition-colors">
                        Informe Mensual PIP
                      </h4>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Elaborador con IA para objetivos y balance, acciones del mes y descarga directa en Microsoft Word.
                      </p>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("informe-mensual");
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="w-full py-2 px-2.5 rounded-xl bg-teal-50 hover:bg-teal-600 text-teal-800 hover:text-white text-xs font-bold transition-all cursor-pointer text-center"
                      >
                        Elaborar Informe Word
                      </button>
                    </div>
                  </div>

                  {/* Module 5: Reportes & PDF */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-purple-500/60 transition-all flex flex-col justify-between group">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                          <FileText className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-100">
                          Oficial UGEL
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-slate-900 group-hover:text-purple-600 transition-colors">
                        Reportes & PDF
                      </h4>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Exportación oficial en PDF del Anexo 1 con firmas directivas y del docente de innovación.
                      </p>
                    </div>

                    <div className="flex gap-2 pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setActiveTab("reportes")}
                        className="flex-1 py-2 px-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition-all cursor-pointer text-center"
                      >
                        Reportes
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsPdfModalOpen(true)}
                        className="flex-1 py-2 px-2 rounded-xl bg-purple-50 hover:bg-purple-600 text-purple-700 hover:text-white text-xs font-bold transition-all cursor-pointer text-center"
                      >
                        PDF
                      </button>
                    </div>
                  </div>

                  {/* Module 6: Biblioteca Escolar & Tabletas */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-emerald-500/60 transition-all flex flex-col justify-between group">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                          <BookOpen className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {bibliotecaRegistros.length} Atenciones
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-slate-900 group-hover:text-emerald-700 transition-colors">
                        Biblioteca y Tabletas
                      </h4>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        Registro de docentes para libros físicos, tabletas o ambos con horarios de turno y plan lector {selectedYear}.
                      </p>
                    </div>

                    <div className="flex gap-2 pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("biblioteca");
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="flex-1 py-2 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white text-xs font-bold transition-all cursor-pointer text-center"
                      >
                        Abrir Módulo
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Recent Activity Quick Table Preview */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-2">
                      <Activity className="w-4 h-4 text-[#D92323]" />
                      Últimas Visitas AIP — Gestión {selectedYear}
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("aip");
                        setAipSubTab("historial");
                      }}
                      className="text-[11px] font-bold text-[#D92323] hover:underline cursor-pointer"
                    >
                      Ver todo ({registros.length})
                    </button>
                  </div>

                  {registros.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      No hay registros de visitas AIP en Gestión {selectedYear} aún.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {registros.slice(0, 4).map((reg) => (
                        <div
                          key={reg.id}
                          className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100/80 transition-colors text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">{reg.tema}</p>
                            <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                              {reg.docenteNombre} • {reg.fecha} • Grado: {reg.grado} &quot;{reg.seccion}&quot;
                            </p>
                          </div>
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-200 shrink-0 ml-2">
                            {reg.area}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2.5">
                    <HelpCircle className="w-4 h-4 text-[#D92323]" />
                    Histórico Anual y Seguridad
                  </h4>
                  <div className="space-y-2.5 text-xs text-slate-600">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                      <p className="font-extrabold text-slate-800 text-[11px]">Gestiones 2026 y 2027 separadas</p>
                      <p className="text-[11px] text-slate-500">
                        Use el selector de año superior para trabajar en 2026 o 2027 de forma independiente y cerrar 2026 cuando usted lo decida.
                      </p>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1">
                      <p className="font-extrabold text-slate-800 text-[11px]">Control de acceso y auditoría</p>
                      <p className="text-[11px] text-slate-500">
                        Administre la clave de administrador, cuentas autorizadas y la bitácora de auditoría desde el botón de Seguridad.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* MÓDULO 2: CONTROL DE DOCENTES                                             */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "docentes" && (
            <div className="space-y-6 animate-fadeIn">
              {/* Sector Header with Sub-tabs */}
              <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Users className="w-5 h-5 text-blue-600" />
                    Carpeta del Personal Docente — Gestión {selectedYear}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Directorio institucional {selectedYear}, asignación de grados, especialidades y fichas de personal de la IEPM N° 24009.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDocenteSubTab("directorio")}
                    className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                      docenteSubTab === "directorio"
                        ? "bg-blue-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Directorio ({docentes.length})
                  </button>
                  {!isReadOnlyYear && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDocente(null);
                          setDocenteSubTab("registro");
                        }}
                        className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                          docenteSubTab === "registro" && !editingDocente
                            ? "bg-blue-600 text-white shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        + Nuevo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDocente(null);
                          setDocenteSubTab("importar_central");
                        }}
                        className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                          docenteSubTab === "importar_central"
                            ? "bg-[#0B1E36] text-white shadow-sm"
                            : "text-blue-800 hover:bg-blue-50"
                        }`}
                        title="Importar varios docentes que continúan desde la Base Central (ej. 2026) y modificar sus datos antes de guardar"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>Base Central</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDocente(null);
                          setDocenteSubTab("excel");
                        }}
                        className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                          docenteSubTab === "excel"
                            ? "bg-blue-600 text-white shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        Carga Excel
                      </button>
                    </>
                  )}
                  {editingDocente && !isReadOnlyYear && (
                    <button
                      type="button"
                      onClick={() => setDocenteSubTab("registro")}
                      className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg bg-orange-500 text-white shadow-sm"
                    >
                      Editando
                    </button>
                  )}
                </div>
              </div>

              {editingDocente && (
                <div className="flex items-center justify-between bg-orange-50 border border-orange-200 px-4 py-2.5 rounded-xl text-xs text-orange-800 font-bold">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-orange-600 animate-pulse" />
                    <span>Modo Edición Activo: {editingDocente.apellidosNombres} (DNI: {editingDocente.dni})</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDocente(null);
                      setDocenteSubTab("directorio");
                    }}
                    className="underline hover:no-underline text-orange-950 font-black cursor-pointer"
                  >
                    Cancelar Edición
                  </button>
                </div>
              )}

              {docenteSubTab === "directorio" && (
                <div className="space-y-6 animate-fadeIn">
                  {!isReadOnlyYear && selectedYear !== LEGACY_ARCHIVE_YEAR && (
                    <div className="bg-blue-50/80 border border-blue-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start sm:items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                          <Database className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="text-xs font-black text-blue-950">
                            ¿Docentes que continúan en la Gestión {selectedYear}?
                          </p>
                          <p className="text-[11px] text-blue-800">
                            Importe varios docentes desde su Base Central (2026) y ajuste su nuevo grado, sección, condición o datos de contacto antes de guardarlos en {selectedYear}.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDocente(null);
                          setDocenteSubTab("importar_central");
                        }}
                        className="shrink-0 px-4 py-2 rounded-xl bg-[#0B1E36] hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>Importar desde Base Central</span>
                      </button>
                    </div>
                  )}

                  <TeacherStats docentes={docentes} />
                  <TeacherTable
                    docentes={docentes}
                    onView={(docente) => setSelectedDocenteForFicha(docente)}
                    onEdit={(docente) => {
                      if (guardReadOnly()) return;
                      setEditingDocente(docente);
                      setDocenteSubTab("registro");
                      window.scrollTo({ top: 120, behavior: "smooth" });
                    }}
                    onDelete={handleDelete}
                  />
                </div>
              )}

              {docenteSubTab === "registro" && !isReadOnlyYear && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start w-full animate-fadeIn">
                  <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
                    <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black uppercase text-blue-700 tracking-wider">
                          {editingDocente ? `Actualizar Datos de Docente (${selectedYear})` : `Registrar Nuevo Docente (${selectedYear})`}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          El DNI y celular permiten el ingreso docente directo; el correo también queda listo para autorización Google.
                        </p>
                      </div>
                      {!editingDocente && selectedYear !== LEGACY_ARCHIVE_YEAR && (
                        <button
                          type="button"
                          onClick={() => setDocenteSubTab("importar_central")}
                          className="shrink-0 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>Traer de Base Central 2026</span>
                        </button>
                      )}
                    </div>
                    <TeacherForm
                      initialData={editingDocente}
                      existingDnis={existingDnis}
                      onSubmit={handleAddOrUpdate}
                      onCancel={() => {
                        setEditingDocente(null);
                        setDocenteSubTab("directorio");
                      }}
                    />
                  </div>

                  <div className="lg:col-span-4 space-y-4">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-xs text-slate-600 space-y-2">
                      <p className="text-[10px] font-mono text-[#0B1E36] uppercase tracking-widest font-extrabold flex items-center gap-1.5">
                        <School className="w-3.5 h-3.5 text-[#D92323]" />
                        Pautas Institucionales
                      </p>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        El DNI identifica al docente dentro de la Gestión {selectedYear}. Si el docente ya trabajó en 2026, puede traer sus datos desde la pestaña <b>Base Central</b> y modificar solo lo que cambió.
                      </p>
                      <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-500">
                        <li>Apellidos y nombres completos.</li>
                        <li>DNI (8 dígitos) y celular (9 dígitos).</li>
                        <li>Grado, sección y especialidad asignados.</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {docenteSubTab === "importar_central" && !isReadOnlyYear && (
                <TeacherCentralImportPanel
                  targetYear={selectedYear}
                  availableYears={gestionActiva.aniosDisponibles}
                  existingDocentesInTarget={docentes}
                  onImportDocentes={handleCentralImportDocentes}
                  onCancel={() => setDocenteSubTab("directorio")}
                />
              )}

              {docenteSubTab === "excel" && !isReadOnlyYear && (
                <div className="max-w-4xl mx-auto animate-fadeIn">
                  <TeacherBulkUpload
                    existingDnis={existingDnis}
                    onUploadSuccess={handleBulkUpload}
                    onCancel={() => setDocenteSubTab("directorio")}
                  />
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* MÓDULO 3: CONTROL AULA DE INNOVACIÓN (AIP)                               */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "aip" && (
            <div className="space-y-6 animate-fadeIn">
              <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Monitor className="w-5 h-5 text-[#D92323]" />
                    Control del Aula de Innovación (AIP - Anexo 1) — {selectedYear}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Libro oficial de visitas, registro de sesiones TIC, recursos tecnológicos y asistencia de alumnos.
                  </p>
                </div>

                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAipSubTab("historial")}
                    className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                      aipSubTab === "historial"
                        ? "bg-[#D92323] text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Libro Diario ({registros.length})
                  </button>
                  {!isReadOnlyYear && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRegistro(null);
                        setAipSubTab("registro");
                      }}
                      className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                        aipSubTab === "registro" && !editingRegistro
                          ? "bg-[#D92323] text-white shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      + Registrar Entrada
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsPdfModalOpen(true)}
                    className="px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg text-purple-700 hover:bg-purple-50 transition-all cursor-pointer"
                  >
                    Reporte PDF
                  </button>
                  {editingRegistro && !isReadOnlyYear && (
                    <button
                      type="button"
                      onClick={() => setAipSubTab("registro")}
                      className="px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg bg-orange-500 text-white shadow-sm"
                    >
                      Editando
                    </button>
                  )}
                </div>
              </div>

              {editingRegistro && (
                <div className="flex items-center justify-between bg-orange-50 border border-orange-200 px-4 py-2.5 rounded-xl text-xs text-orange-800 font-bold">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-orange-600 animate-pulse" />
                    <span>Modo Edición de Visita: {editingRegistro.docenteNombre} - {editingRegistro.tema}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRegistro(null);
                      setAipSubTab("historial");
                    }}
                    className="underline hover:no-underline text-orange-950 font-black cursor-pointer"
                  >
                    Cancelar Edición
                  </button>
                </div>
              )}

              {aipSubTab === "historial" || isReadOnlyYear ? (
                <div className="space-y-6 animate-fadeIn">
                  <AipStats registros={registros} />
                  <AipTable
                    registros={registros}
                    onEdit={(registro) => {
                      if (guardReadOnly()) return;
                      setEditingRegistro(registro);
                      setAipSubTab("registro");
                      window.scrollTo({ top: 120, behavior: "smooth" });
                    }}
                    onDelete={handleAipDelete}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start w-full animate-fadeIn">
                  <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
                    <div className="border-b border-slate-100 pb-3">
                      <p className="text-xs font-black uppercase text-[#D92323] tracking-wider">
                        {editingRegistro ? "Modificar Ficha de Sesión AIP" : `Registrar Visita al Aula AIP (${selectedYear})`}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Los datos se asientan directamente en el Libro Diario de Gestión {selectedYear}.
                      </p>
                    </div>
                    <AipForm
                      initialData={editingRegistro}
                      docentesList={docentes}
                      onSubmit={handleAipAddOrUpdate}
                      onCancel={() => {
                        setEditingRegistro(null);
                        setAipSubTab("historial");
                      }}
                    />
                  </div>

                  <div className="lg:col-span-4 space-y-4">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-xs text-slate-600 space-y-2">
                      <p className="text-[10px] font-mono text-[#0B1E36] uppercase tracking-widest font-extrabold flex items-center gap-1.5">
                        <HelpCircle className="w-3.5 h-3.5 text-[#D92323]" />
                        Búsqueda Asistida
                      </p>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        Seleccione al docente para autocompletar grado y sección, describir los recursos TIC empleados y registrar la asistencia.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* MÓDULO: BIBLIOTECA ESCOLAR Y TABLETAS                                      */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "biblioteca" && (
            <BibliotecaModule
              registros={bibliotecaRegistros}
              docentesList={docentes}
              librosStock={librosStock}
              onSaveRegistro={handleSaveRegistroBiblioteca}
              onDeleteRegistro={handleDeleteRegistroBiblioteca}
              onSaveLibroStock={handleSaveLibroStock}
              onDeleteLibroStock={handleDeleteLibroStock}
              selectedYear={selectedYear}
              isReadOnlyYear={isReadOnlyYear}
            />
          )}

          {/* ========================================================================= */}
          {/* MÓDULO 4: CALENDARIO DE FECHAS ESPECIALES & JUSTIFICACIÓN AIP             */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "calendario" && (
            <SpecialDatesCalendar
              fechasEspeciales={fechasEspeciales}
              onAddFecha={handleSaveFechaEspecial}
              onUpdateFecha={handleSaveFechaEspecial}
              onDeleteFecha={handleDeleteFechaEspecial}
              onResetToDefaults={currentUser.role === "admin" ? handleLoadStandardHolidaysForYear : undefined}
              registrosAip={registros}
              docentes={docentes}
              selectedYear={selectedYear}
              isReadOnlyYear={isReadOnlyYear}
            />
          )}

          {/* ========================================================================= */}
          {/* MÓDULO 5: ELABORACIÓN DE INFORME MENSUAL DE ACTIVIDADES (WORD DOCX)       */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "informe-mensual" && (
            <MonthlyReportModule
              registros={registros}
              docentes={docentes}
              fechasEspeciales={fechasEspeciales}
              defaultYear={selectedYear}
              onOpenPdfReportModal={() => setIsPdfModalOpen(true)}
              onNavigateToCalendario={() => {
                setActiveTab("calendario");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}

          {/* ========================================================================= */}
          {/* MÓDULO 6: CENTRO DE REPORTES & PDF OFICIAL                               */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "reportes" && (
            <ReportsCenter
              registros={registros}
              docentes={docentes}
              onNavigateToInformeMensual={() => {
                setActiveTab("informe-mensual");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}

          {/* ========================================================================= */}
          {/* MÓDULO 7: MÉTRICAS & MONITOREO INSTITUCIONAL                             */}
          {/* ========================================================================= */}
          {effectiveActiveTab === "metricas" && (
            <InstitutionalMetrics docentes={docentes} registros={registros} />
          )}
        </main>
      </div>

      {/* Institutional Dignified Footer */}
      <footer className="bg-slate-900 border-t border-slate-800 py-5 mt-8 z-10 text-white">
        <div className="w-full px-3 sm:px-5 lg:px-6 text-center sm:text-left">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center">
                <School className="w-5 h-5 text-[#D92323]" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-white">
                  I.E.P.M. N° 24009 TÚPAC AMARU II
                </p>
                <p className="text-[10px] text-slate-400">
                  © {selectedYear} Plataforma Modular de Gestión Escolar y Aula AIP.
                </p>
              </div>
            </div>

            <div className="text-center sm:text-left border-y sm:border-y-0 sm:border-x border-slate-800 py-2 sm:py-0 px-0 sm:px-6">
              <p className="text-xs font-semibold text-slate-300">
                Derechos de autor: <span className="font-bold text-white">Bach. Martín H. Cahuana Mendoza</span>
              </p>
              <p className="text-[10px] text-slate-400">
                Desarrollo del Sistema y Gestión de Tecnologías Educativas
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-white"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#0B1E36] border border-white/20"></span>
              <span className="text-xs font-mono text-slate-300 font-bold">Ayacucho, Perú</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Teacher Detailed Modal Overlay */}
      {selectedDocenteForFicha && (
        <TeacherDetailModal
          docente={selectedDocenteForFicha}
          onClose={() => setSelectedDocenteForFicha(null)}
        />
      )}

      {/* Global Quick Search Modal Overlay */}
      <GlobalSearchModal
        isOpen={isGlobalSearchOpen}
        onClose={() => setIsGlobalSearchOpen(false)}
        docentes={docentes}
        registros={registros}
        onSelectDocente={(docente) => {
          setSelectedDocenteForFicha(docente);
        }}
        onSelectRegistro={(registro) => {
          if (guardReadOnly()) return;
          setEditingRegistro(registro);
          setActiveTab("aip");
          setAipSubTab("registro");
        }}
      />

      {/* Official PDF Report Generation Modal */}
      <AipPdfReportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        registros={registros}
        docentes={docentes}
        defaultYear={selectedYear}
      />

      {/* Confirmation Dialog Overlay */}
      {confirmConfig && confirmConfig.isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl animate-scaleUp">
            <div className="p-6">
              <div className="flex items-center gap-3 text-[#D92323] mb-4">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <h3 className="text-base font-extrabold uppercase tracking-wider text-slate-900">
                  {confirmConfig.title}
                </h3>
              </div>
              <p className="text-sm text-slate-600 font-medium leading-relaxed">
                {confirmConfig.message}
              </p>
            </div>

            <div className="bg-slate-50 px-6 py-4 flex items-center justify-end gap-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setConfirmConfig(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-200 hover:bg-slate-100 rounded-xl cursor-pointer transition-all"
              >
                No, Cancelar
              </button>
              <button
                type="button"
                onClick={confirmConfig.onConfirm}
                className="px-4 py-2 text-xs font-bold text-white bg-[#D92323] hover:bg-red-600 rounded-xl cursor-pointer transition-all border-b-2 border-red-800"
              >
                {confirmConfig.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Security & Access Control Modal */}
      <SecurityAccessModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
        securityConfig={securityConfig}
        gestionActiva={gestionActiva}
        onUpdateGestionActiva={(updated) => setGestionActiva(updated)}
        docentes={docentes}
        currentUser={currentUser}
        selectedYear={selectedYear}
        onUpdateSecurityConfig={(updated) => setSecurityConfig(updated)}
      />

      {/* Annual School Management & Historical 2026 Switcher Modal */}
      <GestionEscolarModal
        isOpen={isGestionModalOpen}
        onClose={() => setIsGestionModalOpen(false)}
        selectedYear={selectedYear}
        onSelectYear={(year) => {
          setSelectedYear(year);
          showToast(
            year === LEGACY_ARCHIVE_YEAR
              ? "Cambiado a Histórico 2026 (archivo protegido)."
              : `Cambiado a Gestión Escolar ${year}.`,
            "info"
          );
        }}
        gestionActiva={gestionActiva}
        gestionesMap={gestionesMap}
        currentUser={currentUser}
        securityConfig={securityConfig}
        onNotify={showToast}
      />
    </div>
  );
}
