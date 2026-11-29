import { Link } from 'react-router-dom'

// Logo de CineConecta. En la consola de administración lleva el distintivo ADMIN.
export default function Brand({ admin = false, to = '/' }) {
  return (
    <Link to={to} className="brand" aria-label="CineConecta, inicio">
      <span className="brand-mark" aria-hidden="true" />
      CineConecta
      {admin && <span className="brand-admin">ADMIN</span>}
    </Link>
  )
}
