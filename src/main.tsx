import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { createAuthorizedFetch } from './core/apiAuthFetch.ts';
import { auth } from './core/firebase.ts';
import './index.css';

// Every same-origin /api/* call carries the signed-in user's Firebase ID token; the BFF verifies it.
window.fetch = createAuthorizedFetch(
  window.fetch.bind(window),
  async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
  window.location.origin
);

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
