import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "es" | "en";
const es = {
  appName: "Riesgo Operacional",
  tagline: "Matriz de riesgos por área y proceso",
  navPanel: "Panel", navRisks: "Matriz de riesgos", navNew: "Nuevo riesgo", navAlerts: "Alertas", navAdmin: "Administración",
  signOut: "Cerrar sesión", signIn: "Iniciar sesión", signUp: "Crear cuenta", email: "Correo", password: "Contraseña", fullName: "Nombre completo",
  continueGoogle: "Continuar con Google", checkEmail: "Revisa tu correo para confirmar la cuenta.", or: "o",
  totalRisks: "Riesgos registrados", inherent: "Inherente", residual: "Residual", pendingReview: "Por revisar", submitted: "Enviados",
  viewCount: "Conteo", viewCodes: "Códigos", noControls: "Sin controles", cellRisks: "Riesgos en la celda", cellHint: "Haz clic en una celda para ver sus riesgos y controles.", close: "Cerrar",
  heatMap: "Mapa de calor", probability: "Probabilidad", impact: "Impacto", byArea: "Avance por área", area: "Área", process: "Proceso",
  category: "Categoría", activity: "Actividad", risk: "Riesgo", cause: "Causa", consequence: "Consecuencia", status: "Estado", controls: "Controles",
  level_bajo: "Bajo", level_medio: "Medio", level_alto: "Alto", level_critico: "Crítico",
  status_borrador: "Borrador", status_enviado: "Enviado", status_validado: "Validado",
  prob_1: "Raro (menos de 1 vez al año)", prob_2: "Improbable (1 vez al año)", prob_3: "Posible (trimestral)", prob_4: "Probable (mensual)", prob_5: "Casi seguro (semanal o más)",
  imp_1: "Insignificante", imp_2: "Menor", imp_3: "Moderado", imp_4: "Mayor", imp_5: "Catastrófico",
  q_1: "Bajo", q_2: "Medio", q_3: "Alto",
  design: "Diseño", effectiveness: "Efectividad", annualCost: "Costo anual (opcional)", addControl: "Agregar control", controlDesc: "Descripción del control",
  identification: "Identificación", valuation: "Valoración", saveDraft: "Guardar borrador", submit: "Enviar a Riesgos", saveChanges: "Guardar cambios", validate: "Validar",
  changeReason: "Motivo del cambio (se notifica al dueño)", reasonRequired: "Indica el motivo del cambio.", saved: "Guardado", readOnly: "Este riesgo ya fue enviado. Solo el área de Riesgos puede modificarlo.",
  events: "Eventos", reportEvent: "Reportar evento", eventDesc: "¿Qué sucedió?", lossAmount: "Pérdida (monto)", occurredOn: "Fecha", history: "Historial de cambios",
  needsReview: "Requiere revaloración", noArea: "Aún no tienes un área asignada. Pide al área de Riesgos que te asigne una.", none: "Sin registros",
  exportCsv: "Exportar CSV", all: "Todas", choose: "Selecciona", markRead: "Marcar leída", alertEvent: "Evento reportado", alertChange: "Riesgos modificó tu riesgo",
  areasProcesses: "Áreas y procesos", impactWeights: "Pesos de impacto", users: "Usuarios", add: "Agregar", newArea: "Nueva área", newProcess: "Nuevo proceso",
  weight: "Peso", admin: "Administrador", owner: "Dueño de proceso", role: "Rol", delete: "Eliminar", open: "Abrir", score: "Puntaje", delete_confirm: "¿Eliminar?",
  orgs: "Organizaciones", org: "Organización", switchOrg: "Cambiar de organización", newOrg: "Nueva organización", orgName: "Nombre de la organización",
  template: "Contenido inicial", tpl_blank: "Vacía (solo categorías y pesos)", tpl_retail: "Ejemplo: banco comercial", tpl_fintech: "Ejemplo: fintech",
  createOrg: "Crear organización", orgCreated: "Organización creada", noOrgTitle: "Crea tu primera organización",
  noOrgText: "Cada organización (banco, sucursal o departamento) tiene sus propias áreas, riesgos y usuarios. Empieza vacía o con datos de ejemplo.",
  orgsIntro: "Puedes pertenecer a varias organizaciones. Los datos de cada una están separados.", current: "Actual", use: "Usar",
  addMember: "Agregar usuario", memberAdded: "Usuario agregado o invitación guardada. Si aún no tiene cuenta, entrará a esta organización al registrarse con ese correo.",
  archive: "Archivar", restore: "Restaurar", archived: "Archivado", showArchived: "Mostrar archivados",
  removeMember: "Quitar de la organización", sampleData: "Datos de ejemplo", resetDemo: "Restablecer datos de ejemplo",
  resetDemoConfirm: "Se borrarán todos los riesgos, áreas y cambios de esta organización y se cargarán de nuevo los datos de ejemplo. ¿Continuar?", resetDone: "Datos de ejemplo restablecidos",
  methodologyNote: "Fórmula provisional: inherente = probabilidad × impacto ponderado; los controles reducen la probabilidad según diseño y efectividad.",
};
type Dict = typeof es;
export type TKey = keyof Dict;
const en: Dict = {
  appName: "Operational Risk", tagline: "Risk matrix by area and process",
  navPanel: "Dashboard", navRisks: "Risk matrix", navNew: "New risk", navAlerts: "Alerts", navAdmin: "Admin",
  signOut: "Sign out", signIn: "Sign in", signUp: "Create account", email: "Email", password: "Password", fullName: "Full name",
  continueGoogle: "Continue with Google", checkEmail: "Check your email to confirm your account.", or: "or",
  totalRisks: "Registered risks", inherent: "Inherent", residual: "Residual", pendingReview: "To review", submitted: "Submitted",
  viewCount: "Count", viewCodes: "Codes", noControls: "No controls", cellRisks: "Risks in this cell", cellHint: "Click a cell to see its risks and controls.", close: "Close",
  heatMap: "Heat map", probability: "Probability", impact: "Impact", byArea: "Progress by area", area: "Area", process: "Process",
  category: "Category", activity: "Activity", risk: "Risk", cause: "Cause", consequence: "Consequence", status: "Status", controls: "Controls",
  level_bajo: "Low", level_medio: "Medium", level_alto: "High", level_critico: "Critical",
  status_borrador: "Draft", status_enviado: "Submitted", status_validado: "Validated",
  prob_1: "Rare (less than once a year)", prob_2: "Unlikely (once a year)", prob_3: "Possible (quarterly)", prob_4: "Likely (monthly)", prob_5: "Almost certain (weekly or more)",
  imp_1: "Insignificant", imp_2: "Minor", imp_3: "Moderate", imp_4: "Major", imp_5: "Catastrophic",
  q_1: "Low", q_2: "Medium", q_3: "High",
  design: "Design", effectiveness: "Effectiveness", annualCost: "Annual cost (optional)", addControl: "Add control", controlDesc: "Control description",
  identification: "Identification", valuation: "Assessment", saveDraft: "Save draft", submit: "Send to Risk", saveChanges: "Save changes", validate: "Validate",
  changeReason: "Reason for change (owner is notified)", reasonRequired: "Give a reason for the change.", saved: "Saved", readOnly: "This risk was submitted. Only Risk Management can change it.",
  events: "Events", reportEvent: "Report event", eventDesc: "What happened?", lossAmount: "Loss (amount)", occurredOn: "Date", history: "Change history",
  needsReview: "Needs reassessment", noArea: "You have no area yet. Ask Risk Management to assign one.", none: "No records",
  exportCsv: "Export CSV", all: "All", choose: "Select", markRead: "Mark read", alertEvent: "Event reported", alertChange: "Risk updated your risk",
  areasProcesses: "Areas and processes", impactWeights: "Impact weights", users: "Users", add: "Add", newArea: "New area", newProcess: "New process",
  weight: "Weight", admin: "Admin", owner: "Process owner", role: "Role", delete: "Delete", open: "Open", score: "Score", delete_confirm: "Delete?",
  orgs: "Organizations", org: "Organization", switchOrg: "Switch organization", newOrg: "New organization", orgName: "Organization name",
  template: "Starting content", tpl_blank: "Empty (categories and weights only)", tpl_retail: "Sample: retail bank", tpl_fintech: "Sample: fintech",
  createOrg: "Create organization", orgCreated: "Organization created", noOrgTitle: "Create your first organization",
  noOrgText: "Each organization (bank, branch or department) has its own areas, risks and users. Start empty or with sample data.",
  orgsIntro: "You can belong to several organizations. Each one's data is kept separate.", current: "Current", use: "Use",
  addMember: "Add user", memberAdded: "User added or invitation saved. If they have no account yet, they join this organization when they sign up with that email.",
  archive: "Archive", restore: "Restore", archived: "Archived", showArchived: "Show archived",
  removeMember: "Remove from organization", sampleData: "Sample data", resetDemo: "Reset sample data",
  resetDemoConfirm: "All risks, areas and changes in this organization will be deleted and the sample data loaded again. Continue?", resetDone: "Sample data reset",
  methodologyNote: "Provisional formula: inherent = probability × weighted impact; controls reduce probability by design and effectiveness.",
};
const dicts: Record<Lang, Dict> = { es, en };

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: "es", setLang: () => {} });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>("es");
  useEffect(() => {
    const saved = localStorage.getItem("lang");
    if (saved === "en" || saved === "es") setLangState(saved);
  }, []);
  const setLang = (l: Lang) => {
    localStorage.setItem("lang", l);
    document.documentElement.lang = l;
    setLangState(l);
  };
  return <Ctx.Provider value={{ lang, setLang }}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const { lang, setLang } = useContext(Ctx);
  const t = (k: TKey) => dicts[lang][k];
  /** Picks the current language from a {es, en} database field, falling back to Spanish. */
  const loc = (v: unknown): string => {
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const s = o[lang] ?? o["es"];
      return typeof s === "string" ? s : "";
    }
    return typeof v === "string" ? v : "";
  };
  const money = (n: number) => new Intl.NumberFormat(lang === "es" ? "es-MX" : "en-US", { maximumFractionDigits: 2 }).format(n);
  return { lang, setLang, t, loc, money };
}
