import { Link } from 'react-router-dom'
import { PageShell } from '../../ui/index.jsx'

export default function Maison() {
  return <PageShell>
    <div className="hero">
      <header className="hero-copy">
        <h1>Waldorf</h1>
        <p>Explore real textiles, trace their sources, and build a collection from your own designs.</p>
        <div className="actions"><Link className="button button-quiet" to="/library">Explore the library</Link>
          <Link className="button button-quiet" to="/wardrobe">Open the wardrobe</Link></div>
      </header>
      <div className="hero-art" aria-hidden="true"><span className="hero-monogram">W</span></div>
    </div>
  </PageShell>
}
