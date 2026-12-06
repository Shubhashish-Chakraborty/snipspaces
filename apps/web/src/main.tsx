import './lib/zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TooltipProvider } from './components/ui/Tooltip';
import './stores/theme'; // applies the stored theme before first paint of React content
import './styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <TooltipProvider delayDuration={500}>
        <App />
      </TooltipProvider>
    </ErrorBoundary>
  </StrictMode>,
);
