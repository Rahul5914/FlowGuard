import { useEffect, useRef } from 'react';

import { PlanStrip } from '../components/PlanStrip.tsx';
import { Link } from '../lib/router.tsx';
import { findProject } from '../lib/storage.ts';

export function ProjectDetail({ id }: { id: string }) {
  const project = findProject(id);
  const justSaved = (window.history.state as { justSaved?: boolean } | null)?.justSaved === true;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [id]);

  if (!project) {
    return (
      <section className="narrow">
        <h1 tabIndex={-1} ref={headingRef}>
          Project not found
        </h1>
        <p className="lede">This project is not stored in this browser. It may have been removed when the demo data was reset.</p>
        <p className="actions">
          <Link className="button button--primary" href="/projects/new">
            New project
          </Link>
          <Link className="button" href="/">
            All projects
          </Link>
        </p>
      </section>
    );
  }

  return (
    <section className="narrow">
      <h1 tabIndex={-1} ref={headingRef}>
        {justSaved ? 'Project saved' : project.name}
      </h1>
      <p className="lede" role={justSaved ? 'status' : undefined}>
        {justSaved
          ? `${project.name} is stored in this browser, and ${project.teammateEmail} is lined up as a pending teammate.`
          : 'Stored in this browser.'}
      </p>
      <PlanStrip {...project} state="saved" />
      <p className="fineprint">No invitation was sent. TaskPilot is a demo that keeps made-up data on this device only.</p>
      <p className="actions">
        <Link className="button button--primary" href="/projects/new">
          Create another project
        </Link>
        <Link className="button" href="/">
          All projects
        </Link>
      </p>
    </section>
  );
}
