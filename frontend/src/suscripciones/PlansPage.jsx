import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getCurrentSubscription, getPlans, purchase } from '../api/account.js'
import { errorMessage } from '../api/catalog.js'
import CatalogGate from '../catalogo/CatalogGate.jsx'
import { date, dateTime, money } from './format.js'
import './suscripciones.css'

// RF-11 a RF-13: planes, suscripción vigente y contratación con pago simulado.
// Toda la regla vive en sp_purchase_subscription (una sola transacción: bloquea la cuenta, valida
// y registra suscripción y pago). La pantalla solo envía la petición y muestra el resultado.
export default function PlansPage() {
  return <CatalogGate role="CLIENT" needsProfile={false}>{() => <Plans />}</CatalogGate>
}

function Plans() {
  const location = useLocation()
  const [plans, setPlans] = useState(null)
  const [current, setCurrent] = useState(undefined)
  const [chosen, setChosen] = useState(null)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)

  const load = useCallback(() => Promise.all([getPlans(), getCurrentSubscription()])
    .then(([list, subscription]) => {
      setPlans(list)
      setCurrent(subscription)
    })
    .catch((e) => setError(errorMessage(e))), [])

  useEffect(() => { load() }, [load])

  async function onPurchased(plan) {
    setChosen(null)
    setDone(`Listo: quedaste suscrito al plan ${plan.name}. Ya puedes crear tus perfiles.`)
    await load()
    window.dispatchEvent(new Event('subscription-changed'))
  }

  return (
    <main className="sub">
      <header className="sub-head">
        <h1>Planes de suscripción</h1>
        <p className="cat-muted">Todos los planes duran 30 días. Cambia el número de perfiles que pueden ver a la vez.</p>
      </header>
      {location.state?.welcome && !done && current === null && (
        <p className="cat-ok">¡Bienvenido! Elige un plan para empezar a ver contenido.</p>
      )}
      {done && <p className="cat-ok" role="status">{done} <Link to="/perfiles">Ir a perfiles</Link></p>}
      {error && <p className="cat-error" role="alert">{error}</p>}

      {current && (
        <section className="cat-panel sub-current">
          <div>
            <span className="cat-status cat-active">Suscripción vigente</span>
            <h2>Plan {current.planName}</h2>
            <p className="cat-muted">
              Hasta {current.maxProfiles} {current.maxProfiles === 1 ? 'perfil activo' : 'perfiles activos'} ·
              vence el {dateTime(current.endsAt)}
            </p>
          </div>
          <p className="cat-muted">Podrás contratar de nuevo cuando termine este período.</p>
        </section>
      )}
      {current === null && (
        <p className="cat-error">Tu cuenta no tiene una suscripción vigente. Elige un plan para empezar.</p>
      )}

      {plans && (
        <ul className="sub-plans">
          {plans.map((p) => {
            const mine = current?.planId === p.planId
            return (
              <li key={p.planId} className={mine ? 'sub-mine' : undefined}>
                {mine && <span className="sub-tag">Plan vigente</span>}
                <h3>{p.name}</h3>
                <p className="sub-price">{money(p.price)} <span>COP / 30 días</span></p>
                <ul className="sub-features">
                  <li>Hasta <strong>{p.maxProfiles}</strong> {p.maxProfiles === 1 ? 'perfil activo' : 'perfiles activos'}</li>
                  <li>Películas, series y documentales</li>
                  <li>Perfiles infantiles con clasificación por edad</li>
                </ul>
                {mine && current && <p className="cat-muted sub-dates">Vigente hasta el {date(current.endsAt)}</p>}
                {!current && (
                  <button type="button" className="cat-primary" onClick={() => { setChosen(p); setDone(null) }}>
                    Contratar
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {chosen && <Checkout plan={chosen} onCancel={() => setChosen(null)} onDone={() => onPurchased(chosen)} />}
    </main>
  )
}

// Modal de pago simulado. "Simular fallo" provoca un error después de insertar la suscripción y
// antes del pago: sirve para mostrar en la demo que la transacción se deshace completa (RF-12).
function Checkout({ plan, onCancel, onDone }) {
  const [error, setError] = useState(null)
  const [code, setCode] = useState(null)
  const [sending, setSending] = useState(null)
  // Fin estimado de la vigencia (el definitivo lo calcula la base al registrar la suscripción)
  const [ends] = useState(() => new Date(Date.now() + 30 * 24 * 3600 * 1000))

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !sending && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, sending])

  async function pay(kind) {
    setError(null)
    setCode(null)
    setSending(kind)
    try {
      await purchase(plan.planId, kind !== 'rejected', kind === 'failure')
      onDone()
    } catch (e) {
      setError(errorMessage(e))
      setCode(e.response?.data?.code ?? null)
      setSending(null)
    }
  }

  return (
    <div className="sub-modal" role="presentation" onClick={(e) => e.target === e.currentTarget && !sending && onCancel()}>
      <section className="sub-dialog" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <h2 id="checkout-title">Contratar plan {plan.name}</h2>
        <dl className="sub-summary">
          <div><dt>Plan</dt><dd>{plan.name} · hasta {plan.maxProfiles} {plan.maxProfiles === 1 ? 'perfil' : 'perfiles'}</dd></div>
          <div><dt>Vigencia</dt><dd>30 días, hasta el {ends.toLocaleDateString('es-CO', { dateStyle: 'medium' })}</dd></div>
          <div><dt>Total</dt><dd className="sub-total">{money(plan.price)} COP</dd></div>
        </dl>
        <p className="cat-muted">Pago simulado: elige el resultado que debe devolver la pasarela.</p>
        {error && (
          <p className="cat-error" role="alert">
            {error}
            {code === 'TOO_MANY_ACTIVE_PROFILES' && <> <Link to="/perfiles">Desactivar perfiles</Link></>}
          </p>
        )}
        <div className="sub-pay">
          <button type="button" className="cat-primary" onClick={() => pay('approved')} disabled={Boolean(sending)}>
            {sending === 'approved' ? 'Procesando…' : 'Simular pago aprobado'}
          </button>
          <button type="button" onClick={() => pay('rejected')} disabled={Boolean(sending)}>
            {sending === 'rejected' ? 'Procesando…' : 'Simular pago rechazado'}
          </button>
          <button type="button" className="cat-danger" onClick={() => pay('failure')} disabled={Boolean(sending)}
            title="Falla después de registrar la suscripción y antes del pago: la transacción se deshace">
            {sending === 'failure' ? 'Procesando…' : 'Simular fallo (demo)'}
          </button>
        </div>
        <button type="button" className="cat-ghost sub-close" onClick={onCancel} disabled={Boolean(sending)}>Cancelar</button>
      </section>
    </div>
  )
}
