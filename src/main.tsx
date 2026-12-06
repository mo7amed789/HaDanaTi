import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './daylight.css';
import { applyDaylightTheme } from './utils/daylight';

applyDaylightTheme();

createRoot(document.getElementById('root')!).render(<App />);
