import { useState } from 'react';

import { ProjectDetail } from './features/ProjectDetail.tsx';
import { ProjectForm } from './features/ProjectForm.tsx';
import { ProjectList } from './features/ProjectList.tsx';
import { Link, navigate, usePath } from './lib/router.tsx';
import { resetDemoData } from './lib/storage.ts';

function Page({ path, resetCount }: { path: string; resetCount: number }) {
  if (path === '/') return <ProjectList key={resetCount} />;
  if (path === '/projects/new') return <ProjectForm key={resetCount} />;
  const match = /^\/projects\/([\w-]+)$/.exec(path);
  if (match?.[1]) return <ProjectDetail id={match[1]} />;
  return (
    <section className="narrow">
      <h1>Page not found</h1>
      <p className="lede">There is nothing at this address.</p>
      <p className="actions">
        <Link className="button button--primary" href="/">
          All projects
        </Link>
      </p>
    </section>
  );
}

export function App() {
  const path = usePath();
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetCount, setResetCount] = useState(0);
  const [resetDone, setResetDone] = useState(false);

  const reset = (): void => {
    resetDemoData();
    setConfirmingReset(false);
    setResetDone(true);
    setResetCount((count) => count + 1);
    navigate('/');
  };

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <Link className="brand" href="/" aria-label="TaskPilot, all projects">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="currentColor" />
            <path d="M7 17l18-9-7 17-3-7z" fill="#f6b93b" />
          </svg>
          <span>TaskPilot</span>
        </Link>
        <nav aria-label="Main">
          <Link href="/" aria-current={path === '/' ? 'page' : undefined}>
            Projects
          </Link>
          <Link href="/projects/new" aria-current={path === '/projects/new' ? 'page' : undefined}>
            New project
          </Link>
        </nav>
      </header>

      <main id="main">
        <Page path={path} resetCount={resetCount} />
      </main>

      <footer className="footer">
        <p>Demo app with made-up data. Everything stays in this browser.</p>
        {confirmingReset ? (
          <p className="footer__confirm" role="group" aria-label="Confirm reset">
            <span>Remove all saved projects and the draft?</span>
            <button type="button" className="button button--danger" onClick={reset}>
              Yes, reset
            </button>
            <button type="button" className="button" onClick={() => setConfirmingReset(false)}>
              Keep my data
            </button>
          </p>
        ) : (
          <p>
            <button
              type="button"
              className="linkbutton"
              onClick={() => {
                setResetDone(false);
                setConfirmingReset(true);
              }}
            >
              Reset demo data
            </button>
            <span role="status" className="footer__status">
              {resetDone ? 'Demo data was reset.' : ''}
            </span>
          </p>
        )}
      </footer>
    </>
  );
}
