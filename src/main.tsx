import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom';
import { db, ShelfDb } from './db';
import { Scope } from './scope';
import App from './App';
import './index.css';

if (import.meta.env.DEV) {
  import('./search/searchHarness');
}

// Each pending operation retains its original database, even after navigation.
const other = new ShelfDb(!db.sample);
function Web() {
  const go = useNavigate();
  const sample = new URLSearchParams(useLocation().search).get('library') !== 'private';
  const library = sample === db.sample ? db : other;
  return <Scope.Provider value={{ db: library, go }}><App key={library.name} /></Scope.Provider>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Web />
    </BrowserRouter>
  </React.StrictMode>
);
