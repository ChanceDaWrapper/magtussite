import type { ReactNode } from 'react'
import type { Team } from '../../lib/data'
import { TRAIT_WORDS, type DraftClass, type Prospect, type Report, type Season } from '../../lib/live/draft'
import type { LiveDraft } from '../../lib/live/types'
import { Logo } from '../ui'

// One prospect's scouting file: the header, his measurables, and four tabs (the written report, combine and college,
// where he fits, and the scouting room). Everything comes from the published class and its reports file; nothing
// here knows a rating. Used inline on the Prospects view and in a dialog over the live board.

export type ReportTab = 'report' | 'meas' | 'fit' | 'room'
export const REPORT_TABS: [ReportTab, string][] = [['report', 'Scouting report'], ['meas', 'Combine & college'], ['fit', 'Fit & landing spots'], ['room', 'The scouting room']]

const needCls = (label?: string) => ({ 'Big need': 'big', Need: 'need', 'Some need': 'some', Set: 'set' }[label ?? ''] ?? 'some')
export const NeedTag = ({ label, children }: { label?: string; children?: ReactNode }) => <span className={`sr-need ${needCls(label)}`}>{children ?? label}</span>
export const TraitTag = ({ t }: { t: number }) => <span className={`sr-tw t${t}`}>{TRAIT_WORDS[t]}</span>
export function Flags({ r }: { r?: Report }) {
  if (!r) return null
  return <>{r.flags.riser && <span className="sr-flag up" title="Riser">▲</span>}{r.flags.sleeper && <span className="sr-flag sl" title="Sleeper">◆</span>}{r.flags.red && <span className="sr-flag rd" title="Red flag">⚑</span>}</>
}

