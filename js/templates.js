// =====================================================================
//  PLANTILLAS: Survey e Installation Report
//  - "label" es lo que ve el técnico (español).
//  - "v" es el valor en INGLÉS que aparece en el PDF / correo / WhatsApp.
//  - Para añadir una opción a una lista basta con añadir una línea { v, es }.
// =====================================================================

import { hasStarlinkSvc, hasSatSvc, unitMatches, filledValues, unitSystem, systemIn } from './systems.js';

const o = (v, es) => ({ v, es });


// ---------------------------------------------------------------------
// LISTAS DE OPCIONES
// ---------------------------------------------------------------------
export const OPT = {
  // Antenas fuera de Starlink/Peplink (Intellian, Cobham SeaTel…): banda, tipo y accesorios usados
  antBand: [o('Ku', 'Ku'), o('Ka', 'Ka'), o('C', 'C'), o('X', 'X'), o('L', 'L'), o('Ku/Ka', 'Ku/Ka'), o('Multi-band', 'Multibanda')],
  antType: [
    o('Fixed', 'Fija'), o('Stabilized maritime', 'Marítima estabilizada'), o('Auto-pointing', 'Autoapuntamiento'),
    o('Flat panel', 'Panel plano'), o('Vehicle / on-the-move', 'Vehículo / en movimiento'), o('Flyaway / portable', 'Portátil / flyaway'),
  ],
  antUnit: [o('m', 'm'), o('cm', 'cm'), o('in', 'pulg.')],
  partType: [
    o('Modem', 'Módem'), o('BUC', 'BUC'), o('LNB', 'LNB'), o('ACU / controller', 'ACU / controlador'),
    o('Coaxial cable', 'Cable coaxial'), o('Connectors', 'Conectores'), o('Router / switch', 'Router / switch'),
    o('Power supply / PoE', 'Fuente / PoE'), o('Part / spare', 'Pieza / repuesto'), o('Other', 'Otro'),
  ],
  clients: [o('Veolia', 'Veolia')],
  surveyObjective: [
    o('Validate the feasibility of the Starlink antenna installation', 'Validar viabilidad de instalación Starlink'),
    o('Validate the feasibility of the antenna installation', 'Validar viabilidad de instalación de la antena (OneWeb, VSAT, TVRO…)'),
    o('Determine the antenna location', 'Determinar ubicación de la antena'),
    o('Study the cable route to the network infrastructure', 'Estudiar el recorrido del cable'),
    o('Identify the required equipment and access means', 'Identificar material y medios de acceso'),
    o('Identify the safety requirements for the intervention', 'Identificar requisitos de seguridad'),
    o('Assess the existing installation', 'Evaluar la instalación existente'),
  ],
  location: [
    o('Roof', 'Tejado / cubierta'), o('Façade', 'Fachada'), o('Wall', 'Pared'), o('Mast / pole', 'Mástil / poste'),
    o('Ground', 'Suelo'), o('Balcony / terrace', 'Balcón / terraza'), o('Vehicle', 'Vehículo'),
  ],
  surface: [
    o('Flat roof with waterproof membrane', 'Cubierta plana con membrana'),
    o('Metal deck roof', 'Cubierta de chapa'), o('Tiled roof', 'Tejado de tejas'),
    o('Concrete roof', 'Cubierta de hormigón'), o('Wooden roof façade', 'Fachada/tejado de madera'),
    o('Concrete wall', 'Pared de hormigón'), o('Brick wall', 'Pared de ladrillo'),
    o('Metal cladding', 'Revestimiento metálico'), o('Existing mast / pole', 'Mástil existente'),
    o('Ground / concrete slab', 'Suelo / losa'),
  ],
  skyView: [
    o('Excellent - clear view of the sky, no interruptions expected', 'Excelente (app Starlink)'),
    o('Good - minor obstructions', 'Buena - obstrucciones leves'),
    o('Fair - some obstructions, occasional interruptions possible', 'Regular - algunas obstrucciones'),
    o('Poor - significant obstructions', 'Mala - obstrucciones importantes'),
    o('Not checked', 'No comprobado'),
  ],
  rejectReasons: [
    o('Excessive cable length', 'Longitud de cable excesiva'),
    o('Intermediate active equipment / switches would be required', 'Requiere switches intermedios'),
    o('Proximity to high-power / high-voltage cables', 'Cerca de cables de potencia / alta tensión'),
    o('Multiple potential points of failure', 'Muchos puntos de fallo'),
    o('More complex installation and maintenance', 'Instalación y mantenimiento complejos'),
    o('Risk of electromagnetic interference', 'Riesgo de interferencias electromagnéticas'),
    o('No guarantee of link stability and performance', 'Sin garantía de estabilidad'),
  ],
  protection: [
    o('IRO tube', 'Tubo IRO'), o('Flexible conduit', 'Tubo corrugado'), o('Cable tray', 'Bandeja'),
    o('Existing trunking', 'Canaleta existente'), o('Metal conduit', 'Tubo metálico'),
    o('No protection required', 'Sin protección'),
  ],
  access: [
    o('MEWP / aerial work platform', 'Nacelle / plataforma elevadora'), o('Ladder', 'Escalera'),
    o('Scaffolding', 'Andamio'), o('Roof hatch / fixed access', 'Trampilla / acceso fijo'),
    o('Rope access', 'Trabajo con cuerdas'), o('No special access required', 'Sin medios especiales'),
  ],
  ppe: [
    o('Safety helmet', 'Casco'), o('Safety shoes', 'Calzado de seguridad'), o('High-visibility vest', 'Chaleco alta visibilidad'),
    o('Gloves', 'Guantes'), o('Long-sleeved clothing', 'Manga larga'), o('Safety glasses', 'Gafas'),
    o('Fall-arrest harness', 'Arnés anticaídas'), o('Hearing protection', 'Protección auditiva'),
  ],
  safetyReq: [
    o('Site safety rules must be strictly followed', 'Cumplir normas de seguridad del sitio'),
    o('PPE is mandatory', 'EPI obligatorio'),
    o('Site induction required', 'Formación/acogida en sitio'),
    o('Work permit required', 'Permiso de trabajo'),
    o('Fall protection required for work at height', 'Protección anticaídas en altura'),
    o('Area below the works must be cordoned off', 'Balizar zona bajo los trabajos'),
    o('Escort required on site', 'Acompañamiento obligatorio'),
    o('Hot work permit required', 'Permiso de trabajos en caliente'),
  ],
  destination: [
    o('Network rack', 'Rack de red'), o('SD-WAN infrastructure', 'Infraestructura SD-WAN'),
    o('Communications room', 'Sala de comunicaciones'), o('Network cabinet', 'Armario de red'),
    o('Office', 'Oficina'),
  ],
  materials: [
    o('Starlink proprietary RJ45/RJ45 cable', 'Cable Starlink RJ45/RJ45'), o('IRO tube and accessories', 'Tubo IRO y accesorios'),
    o('Cable ties and fixing accessories', 'Bridas y fijaciones'), o('Non-penetrating ballast mount', 'Soporte no penetrante con lastre'),
    o('MEWP rental', 'Alquiler de nacelle'), o('Consumables for routing, fixing and finishing', 'Consumibles'),
    o('Cable gland / wall entry kit', 'Pasamuros'), o('UPS / power outlet', 'SAI / toma eléctrica'),
  ],
  feasibility: [
    o('Feasible', 'Viable'), o('Feasible with conditions', 'Viable con condiciones'),
    o('Not feasible', 'No viable'), o('Pending further information', 'Pendiente de información'),
  ],
  starlinkMode: [o('Bypass mode', 'Modo bypass'), o('Router mode', 'Modo router')],
  ipType: [
    o('DHCP', 'DHCP'), o('Static IP', 'IP estática'), o('Public IP', 'IP pública (Starlink)'),
    o('CGNAT (Starlink default)', 'CGNAT (por defecto)'),
  ],
  wanPort: [o('WAN 1', 'WAN 1'), o('WAN 2', 'WAN 2'), o('WAN 3', 'WAN 3'), o('LAN as WAN', 'LAN como WAN')],
  priority: [o('Priority 1', 'Prioridad 1'), o('Priority 2', 'Prioridad 2'), o('Priority 3', 'Prioridad 3')],
  cellular: [o('5G', '5G'), o('4G LTE', '4G LTE'), o('Not used', 'No se usa')],
  entry: [
    o('Dedicated wall entry point', 'Pasamuros dedicado'), o('Existing duct', 'Conducto existente'),
    o('Roof entry gland', 'Paso por cubierta'), o('Window / door frame', 'Marco de ventana/puerta'),
  ],
  connections: [
    o('Starlink antenna cable → Starlink Router ("Dishy" port)', 'Antena → Router Starlink (puerto Dishy)'),
    o('Starlink Router Ethernet Adapter → WAN 1 on the Peplink router', 'Adaptador Ethernet Starlink → WAN 1 Peplink'),
    o('Starlink cable → Peplink WAN (bypass)', 'Cable Starlink → WAN Peplink'),
    o('Peplink LAN → Client\'s main switch / network patch panel', 'LAN Peplink → switch / patch panel cliente'),
    o('Peplink LAN → Client SD-WAN equipment', 'LAN Peplink → SD-WAN cliente'),
  ],
  power: [
    o('UPS in the rack', 'SAI en el rack'), o('Rack PDU', 'PDU del rack'), o('Wall outlet', 'Enchufe de pared'),
    o('PoE', 'PoE'), o('DC power supply', 'Alimentación DC'),
  ],
  starlinkStatus: [
    o('Online', 'Online'), o('Online after initialization period', 'Online tras inicialización'),
    o('Offline', 'Offline'), o('Degraded', 'Degradado'),
  ],
  obstructions: [
    o('None detected via the Starlink app', 'Ninguna (app Starlink)'),
    o('Minor obstructions detected', 'Obstrucciones leves'), o('Significant obstructions detected', 'Obstrucciones importantes'),
    o('Not checked', 'No comprobado'),
  ],
  peplinkTests: [
    o('Automatic failover to cellular confirmed when Starlink was disconnected', 'Failover a celular OK'),
    o('Automatic recovery to Starlink confirmed after reconnection', 'Vuelta a Starlink OK'),
    o('Internet access confirmed', 'Acceso a internet OK'),
    o('Device registered in InControl', 'Registrado en InControl'),
    o('Firmware updated to the latest version', 'Firmware actualizado'),
  ],
  finalStatus: [
    o('Completed', 'Completado'), o('Partially completed', 'Parcialmente completado'), o('Pending', 'Pendiente'),
  ],

  // ---- Survey v2.10: tipo de trabajo, instalación existente, varias antenas y material ----
  surveyScope: [
    o('New installation', 'Instalación nueva'),
    o('Replacement of the existing antenna', 'Sustitución de antena existente'),
    o('Additional antenna (existing system kept)', 'Antena adicional (se mantiene la existente)'),
    o('Technology change (e.g. VSAT to Starlink)', 'Cambio de tecnología (ej. VSAT → Starlink)'),
    o('Relocation of the existing antenna', 'Reubicación de antena existente'),
    o('Removal / decommissioning', 'Retirada / desmontaje'),
  ],
  existingKind: [
    o('Antenna', 'Antena'), o('Mount / support', 'Montura / soporte'), o('Modem / router', 'Módem / router'),
    o('BUC / LNB', 'BUC / LNB'), o('Cable', 'Cable'), o('Other', 'Otro'),
  ],
  existingCond: [
    o('Working', 'Funciona'), o('Working with degraded performance', 'Funciona con degradación'), o('Not working', 'No funciona'),
    o('Physically damaged', 'Dañada físicamente'), o('Not checked', 'No comprobado'),
  ],
  existingAction: [
    o('To be replaced', 'Sustituir (se retira)'),
    o('To be replaced – existing mount reused', 'Sustituir y reutilizar la montura'),
    o('To be replaced – existing mount and cable reused', 'Sustituir y reutilizar montura y cable'),
    o('To be relocated', 'Reubicar'),
    o('To be removed (no replacement)', 'Retirar sin sustituir'),
    o('Remains in service', 'Se mantiene en servicio'),
    o('Remains as backup', 'Se mantiene como respaldo'),
  ],
  // ---------- v2.15 (fase 3) ----------
  vsAsset: [o('VSAT', 'VSAT'), o('TVRO', 'TVRO'), o('VSAT + TVRO', 'VSAT + TVRO')],
  ifl: [o('Coaxial cable', 'Cable coaxial'), o('Single-mode fibre (SC/APC)', 'Fibra monomodo (SC/APC)'), o('Multi-mode fibre', 'Fibra multimodo'), o('Coaxial + fibre link', 'Coaxial + enlace de fibra')],
  gyro: [o('Gyro input connected and verified', 'Gyro conectado y verificado'), o('No gyro input – fixed heading set', 'Sin señal de gyro: rumbo fijo configurado'), o('Not applicable (fixed site)', 'No aplica (sitio fijo)')],
  gps: [o('GPS verified', 'GPS verificado'), o('GPS not available', 'GPS no disponible'), o('Not applicable', 'No aplica')],
  band: [o('C', 'C'), o('Ku', 'Ku'), o('Ka', 'Ka'), o('X', 'X'), o('L', 'L'), o('C + Ku', 'C + Ku')],
  lock: [o('Locked', 'Enganchado'), o('Not locked', 'No engancha'), o('Not tested', 'No probado')],
  levelUnit: [o('dB', 'dB'), o('dBm', 'dBm'), o('Eb/No (dB)', 'Eb/No (dB)'), o('C/N (dB)', 'C/N (dB)'), o('Es/No (dB)', 'Es/No (dB)')],
  providerStatus: [o('Commissioned with the service provider', 'Dado de alta con el proveedor'), o('Pending with the service provider', 'Pendiente con el proveedor'), o('Not applicable', 'No aplica')],
  mtType: [o('Preventive', 'Preventivo'), o('Corrective', 'Correctivo'), o('Inspection', 'Inspección'), o('Firmware / software update', 'Actualización de firmware / software'), o('Remote support follow-up', 'Seguimiento de soporte remoto')],
  causeStatus: [o('Confirmed', 'Confirmada'), o('Hypothesis (not confirmed)', 'Hipótesis (no confirmada)'), o('Unknown', 'Desconocida')],
  dmScope: [o('Full removal', 'Retirada completa'), o('Partial removal', 'Retirada parcial'), o('Antenna only', 'Solo la antena')],
  dmSite: [o('Mount removed', 'Montura retirada'), o('Mount left in place', 'Montura dejada en su sitio'), o('Cabling removed', 'Cableado retirado'), o('Cabling left in place', 'Cableado dejado en su sitio'),
    o('Wall / deck penetration sealed', 'Pasamuros / pasacubierta sellado'), o('Site left clean and tidy', 'Sitio limpio y recogido')],
  incType: [o('Technical', 'Técnica'), o('Safety', 'Seguridad'), o('Access / logistics', 'Acceso / logística'), o('Third party', 'Terceros'), o('Customer equipment', 'Equipos del cliente'), o('Weather', 'Meteorología'), o('Other', 'Otra')],
  incImpact: [o('No impact on the service', 'Sin impacto en el servicio'), o('Service degraded', 'Servicio degradado'), o('Service down', 'Servicio caído'), o('Work delayed', 'Trabajo retrasado'), o('Work not completed', 'Trabajo no terminado')],
  incStatus: [o('Resolved', 'Resuelta'), o('Workaround in place', 'Solución provisional'), o('Pending', 'Pendiente'), o('Needs a new visit', 'Necesita otra visita')],
  contactRole: [o('Customer contact', 'Contacto del cliente'), o('Site manager / chief engineer', 'Responsable del sitio / jefe técnico'), o('Crane / lifting', 'Grúa / izado'), o('Welding / fabrication', 'Soldadura / fabricación'),
    o('Equipment manufacturer', 'Fabricante del equipo'), o('Service provider', 'Proveedor del servicio'), o('Subcontractor', 'Subcontrata'), o('Other', 'Otro')],
  removedDest: [
    o('Handed over to the client', 'Entregar al cliente'), o('Returned to our warehouse', 'Devolver a nuestro almacén'),
    o('Left on site (client storage)', 'Dejar en el sitio (almacén del cliente)'), o('Returned to the supplier / RMA', 'Devolver al proveedor / RMA'),
    o('Recycling (WEEE)', 'Reciclaje (RAEE)'), o('To be defined', 'Por definir'),
  ],
  cutover: [
    o('No interruption expected (parallel operation)', 'Sin corte (funcionamiento en paralelo)'),
    o('Short interruption (less than 1 hour)', 'Corte breve (menos de 1 h)'),
    o('Planned outage window required', 'Requiere ventana de corte planificada'),
    o('To be agreed with the client', 'A acordar con el cliente'),
  ],
  antRole: [
    o('Main link', 'Enlace principal'), o('Additional capacity', 'Más capacidad'), o('Redundancy / backup', 'Redundancia / respaldo'),
    o('Replacement of an existing antenna', 'Sustituye a una antena existente'), o('Separate service / network', 'Servicio o red independiente'),
  ],
  matType: [
    o('Antenna', 'Antena'), o('Mount / support', 'Montura / soporte'), o('Ballast / blocks', 'Lastre / bloques'), o('Mast / pole', 'Mástil / tubo'),
    o('Router / modem', 'Router / módem'), o('Cable', 'Cable'), o('Conduit / trunking', 'Tubo / canaleta'), o('Fixings / hardware', 'Tornillería / fijaciones'),
    o('Power supply / PoE', 'Fuente / PoE'), o('Accessories', 'Accesorios'), o('Consumables', 'Consumibles varios'), o('Other', 'Otro'),
  ],
  matUnit: [o('pcs', 'uds'), o('m', 'm'), o('kit', 'kits'), o('box', 'cajas'), o('roll', 'rollos')],
  matCond: [
    o('New – original packaging', 'Nuevo – embalaje original'), o('New – unpacked', 'Nuevo – desembalado'),
    o('Used – good condition', 'Usado – buen estado'), o('Damaged', 'Dañado'),
  ],
  leftChecks: [
    o('Stored in a locked room', 'Guardado en local cerrado con llave'), o('Protected from the weather', 'Protegido de la intemperie'),
    o('Labelled with the site reference', 'Etiquetado con la referencia del sitio'), o('Photographed', 'Fotografiado'),
    o('Delivery note signed by the client', 'Albarán firmado por el cliente'), o('Client informed', 'Cliente informado'),
    o('Not secured yet – action required', 'Sin asegurar – requiere acción'),
  ],
};

