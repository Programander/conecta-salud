import { createFileRoute } from "@tanstack/react-router";
import { MarcaCs3, ServiciosCs3 } from "@/components/app/ServiciosCs3";
export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Conecta Salud | Portal del paciente" }] }),
  component: Index,
});
function Index() {
  return (
    <div className="web3">
      <a className="cs-salto" href="#contenido">
        Saltar al contenido
      </a>
      <header>
        <div>
          <MarcaCs3 />
          <nav className="enlaces3" aria-label="Navegación principal">
            <a href="/">Inicio</a>
            <a href="#servicios">Servicios digitales</a>
            <a href="#hospital">Información del hospital</a>
            <a href="#guia">Guía del paciente</a>
            <a href="#instalacion">Instalación</a>
          </nav>
          <div className="enlaces3">
            <a href="/cs3/paciente" aria-label="Iniciar sesión de paciente">Iniciar sesión</a>
            <a href="/cs3/paciente?modo=registro">Crear cuenta</a>
          </div>
          <details>
            <summary>Acceso funcionarios</summary>
            <div className="enlaces3">
              <a href="/cs3/some">SOME</a>
              <a href="/cs3/cae">Jefatura CAE</a>
            </div>
          </details>
        </div>
      </header>
      <main id="contenido">
        <section className="hero3">
          <div>
            <small>Prototipo académico · Datos sintéticos</small>
            <h1>Tu salud, más cerca de ti.</h1>
            <p>
              Organiza tus atenciones, recibe recordatorios y encuentra la información que necesitas
              para tu próxima visita al hospital.
            </p>
            <div className="acciones3">
              <a className="boton3" href="/cs3/paciente">
                Iniciar sesión
              </a>
              <a className="boton3 sec3" href="/cs3/paciente?modo=registro">
                Crear una cuenta
              </a>
            </div>
          </div>
          <img src="/portada-conecta-salud.jpg" alt="" width="1448" height="1086" />
        </section>
        <ServiciosCs3 />
      </main>
      <footer>
        <div>
          <MarcaCs3 />
          <small>
            Conecta Salud 3.0 · Proyecto académico con datos sintéticos. Las atenciones reales se
            gestionan con el hospital.
          </small>
        </div>
      </footer>
    </div>
  );
}
