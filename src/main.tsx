import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tw.css';
import './styles/app.css';
import './styles/liquidGlass.css';
import './styles/liquid-app.css';
import { GlassSurfaceProvider } from '@/components/liquid-glass/glass-surface';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GlassSurfaceProvider surface="liquid">
      <App />
    </GlassSurfaceProvider>
  </React.StrictMode>
);