// ---------------------------------------------------------------------
// TIPOS DE TRABAJO Y MODALIDAD (v2.13)
// Mantenimiento y Desinstalación son variantes del informe 'installation' (el servidor solo
// acepta 'survey' e 'installation'): el tipo y la modalidad van dentro de los datos.
// Informes antiguos sin estos datos = Instalación Starlink, idénticos a antes.
// ---------------------------------------------------------------------
export const JOB_TYPES = {
  installation: { es: 'Instalación', title: 'Installation Report', big: 'INSTALLATION DETAILS' },
  maintenance: { es: 'Mantenimiento', title: 'Maintenance Report', big: 'MAINTENANCE DETAILS' },
  decommission: { es: 'Desinstalación', title: 'Decommissioning Report', big: 'DECOMMISSIONING DETAILS' },
};
export const MODALITIES = { starlink: 'Starlink', vsat: 'VSAT / TVRO' };
export const jobType = (d) => (JOB_TYPES[d?.job_type] ? d.job_type : 'installation');
export const modality = (d) => (d?.modality === 'vsat' ? 'vsat' : 'starlink');
/** Título del informe en inglés (PDF, correo, WhatsApp). */
export const docTitle = (type, d) => (type === 'survey' ? 'Survey Report' : JOB_TYPES[jobType(d)].title);
/** Nombre corto para pantalla (en español; la interfaz lo traduce): «Mantenimiento · VSAT / TVRO». */
export const jobLabel = (type, d) => (type === 'survey' ? 'Survey' : `${JOB_TYPES[jobType(d)].es} · ${MODALITIES[modality(d)]}`);
// Fuera de OPT a propósito: en la interfaz se traducen con el diccionario, no con el valor guardado
const JOB_OPT = Object.entries(JOB_TYPES).map(([v, j]) => o(v, j.es));
const MOD_OPT = Object.entries(MODALITIES).map(([v, l]) => o(v, l));
const isStarlink = (d) => modality(d) === 'starlink';
const isJob = (...types) => (d) => types.includes(jobType(d));

