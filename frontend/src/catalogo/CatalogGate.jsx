import { Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { logout } from '../api/account.js'
import Brand from '../components/Brand.jsx'
import Icon from '../components/Icon.jsx'
import ViewerNav from '../reproduccion/ViewerNav.jsx'
import { clearSession, currentProfileId, currentRole, forgetProfile } from './session.js'
import './catalogo.css'

// Protege las páginas y les da su estructura: encabezado para el cliente y barra lateral para el
// administrador. Solo se muestran con sesión del rol pedido y, si es cliente, con un perfil elegido.
// Si falta algo redirige a /login, /admin/login o /perfiles; quien inicia sesión vuelve a la página
// que intentaba abrir (state.from).
// needsProfile=false: páginas de la cuenta que no dependen del perfil (perfiles, planes, mi cuenta).
export default function CatalogGate({ role, needsProfile = true, children }) {
  const location = useLocation()
  const navigate = useNavigate()
  const admin = role === 'ADMIN'
  const profileId = currentProfileId()

  if (currentRole() !== role) {
    const from = location.pathname + location.search
    return <Navigate to={admin ? '/admin/login' : '/login'} replace state={{ from }} />
  }
  if (!admin && needsProfile && !profileId) return <Navigate to="/perfiles" replace />

  async function signOut() {
    await logout().catch(() => {})
    clearSession()
    navigate(admin ? '/admin/login' : '/login', { replace: true })
  }

  function changeProfile() {
    forgetProfile()
    navigate('/perfiles')
  }

  if (admin) {
    return (
      <div className="cat adm">
        <aside className="adm-side">
          <Brand admin to="/admin/catalogo" />
          <nav aria-label="Administración">
            <NavLink to="/admin/catalogo"><Icon name="catalog" /> Catálogo</NavLink>
            <NavLink to="/admin/informes"><Icon name="chart" /> Informes</NavLink>
          </nav>
          <button type="button" className="cat-ghost" onClick={signOut}><Icon name="logout" /> Cerrar sesión</button>
        </aside>
        <div className="adm-main">{children(null)}</div>
      </div>
    )
  }

  return (
    <div className="cat">
      <ViewerNav onChangeProfile={changeProfile} onSignOut={signOut} />
      {children(profileId)}
    </div>
  )
}
