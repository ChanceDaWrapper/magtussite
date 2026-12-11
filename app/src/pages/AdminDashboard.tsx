import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ago } from '../lib/format'
import type { AdminView, Backend } from '../lib/live/types'
import { outLabel } from '../../server/outs.js'
import { Card, Loading, Logo } from '../components/ui'

// The head honchos' dashboard: the league's loose ends in one place, and how the bot itself is doing. Read-only: every
// action stays where it already is (the trade buttons, the bot's commands). The server (functions/api/admin.js) only
// answers a head honcho, so a refusal here is shown as is. The quiet streaks and inbox health are shown nowhere else.

const secs = (t: number | null) => (t === null ? null : ago(t * 1000))
const dash = <span className="muted">—</span>

export default function AdminDashboard({ backend }: { backend: Backend }) {
  const [view, setView] = useState<AdminView | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const load = () => backend.admin().then(v => { if (alive) { setView(v); setError(null) } }).catch(e => { if (alive) setError(e instanceof Error ? e.message : String(e)) })
    void load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load() }, 60000)
    return () => { alive = false; clearInterval(t) }
  }, [backend])
  if (error && !view) return <div className="empty">{error}</div>
  if (!view) return <Loading what="Loading the dashboard" />
  const { league, bot } = view
  const stale = bot.published !== null && Date.now() / 1000 - bot.published > 6 * 3600
  const age = (t: number | null) => (t === null ? dash : <>{secs(t)}</>)
  return (
    <div>
      <h2 className="display" style={{ margin: '0 0 8px' }}>League</h2>
      <div className="grid g-main" style={{ gap: 16 }}>
        <Card title="Trades waiting on the committee" sub={`${league.pending.length} pending`} flush>
          {league.pending.length === 0 ? <div className="empty">Nothing is waiting.</div> : (
            <table className="t"><tbody>{league.pending.map(t => (
              <tr key={t.id}>
                <td><Link to={`/trades/${t.id}`}>{t.id}</Link></td>
                <td>{t.teams.map(x => <span key={x} style={{ marginRight: 8 }}><Logo team={x} size={18} /> {x}</span>)}</td>
                <td className="r"><span className="good">{t.approve} approve</span> · <span className="bad">{t.veto} veto</span>{t.needed ? <small className="muted"> of {t.needed} needed</small> : null}</td>
                <td className="r muted">{age(t.submitted_at)}</td>
              </tr>))}</tbody></table>
          )}
        </Card>
        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <Card title="Live offers"><b className="display">{league.liveOffers}</b><div className="muted">Only the count: an offer is private to its two owners.</div></Card>
          <Card title="Out right now" sub={`${league.outs.length} team${league.outs.length === 1 ? '' : 's'}`} flush>
            {league.outs.length === 0 ? <div className="empty">Everyone is in.</div> : (
              <table className="t"><tbody>{league.outs.map(o => (
                <tr key={o.team}><td><Logo team={o.team} size={18} /> {o.team}</td><td className="r">{outLabel(o.team, league.outs)}</td></tr>))}</tbody></table>
            )}
          </Card>
        </div>
      </div>

      <Card className="section" title="Owners gone quiet" sub="No message in their game chat at the last advances (Discord's own check)" flush>
        {bot.quiet.length === 0 ? <div className="empty">Nobody is quiet.</div> : (
          <table className="t"><tbody>{bot.quiet.map(q => (
            <tr key={q.team}><td><Logo team={q.team} size={18} /> {q.team}</td><td className="r strong">{q.weeks} week{q.weeks === 1 ? '' : 's'} in a row</td><td className="r muted">{q.since_week ? `since Wk ${q.since_week}` : ''}</td></tr>))}</tbody></table>
        )}
      </Card>

      <h2 className="display" style={{ margin: '22px 0 8px' }}>Bot</h2>
      <div className="grid g-main" style={{ gap: 16 }}>
        <Card title="Website requests" sub="The inbox the bot reads every few seconds" flush>
          <table className="t"><tbody>
            <tr><td>Waiting or being done</td><td className="r strong">{bot.inbox.queue ?? dash}</td></tr>
            <tr><td>Oldest waiting request</td><td className="r">{age(bot.inbox.oldest_new_at)}</td></tr>
            <tr><td>Last one finished</td><td className="r">{age(bot.inbox.last_done_at)}</td></tr>
            <tr><td>Failed in the last 24 hours</td><td className={`r strong ${bot.inbox.failed_24h ? 'bad' : ''}`}>{bot.inbox.failed_24h ?? dash}</td></tr>
          </tbody></table>
        </Card>
        <Card title="The bot" flush>
          <table className="t"><tbody>
            <tr><td>Last published to the site</td><td className={`r ${stale ? 'bad' : ''}`}>{age(bot.published)}</td></tr>
            <tr><td>Running since</td><td className="r">{age(bot.bot.started_at)}</td></tr>
            <tr><td>League week</td><td className="r">{bot.bot.week ? `${bot.bot.week.stage ?? ''} week ${bot.bot.week.week ?? '?'}` : dash}</td></tr>
            <tr><td>Last read the site’s files</td><td className="r">{age(bot.bot.site_fetch_at)}</td></tr>
          </tbody></table>
        </Card>
      </div>
      <Card className="section" title="Site data" flush>
        <table className="t"><tbody>
          <tr><td>League data built</td><td className="r">{bot.data.built ? ago(Date.parse(bot.data.built)) : dash}</td></tr>
          <tr><td>Abilities file</td><td className={`r ${bot.data.abilities ? 'good' : 'bad'}`}>{bot.data.abilities ? 'there' : 'missing: the build skipped it'}</td></tr>
        </tbody></table>
      </Card>
      {stale && <p className="muted" style={{ marginTop: 12 }}>The bot hasn’t changed anything it publishes in over six hours. That is normal for a quiet league, but check it’s running if it has been longer than expected.</p>}
    </div>
  )
}