/** Paso que solo aparece si se cumple «cond»: sus campos quedan ocultos también para el PDF, la traducción y los obligatorios. */
function gate(step, cond) {
  return { ...step, showIf: cond, fields: step.fields.map((f) => ({ ...f, showIf: f.showIf ? (d) => cond(d) && f.showIf(d) : cond })) };
}

// Tipos de trabajo que implican una instalación existente
export const SCOPE_EXISTING = ['Replacement of the existing antenna', 'Additional antenna (existing system kept)', 'Technology change (e.g. VSAT to Starlink)', 'Relocation of the existing antenna', 'Removal / decommissioning'];
const SCOPE_CHANGE = ['Replacement of the existing antenna', 'Technology change (e.g. VSAT to Starlink)', 'Relocation of the existing antenna', 'Removal / decommissioning'];
export const hasExisting = (d) => (d.scope?.values ?? []).some((v) => SCOPE_EXISTING.includes(v)) || (d.existing ?? []).length > 0;
const hasChange = (d) => (d.scope?.values ?? []).some((v) => SCOPE_CHANGE.includes(v)) || (d.existing ?? []).some((e) => e.action && !/^Remains/.test(e.action));

// ---------------------------------------------------------------------
// GRUPOS REPETIBLES (v2.15, fase 3): una tarjeta por fila, columnas declaradas aquí
// ---------------------------------------------------------------------
const contactsField = {
  key: 'contacts', type: 'repeat', label: 'Contactos y terceros', itemLabel: 'Contacto', addLabel: 'Contacto',
  help: 'Internos: solo salen en la versión interna, salvo los que marques «Mostrar al cliente».',
  columns: [
    { key: 'role', label: 'Función', type: 'select', options: OPT.contactRole, otherValue: 'Other' },
    { key: 'name', label: 'Nombre', type: 'text', personal: true },
    { key: 'company', label: 'Empresa', type: 'text' },
    { key: 'phone', label: 'Teléfono', type: 'tel', personal: true },
    { key: 'email', label: 'Email', type: 'email', personal: true },
    { key: 'notes', label: 'Notas', type: 'text', translatable: true, wide: true },
    { key: 'client', label: 'Mostrar al cliente', type: 'check' },
  ],
};
const incidentsField = {
  key: 'incidents', type: 'repeat', label: 'Incidencias', itemLabel: 'Incidencia', addLabel: 'Incidencia',
  help: 'Una tarjeta por incidencia. La causa solo se da por confirmada si la marcas así. Las marcadas «Solo interna» no las ve el cliente.',
  columns: [
    { key: 'type', label: 'Tipo', type: 'select', options: OPT.incType, otherValue: 'Other' },
    { key: 'date', label: 'Fecha', type: 'date' },
    { key: 'desc', label: 'Qué pasó', type: 'textarea', translatable: true, wide: true },
    { key: 'cause_status', label: 'Causa', type: 'select', options: OPT.causeStatus },
    { key: 'cause', label: 'Causa (o hipótesis)', type: 'text', translatable: true, showIf: (r) => r.cause_status && r.cause_status !== 'Unknown' },
    { key: 'impact', label: 'Impacto', type: 'select', options: OPT.incImpact },
    { key: 'action', label: 'Acción tomada', type: 'textarea', translatable: true, wide: true },
    { key: 'status', label: 'Estado', type: 'select', options: OPT.incStatus },
    { key: 'owner', label: 'Responsable del seguimiento', type: 'text', personal: true, showIf: (r) => r.status && r.status !== 'Resolved' },
    { key: 'internal', label: 'Solo interna (no la ve el cliente)', type: 'check' },
  ],
};

