# Risk Self-Assessment App (RCSA) for Bank Risk Management

## What I understand

Risk Management sends periodic questionnaires to departments. Each department lists its current risks, scores them, suggests fixes, and asks for help. Risk Management reviews, follows up and tracks trends over time. In banking this is called an **RCSA** (Risk and Control Self-Assessment).

## What's missing from the brief

- **Controls**: banks assess risks *and* the controls that reduce them (inherent risk → control effectiveness → residual risk).
- **Action plans**: each problem needs an owner, a due date and a status.
- **Review workflow**: draft → submitted → reviewed by Risk → approved or sent back.
- **Roles**: department respondent, department head (sign-off), risk analyst, admin.
- **Audit trail**: who changed what and when (regulators and auditors will ask).
- **Central risk register**: risks carry over between cycles instead of being retyped.
- **Loss events / incidents and KRIs**: possibly later phases.

## Standards we can reuse

- **ISO 31000** and **COSO ERM**: the overall risk process and vocabulary.
- **Basel II/III operational risk event types** (7 categories: internal fraud, external fraud, employment practices, clients/products, physical assets, systems failure, execution/process): ready-made risk categories.
- **Three Lines Model (IIA)**: departments = 1st line, Risk = 2nd, Audit = 3rd. This maps to roles.
- **5×5 likelihood × impact heat map**: standard scoring, usually with financial, regulatory, reputational and customer impact columns.
- **Control effectiveness scale** (effective / partially / ineffective).
- Local regulator guidance (e.g. CNBV in Mexico, OCC/Fed in the US) may require specific fields. Confirm with Risk.

## Questions for the Risk Management department