export function ProspectReport({ p, r, cls, byId, draft, watched, onWatch, onOpen, onCompare, enter, tab, setTab, onClose }: {
  p: Prospect; r: Report | undefined; cls: DraftClass; byId: Map<string, Prospect>; teams: Map<string, Team>; draft: LiveDraft | null
  watched: boolean; onWatch: () => void; onOpen: (id: string) => void; onCompare: (a: string, b?: string) => void
  /** shown to people who run the draft while it's live and he's available */ enter?: { label: string; go: () => void }
  tab: ReportTab; setTab: (t: ReportTab) => void; onClose?: () => void
}) {
  const c = p.combine
  const pick = draft?.picks.find(x => x.prospect === p.id)
  const meas: [string, string | number][] = [['Height', p.htText], ['Weight', `${p.wt} lb`], ['Age', p.age], ['Arm', c.arm ? `${c.arm}"` : '—'], ['Hand', c.hand ? `${c.hand}"` : '—'],
    ['Wingspan', c.wing ? `${c.wing}"` : '—'], ['40-yard', c.forty ? `${c.forty.toFixed(2)}s` : '—'], ['Vertical', c.vert ? `${c.vert}"` : '—']]
  return (
    <div className="sr-profile">
      <section className="sr-hero">
        <span className="sr-ghost display">{p.posLabel}</span>
        <div className="sr-hero-grid">
          <div>
            <div className="sr-kick">#{p.rank} overall · {p.posLabel}{p.posRank} · {p.school}</div>
            <h1 className="display">{p.name}</h1>
            <div className="sr-sub">{p.arch} · {p.cls} · #{p.num} · {p.home}</div>
          </div>
          <div className="sr-verdict">
            <div className="label">Board grade</div><div className="sr-big display">{r?.board ?? p.proj}</div>
            <div className="sr-actions">
              <span className="pill">Projected {p.proj}</span>{r && <span className="pill">{r.trend}</span>}
              <button type="button" className={`sr-star${watched ? ' on' : ''}`} onClick={onWatch} aria-pressed={watched}>{watched ? '★ Watching' : '☆ Watch'}</button>
              {onClose && <button type="button" className="sr-star" onClick={onClose} aria-label="Close">✕</button>}
            </div>
          </div>
        </div>
        {(pick || enter) && (
          <div className="sr-status">
            {pick ? <><Logo team={pick.team} size={22} />Selected by the {pick.team} · Round {pick.round}, pick {pick.slot}</> : enter && <button type="button" className="btn" onClick={enter.go}>{enter.label}</button>}
          </div>
        )}
        <div className="sr-meas">{meas.map(([k, v]) => <div key={k}><span className="label">{k}</span><b>{v}</b></div>)}</div>
      </section>
      <nav className="sr-tabs" role="tablist">
        {REPORT_TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </nav>
      {!r && tab !== 'meas' ? <div className="sr-wait">Loading the scouting report…</div>
        : tab === 'meas' ? <Measurables p={p} r={r} cls={cls} byId={byId} onOpen={onOpen} />
        : tab === 'fit' ? <Fit p={p} r={r!} cls={cls} draft={draft} />
        : tab === 'room' ? <Room r={r!} />
        : <Written p={p} r={r!} cls={cls} byId={byId} onOpen={onOpen} onCompare={onCompare} />}
    </div>
  )
}

// ---------- the written report ----------
function Written({ p, r, cls, byId, onOpen, onCompare }: { p: Prospect; r: Report; cls: DraftClass; byId: Map<string, Prospect>; onOpen: (id: string) => void; onCompare: (a: string, b?: string) => void }) {
  const needOf = (t: string) => cls.teams.find(x => x.team === t)?.needs.find(n => n.group === p.group)
  const sureWord = ['', 'Still a projection', 'Fairly confident', 'Confident'][r.sure]
  return (
    <div className="sr-two">
      <article className="sr-paper">
        <header className="sr-lh">
          <div className="sr-org">Magtus Scouting Department<b className="display">Player evaluation</b></div>
          <div className="sr-meta">{cls.meta.year} draft · {r.region} area<br />{p.posLabel} · {p.name}</div>
        </header>
        <p className="sr-games">Games viewed: {r.games.map(([o, y], i) => <span key={o}>{i > 0 && ' · '}<b>{o}</b> ({y})</span>)}</p>
        <h3>Summary</h3>
        <p className="sr-body">{r.summary}</p>
        <div className="sr-pn">
          <div><h3>Positives</h3><ul className="pos">{r.positives.map(x => <li key={x}>{x}</li>)}</ul></div>
          <div><h3>Negatives</h3><ul className="neg">{r.negatives.map(x => <li key={x}>{x}</li>)}</ul></div>
        </div>
        <h3>Trait evaluation</h3>
        {r.traits.map(t => (
          <div key={t.n} className="sr-trait">
            <div><div className="sr-tn">{t.n}</div><TraitTag t={t.t} /><div className={`sr-seg t${t.t}`}><i /><i /><i /><i /><i /></div></div>
            <p className="sr-body">{t.text}</p>
          </div>
        ))}
        <h3>Character &amp; medical</h3>
        <div className="sr-ch">{r.off.map(([k, light, txt]) => <div key={k}><span>{k}</span><span><i className={`sr-dot ${light}`} />{txt}</span></div>)}</div>
        <div className="sr-bl"><div className="label">Bottom line</div><p>{r.bottom}</p></div>
        <footer className="sr-sig"><span>Area scout, {r.region} region</span><span>Cross-check: {r.consensus}</span></footer>
      </article>
      <aside>
        <div className="sr-card"><h4>At a glance</h4>
          <div className="sr-kv">
            <span>Board grade</span><span>{r.board}</span><span>Projection</span><span>{p.proj}</span>
            <span>Year 1</span><span>{r.roles.y1}</span><span>Year 3</span><span>{r.roles.y3}</span>
            <span>How sure</span><span title={sureWord}><span className="sr-sure">{[1, 2, 3].map(i => <i key={i} className={i <= r.sure ? 'on' : ''} />)}</span></span>
            <span>Stock</span><span>{r.trend}</span>
          </div>
          <div className="sr-tags">{p.tags.map(id => <Tag key={id} id={id} cls={cls} />)}</div>
        </div>
        {p.fits.length > 0 && (
          <div className="sr-card"><h4>Best landing spots</h4>
            {p.fits.slice(0, 4).map(([t, , slot]) => { const n = needOf(t); return (
              <div key={t} className="sr-line"><Logo team={t} size={30} /><span><b>{t}</b><small>{n?.why[0]}</small></span><span className="sr-r"><NeedTag label={n?.label} /><small>Pick {slot}</small></span></div>) })}
          </div>
        )}
        {p.ceil && (
          <div className="sr-card"><h4>League comparisons</h4>
            {([['Ceiling', p.ceil], ['Floor', p.floor]] as const).map(([k, cmp]) => cmp && (
              <div key={k} className="sr-comp"><Logo team={cmp[1]} size={34} /><span><span className="label">{k}</span><b>{cmp[0]}</b><small>{cmp[2]} · {cmp[1]}</small></span></div>))}
          </div>
        )}
        {p.comps.length > 0 && (
          <div className="sr-card"><h4>Plays a lot like</h4>
            {p.comps.map(id => byId.get(id)).filter((q): q is Prospect => !!q).map(q => (
              <div key={q.id} className="sr-line rk"><span className="sr-rk display">{q.rank}</span><span><button type="button" className="sr-link" onClick={() => onOpen(q.id)}>{q.name}</button><small>{q.posLabel} · {q.school}</small></span><small>{q.proj}</small></div>))}
            <button type="button" className="sr-star" style={{ marginTop: 8 }} onClick={() => onCompare(p.id, p.comps[0])}>Compare side by side →</button>
          </div>
        )}
      </aside>
    </div>
  )
}

/** A scouting tag, colored by kind. Hover for what it means. */
export function Tag({ id, cls }: { id: string; cls: DraftClass }) {
  const t = cls.meta.tags[id]
  return t ? <span className={`sr-tag ${t[1]}`} title={t[2]}>{t[0]}</span> : null
}

// ---------- combine and college ----------
type Col = [string, string | ((s: Season) => string | number)]
const per = (a: number | null | undefined, b: number | null | undefined) => ((a ?? 0) / Math.max(1, b ?? 0)).toFixed(1)
const STAT: Record<string, Col[]> = {
  QB: [['Cmp', 'cmp'], ['Att', 'att'], ['Pct', s => (100 * (s.cmp ?? 0) / Math.max(1, s.att ?? 0)).toFixed(1)], ['Yds', 'yds'], ['Y/A', s => per(s.yds, s.att)], ['TD', 'td'], ['Int', 'int'], ['Rush yds', 'ryds'], ['Rush TD', 'rtd']],
  HB: [['Att', 'att'], ['Yds', 'yds'], ['Avg', s => per(s.yds, s.att)], ['TD', 'td'], ['Long', 'long'], ['Rec', 'rec'], ['Rec yds', 'ryds'], ['Fum', 'fum']],
  WR: [['Rec', 'rec'], ['Yds', 'yds'], ['Avg', s => per(s.yds, s.rec)], ['TD', 'td'], ['Long', 'long'], ['Drops', 'drops']],
  OT: [['Snaps', 'snaps'], ['Sacks allowed', 'sacks'], ['Pressures', 'pressures'], ['Pancakes', 'pancakes'], ['Penalties', 'pen']],
  DE: [['Tkl', 'tkl'], ['TFL', 'tfl'], ['Sacks', 'sacks'], ['QB hits', 'qbh'], ['FF', 'ff'], ['PD', 'pd']],
  LB: [['Tkl', 'tkl'], ['TFL', 'tfl'], ['Sacks', 'sacks'], ['Int', 'int'], ['PD', 'pd'], ['FF', 'ff']],
  CB: [['Tkl', 'tkl'], ['Int', 'int'], ['PD', 'pd'], ['Targets', 'targets'], ['Allowed', 'allowed'], ['Comp %', s => (s.targets ? `${Math.round(100 * (s.allowed ?? 0) / s.targets)}%` : '—')]],
  S: [['Tkl', 'tkl'], ['Int', 'int'], ['PD', 'pd'], ['TFL', 'tfl'], ['FF', 'ff']],
  K: [['FGM', 'fgm'], ['FGA', 'fga'], ['Pct', s => (100 * (s.fgm ?? 0) / Math.max(1, s.fga ?? 0)).toFixed(1)], ['Long', 'long'], ['XPM', 'xpm'], ['XPA', 'xpa']],
  P: [['Punts', 'punts'], ['Avg', s => (s.avg ?? 0).toFixed(1)], ['Inside 20', 'in20'], ['Long', 'long'], ['TB', 'tb']], LS: [['Snaps', 'snaps'], ['Bad snaps', 'bad'], ['Tkl', 'tkl']],
}
STAT.FB = STAT.HB; STAT.TE = STAT.WR; STAT.IOL = STAT.OT; STAT.DT = STAT.DE
type Drill = 'forty' | 'split' | 'vert' | 'broad' | 'bench' | 'cone' | 'shuttle'
export const COMBINE: [string, Drill, (v: number) => string, boolean][] = [
  ['40-yard dash', 'forty', v => `${v.toFixed(2)}s`, true], ['10-yard split', 'split', v => `${v.toFixed(2)}s`, true], ['Vertical jump', 'vert', v => `${v.toFixed(1)}"`, false],
  ['Broad jump', 'broad', v => `${Math.floor(v / 12)}'${v % 12}"`, false], ['Bench press', 'bench', v => `${v} reps`, false], ['3-cone drill', 'cone', v => `${v.toFixed(2)}s`, true], ['20-yard shuttle', 'shuttle', v => `${v.toFixed(2)}s`, true]]
function pctile(p: Prospect, k: Drill, low: boolean, all: Prospect[]) {
  const v = p.combine[k]
  if (v === null || v === undefined) return 0
  const vals = all.filter(q => q.fam === p.fam).map(q => q.combine[k]).filter((x): x is number => x !== null && x !== undefined)
  const better = vals.filter(x => (low ? x > v : x < v)).length, same = vals.filter(x => x === v).length
  return Math.max(2, Math.min(99, Math.round(100 * (better + same / 2) / Math.max(1, vals.length))))
}

function Measurables({ p, r, cls, byId, onOpen }: { p: Prospect; r?: Report; cls: DraftClass; byId: Map<string, Prospect>; onOpen: (id: string) => void }) {
  const cols = STAT[p.fam] ?? [], car = p.career
  const tot: Season = { year: 0, gp: 0, gs: 0 }
  for (const s of car) for (const [k, v] of Object.entries(s)) if (typeof v === 'number' && k !== 'year') tot[k] = (tot[k] ?? 0) + v
  tot.long = Math.max(0, ...car.map(s => s.long ?? 0))
  if (p.fam === 'P') tot.avg = car.reduce((a, s) => a + (s.avg ?? 0) * (s.punts ?? 0), 0) / Math.max(1, tot.punts ?? 0)
  const cell = (s: Season, c: Col) => (typeof c[1] === 'function' ? c[1](s) : s[c[1]] ?? '—')
  const best = car.reduce((b, s) => ((s.yds ?? s.tkl ?? 0) > (b.yds ?? b.tkl ?? 0) ? s : b), car[0])
  return (
    <>
      <div className="sr-grid2">
        <div className="sr-card"><h4>Combine · against the {p.posLabel}s in this class</h4>
          <table className="sr-t"><tbody>
            {COMBINE.filter(c => p.combine[c[1]] !== null && p.combine[c[1]] !== undefined).map(([l, k, f, low]) => { const pc = pctile(p, k, low, cls.prospects); return (
              <tr key={k}><td>{l}</td><td className="num"><b>{f(p.combine[k] as number)}</b></td><td style={{ width: '42%' }}><div className="sr-bar" title={`Better than ${pc}% of the class's ${p.posLabel}s`}><i style={{ width: `${pc}%` }} /></div></td><td className="muted" style={{ width: 92 }}>{r?.comb[k]?.[0]}</td></tr>) })}
          </tbody></table>
        </div>
        <div className="sr-card"><h4>{p.school} · {p.conf}</h4>
          <div className="sr-kv"><span>Class</span><span>{p.cls}</span><span>Hometown</span><span>{p.home}</span><span>Seasons</span><span>{car.length}</span><span>Starts</span><span>{tot.gs}</span></div>
          <h4 style={{ marginTop: 14 }}>Honors</h4>
          {p.awards.length ? <ul className="sr-ul">{p.awards.map(a => <li key={a}>{a}</li>)}</ul> : <p className="muted" style={{ margin: 0 }}>No major honors.</p>}
        </div>
      </div>
      <div className="sr-card"><h4>College career</h4>
        <div style={{ overflowX: 'auto' }}><table className="sr-t">
          <thead><tr><th>Season</th><th>GP</th><th>GS</th>{cols.map(c => <th key={c[0]}>{c[0]}</th>)}</tr></thead>
          <tbody>
            {car.map(s => <tr key={s.year} className={s === best && car.length > 1 ? 'best' : undefined}><td>{s.year}</td><td>{s.gp}</td><td>{s.gs}</td>{cols.map(c => <td key={c[0]}>{cell(s, c)}</td>)}</tr>)}
            <tr className="tot"><td>Career</td><td>{tot.gp}</td><td>{tot.gs}</td>{cols.map(c => <td key={c[0]}>{cell(tot, c)}</td>)}</tr>
          </tbody>
        </table></div>
        <p className="muted sr-note">College careers are written for the site; they aren’t in Madden.</p>
      </div>
      <div className="sr-grid2">
        <div className="sr-card"><h4>College teammates now in the league</h4>
          {p.pros.length ? p.pros.map(([i, yrs]) => { const L = cls.meta.league[i]; return <div key={i} className="sr-line"><Logo team={L[1]} size={28} /><span><b>{L[0]}</b><small>{L[2]} · {L[1]} · {L[3]}</small></span><small>{yrs}</small></div> }) : <p className="muted" style={{ margin: 0 }}>None.</p>}
        </div>
        <div className="sr-card"><h4>Teammates also in this class</h4>
          {p.mates.map(id => byId.get(id)).filter((m): m is Prospect => !!m).map(m => (
            <div key={m.id} className="sr-line rk"><span className="sr-rk display">{m.rank}</span><span><button type="button" className="sr-link" onClick={() => onOpen(m.id)}>{m.name}</button><small>{m.posLabel}</small></span><small>{m.proj}</small></div>))}
          {!p.mates.length && <p className="muted" style={{ margin: 0 }}>None.</p>}
        </div>
      </div>
    </>
  )
}

// ---------- fit ----------
function Fit({ p, r, cls, draft }: { p: Prospect; r: Report; cls: DraftClass; draft: LiveDraft | null }) {
  const order = draft?.slots.map(s => [s.slot, s.round, s.team] as [number, number, string]) ?? cls.meta.order
  const firstPick = (t: string) => order.find(o => o[2] === t)?.[0] ?? 999
  const needOf = (t: string) => cls.teams.find(x => x.team === t)?.needs.find(n => n.group === p.group)
  const rankOf = (l: string) => ['Big need', 'Need', 'Some need'].indexOf(l)
  const who = p.group ? cls.teams.map(t => ({ t: t.team, n: needOf(t.team) })).filter(x => x.n && x.n.label !== 'Set').sort((a, b) => rankOf(a.n!.label) - rankOf(b.n!.label) || firstPick(a.t) - firstPick(b.t)) : []
  return (
    <div className="sr-grid2">
      <div>
        <div className="sr-card"><h4>Best team fits</h4>
          {p.fits.length ? p.fits.map(([t, , slot]) => { const n = needOf(t); const used = !!draft?.picks.some(x => x.slot === slot); return (
            <div key={t} className="sr-line big"><Logo team={t} size={38} /><span><b>{t}</b> <NeedTag label={n?.label}>{n?.label} at {p.group}</NeedTag>
              <small>{n?.why.join(' · ')}{n?.starters.length ? ` · Starting now: ${n.starters.map(s => s[0]).join(', ')}` : ''}</small></span>
              <span className="sr-r"><small>{used ? 'Pick used' : 'Picks at'}</small><b>No. {slot}</b></span></div>) })
            : <p className="muted">No team both needs a {p.posLabel} and picks near where he projects.</p>}
        </div>
        <div className="sr-card"><h4>His role</h4>
          <div className="sr-kv"><span>Year 1</span><span>{r.roles.y1}</span><span>Year 3</span><span>{r.roles.y3}</span></div>
          <h4 style={{ marginTop: 14 }}>Development plan</h4><ul className="sr-ul">{r.develop.map(x => <li key={x}>{x}</li>)}</ul>
        </div>
        <div className="sr-card"><h4>Scheme fit</h4>
          {r.schemes.map(([s, w]) => <div key={s} className="sr-cline"><span>{s}</span><b className={w === 'Ideal' ? 'good' : w === 'Square peg' ? 'bad' : 'muted'}>{w}</b></div>)}
        </div>
      </div>
      <div className="sr-card"><h4>Every team that needs {p.group ?? p.posLabel} help</h4>
        {who.map(x => <div key={x.t} className="sr-line"><Logo team={x.t} size={28} /><span><b>{x.t}</b><small>{x.n!.why[0]}</small></span><span className="sr-r"><NeedTag label={x.n!.label} /><small>First pick No. {firstPick(x.t)}</small></span></div>)}
        {!who.length && <p className="muted">Nobody.</p>}
      </div>
    </div>
  )
}

// ---------- the scouting room ----------
function Room({ r }: { r: Report }) {
  const mv = (m: number) => (m > 0 ? <span className="sr-mv good">▲</span> : m < 0 ? <span className="sr-mv bad">▼</span> : <span className="sr-mv muted">•</span>)
  return (
    <div className="sr-grid2">
      <div>
        <div className="sr-card"><h4>What the league’s scouts say · {r.consensus}</h4>
          {r.room.map(([t, op, why]) => <div key={t} className="sr-line"><Logo team={t} size={28} /><span><b>{t}</b><small>{why}</small></span><span className="sr-op">{op}</span></div>)}
        </div>
        <div className="sr-card"><h4>Overheard</h4>
          {r.quotes.map(([q, t, who]) => <div key={q} className="sr-quote"><p>“{q}”</p><small><Logo team={t} size={18} /> {who}, {t}</small></div>)}
        </div>
      </div>
      <div>
        <div className="sr-card"><h4>Stock through the process · {r.trend}</h4>
          {r.stock.map(([ph, m, note]) => <div key={ph} className="sr-tl"><span className="label">{ph}</span>{mv(m)}<span>{note}</span></div>)}
        </div>
        <div className="sr-card"><h4>Tape notes</h4>
          <div className="sr-notes">
            <span>Best game</span><span>vs {r.film.best.opp} ({r.film.best.year}): {r.film.best.note}</span>
            <span>Toughest game</span><span>vs {r.film.worst.opp} ({r.film.worst.year}): {r.film.worst.note}</span>
            <span>Signature play</span><span>{r.film.signature}</span>
          </div>
          <p className="muted sr-note">Quotes, interviews, medicals, stock moves and tape notes are written for the site.</p>
        </div>
      </div>
    </div>
  )
}
