import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link, RouterProvider, createBrowserRouter } from 'react-router-dom';
import { LibraryPage } from './pages/LibraryPage';
import { EditorPage } from './pages/EditorPage';
import { BrandMark } from './components/BrandMark';
import { Icon } from './components/Icon';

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
    return (
      <div className="problem-page">
        <div className="problem-card">
          <BrandMark size={46} />
          <p className="eyebrow">UNEXPECTED ERROR</p>
          <h1>Something went wrong in the interface</h1>
          <p>
            Your saved trees are safe on the server. Reload Rootline to continue — any edits that had not been saved
            yet may need to be entered again.
          </p>
          <div className="problem-actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              <Icon name="refresh" size={18} /> Reload Rootline
            </button>
            <a href="/" className="btn btn-soft">
              <Icon name="arrowLeft" size={18} /> Back to projects
            </a>
          </div>
        </div>
      </div>
    );
  }
}

function NotFoundPage() {
  return (
    <div className="problem-page">
      <div className="problem-card">
        <BrandMark size={46} />
        <p className="eyebrow">404 · PAGE NOT FOUND</p>
        <h1>This branch doesn’t lead anywhere</h1>
        <p>The page may have moved, or the link is incomplete. Your family archives are waiting in the library.</p>
        <div className="problem-actions">
          <Link to="/" className="btn btn-primary">
            <Icon name="folder" size={18} /> Go to my projects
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
