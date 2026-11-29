import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  activateProfile, createProfile, deactivateProfile, getCurrentSubscription, getProfiles,
  selectProfile, updateProfile,
} from '../api/account.js'
import { errorMessage } from '../api/catalog.js'
import CatalogGate from '../catalogo/CatalogGate.jsx'
import { AGE_RATINGS, ageLabel } from '../catalogo/format.js'
import { currentProfileId, forgetProfile, rememberProfile } from '../catalogo/session.js'
import Avatar from '../components/Avatar.jsx'
import Icon from '../components/Icon.jsx'
import './perfiles.css'

// RF-05 a RF-10: elegir con qué perfil navegar y administrar los perfiles de la cuenta.
// El cupo del plan, la suscripción vigente y el nombre repetido los valida PostgreSQL (trigger
// e índice único); aquí solo se muestran sus mensajes.
export default function ProfilesPage() {
  return <CatalogGate role="CLIENT" needsProfile={false}>{() => <Profiles />}</CatalogGate>
}

function Profiles() {
  const navigate = useNavigate()
  const [profiles, setProfiles] = useState(null)
  const [subscription, setSubscription] = useState(undefined)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null) // profileId en edición, 'new' o null

  const load = useCallback(() => Promise.all([getProfiles(), getCurrentSubscription()])
    .then(([list, current]) => {
      setProfiles(list)
      setSubscription(current)
    })
    .catch((e) => setError(errorMessage(e))), [])

  useEffect(() => { load() }, [load])

  // Ejecuta una acción del backend, muestra su error si falla y recarga la lista
  async function run(action) {
    setError(null)
    try {
      await action()
      setEditing(null)
      await load()
      return true
    } catch (e) {
      setError(errorMessage(e))
      return false
    }
  }

  async function choose(profile) {
    setError(null)
    try {
      const verified = await selectProfile(profile.profileId)
      rememberProfile(verified)
      navigate('/catalogo')
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  function deactivate(profile) {
    return run(async () => {
      await deactivateProfile(profile.profileId)
      if (String(profile.profileId) === currentProfileId()) forgetProfile()
    })
  }

  if (!profiles) return <main>{error ? <p className="cat-error" role="alert">{error}</p> : <p>Cargando…</p>}</main>

  const active = profiles.filter((p) => p.isActive)
  const inactive = profiles.filter((p) => !p.isActive)

  return (
    <main className="pf">
      <section className="pf-who">
        <h1>¿Quién está viendo?</h1>
        {subscription === null && (
          <p className="cat-error">
            Tu cuenta no tiene una suscripción vigente: no puedes ver contenido ni crear o activar
            perfiles. <Link to="/planes">Ver planes</Link>
          </p>
        )}
        {active.length > 0 && (
          <ul className="pf-pick">
            {active.map((p) => (
              <li key={p.profileId}>
                <button type="button" onClick={() => choose(p)} disabled={!subscription}>
                  <Avatar name={p.name} size="6.5rem" />
                  <strong>{p.name}</strong>
                  <span className="cat-age">{ageLabel(p.maxAgeRating)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {active.length === 0 && subscription && <p className="cat-muted">Aún no tienes perfiles activos. Crea el primero abajo.</p>}
      </section>

      <div className="cat-section-head">
        <h2>
          Perfiles de la cuenta
          {subscription && <span className="cat-muted"> ({active.length} de {subscription.maxProfiles} activos · plan {subscription.planName})</span>}
        </h2>
      </div>
      {error && <p className="cat-error" role="alert">{error}</p>}

      <ul className="pf-cards">
        {[...active, ...inactive].map((p) => (
          <li key={p.profileId} className={`cat-panel pf-card${p.isActive ? '' : ' pf-off'}`}>
            {editing === p.profileId
              ? <ProfileForm profile={p} onCancel={() => setEditing(null)}
                  onSave={(data) => run(() => updateProfile(p.profileId, data))} />
              : (
                <>
                  <div className="pf-card-head">
                    <Avatar name={p.name} size="3rem" />
                    <div>
                      <strong>{p.name}</strong>
                      <div className="cat-actions">
                        <span className="cat-age">{ageLabel(p.maxAgeRating)}</span>
                        {p.maxAgeRating <= 7 && <span className="cat-status">Infantil</span>}
                      </div>
                    </div>
                  </div>
                  <span className={`cat-status ${p.isActive ? 'cat-active' : ''}`}>
                    {p.isActive ? 'Activo' : 'Inactivo · historial conservado'}
                  </span>
                  <div className="pf-card-foot">
                    <button type="button" className="cat-ghost" onClick={() => setEditing(p.profileId)}>Editar</button>
                    <label className="pf-switch" title={p.isActive ? 'Desactivar' : 'Activar'}>
                      <input type="checkbox" role="switch" checked={p.isActive}
                        onChange={() => (p.isActive ? deactivate(p) : run(() => activateProfile(p.profileId)))} />
                      <span aria-hidden="true" />
                      <span className="sr-only">{p.isActive ? 'Desactivar' : 'Activar'} {p.name}</span>
                    </label>
                  </div>
                </>
              )}
          </li>
        ))}
        <li className={editing === 'new' ? 'cat-panel pf-card' : 'pf-new'}>
          {editing === 'new'
            ? <ProfileForm onCancel={() => setEditing(null)} onSave={(data) => run(() => createProfile(data))} />
            : (
              <button type="button" onClick={() => setEditing('new')}>
                <Icon name="plus" size="1.6rem" />
                Crear perfil
              </button>
            )}
        </li>
      </ul>
    </main>
  )
}

// Crear o editar. La clasificación máxima limita lo que el perfil ve (perfiles infantiles).
function ProfileForm({ profile, onSave, onCancel }) {
  const [sending, setSending] = useState(false)

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.target)
    setSending(true)
    const ok = await onSave({ name: form.get('name').trim(), maxAgeRating: Number(form.get('maxAgeRating')) })
    if (!ok) setSending(false)
  }

  return (
    <form className="pf-form" onSubmit={submit}>
      <label>Nombre
        <input name="name" defaultValue={profile?.name ?? ''} maxLength={60} required autoFocus />
      </label>
      <label>Clasificación máxima
        <select name="maxAgeRating" defaultValue={profile?.maxAgeRating ?? 18}>
          {AGE_RATINGS.map((r) => <option key={r} value={r}>{ageLabel(r)}</option>)}
        </select>
      </label>
      <div className="cat-actions">
        <button type="submit" className="cat-primary" disabled={sending}>{profile ? 'Guardar' : 'Crear perfil'}</button>
        <button type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}
