import { createRoot } from 'react-dom/client'
import './estilos.css'
import App from './App'
import { iniciarNativo } from './lib/nativo'
iniciarNativo()
createRoot(document.getElementById('root')!).render(<App />)
