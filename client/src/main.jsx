import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/600.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/cormorant-garamond/700.css'
import '@fontsource/bodoni-moda/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import './ui/tokens.css'
import { router } from './app/router.jsx'
import { AuthProvider } from './app/AuthProvider.jsx'
import { WorkspaceProvider } from './app/WorkspaceProvider.jsx'

createRoot(document.getElementById('root')).render(
  <AuthProvider><WorkspaceProvider><RouterProvider router={router} /></WorkspaceProvider></AuthProvider>,
)
