import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { bootFailed, bootStep } from './boot';
import { GameBoundary } from './Crash';
import './fonts';
import './style.css';
import './hud.css';
import './screens.css';
import './skin.css';
import { MOD_TEXT } from '../game/setup';
import { LANGUAGES } from './lang/language';

// Words from mods count as English: a translation still wins where it has the key.
Object.assign(LANGUAGES.en!.text, MOD_TEXT);

// The loading screen has said why the game cannot run here (no WebGL 2, say): there is nothing to start.
if (!bootFailed()) {
  bootStep('code');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <GameBoundary>
        <App />
      </GameBoundary>
    </StrictMode>,
  );
}
