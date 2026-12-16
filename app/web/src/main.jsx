import '@fontsource/figtree/400.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/800.css';
import { createRoot } from 'react-dom/client';
import Admin from './Admin.jsx';
import Kiosk from './Kiosk.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(location.pathname.startsWith('/admin') ? <Admin /> : <Kiosk />);