// ---------------------------------------------------------------------
// v2.22: CAMPOS DE CADA ANTENA (los mismos de antes, ahora uno por antena; ver js/units.js)
// ---------------------------------------------------------------------
const isStatic = (d) => d.ip_type === 'Static IP';
const NET_FIELDS = [
  { key: 'starlink_mode', type: 'select', label: 'Modo Starlink', options: OPT.starlinkMode, half: true },
  { key: 'ip_type', type: 'select', label: 'Tipo de IP', options: OPT.ipType, half: true },
  { key: 'ip', type: 'text', label: 'Dirección IP', half: true, showIf: isStatic },
  { key: 'mask', type: 'text', label: 'Máscara de subred', half: true, placeholder: '255.255.255.0', showIf: isStatic },
  { key: 'gateway', type: 'text', label: 'Puerta de enlace', half: true, showIf: isStatic },
  { key: 'dns', type: 'text', label: 'DNS', half: true, showIf: isStatic },
  { key: 'wan_port', type: 'select', label: 'Puerto Peplink para Starlink', options: OPT.wanPort, half: true },
  { key: 'wan_priority', type: 'select', label: 'Prioridad', options: OPT.priority, half: true },
];
const INST_FIELDS = [
  { key: 'mount_surface', type: 'select', label: 'Superficie de montaje', options: OPT.surface, allowOther: true, half: true },
  { key: 'cable_entry', type: 'select', label: 'Entrada al edificio', options: OPT.entry, allowOther: true, half: true },
  { key: 'mount_notes', type: 'textarea', label: 'Detalles del montaje de la antena', translatable: true, placeholder: 'Ej.: base fijada con tornillería; orientación automática' },
  { key: 'cable_length', type: 'number', label: 'Longitud de cable instalada', unit: 'm', half: true },
  { key: 'cable_protection', type: 'chips', label: 'Protección del cable', options: OPT.protection, allowOther: true },
  { key: 'cable_notes', type: 'textarea', label: 'Recorrido del cable', translatable: true },
];
// v2.25: «Equipment details». Cada campo dice para qué tipos de antena sale (sys); los «optional» solo si se añaden
// con «+ Añadir campo» (se guardan en vs_more). Un campo con valor guardado siempre se ve (informes antiguos).
const hasVal = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
const vsField = (sys, f) => ({ ...f, sys, showIf: (d) => hasVal(d[f.key]) || (d.vs_more ?? []).includes(f.key) || (!f.optional && systemIn(unitSystem(d), sys)) });
const isVT = (d) => systemIn(unitSystem(d), ['VSAT', 'TVRO']);
const instVT = (d) => isJob('installation')(d) && isVT(d);
const VS_FIELDS = [
  vsField([], { key: 'vs_asset', optional: true, type: 'select', label: 'Tipo de sistema', options: OPT.vsAsset, half: true }),
  vsField('all', { key: 'vs_location', type: 'text', label: 'Ubicación de la antena (ADE)', labelFor: (d) => (isVT(d) ? 'Ubicación de la antena (ADE)' : 'Ubicación de la antena'),
    placeholder: 'Ej.: FWD STB, mástil principal, cubierta 12', half: true, requiredIf: instVT }),
  vsField('all', { key: 'vs_bde_location', type: 'text', label: 'Ubicación del BDE (rack)', labelFor: (d) => ({ Starlink: 'Ubicación del PCU', OneWeb: 'Ubicación del BDU (rack)' })[unitSystem(d)] || 'Ubicación del BDE (rack)',
    placeholder: 'Ej.: BCC, deck 11 FWD STB', half: true, requiredIf: instVT }),
  vsField(['VSAT', 'TVRO', 'OneWeb'], { key: 'vs_ifl', type: 'select', label: 'IFL / conversores / comentarios', labelFor: (d) => (isVT(d) ? 'IFL / conversores / comentarios' : 'IFL'),
    options: OPT.ifl, allowOther: true, half: true, requiredIf: instVT }),
  vsField([], { key: 'vs_ifl_length', optional: true, type: 'number', label: 'Longitud del IFL', unit: 'm', half: true }),
  vsField(['VSAT'], { key: 'vs_buc', type: 'text', label: 'BUC', placeholder: 'Ej.: Norsat 4000 8 W', half: true }),
  // v2.29: feed, filtro y LNB por separado (antes un solo campo «Feed / filtro / LNB»; lo ya escrito se queda en «Feed»)
  vsField(['VSAT', 'TVRO'], { key: 'vs_feed', type: 'text', label: 'Feed', placeholder: 'Ej.: C + Ku, polarización circular', half: true }),
  vsField(['TVRO'], { key: 'vs_filter', type: 'text', label: 'Filtro', placeholder: 'Ej.: BN3006 A, rechazo de banda 5G', half: true }),
  vsField(['VSAT', 'TVRO'], { key: 'vs_lnb', type: 'text', label: 'LNB', placeholder: 'Ej.: Norsat 8515, LNB de 5 puertos', half: true }),
  vsField(['VSAT'], { key: 'vs_ac', type: 'text', label: 'Aire acondicionado', placeholder: 'Ej.: aire del radomo, revisado', half: true }),
  vsField(['VSAT', 'TVRO', 'OneWeb'], { key: 'vs_ip', type: 'text', label: 'ACU / dirección IP', labelFor: (d) => (unitSystem(d) === 'OneWeb' ? 'BDU (CNX) / IP' : 'ACU / dirección IP'), placeholder: 'Ej.: DAC-2202 / 192.168.0.1', half: true }),
  vsField(['VSAT', 'TVRO'], { key: 'vs_gyro', type: 'select', label: 'Gyro', options: OPT.gyro, allowOther: true, half: true }),
  vsField([], { key: 'vs_gps', optional: true, type: 'select', label: 'GPS', options: OPT.gps, half: true }),
  vsField([], { key: 'vs_mask', optional: true, type: 'text', label: 'Máscara', half: true }),
  vsField([], { key: 'vs_gateway', optional: true, type: 'text', label: 'Puerta de enlace', half: true }),
  vsField([], { key: 'vs_blockage', optional: true, type: 'textarea', label: 'Zonas de bloqueo configuradas', translatable: true, placeholder: 'Ej.: 120°–150° (chimenea), 300°–320° (radar)' }),
  vsField('all', { key: 'vs_comments', type: 'textarea', label: 'Comentarios', translatable: true, placeholder: 'Lo que no tenga su propio campo' }),
];
VS_FIELDS.push({ key: 'vs_custom', type: 'customFields', label: 'Campos añadidos', moreKey: 'vs_more', pool: VS_FIELDS });
/** Tipo de sistema (VSAT / TVRO) de la misma antena, para lo que solo aplica a VSAT. */
export const unitAsset = (d) => String(d.vs_units?.[d.__unit]?.vs_asset ?? (d.__unitIdx === 0 && !d.vs_units?.[d.__unit] ? d.vs_asset : '') ?? '');
const CM_FIELDS = [
  { key: 'cm_sats', type: 'repeat', label: 'Satélites probados', itemLabel: 'Satélite', addLabel: 'Satélite',
    help: 'Solo lo que se probó de verdad. El nivel se guarda con su unidad, tal cual.',
    columns: [
      { key: 'sat', label: 'Satélite', type: 'text', placeholder: 'Ej.: Hotbird 13E' },
      { key: 'band', label: 'Banda', type: 'select', options: OPT.band },
      { key: 'result', label: 'Resultado', type: 'select', options: OPT.lock },
      { key: 'level', label: 'Nivel', type: 'number' },
      { key: 'unit', label: 'Unidad', type: 'select', options: OPT.levelUnit },
      { key: 'notes', label: 'Notas', type: 'text', translatable: true, wide: true },
    ] },
  { key: 'cm_provider', type: 'select', label: 'Alta con el proveedor del servicio', options: OPT.providerStatus, half: true },
  { key: 'cm_tx', type: 'number', label: 'Potencia de transmisión', unit: 'dBm', half: true, showIf: (d) => /VSAT/.test(unitAsset(d)) },
  { key: 'commissioning_notes', type: 'textarea', label: 'Puesta en marcha y pruebas', translatable: true,
    placeholder: 'Ej.: apuntamiento, perfiles en el ACU, pruebas de canales o de tráfico' },
];
const ROUTE_FIELDS = [
  { key: 'route_segments', type: 'segments', label: 'Recorrido recomendado (tramos)', help: 'Ej.: "tejado" 20 m, "bajada" 15 m…' },
  { key: 'route_cable', type: 'catalogSelect', catalogKind: 'cable', label: 'Cable recomendado', allowOther: true },
  { key: 'route_protection', type: 'chips', label: 'Protección del cable', options: OPT.protection, allowOther: true },
  { key: 'switch_needed', type: 'toggle', label: '¿Necesita switch intermedio?' },
  { key: 'route_notes', type: 'textarea', label: 'Notas del recorrido', translatable: true },
];
/** Antenas de las que cuelgan los campos por antena (mismo orden y filtro que fieldUnits en js/units.js). */
const unitIds = (f, d) => {
  if (f.units === 'surveyExtra') return (d.antennas_more ?? []).map((a) => a.id);
  const ants = (d.equipment ?? []).filter((e) => e.kind === 'antenna');
  const ids = (f.only && ants.length ? ants.filter((e) => unitMatches(f.only, e) || filledValues(d[f.key]?.[e.id])) : ants).map((e) => e.id);
  return ids.length ? ids : ['_'];
};

