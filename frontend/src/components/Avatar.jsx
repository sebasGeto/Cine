import { hue } from '../catalogo/format.js'

// Avatar de un perfil: su inicial sobre un color que depende del nombre (no hay fotos).
export default function Avatar({ name = '', size }) {
  const style = { '--h': hue(name) }
  if (size) Object.assign(style, { width: size, height: size, fontSize: `calc(${size} * 0.42)` })
  return <span className="avatar" style={style} aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
}
