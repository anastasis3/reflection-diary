/** The diary's entry point: the styles, the shared state, the app. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DiaryProvider } from './state/DiaryContext.tsx';
import App from './App.jsx';
import './styles/base.css';
import './styles/theme.css';
import './styles/components.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <DiaryProvider>
      <App />
    </DiaryProvider>
  </StrictMode>,
);
