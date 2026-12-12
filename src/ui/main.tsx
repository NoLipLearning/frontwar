import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './fonts';
import './style.css';
import './hud.css';
import './screens.css';
import './skin.css';
import { MOD_TEXT } from '../game/setup';
import { LANGUAGES } from './lang/language';

// Words from mods count as English: a translation still wins where it has the key.
Object.assign(LANGUAGES.en!.text, MOD_TEXT);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
