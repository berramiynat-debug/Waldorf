import { Link } from 'react-router-dom'
import { PageShell } from '../../ui/index.jsx'
import { ClothCanvas } from '../material/ClothCanvas.jsx'
import { Drape } from '../material/Drape.jsx'
import { fiberCloth } from '../material/fiberCloth.js'
import { houseCloth } from './houseCloth.js'
import './entrance.css'

const groups = [
  ['Find', 'linen', [['/library', 'Library', 'Fibers, structures and museum fragments'], ['/discovery', 'Discovery', 'Match your blend to archived garments']]],
  ['Make', 'lyocell', [['/fabric', 'Fabric', 'Blend, pattern and weave on one bench'], ['/perfume', 'Fragrance', 'Build a note pyramid for a look']]],
  ['Check', 'wool', [['/forensics', 'Forensics', 'Review defects and score a roll'], ['/climate', 'Climate', 'Test a fabric against the forecast']]],
  ['Wear', 'viscose', [['/wardrobe', 'Wardrobe', 'Every design and its revisions'], ['/runway', 'Runway', 'Show a look or a collection']]],
].map(([name, fiber, rooms]) => ({ name, rooms, cloth: fiberCloth(fiber) }))

export default function Maison() {
  return <PageShell className="maison">
    <header className="maison-cloth">
      <Drape lively spec={houseCloth} />
      <div className="maison-label cloth-label">
        <h1>A textile house you can work in</h1>
        <p>Blend fibers, draw the weave, check the cloth for defects and keep every version in your wardrobe.</p>
        <div className="actions"><Link className="button button-primary" to="/fabric">Start a fabric</Link>
          <Link className="button button-text" to="/library">Browse the library</Link></div>
      </div>
    </header>
    <div className="maison-groups">{groups.map(({ name, cloth, rooms }) => <section key={name} aria-labelledby={'maison-' + name}>
      <ClothCanvas spec={cloth} width={84} height={104} repeat={96} thread={5} pinked className="cloth-swatch" />
      <div>
        <h2 id={'maison-' + name}>{name}</h2>
        <ul>{rooms.map(([to, room, text]) => <li key={to}><Link to={to}>{room}</Link><p className="muted">{text}</p></li>)}</ul>
      </div>
    </section>)}</div>
  </PageShell>
}
