import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  ClipboardList,
  Contact,
  Hospital,
  MapPin,
  Phone,
  BookOpen,
  CalendarX2,
} from "lucide-react";
import { InstalacionPwa } from "./ControlesPwa";
import "./cs3.css";

const hospital = "https://www.hospitalcoquimbo.cl/";
const minsal = "https://portalpaciente.minsal.cl/portal";
export function MarcaCs3() {
  return (
    <a className="marca3" href="/">
      <Activity aria-hidden="true" /> Conecta Salud
    </a>
  );
}
export function TarjetaMinsal() {
  return (
    <aside className="minsal3">
      <div>
        <small>Servicio oficial del Ministerio de Salud</small>
        <h2>Portal Paciente MINSAL</h2>
        <p>Actualiza tus datos de contacto y consulta el estado de tu lista de espera.</p>
        <p>
          El servicio oficial gestiona tu autenticación. Puedes ingresar sin cuenta de Conecta
          Salud.
        </p>
      </div>
      <a href={minsal} target="_blank" rel="noreferrer">
        Ir al Portal Paciente <ArrowUpRight />
      </a>
    </aside>
  );
}
const accesos = [
  [ClipboardList, "Consultar lista de espera", minsal],
  [Contact, "Actualizar datos de contacto", minsal],
  [CalendarDays, "Organizar citas médicas", "/cs3/paciente"],
  [CalendarX2, "Avisar que no podré asistir", "/cs3/paciente"],
  [MapPin, "Cómo llegar al hospital", "#hospital"],
  [Phone, "Teléfonos de contacto", hospital + "numeros-telefonicos-del-hospital/"],
  [Hospital, "Servicios hospitalarios", hospital + "ubicacion-en-el-hospital/"],
  [BookOpen, "Guía del paciente", "#guia"],
] as const;
const preguntas = [
  [
    "¿Qué es el CAE?",
    "El Consultorio Adosado de Especialidades reúne atenciones ambulatorias de especialidad. Revisa la unidad indicada en tu citación.",
  ],
  [
    "¿Cómo consulto mi lista de espera?",
    "Ingresa al Portal Paciente MINSAL y autentícate en ese servicio para consultar tu información.",
  ],
  [
    "¿Dónde actualizo mi contacto?",
    "Abre el Portal Paciente MINSAL y revisa tus datos de contacto.",
  ],
  [
    "¿Cómo preparo mi visita?",
    "Lee las instrucciones de tu citación. Si necesitas aclaraciones, consulta con la unidad que la emitió.",
  ],
  [
    "¿Dónde debo presentarme?",
    "Confirma la sala y el acceso indicados en tu citación. El directorio del hospital te ayuda a ubicar las unidades.",
  ],
  [
    "¿Cómo organizo mis citas?",
    "En Mis citas puedes registrar una atención del Hospital San Pablo, elegir avisos y descargar un archivo para importar en tu calendario.",
  ],
  [
    "¿Cómo solicito cancelar?",
    "En una citación vinculada selecciona el motivo y pulsa Enviar aviso de inasistencia. SOME revisará tu solicitud. Para una atención real, consulta el canal indicado en tu citación.",
  ],
  [
    "¿Qué ocurre si faltan menos de 72 horas?",
    "La demo recibe una solicitud especial hasta el inicio de la atención. Después, consulta con el establecimiento. El hospital aún debe validar el plazo propuesto.",
  ],
  ["¿Cómo instalo la aplicación?", "Abre Instalación y sigue los pasos de tu navegador."],
  [
    "¿Cómo contacto al hospital?",
    "Consulta el directorio telefónico oficial en Información del hospital.",
  ],
  [
    "¿Cómo accedo a OIRS?",
    "Puedes consultar las oficinas de Hospitalización y Policlínicos o usar OIRS MINSAL para informaciones, reclamos y sugerencias.",
  ],
];
export function ServiciosCs3() {
  return (
    <div className="secciones3">
      <section id="servicios">
        <h2>Servicios digitales</h2>
        <div className="accesos3">
          {accesos.map(([Icon, titulo, url]) => (
            <a key={titulo} href={url}>
              <Icon />
              <span>{titulo}</span>
              <ArrowUpRight size={16} />
            </a>
          ))}
        </div>
      </section>
      <TarjetaMinsal />
      <section id="hospital">
        <h2>Hospital San Pablo de Coquimbo</h2>
        <div className="info3">
          <article>
            <MapPin />
            <h3>Cómo llegar</h3>
            <p>Avenida Videla s/n, Coquimbo.</p>
            <a href={hospital + "ubicacion-en-el-hospital/"}>Ubicación de unidades y accesos</a>
            <footer>
              <a href={hospital + "telefonos-oirs/"}>Dirección publicada</a> · 7 dic 2026
            </footer>
          </article>
          <article>
            <Phone />
            <h3>Oficinas OIRS</h3>
            <p>
              <b>Policlínicos</b>
              <br />
              Lunes a viernes, 08:00–16:00.
              <br />
              51 2336288 · 51 2687038
            </p>
            <p>
              <b>Hospitalización</b>
              <br />
              Lunes a viernes, 08:00–18:00. Sábados, domingos y festivos, 09:00–18:00.
              <br />
              51 2336702 · 51 2336703
            </p>
            <footer>
              <a href={hospital + "oficinas-oirs/"}>Horarios y teléfonos OIRS</a> · 7 dic 2026
            </footer>
          </article>
          <article>
            <Hospital />
            <h3>Directorio del hospital</h3>
            <p>Para consultas sobre tu atención, revisa las indicaciones de tu citación.</p>
            <p>
              <a href={hospital + "numeros-telefonicos-del-hospital/"}>Teléfonos por unidad</a>
            </p>
            <a href={hospital + "contacto/"}>Contacto del hospital</a>
            <footer>Sitio del hospital · 7 dic 2026</footer>
          </article>
        </div>
      </section>
      <section className="campana3">
        <CalendarX2 />
        <div>
          <h2>Tu hora puede ayudar a otra persona.</h2>
          <p>
            Avisar con anticipación permite al hospital evaluar si puede ofrecer el cupo a otra
            persona. Las 72 horas son una regla propuesta para esta demostración, pendiente de
            validación institucional.
          </p>
        </div>
      </section>
      <section id="guia">
        <h2>Guía del paciente</h2>
        {preguntas.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
      <section>
        <h2>Otros servicios oficiales</h2>
        <div className="enlaces3">
          {[
            ["Fonasa", "https://www.fonasa.cl/"],
            ["Salud Responde", "https://saludresponde.minsal.cl/"],
            ["OIRS MINSAL", "https://oirs.minsal.cl/"],
            ["Hospital San Pablo", hospital],
          ].map(([t, h]) => (
            <a key={t} href={h}>
              {t} ↗
            </a>
          ))}
        </div>
      </section>
      <section id="instalacion">
        <h2>Instala Conecta Salud</h2>
        <p>
          Abre el portal desde tu pantalla de inicio. La información de tus atenciones requiere
          conexión.
        </p>
        <p>
          <b>Android</b> · En el menú de Chrome, selecciona Instalar aplicación o Añadir a pantalla
          de inicio.
        </p>
        <p>
          <b>iPhone</b> · En Safari, toca Compartir y Añadir a pantalla de inicio.
        </p>
        <InstalacionPwa />
      </section>
    </div>
  );
}