// ---------------------------------------------------------------------
// PASOS COMUNES
// ---------------------------------------------------------------------
const serviceStep = (isSurvey) => ({
  id: 'service',
  title: 'Servicio',
  fields: [
    ...(isSurvey
      ? []
      : [
          { key: 'job_type', type: 'select', label: 'Tipo de trabajo', options: JOB_OPT, half: true, defaultValue: 'installation', fallback: 'installation', noEmpty: true },
          { key: 'modality', type: 'select', label: 'Modalidad', options: MOD_OPT, half: true, defaultValue: 'starlink', fallback: 'starlink', noEmpty: true,
            help: 'Puedes cambiarla en cualquier momento: lo ya escrito se conserva.' },
        ]),
    { key: 'client', type: 'select', label: 'Cliente', options: OPT.clients, allowOther: true, required: true, half: true },
    // v2.25: el PDF sale en blanco, negro y grises; en azul solo para clientes de gobierno
    { key: 'gov', type: 'toggle', label: 'Cliente de gobierno (PDF en azul)', half: true, help: 'El PDF sale en blanco, negro y grises; en azul solo para clientes de gobierno.' },
    { key: 'contract', type: 'text', label: 'Contrato', placeholder: 'EST12345', half: true },
    { key: 'site_code', type: 'text', label: 'Código del sitio', placeholder: 'FR01473_00', half: true },
    { key: 'site_name', type: 'text', label: 'Nombre del sitio', placeholder: 'Arianeo', required: true, half: true },
    { key: 'date', type: 'date', label: 'Fecha', required: true, half: true, defaultValue: 'today' },
    { key: 'gps', type: 'gps', label: 'Ubicación GPS', half: true, help: 'Pulsa GPS: se rellenan solas la dirección, la región y el país' },
    { key: 'address', type: 'text', label: 'Dirección', placeholder: 'Calle y número', half: true },
    { key: 'postcode', type: 'text', label: 'Código postal', half: true },
    { key: 'city', type: 'text', label: 'Localidad', half: true },
    { key: 'region', type: 'text', label: 'Región / departamento', half: true },
    { key: 'region_code', type: 'text', label: 'Código de región', placeholder: 'FR-01', half: true },
    { key: 'country', type: 'text', label: 'País', placeholder: 'France', half: true },
    { key: 'country_code', type: 'text', label: 'Código de país', placeholder: 'FR', half: true },
    { key: 'start_time', type: 'time', label: 'Hora inicio', half: true },
    { key: 'end_time', type: 'time', label: 'Hora fin', half: true },
    // v2.24: basta con técnicos O supervisor (puede ir solo el supervisor); obligatorio solo si no hay ninguno de los dos
    { key: 'technicians', type: 'people', label: 'Técnicos', allowOther: true,
      requiredIf: (d) => !(d.supervisor?.ids?.length || d.supervisor?.other), missingLabel: 'Técnicos o supervisor' },
    { key: 'supervisor', type: 'people', label: 'Supervisor / responsable' },
    { key: 'client_contact', type: 'text', label: 'Contacto del cliente en sitio', half: true },
    { key: 'recipient_email', type: 'email', label: 'Email destinatario del informe', half: true },
    // v2.16 (fase 4): NetSuite
    { key: 'ns_case', type: 'text', label: 'Nº de Case (NetSuite)', placeholder: '3465', half: true },
    { key: 'ns_email', type: 'email', label: 'Correo del Case (NetSuite)', half: true,
      help: 'La dirección de respuesta del Case: la que aparece al responder a un correo que NetSuite envió desde ese Case.' },
    contactsField,
    ...(isSurvey
      ? [
          { key: 'objective', type: 'chips', label: 'Objeto de la visita', options: OPT.surveyObjective, allowOther: true, translatable: true },
          { key: 'objective_notes', type: 'textarea', label: 'Detalles del objeto (opcional)', translatable: true },
        ]
      : []),
  ],
});

