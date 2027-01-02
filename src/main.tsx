import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tw.css';
import './styles/app.css';
import './styles/ios.css';
import './styles/clean-ui.css';
import { installIosShell } from './lib/ios';
import App from './App';

installIosShell();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
