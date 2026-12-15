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
