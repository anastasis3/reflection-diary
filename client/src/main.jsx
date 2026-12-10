/** The diary's entry point: the styles, the display settings, the shared state, the app. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DiaryProvider } from './state/DiaryContext.tsx';
import App from './App.jsx';
import './styles/base.css';
import './styles/theme.css';
import './styles/components.css';
import './styles/adaptive.css';
import './styles/light.css';
import { applyDisplay, followSystemTheme } from './lib/display.ts';
import { followDevice } from './lib/device.ts';

applyDisplay();
followSystemTheme();
followDevice();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <DiaryProvider>
      <App />
    </DiaryProvider>
  </StrictMode>,
);