1. Do they already have a methodology, risk taxonomy and scoring scale? (Reuse it; don't invent one.)
2. How often do they run assessments (quarterly, yearly, ad hoc), and per department or per process?
3. Who fills out the form, who signs off, and who reviews it on the Risk side?
4. What do they report today, to whom (board, committee, regulator), and in what format?
5. Do they assess controls and residual risk, or only risks?
6. Do they need action plans with owners, due dates and reminders?
7. How do people sign in? Corporate login (Microsoft/Entra ID SSO), or app accounts?
8. Hosting and data rules: is cloud allowed, data residency, retention, audit requirements?
9. What Excel files or tools do they use today? (Ask for samples.)
10. Which other languages come after Spanish, and who translates the form content?

## Language

- The app supports several languages. Spanish comes first and is the default.
- All screens, emails and exports are translatable, and each user picks a language.
- Form templates store question text per language, so the same question version can be shown in Spanish or English and answers stay comparable.
- Dates and numbers follow the user's language settings.

## App owner input

Waiting on the app owner's comments. They will be added here and may change scope, roles or the first version.

## Managing it over time / form versions

- **Form templates are versioned**: v1, v2… A published version is frozen. Edits create a new draft version.
- **Each campaign** (e.g. "Q1 2027 RCSA") uses one specific template version, so old answers always display with the questions they were given.
- **Questions keep stable IDs** across versions, so answers can be compared across cycles.
- **The risk register lives outside the forms**: each cycle reassesses existing risks (prefilled) and adds new ones, which gives trend history.
- **Taxonomy and scales are versioned too**, with archived (not deleted) categories.
- Full audit log, plus locked submissions after approval.

## Proposed first version (after answers)

1. Sign-in with roles (admin, risk analyst, department respondent, department head).
2. Departments and users.
3. Form builder with versioning (text, scale, dropdown, risk-list sections).
4. Campaigns: pick template + departments + due date, then track completion.
5. Department form: list risks (category, description, likelihood, impact, controls, suggestions, help needed).
6. Review workflow with comments and send-back.
7. Dashboard: heat map, top risks, completion status, export to Excel/PDF.
8. Audit log.

Later: action-plan tracking with reminders, KRIs, loss-event log, AI summaries of submissions.

## Technical details

- i18n library with translation files per language (es default); translatable DB fields stored as per-language JSON (e.g. {es, en}) on questions, categories and scales.
- Lovable Cloud for database, sign-in and file attachments; role-based access in a separate roles table, with row-level security per department.
- Core tables: departments, user_roles, form_templates, form_versions (immutable once published), questions (stable key), campaigns, assessments, answers, risks (register), risk_assessments (per cycle), actions, comments, audit_log.

&nbsp;

# NEW COMMENTS FROM THE APP OWNER, RISK MANAGEMENT AREA, what they want or what they think they want:

#   
  
  


"Softwares" de ese tipo, digamos, el famoso se llama Pirani, con P de pato. 

Eh, más o menos un estilo de eso es lo que queremos hacer.

&nbsp;

00:00:00,380 --> 00:00:35,920 [Speaker 0]

Lo que se necesita es tener un sistema de riesgo operacional donde el dueño del proceso pueda identificar riesgos de sus propias actividades. Para cada riesgo debería existir un formulario donde se llenara, pues básicamente, qué actividad es la que hace, luego la parte principal, que es cuál es el riesgo, la causa, la consecuencia, y luego empezar a valorar los riesgos por impacto, probabilidad. Digamos que nosotros medimos cinco diferentes impactos, eh, una probabilidad que todo debería ir en una medida, por ejemplo, mensual, 

00:00:37,200 --> 00:01:18,540 [Speaker 0]

y luego asignarles pesos a-- po-- digamos que el usuario administrador, que sería el área de riesgos, pudiera asignarle pesos a cada una de esas categorías y así podamos tener un valor por cada riesgo, un valor de riesgo inherente. Luego, en ese mismo formulario se colocan los controles y los controles también se deberían de evaluar en función de su efectividad y diseño. Hay unas variables que miden el, el valor del control, mejor si lo pudiéramos medir económicamente, pero eso, pues depende un poco de la metodología y entonces, eh, resulta en un riesgo residual. Entonces, digamos que si un área tiene cinco riesgos, 

00:01:19,580 --> 00:01:29,240 [Speaker 0]

va a tener una-- el resultado de cada uno de esos formularios va a ser una, una línea, ¿verdad? Eh, una fila en un-- por ejemplo, en un Excel. 

00:01:30,800 --> 00:01:32,920 [Speaker 0]

Eh, y entonces vamos-- ca-cada, 

00:01:33,960 --> 00:02:01,440 [Speaker 0]

cada gerencia o cada área dueña de procesos va a tener una matriz de riesgo de su procedimiento. Y esa matriz de riesgo significa el resultado de cada uno de esos riesgos, que debería poderse ver como una basecita de datos. Y lo que queremos ver es cuántos riesgos tienen, cuáles son críticos, altos, medios, bajos. Y el residual, pues cómo quedó el residual después de haber aplicado los controles, que debería ser crítico, alto, medio o bajo. 

00:02:02,820 --> 00:02:41,520 [Speaker 0]

Y entonces poder terminar en un mapa de calor. Digamos, esa es como la gran funcionalidad del sistema. Y de lo que se trata es que el dueño llene sus riesgos contestando ese formulario. Ese formulario, pues no puede ser modificable porque es modificable solamente por el administrador de riesgos y, eh, se llena, digamos, como es como una encuesta, se llena en compañía del área de riesgos y el área de riesgos lo que va guardando es validando si está bien valorado el riesgo o no, y ese sí puede ser modificado. Y esas modificaciones se le debe de decir al dueño: "Mira, te lo voy a modificar por esto y esto". Y bueno, ya se guarda la matriz de riesgos de esa área. 

00:02:43,240 --> 00:03:20,500 [Speaker 0]

Y, y entonces el, el, el admin, ¿verdad?, debería poder visualizar cuántas gerencias tienen ya levantados sus riesgos, cuáles son los riesgos, se podría ver un mapa de calor de toda la empresa o de toda la gerencia y su serie cantidad de procedimientos. Y también deberíamos poder permitir que cuando suceda un evento que haya que modificar, eh, el riesgo, nos-- digamos, el mismo usuario que llenó el riesgo dijo: "Bueno, eh, yo pensaba que me iba a suceder esto, pero ahora me sucedió esto otro y me impactó en tanto dinero", y así. Y entonces se modifica, digamos, el evento. 

00:03:22,040 --> 00:03:34,040 [Speaker 0]

No, bueno, el evento tendría que volver a revalorizar el riesgo. Entonces, lo que se hace es mandar una alerta, digamos, de acuerdo a la categoría de ese evento, se manda una alerta a ese riesgo para ver si hay que modificarlo. 

00:03:35,180 --> 00:03:36,720 [Speaker 0]

Eso es básicamente lo que queremos.

&nbsp;

#   

&nbsp;

# Roadmap after the design session (updated 2026-12-16: method and catalogs received; follow-up meeting the same day)

Source: design session with the bank's Risk team on 2026-12-14. Approach: the smallest changes that meet their current needs now; a fuller architecture (possibly Laravel) comes later. Schema changes go through Lovable.

## Now (in priority order)

1. **Send back to owner** — done. Risk returns a submitted or validated risk with a comment; the owner sees it as a draft with a banner, fixes it and submits again. No schema change.
2. **Event triage** — done. A flagged risk shows a panel to Risk: keep as reported event, reassess, or create a new risk prefilled from the event. Each needs a note, clears the alert and is kept in the history. No schema change.
3. **Events without a risk + events register** — done. Anyone reports what happened, how much and when; Risk records it, links it to a risk or creates a new risk from it, always with a note. "Eventos" menu lists all events with filters and CSV. Schema: migration `0010_events_register`.
4. **Bank catalogs and risk fields** — done (Lovable d813b94, checked locally). Admin → Catálogos with CSV import, preview and skipped rows with reasons; new risk fields (bank code, risk type, management unit, level-3 event type, factor, business line, treatment); archive as eliminado or unificado; matrix, events and dashboard filters. The CSVs from their files are kept outside the repo; 104 procedures wait for the bank to confirm their management unit, and event type 720 has no level 2 in their list.
5. **Bank methodology + shared controls** — done (Lovable 550a572, checked locally 16 Dec). Verified against their October 2026 matrix: residual level matches on all 466 active risks, inherent level on all 466 (4 with a slightly different %). Probability: 5 frequency levels. Severity: economic 30, legal 30, reputational 25, technology 15, each 0–5 (0 is skipped and the weights rescaled), points 20/45/65/85/100. Levels from a 5×5 grid: inferior, bajo, alto (or moderado, to confirm), crítico. Control strength = 50% design (6 weighted criteria) + 50% execution (3 criteria); mitigation = strength × probability factor and × impact factor (0, 0.3, 0.6, 0.95); residual = inherent × (1 − average mitigation), per dimension. Controls become shared: one control covers many risks (about 550 controls today). Plans required for residual alto and crítico, as in their data. Answers of 16 Dec: the third level is "alto"; the Excel criteria are right and the document is wrong; averaging the controls is intended (it discourages many weak controls). Scales must be editable per business unit (Monte de Piedad, Almacenes, the bank, the insurer), with 4 or 5 levels and their own amounts; probability descriptions must be editable too. Meeting comment of 16 Dec: one matrix for the group with different impact and frequency scales per company (bank, Monte de Piedad, Almacenes, Seguros y Fianzas), or separate matrices; the heat-map colours must match theirs (inferior blue #00B0F0, bajo green #00B050, alto yellow #FFFF00, crítico red #FF0000); controls must be rated on their criteria. Chosen design: one organization with a company level above the management unit; each company has its own scale set (probability levels and descriptions, impact dimensions with weights and level descriptions, points, bands, grid, level names and colours), so the group view still adds up by level. Check against their October 2026 matrix with the app's own scoring code: inherent level 466/466; residual level 466/466 using the control coverage saved in their file. Recomputing each control's coverage from its criteria gives 453/466: 48 of 546 controls hold a saved coverage that doesn't follow strength × factor, and 170 links in 'Riesgos Por Controles' hold values that differ from the 'Controles' sheet. The bank must say whether those are manual adjustments or errors (lists sent: controles_cobertura_distinta.csv, riesgos_residual_distinto.csv; codes: codigos_a_revisar.csv). Both follow-ups (the bank's own level descriptions, and a dashboard department table with only departments that have risks) were done with item 8.
6. **Action plans** — done. Required when residual is high or critical (`ACTION_PLAN_LEVELS` in `scoring.ts`; the bank may add medium): what, which control, responsible, due date, status, with a log where every change has a note. Validation is blocked until the risk has a plan. "Planes de acción" page with overdue first, filters and CSV; overdue count on the dashboard. Alerts are in-app; email comes with the other email alerts. Schema: migration `0012_action_plans`.
7. **History with old and new values + score snapshot** — done. Each change shows its fields as old → new, controls included; last 5 on the risk, "Ver todo" for the rest. The form saves risk and controls in one step (`save_risk`), so a refused save changes nothing. Validating keeps a snapshot, and the history shows the score the risk was validated with. Schema: migration `0011_risk_history_details_and_save_risk`.
8. **Import their matrix** — done (Lovable 4d0c22d, ff7c811; checked locally 17 Dec with their October 2026 workbook). Admin → Importar matriz takes the four sheets saved as CSV from Excel, finds each header row, and asks the admin once to map names that aren't in the catalogs (218 in their file: 20 management units, 26 departments, 163 procedures, 8 event types, 1 factor), keeping the original text on the risk. Their workbook gave 664 risks, 555 controls and 1,027 links; the comparison report shows operational inherent 466/466 and residual 466/466, bribery inherent 166/166 and residual 164/166. The two bribery differences come from RS00001, used as the code of 38 different risks: the repeats become RS00001-2, -3… and each gets every RS00001 link. One operational row has "Unificado con RO21002" as its code but Estatus Activo, and is imported as active. Statuses: Activo → validated with a snapshot; "Unificado con X" → archived and linked to X; anything else → archived as eliminado, with their text in the history. A link's saved coverage that differs from the calculation is kept and marked, and "Usar el cálculo" (per link, or for all) switches it, with a history row. Importing the same files again changes nothing, and an import can be undone for 24 hours. The real import waits until the bank says where its data may live.
9. **Mitigation plans by stages** — a plan has stages with responsible, % progress and start and end dates, and can cover several risks. Extends item 6.
10. **Signed meeting records and matrix report** — per management unit: participants, risks with inherent, controls and residual, plans ("acta de riesgos", "acta de controles"); per-area matrix export in their layout.

11. **One organization, analyst role, taking items** — done (Lovable 3c01106..145407c, checked locally). One home organization per installation (CHN), with no sample banks for new users; roles admin, risk analyst (Risk work without user administration) and owner; an analyst takes a submitted risk or reported event, others can't act on it, and only an admin reassigns.

Open questions for the bank: impact dimensions by risk type (for example 4 technology criteria) and a possible climate-change criterion (details to come in an audio); the official management unit of the 104 procedures not in the structure list; may their team use Lovable from the bank network, or a local install with Copilot (they are asking IT). Which management units belong to which company; when a company uses only 4 levels, which level is dropped and how the points change. Whether the 48 controls' saved coverage values are deliberate adjustments to keep. Where the real data may live (Lovable Cloud or their own server) before the import. Codes in their matrix: RS00001 used for 38 bribery risks, RO04001–RO04006 and RS28002 each used twice, and a row coded "Unificado con RO21002" that is still Activo.

Privacy: their files hold real staff names; keep them and any credentials out of the repo, demo data and docs.
## Next

- Cause and consequence taxonomies.
- PDF report with heat maps.
- Impact dimensions by risk type; a starter guide for the bank's team on extending the app.
- Microsoft Entra ID sign-in; Red Hat packaging for self-hosting.
- Email for key alerts (returned risks, events, overdue action plans).

## Backlog (suggestions, not committed)

- Assessment campaigns with due dates and completion tracking.
- Area-head sign-off before Risk reviews.
- Key risk indicators (KRIs) with thresholds.
- Loss-event dashboard: losses by type, area and month; gross, recovery, net.
- Event fields used in loss databases: discovery date, recovery amount, currency.
- A person owning several areas.
- Comments thread on a risk between owner and Risk.
- AI summaries of an area's matrix and of reported events.
- Configurable scales and cut-offs from the admin screen, versioned.
