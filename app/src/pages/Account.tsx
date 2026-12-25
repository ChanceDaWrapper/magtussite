import { Link } from 'react-router-dom'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import { projShort, useClassIndex, useDraftClass, useWatchlist } from '../lib/live/draft'
import { PERMS } from '../lib/live/types'
import { Card, Loading, Logo, PageHead, slug } from '../components/ui'
import { WalletCard } from '../components/Wallet'

// The signed-in member's own page (/account): who the site thinks you are, your team, what you may do, and your
// MC wallet and your watchlist. Small on purpose; things a member can change about themselves go here as they're added.
export default function Account() {
  const auth = useAuth()
  const { teams } = useLeague()
  const { cls } = useDraftClass()
  const { byId } = useClassIndex(cls)
  const watch = useWatchlist(cls?.meta.key ?? null)

  const head = <PageHead eyebrow="Your account" title="Account" />
  if (!auth.configured) return <div>{head}<div className="empty">Sign-in isn’t set up on this site yet.</div></div>
  if (auth.loading) return <Loading />
  if (!auth.me) return (
    <div>{head}
      <div className="crash"><h2 className="display">You’re not signed in</h2>
        <p className="muted">Sign in with Discord to keep your watchlist on every device. Your team and anything you can manage are set by a commissioner.</p>
        <div className="crash-actions"><button className="btn" onClick={auth.signIn}>Sign in with Discord</button></div></div>
    </div>
  )

  const me = auth.me
  const team = me.team ? teams.get(me.team) : undefined
  const starred = cls ? [...watch.ids].map(id => byId.get(id)).filter(p => !!p).sort((a, b) => a!.rank - b!.rank) : []
  const perms = me.role === 'admin' ? ['Everything, including the Admin page'] : me.perms.map(p => PERMS.find(x => x.key === p)?.label ?? p)

  return (
    <div>
      <PageHead eyebrow="Your account" title="Account" />
      <div className="acct-head card fade-in">
        {me.avatar ? <img className="acct-avatar" src={me.avatar} alt="" /> : <span className="acct-avatar">{me.username[0]?.toUpperCase()}</span>}
        <div className="acct-id">
          <b className="display">{me.username}</b>
          <span className="muted">Signed in with Discord{me.role === 'admin' ? ' · Admin' : ''}</span>
        </div>
        <div className="acct-actions">
          {auth.admin && <Link className="btn ghost" to="/admin">Admin page</Link>}
          <button className="btn ghost" onClick={auth.signOut}>Sign out</button>
        </div>
      </div>

      <div className="dr-two section">
        <Card title="Your team">
          {auth.teamLoading ? <p className="muted">Loading…</p> : team ? (
            <Link to={`/teams/${slug(team.name)}`} className="acct-team card-link">
              <Logo team={team.name} size={44} /><span><b>{team.city} {team.name}</b><span className="muted">{team.conf} · {team.div}</span></span>
            </Link>
          ) : <p className="muted">No team yet. A commissioner links your account to your team on the Admin page.</p>}
        </Card>
        <Card title="What you can do">
          {perms.length ? <ul className="acct-list">{perms.map(p => <li key={p}>{p}</li>)}</ul>
            : <p className="muted">Everything a member can: browse the site and keep a watchlist. A commissioner can give you more.</p>}
        </Card>
      </div>

      <WalletCard className="section" title="Your MC wallet" />

      <Card className="section" title="Your watchlist" sub={cls ? `${cls.meta.year} draft class · ${starred.length} starred` : undefined}
        right={<Link className="card-more" to="/draft-room/prospects">Open the Draft room →</Link>}>
        {starred.length ? starred.map(p => (
          <Link key={p!.id} to={`/draft-room/prospects?p=${p!.id}`} className="dr-li acct-row">
            <span className="dr-pk num">#{p!.rank}</span><span className="dr-who"><b>{p!.name}</b><small>{p!.posLabel} · {p!.school}</small></span><span className="dr-g num">{projShort(p!.proj)}</span>
          </Link>
        )) : <p className="muted">Nothing starred yet. Open any prospect in the Draft room and press “☆ Watch”.</p>}
      </Card>
    </div>
  )
}