// v2.17 (fase 5): tareas sueltas. El paso solo aparece si hay tareas o si quien lo abre puede ponerlas (lo decide editor.js)
const tasksStep = {
  id: 'tasks',
  title: 'Tareas',
  fields: [
    { key: 'info_tasks', type: 'info', label: 'Las tareas las pone el jefe de equipo o el supervisor. Cada uno marca las suyas al hacerlas y deja una nota. Solo salen en la versión interna.' },
    { key: 'tasks', type: 'tasks', label: 'Tareas' },
  ],
};

// Diario y notas internas (Survey e Instalación): nada de este paso sale en la versión del cliente
const internalStep = {
  id: 'internal',
  title: 'Diario y notas internas',
  fields: [
    { key: 'info_internal', type: 'info', label: 'Todo lo de este paso es interno: sale solo en la versión interna del PDF y del correo, nunca en la del cliente.' },
    { key: 'log', type: 'worklog', label: 'Diario por días', help: 'Un día por tarjeta: cada persona apunta sus horas y lo que hizo; lo general se escribe una vez.' },
    { key: 'internal_notes', type: 'textarea', label: 'Notas internas', translatable: true, noAi: true, placeholder: 'Lo que la oficina debe saber y el cliente no' },
  ],
};

// v2.21: firmas al terminar (Survey y todas las variantes de Instalación). Opcionales; salen al final del PDF.
const signStep = {
  id: 'signatures',
  title: 'Firmas',
  fields: [
    { key: 'info_sign', type: 'info', label: 'Al terminar, firma del cliente y del técnico o del encargado, con el dedo. Salen al final del PDF (en la versión del cliente y en la interna). Son opcionales.' },
    { key: 'sign_client', type: 'signature', label: 'Firma del cliente', signer: 'client' },
    { key: 'sign_staff', type: 'signature', label: 'Firma del técnico o encargado', signer: 'staff' },
  ],
};

const englishStep = { id: 'english', title: 'Revisar inglés', fields: [] };
const outputStep = { id: 'outputs', title: 'PDF / Email / WhatsApp', fields: [] };

// ---------------------------------------------------------------------
// SURVEY
// ---------------------------------------------------------------------
export const SURVEY = {
  type: 'survey',
  version: 1,
  title: 'Survey Report',
  steps: [
    serviceStep(true),
    {
      id: 'antenna',
      title: 'Antena',
      fields: [
        { key: 'scope', type: 'chips', label: 'Tipo de trabajo previsto', options: OPT.surveyScope, allowOther: true, help: 'Marca todo lo que aplique: p. ej. sustitución + antena adicional' },
        { key: 'existing', type: 'existingAntennas', label: 'Instalación existente', showIf: hasExisting, help: 'Lo que ya hay instalado y qué se hará con cada cosa' },
        { key: 'cutover', type: 'select', label: 'Corte de servicio durante el cambio', options: OPT.cutover, half: true, showIf: hasChange },
        { key: 'existing_notes', type: 'textarea', label: 'Notas de la instalación existente', translatable: true, showIf: hasExisting },
        { key: 'antenna', type: 'antennaMount', label: 'Antena propuesta y montura' },
        { key: 'location', type: 'chips', label: 'Emplazamiento', options: OPT.location, allowOther: true },
        { key: 'surface', type: 'select', label: 'Tipo de superficie', options: OPT.surface, allowOther: true },
        { key: 'no_drilling', type: 'toggle', label: 'Sin perforación (preservar estanqueidad)' },
        { key: 'sky_view', type: 'select', label: 'Vista del cielo', options: OPT.skyView },
        { key: 'antenna_notes', type: 'textarea', label: 'Notas del emplazamiento', translatable: true },
        { key: 'antennas_more', type: 'antennaList', label: 'Más antenas en este sitio', help: 'Solo si se instalará más de una antena. La de arriba es la antena 1.' },
      ],
    },
    {
      id: 'route',
      title: 'Cableado',
      fields: [
        { key: 'initial_route', type: 'toggle', label: '¿El cliente propuso un recorrido inicial?' },
        { key: 'initial_length', type: 'number', label: 'Longitud recorrido inicial', unit: 'm', half: true, showIf: (d) => !!d.initial_route },
        { key: 'initial_retained', type: 'select', label: '¿Se retiene?', half: true, options: [o('Retained', 'Sí'), o('Not retained', 'No')], showIf: (d) => !!d.initial_route },
        { key: 'initial_reasons', type: 'chips', label: 'Motivos', options: OPT.rejectReasons, allowOther: true, translatable: true, showIf: (d) => d.initial_retained === 'Not retained' },
        { key: 'route_segments', type: 'segments', label: 'Recorrido recomendado (tramos)', help: 'Ej.: "tejado" 20 m, "bajada" 15 m…' },
        { key: 'route_cable', type: 'catalogSelect', catalogKind: 'cable', label: 'Cable recomendado', allowOther: true },
        { key: 'route_protection', type: 'chips', label: 'Protección del cable', options: OPT.protection, allowOther: true },
        { key: 'switch_needed', type: 'toggle', label: '¿Necesita switch intermedio?' },
        { key: 'route_notes', type: 'textarea', label: 'Notas del recorrido', translatable: true },
        // v2.22: el recorrido de cada una de las demás antenas (la de arriba es el de la antena 1)
        { key: 'route_units', type: 'perAntenna', units: 'surveyExtra', label: 'Recorrido de las demás antenas', fields: ROUTE_FIELDS, showIf: (d) => (d.antennas_more ?? []).length > 0,
          help: 'Lo de arriba es el recorrido de la antena 1. Aquí, el de cada antena añadida en «Más antenas en este sitio».' },
      ],
    },
    {
      id: 'access',
      title: 'Acceso y seguridad',
      fields: [
        { key: 'access', type: 'chips', label: 'Medios de acceso', options: OPT.access, allowOther: true },
        { key: 'mewp_height', type: 'number', label: 'Altura máxima de nacelle', unit: 'm', half: true, showIf: (d) => (d.access?.values ?? []).includes('MEWP / aerial work platform') },
        { key: 'access_notes', type: 'textarea', label: 'Restricciones de acceso', translatable: true },
        { key: 'ppe', type: 'chips', label: 'EPI obligatorios', options: OPT.ppe, allowOther: true },
        { key: 'safety', type: 'chips', label: 'Requisitos de seguridad', options: OPT.safetyReq, allowOther: true },
        { key: 'safety_notes', type: 'textarea', label: 'Notas de seguridad', translatable: true },
      ],
    },
    {
      id: 'infra',
      title: 'Infraestructura y material',
      fields: [
        { key: 'destination', type: 'chips', label: 'Llegada del cable', options: OPT.destination, allowOther: true },
        { key: 'destination_notes', type: 'textarea', label: 'Notas de la llegada / integración', translatable: true },
        { key: 'onsite_equipment', type: 'equipment', label: 'Material ya disponible en sitio', help: 'Equipos del cliente o de una instalación anterior que se pueden aprovechar' },
        { key: 'onsite_notes', type: 'textarea', label: 'Notas del material en sitio', translatable: true, placeholder: 'Ej.: material depositado en el sitio, a asegurar hasta la intervención' },
        { key: 'left_on_site', type: 'toggle', label: '¿Se deja material nuestro en el sitio?', help: 'Monturas, lastres, antenas, cable… que quedan en el sitio hasta la instalación' },
        { key: 'left_items', type: 'materialList', mode: 'left', label: 'Material dejado en el sitio', showIf: (d) => d.left_on_site === true },
        { key: 'left_storage', type: 'text', label: 'Dónde queda guardado', translatable: true, half: true, placeholder: 'Ej.: local técnico, planta -1', showIf: (d) => d.left_on_site === true },
        { key: 'left_received_by', type: 'text', label: 'Recibido / custodiado por', half: true, placeholder: 'Nombre y cargo', showIf: (d) => d.left_on_site === true },
        { key: 'left_checks', type: 'chips', label: 'Custodia del material', options: OPT.leftChecks, allowOther: true, showIf: (d) => d.left_on_site === true },
        { key: 'left_notes', type: 'textarea', label: 'Notas del material dejado', translatable: true, showIf: (d) => d.left_on_site === true },
        { key: 'materials', type: 'chips', label: 'Material a aprovisionar', options: OPT.materials, allowOther: true },
        { key: 'materials_list', type: 'materialList', mode: 'supply', label: 'Material a aprovisionar con cantidades (opcional)' },
        { key: 'materials_notes', type: 'textarea', label: 'Notas del material a aprovisionar', translatable: true },
      ],
    },
    {
      id: 'conclusion',
      title: 'Conclusión',
      fields: [
        { key: 'feasibility', type: 'select', label: 'Resultado', options: OPT.feasibility, required: true },
        { key: 'conditions', type: 'textarea', label: 'Condiciones / reservas', translatable: true, showIf: (d) => d.feasibility === 'Feasible with conditions' },
        { key: 'conclusion', type: 'textarea', label: 'Conclusión', translatable: true },
        { key: 'next_steps', type: 'textarea', label: 'Próximos pasos', translatable: true },
        incidentsField,
      ],
    },
    {
      id: 'photos',
      title: 'Fotos',
      fields: [
        { key: 'ph_elements', type: 'photoElements', label: 'Fotos por equipo', showIf: hasExisting,
          help: 'Cada equipo de la instalación existente con todas sus fotos. Cualquier foto de abajo se puede ligar a un equipo con su selector.' },
        { key: 'ph_existing', type: 'photos', label: 'Fotos de la instalación existente', photoCategory: 'EXISTING', showIf: hasExisting },
        { key: 'ph_ext', type: 'photos', label: 'Fotos exteriores', photoCategory: 'EXTERIOR' },
        { key: 'ph_int', type: 'photos', label: 'Fotos interiores', photoCategory: 'INTERIOR' },
        { key: 'ph_sky', type: 'photos', label: 'Captura app Starlink (obstrucciones)', photoCategory: 'SKY VIEW' },
        { key: 'ph_left', type: 'photos', label: 'Fotos del material dejado en el sitio', photoCategory: 'MATERIAL LEFT ON SITE', showIf: (d) => d.left_on_site === true },
      ],
    },
    signStep,
    tasksStep,
    internalStep,
    englishStep,
    outputStep,
  ],
};

