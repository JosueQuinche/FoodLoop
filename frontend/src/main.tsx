/**
 * FoodLoop · Arranque
 *
 * Tres estados: portada informativa, inicio de sesión y aplicación. El
 * rol se fija al entrar y condiciona todo lo que viene después.
 */
import { StrictMode, useState, useCallback, useRef, useEffect } from "react";
import { createRoot } from "react-dom/client";
import type { Usuario } from "@foodloop/dominio";
import Portada from "./ui/paginas/Portada";
import Login from "./ui/paginas/Login";
import App from "./ui/paginas/App";
import { useTema, Aviso, ProveedorUnidad } from "./ui/componentes/UI";
import { api, siSePierdeLaSesion } from "./infraestructura/adaptadores/salida/http/repositorios";
import "./estilos.css";

type Vista = "portada" | "login" | "app";

function Raiz() {
  const [vista, setVista] = useState<Vista>("portada");
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const { tema, alternar } = useTema();
  const temp = useRef<number>();

  const notificar = useCallback((t: string) => {
    setAviso(t);
    window.clearTimeout(temp.current);
    temp.current = window.setTimeout(() => setAviso(null), 3600);
  }, []);

  // Punto 7: si al abrir la página ya hay una sesión válida (la cookie
  // firmada sigue viva), se entra directamente; recargar no saca a nadie.
  useEffect(() => {
    void api.sesionActual().then((u) => { if (u) { setUsuario(u); setVista("app"); } });
  }, []);

  // Si el servidor dice que la sesión caducó o se cerró (otra pestaña,
  // cuenta desactivada), se vuelve al acceso con el motivo.
  useEffect(() => {
    siSePierdeLaSesion((mensaje) => {
      setUsuario(null);
      setVista((v) => (v === "app" ? "login" : v));
      notificar(mensaje);
    });
    return () => siSePierdeLaSesion(null);
  }, [notificar]);

  const salir = useCallback(async () => {
    await api.cerrarSesion();
    setUsuario(null);
    setVista("login");
  }, []);

  // El proveedor envuelve las tres vistas y no solo la aplicación: así la
  // unidad elegida sobrevive a cerrar la sesión y volver a entrar, que es
  // lo que pasa en un turno cuando cambia quien está en la estación.
  return (
    <ProveedorUnidad>
      {vista === "portada" && <Portada onEntrar={() => setVista("login")} />}

      {vista === "login" && (
        <Login
          onVolver={() => setVista("portada")}
          onEntrar={(u) => { setUsuario(u); setVista("app"); }}
        />
      )}

      {vista === "app" && usuario && (
        <App
          usuario={usuario}
          onSalir={() => void salir()}
          tema={tema}
          alternarTema={alternar}
          notificar={notificar}
        />
      )}

      <Aviso texto={aviso} />
    </ProveedorUnidad>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><Raiz /></StrictMode>
);
