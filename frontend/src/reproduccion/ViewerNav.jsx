import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { getCurrentSubscription } from '../api/account.js'
import Avatar from '../components/Avatar.jsx'
import Brand from '../components/Brand.jsx'
import { ageLabel } from '../catalogo/format.js'
import { currentProfileAge, currentProfileId, currentProfileName } from '../catalogo/session.js'
import './reproduccion.css'

const TYPE_LINKS = [['movie', 'Películas'], ['series', 'Series'], ['documentary', 'Documentales']]

// Encabezado del cliente: navegación, búsqueda y el contexto siempre visible (perfil activo, su
// clasificación máxima y el plan vigente). Sin perfil elegido solo muestra las páginas de la cuenta.
export default function ViewerNav({ onChangeProfile, onSignOut }) {
  const location = useLocation()
  const navigate = useNavigate()
  const profileId = currentProfileId()
  const name = currentProfileName() ?? 'Mi cuenta'
  const [plan, setPlan] = useState(undefined)

  // Plan vigente; se vuelve a consultar cuando la página de planes avisa de una compra
  useEffect(() => {
    let active = true
    const load = () => getCurrentSubscription()
      .then((s) => active && setPlan(s))
      .catch(() => active && setPlan(null))
    load()
    window.addEventListener('subscription-changed', load)
    return () => {
      active = false
      window.removeEventListener('subscription-changed', load)
    }
  }, [])

  const type = location.pathname === '/catalogo' ? new URLSearchParams(location.search).get('type') : undefined
  const tab = (value) => (location.pathname === '/catalogo' && type === value ? 'active' : undefined)

  function search(event) {
    event.preventDefault()
    const q = new FormData(event.target).get('q').trim()
    navigate(q ? `/catalogo?q=${encodeURIComponent(q)}` : '/catalogo')
  }

  // Cierra el menú desplegable al elegir una opción
  const close = (event) => event.currentTarget.closest('details')?.removeAttribute('open')

  return (
    <header className="app-header">
      <Brand to={profileId ? '/catalogo' : '/perfiles'} />
      {profileId && (
        <nav className="app-nav" aria-label="Secciones">
          <Link to="/catalogo" className={tab(null)}>Inicio</Link>
          {TYPE_LINKS.map(([value, label]) => (
            <Link key={value} to={`/catalogo?type=${value}`} className={tab(value)}>{label}</Link>
          ))}
          <NavLink to="/mi-lista">Mi lista</NavLink>
          <NavLink to="/historial">Historial</NavLink>
        </nav>
      )}
      {profileId && (
        <form className="app-search" role="search" onSubmit={search}>
          <input key={location.search} name="q" type="search" placeholder="Buscar por título…" aria-label="Buscar por título"
            defaultValue={new URLSearchParams(location.search).get('q') ?? ''} />
        </form>
      )}

      <details className="app-user">
        <summary>
          <Avatar name={profileId ? name : '•'} />
          <span className="app-user-info">
            <strong>{profileId ? name : 'Mi cuenta'}</strong>
            <small>
              {profileId && `${ageLabel(currentProfileAge())} · `}
              {plan === undefined ? '…' : plan
                ? <span className="plan-pill">Plan {plan.planName}</span>
                : <span className="plan-pill none">Sin plan</span>}
            </small>
          </span>
        </summary>
        <div className="app-menu" onClick={close}>
          {profileId && <button type="button" onClick={onChangeProfile}>Cambiar perfil</button>}
          <NavLink to="/perfiles">Administrar perfiles</NavLink>
          <NavLink to="/planes">Planes</NavLink>
          <NavLink to="/cuenta">Mi cuenta y pagos</NavLink>
          <hr />
          <button type="button" onClick={onSignOut}>Cerrar sesión</button>
        </div>
      </details>
    </header>
  )
}