// ---------------------------------------------------------------------
// INSTALLATION REPORT
// ---------------------------------------------------------------------
export const INSTALLATION = {
  type: 'installation',
  version: 1,
  title: 'Installation Report',
  steps: [
    serviceStep(false),
    gate({
      id: 'maint',
      title: 'Motivo y diagnóstico',
      fields: [
        { key: 'mt_type', type: 'select', label: 'Tipo de mantenimiento', options: OPT.mtType, allowOther: true, half: true },
        { key: 'mt_reason', type: 'textarea', label: 'Motivo de la visita / avería reportada', translatable: true },
        { key: 'mt_diagnosis', type: 'textarea', label: 'Diagnóstico', translatable: true, placeholder: 'Qué se comprobó y qué se encontró' },
        { key: 'mt_cause_status', type: 'select', label: 'Causa', options: OPT.causeStatus, half: true, help: 'Si no está comprobada, márcala como hipótesis: el informe no la dará por confirmada.' },
        { key: 'mt_cause', type: 'textarea', label: 'Causa (o hipótesis)', translatable: true, showIf: (d) => d.mt_cause_status && d.mt_cause_status !== 'Unknown' },
        { key: 'mt_actions', type: 'textarea', label: 'Trabajos realizados', translatable: true },
        { key: 'mt_replaced', type: 'repeat', label: 'Piezas sustituidas', itemLabel: 'Pieza', addLabel: 'Pieza sustituida',
          help: 'Los números de serie se copian tal cual.',
          columns: [
            { key: 'item', label: 'Componente', type: 'text', placeholder: 'Ej.: LNB, BUC, PoE, router…', translatable: true },
            { key: 'qty', label: 'Cantidad', type: 'number' },
            { key: 'old_sn', label: 'S/N retirado', type: 'serial' },
            { key: 'new_sn', label: 'S/N instalado', type: 'serial' },
            { key: 'notes', label: 'Notas', type: 'text', translatable: true, wide: true },
          ] },
        { key: 'mt_fw_from', type: 'text', label: 'Firmware / software antes', half: true },
        { key: 'mt_fw_to', type: 'text', label: 'Firmware / software después', half: true },
      ],
    }, isJob('maintenance')),
    {
      id: 'equipment',
      title: 'Equipos',
      fields: [
        { key: 'equipment', type: 'equipment', label: 'Equipos instalados', required: true,
          labelFor: (d) => ({ maintenance: 'Equipos revisados o sustituidos', decommission: 'Equipos desmontados' })[jobType(d)] || 'Equipos instalados',
          help: 'Añade antena, router Peplink, SIM… El nº de serie/kit y el ICCID se copian tal cual.' },
      ],
    },
    gate({
      id: 'decom',
      title: 'Desmontaje',
      fields: [
        { key: 'dm_scope', type: 'select', label: 'Alcance', options: OPT.dmScope, allowOther: true, half: true },
        { key: 'dm_service_end', type: 'date', label: 'Fecha de baja del servicio (si se conoce)', half: true },
        { key: 'dm_reason', type: 'textarea', label: 'Motivo del desmontaje', translatable: true },
        { key: 'dm_dest', type: 'select', label: 'Destino del equipo retirado', options: OPT.removedDest, allowOther: true, half: true },
        { key: 'dm_received_by', type: 'text', label: 'Recibido / custodiado por', half: true, help: 'Persona o empresa que se queda el equipo' },
        { key: 'dm_site_checks', type: 'chips', label: 'Cómo queda el sitio', options: OPT.dmSite, allowOther: true, translatable: true },
        { key: 'dm_site', type: 'textarea', label: 'Estado en que queda el sitio (detalle)', translatable: true, placeholder: 'Ej.: soportes retirados, pasamuros sellado, cableado recogido' },
      ],
    }, isJob('decommission')),
    gate({
      id: 'network',
      title: 'Red',
      fields: [
        // v2.22: la red de cada antena Starlink
        { key: 'net_units', type: 'perAntenna', only: 'starlink', label: 'Red de cada antena', legacy: NET_FIELDS.map((f) => f.key), fields: NET_FIELDS },
        { key: 'cellular', type: 'select', label: 'Backup celular', options: OPT.cellular, half: true },
        { key: 'network_notes', type: 'textarea', label: 'Notas de red', translatable: true },
      ],
    }, (d) => hasStarlinkSvc(d) && isJob('installation', 'maintenance')(d)),
    gate({
      id: 'install',
      title: 'Instalación',
      fields: [
        { key: 'info_mount', type: 'info', label: 'La antena y su montura se eligen en "Equipos". Aquí, cómo quedó montada cada una y por dónde va su cable.' },
        // v2.22: montaje y cable de cada antena
        { key: 'inst_units', type: 'perAntenna', label: 'Montaje y cable de cada antena', legacy: INST_FIELDS.map((f) => f.key), fields: INST_FIELDS },
        { key: 'rack_location', type: 'text', label: 'Ubicación del rack', translatable: true },
        { key: 'connections', type: 'chips', label: 'Conexiones realizadas', options: OPT.connections, allowOther: true, showIf: hasStarlinkSvc },
        { key: 'power', type: 'chips', label: 'Alimentación', options: OPT.power, allowOther: true },
        { key: 'rack_notes', type: 'textarea', label: 'Notas del rack', translatable: true },
      ],
    }, isJob('installation')),
    gate({
      id: 'vsat',
      title: 'Detalles de los equipos',
      fields: [
        { key: 'info_vsat', type: 'info', label: 'Una tarjeta por cada antena de «Equipos», con los campos de su tipo. El fabricante, el modelo y el nº de serie se escriben en «Equipos». Si falta un campo, añádelo con «+ Añadir campo».' },
        // v2.22: el sistema de cada antena VSAT / TVRO
        { key: 'vs_units', type: 'perAntenna', label: 'Detalles de cada antena', legacy: VS_FIELDS.map((f) => f.key), fields: VS_FIELDS },
      ],
    }, isJob('installation', 'maintenance')),
    gate({
      id: 'commissioning',
      title: 'Puesta en marcha',
      fields: [
        // v2.22: la puesta en marcha de cada antena
        { key: 'cm_units', type: 'perAntenna', only: 'sat', label: 'Puesta en marcha de cada antena', legacy: CM_FIELDS.map((f) => f.key), fields: CM_FIELDS },
      ],
    }, (d) => hasSatSvc(d) && isJob('installation', 'maintenance')(d)),
    gate({
      id: 'tests',
      title: 'Pruebas',
      fields: [
        { key: 'sl_tests', type: 'antennaTests', label: 'Pruebas Starlink (una por antena)' },
        { key: 'pp_tests', type: 'chips', label: 'Pruebas Peplink realizadas (marca SOLO lo comprobado)', options: OPT.peplinkTests, allowOther: true },
        { key: 'pp_notes', type: 'textarea', label: 'Notas Peplink', translatable: true },
      ],
    }, (d) => hasStarlinkSvc(d) && isJob('installation', 'maintenance')(d)),
    {
      id: 'result',
      title: 'Resultado',
      fields: [
        { key: 'final_status', type: 'select', label: 'Estado final', options: OPT.finalStatus, required: true },
        { key: 'pending', type: 'textarea', label: 'Tareas pendientes', translatable: true, showIf: (d) => d.final_status && d.final_status !== 'Completed' },
        incidentsField,
        // el texto libre de antes solo aparece si el informe ya lo tenía (v2.15)
        { key: 'issues', type: 'textarea', label: 'Incidencias (texto libre, informes anteriores)', translatable: true, showIf: (d) => !!(d.issues ?? '').trim() },
        { key: 'recommendations', type: 'textarea', label: 'Recomendaciones', translatable: true },
        { key: 'final_notes', type: 'textarea', label: 'Observaciones finales', translatable: true },
      ],
    },
    {
      id: 'photos',
      title: 'Fotos',
      fields: [
        { key: 'ph_elements', type: 'photoElements', label: 'Fotos por equipo',
          help: 'Toca un equipo para ver todas sus fotos. Cualquier foto de abajo se puede ligar a un equipo con su selector.' },
        // v2.30: apartados «antes» y «generales»; en el PDF, en este orden y con título según el trabajo (pdfTitle: se puede cambiar en el informe)
        { key: 'ph_ext_before', type: 'photos', label: 'Fotos exteriores – antes de empezar', photoCategory: 'EXTERIOR BEFORE', pdfTitle: true },
        { key: 'ph_int_before', type: 'photos', label: 'Fotos interiores – antes de empezar', photoCategory: 'INTERIOR BEFORE', pdfTitle: true },
        { key: 'ph_ext', type: 'photos', label: 'Fotos exteriores', photoCategory: 'EXTERIOR', pdfTitle: true },
        { key: 'ph_int', type: 'photos', label: 'Fotos interiores', photoCategory: 'INTERIOR', pdfTitle: true },
        { key: 'ph_general', type: 'photos', label: 'Fotos generales', photoCategory: 'GENERAL', pdfTitle: true },
        { key: 'ph_speed', type: 'photos', label: 'Speed tests', photoCategory: 'SPEED TESTS', pdfTitle: true, labelFor: (d) => (isStarlink(d) ? 'Speed tests' : 'Capturas de pantalla y pruebas') },
        // v2.28: equipos que se quedan en el sitio (repuestos, equipo retirado…): fotos de dónde quedan; en el PDF, con el material dejado
        { key: 'left_eq', type: 'toggle', label: '¿Dejas equipos en el sitio?', gatesPhotos: 'MATERIAL LEFT ON SITE', gatesLabel: 'Fotos de dónde se dejan los equipos' },
        { key: 'ph_left_eq', type: 'photos', label: 'Fotos de dónde se dejan los equipos', photoCategory: 'MATERIAL LEFT ON SITE', pdfTitle: true, showIf: (d) => d.left_eq === true,
          help: 'Escribe en el pie de cada foto dónde queda (p. ej. cuarto técnico, planta -1). Si es un equipo concreto, elígelo en su selector.' },
      ],
    },
    signStep,
    tasksStep,
    internalStep,
    englishStep,
    outputStep,
  ],
};

