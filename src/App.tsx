import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link, RouterProvider, createBrowserRouter } from 'react-router-dom';
import { LibraryPage } from './pages/LibraryPage';
import { EditorPage } from './pages/EditorPage';
import { BrandMark } from './components/BrandMark';
import { Icon } from './components/Icon';
import { useI18n } from './lib/locale';

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[rootline] Unexpected interface error:', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return <ErrorFallback />;
  }
}

function ErrorFallback() {
  const { t } = useI18n();
  return (
    <div className="problem-page">
      <div className="problem-card">
        <BrandMark size={46} />
        <p className="eyebrow">{t('app.errorEyebrow')}</p>
        <h1>{t('app.errorTitle')}</h1>
        <p>{t('app.errorBody')}</p>
        <div className="problem-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            <Icon name="refresh" size={18} /> {t('app.errorReload')}
          </button>
          <a href="/" className="btn btn-soft">
            <Icon name="arrowLeft" size={18} /> {t('app.errorBack')}
          </a>
        </div>
      </div>
    </div>
  );
}

function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="problem-page">
      <div className="problem-card">
        <BrandMark size={46} />
        <p className="eyebrow">{t('app.notFoundEyebrow')}</p>
        <h1>{t('app.notFoundTitle')}</h1>
        <p>{t('app.notFoundBody')}</p>
        <div className="problem-actions">
          <Link to="/" className="btn btn-primary">
            <Icon name="folder" size={18} /> {t('app.notFoundAction')}
          </Link>
        </div>
      </div>
    </div>
  );
}

// A data router enables navigation blockers in the editor, so unsaved keystrokes are
// flushed before the browser Back button, a link, or a swipe can leave the page.
const router = createBrowserRouter([
  { path: '/', element: <LibraryPage /> },
  { path: '/project/:projectId', element: <EditorPage /> },
  { path: '*', element: <NotFoundPage /> },
]);

export default function App() {
  return (
    <AppErrorBoundary>
      <RouterProvider router={router} />
    </AppErrorBoundary>
  );
}
