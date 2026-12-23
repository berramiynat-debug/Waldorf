import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import '@fontsource-variable/archivo/standard.css'
import './ui/tokens.css'
import { router } from './app/router.jsx'
import { AuthProvider } from './app/AuthProvider.jsx'
import { WorkspaceProvider } from './app/WorkspaceProvider.jsx'

createRoot(document.getElementById('root')).render(
  <AuthProvider><WorkspaceProvider><RouterProvider router={router} /></WorkspaceProvider></AuthProvider>,
)