export const TEMPLATES = { survey: SURVEY, installation: INSTALLATION };

export function allFields(t) {
  return t.steps.flatMap((s) => s.fields);
}

/** Campos obligatorios vacíos (solo los visibles). */
const isEmpty = (f, v) => v == null || v === '' || (Array.isArray(v) && v.length === 0)
  || (typeof v === 'object' && !Array.isArray(v) && 'values' in v && !v.values?.length && !v.other)
  || (f.type === 'people' && !(v?.ids?.length || v?.other));
export function missingRequired(t, d) {
  const out = [];
  for (const s of t.steps) for (const f of s.fields) {
    if (f.type === 'perAntenna') { // v2.22: lo obligatorio, en cada antena
      if (f.showIf && !f.showIf(d)) continue;
      const ids = unitIds(f, d);
      ids.forEach((id, i) => {
        const own = d[f.key]?.[id];
        const vals = own || (i === 0 && f.legacy ? Object.fromEntries(f.legacy.map((k) => [k, d[k]])) : {});
        const ud = { ...d, ...vals, __unit: id, __unitIdx: i };
        for (const sf of f.fields) {
          if (!(sf.required || sf.requiredIf?.(ud)) || (sf.showIf && !sf.showIf(ud))) continue;
          if (isEmpty(sf, vals[sf.key])) out.push({ step: s.title, label: `${ids.length > 1 ? `Antena ${f.units === 'surveyExtra' ? i + 2 : i + 1} – ` : ''}${sf.label}` });
        }
      });
      continue;
    }
    if (!(f.required || f.requiredIf?.(d)) || (f.showIf && !f.showIf(d))) continue;
    const v = d[f.key];
    const empty = v == null || v === '' || (Array.isArray(v) && v.length === 0)
      || (typeof v === 'object' && !Array.isArray(v) && 'values' in v && !v.values?.length && !v.other)
      || (f.type === 'people' && !(v?.ids?.length || v?.other));
    if (empty) out.push({ step: s.title, label: f.missingLabel || (f.labelFor ? f.labelFor(d) : f.label) });
  }
  return out;
}

/** Valores iniciales de un informe nuevo. */
export function initialData(t, myId) {
  const d = {};
  for (const f of allFields(t)) {
    if (f.defaultValue === 'today') d[f.key] = new Date().toISOString().slice(0, 10);
    else if (f.defaultValue !== undefined) d[f.key] = f.defaultValue;
  }
  d.technicians = { ids: [myId], other: '' };
  return d;
}
