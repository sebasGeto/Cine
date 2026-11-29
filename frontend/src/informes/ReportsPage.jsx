import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { downloadReport, getReport } from '../api/account.js'
import { errorMessage } from '../api/catalog.js'
import CatalogGate from '../catalogo/CatalogGate.jsx'
import { TYPES } from '../catalogo/format.js'
import Icon from '../components/Icon.jsx'
import { money } from '../suscripciones/format.js'
import './informes.css'

// RF-35 a RF-37: ingresos por plan (PostgreSQL, vista v_revenue_by_plan con el usuario de solo
// lectura) y consumo por plan y tipo de contenido (MongoDB + nombres de plan de PostgreSQL).
// El rango vive en la URL; las fechas son días completos en UTC, ambos incluidos.
export default function ReportsPage() {
  return <CatalogGate role="ADMIN">{() => <Reports />}</CatalogGate>
}

const iso = (d) => d.toISOString().slice(0, 10)

function defaultRange() {
  const to = new Date()
  const from = new Date(to)
  from.setUTCDate(from.getUTCDate() - 90)
  return { from: iso(from), to: iso(to) }
}

function Reports() {
  const [params, setParams] = useSearchParams()
  const range = { ...defaultRange(), ...Object.fromEntries(params) }
  const [revenue, setRevenue] = useState(null)
  const [consumption, setConsumption] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    Promise.all([getReport('revenue', range.from, range.to), getReport('consumption', range.from, range.to)])
      .then(([r, c]) => {
        if (!active) return
        setRevenue(r)
        setConsumption(c)
        setError(null)
      })
      .catch((e) => {
        if (!active) return
        setRevenue(null)
        setConsumption(null)
        setError(errorMessage(e))
      })
    return () => { active = false }
  }, [range.from, range.to])

  function submit(event) {
    event.preventDefault()
    const form = new FormData(event.target)
    setParams({ from: form.get('from'), to: form.get('to') })
  }

  async function download(kind) {
    setError(null)
    try {
      await downloadReport(kind, range.from, range.to)
    } catch (e) {
      // Con responseType blob el error también llega como blob: se lee para mostrar el mensaje
      const text = await e.response?.data?.text?.().catch(() => null)
      setError(text ? JSON.parse(text).message : errorMessage(e))
    }
  }

  const totalRevenue = revenue?.reduce((sum, r) => sum + Number(r.total), 0) ?? 0
  const totalSubs = revenue?.reduce((sum, r) => sum + r.subscriptions, 0) ?? 0
  const totalMinutes = consumption?.reduce((sum, r) => sum + r.minutes, 0) ?? 0
  const byType = Object.keys(TYPES).map((t) => [t, consumption?.filter((r) => r.contentType === t)
    .reduce((sum, r) => sum + r.minutes, 0) ?? 0])
  const topType = byType.reduce((best, item) => (item[1] > best[1] ? item : best), ['', 0])
  const short = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : money(n))
  const minutes = (n) => n.toLocaleString('es-CO', { maximumFractionDigits: 1 })

  return (
    <main>
      <header className="inf-head">
        <div>
          <h1>Informes de administración</h1>
          <p className="cat-muted">Período del {range.from} al {range.to} (días completos, UTC).</p>
        </div>
        <form key={`${range.from}${range.to}`} className="inf-range" onSubmit={submit}>
          <label>Desde <input name="from" type="date" defaultValue={range.from} required /></label>
          <label>Hasta <input name="to" type="date" defaultValue={range.to} required /></label>
          <button type="submit" className="cat-primary">Consultar</button>
        </form>
      </header>
      {error && <p className="cat-error" role="alert">{error}</p>}

      <section className="inf-kpis" aria-label="Resumen">
        <Kpi label="Ingresos totales" value={`${money(totalRevenue)}`} unit="COP" accent />
        <Kpi label="Suscripciones adquiridas" value={totalSubs} />
        <Kpi label="Minutos visualizados" value={minutes(totalMinutes)} unit="min" />
        <Kpi label="Tipo más visto" value={topType[1] ? TYPES[topType[0]] : '—'} unit={topType[1] ? `${minutes(topType[1])} min` : ''} />
      </section>

      <div className="inf-charts">
        <section className="cat-panel">
          <div className="inf-chart-head">
            <div>
              <h2>Ingresos por plan</h2>
              <p className="cat-muted">Pagos registrados en el período (PostgreSQL).</p>
            </div>
            <button type="button" onClick={() => download('revenue')} disabled={!revenue}><Icon name="download" /> CSV</button>
          </div>
          {revenue?.length === 0 && <p className="cat-muted">No hay pagos en ese período.</p>}
          {revenue?.length > 0 && (
            <Bars groups={revenue.map((r) => ({
              label: r.planName,
              note: `${r.subscriptions} ${r.subscriptions === 1 ? 'suscripción' : 'suscripciones'}`,
              bars: [{ value: Number(r.total), text: short(Number(r.total)), tone: 'accent' }],
            }))} />
          )}
        </section>

        <section className="cat-panel">
          <div className="inf-chart-head">
            <div>
              <h2>Consumo por plan y tipo de contenido</h2>
              <p className="cat-muted">Minutos vistos, con el plan vigente al iniciar cada sesión (MongoDB + PostgreSQL).</p>
            </div>
            <button type="button" onClick={() => download('consumption')} disabled={!consumption}><Icon name="download" /> CSV</button>
          </div>
          {consumption?.length === 0 && <p className="cat-muted">No hay reproducciones en ese período.</p>}
          {consumption?.length > 0 && (
            <>
              <Bars groups={[...new Map(consumption.map((r) => [r.planId, r.planName]))].map(([planId, planName]) => ({
                label: planName,
                bars: Object.keys(TYPES).map((t) => {
                  const row = consumption.find((r) => r.planId === planId && r.contentType === t)
                  return { value: row?.minutes ?? 0, text: row ? minutes(row.minutes) : '0', tone: t }
                }),
              }))} />
              <ul className="inf-legend">
                {Object.entries(TYPES).map(([t, label]) => <li key={t}><i className={`tone-${t}`} />{label}</li>)}
              </ul>
            </>
          )}
        </section>
      </div>

      <div className="inf-tables">
        {revenue?.length > 0 && (
          <section>
            <h2>Detalle de ingresos</h2>
            <div className="cat-table">
              <table>
                <thead><tr><th>Plan</th><th>Suscripciones</th><th>Ingresos (COP)</th></tr></thead>
                <tbody>
                  {revenue.map((r) => (
                    <tr key={r.planId}><td>{r.planName}</td><td>{r.subscriptions}</td><td>{money(r.total)}</td></tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><th>Total</th><th>{totalSubs}</th><th>{money(totalRevenue)}</th></tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}
        {consumption?.length > 0 && (
          <section>
            <h2>Detalle de consumo</h2>
            <div className="cat-table">
              <table>
                <thead><tr><th>Plan</th><th>Tipo</th><th>Minutos vistos</th><th>Perfiles distintos</th></tr></thead>
                <tbody>
                  {consumption.map((r) => (
                    <tr key={`${r.planId}-${r.contentType}`}>
                      <td>{r.planName}</td>
                      <td>{TYPES[r.contentType] ?? r.contentType}</td>
                      <td>{minutes(r.minutes)}</td>
                      <td>{r.profiles}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><th colSpan={2}>Total</th><th>{minutes(totalMinutes)}</th><th /></tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}

function Kpi({ label, value, unit, accent = false }) {
  return (
    <div className={`cat-panel inf-kpi${accent ? ' inf-kpi-accent' : ''}`}>
      <span>{label}</span>
      <strong>{value} {unit && <small>{unit}</small>}</strong>
    </div>
  )
}

// Gráfica de barras verticales hecha con CSS: cada grupo es un plan y cada barra un valor.
// La altura es proporcional al valor más alto de la gráfica.
function Bars({ groups }) {
  const max = Math.max(1, ...groups.flatMap((g) => g.bars.map((b) => b.value)))
  return (
    <div className="inf-bars" role="img" aria-label={groups.map((g) => `${g.label}: ${g.bars.map((b) => b.text).join(', ')}`).join('; ')}>
      {groups.map((g) => (
        <div key={g.label} className="inf-group">
          <div className="inf-columns">
            {g.bars.map((b, i) => (
              <div key={i} className="inf-col">
                <span className="inf-value">{b.text}</span>
                <div className={`inf-bar tone-${b.tone}`} style={{ height: `${Math.max(2, (100 * b.value) / max)}%` }} />
              </div>
            ))}
          </div>
          <strong>{g.label}</strong>
          {g.note && <span className="cat-muted">{g.note}</span>}
        </div>
      ))}
    </div>
  )
}
