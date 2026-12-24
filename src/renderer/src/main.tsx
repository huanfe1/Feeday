import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import { applyFonts } from './lib/fonts';

import './styles/index.css';

applyFonts();

if (import.meta.env.DEV) {
    import('react-scan').then(({ scan }) => {
        scan({ enabled: false, log: false, showToolbar: true });
    });
}

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
