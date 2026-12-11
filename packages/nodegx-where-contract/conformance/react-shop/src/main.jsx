/*! The Vite React shop (phase 137 STK S2 conformance sender, not NodeGX). MIT License. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import where from '@nodegx/where-contract/browser/nodegx-where.js';

import { App } from './App.jsx';

const cfg = window.SHOP || {};
// The two lines a React app adds: start it, and send where.headers() with its own calls (App.jsx).
where.start({ backend: cfg.backend, appId: cfg.appId, storage: cfg.storage });

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App where={where} cfg={cfg} />
    </BrowserRouter>
  </StrictMode>
);
