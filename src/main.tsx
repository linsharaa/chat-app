import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tw.css';
import './styles/app.css';
import './styles/liquidGlass.css';
import './styles/liquid-app.css';
import './styles/ios.css';
import { GlassSurfaceProvider } from '@/components/liquid-glass/glass-surface';
import { installIosShell } from './lib/ios';
import App from './App';

installIosShell();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GlassSurfaceProvider surface="liquid">
      <App />
    </GlassSurfaceProvider>
  </React.StrictMode>
);
