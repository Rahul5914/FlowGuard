import { formatDueDate } from '../lib/format.ts';
import { Link } from '../lib/router.tsx';
import { listProjects } from '../lib/storage.ts';

export function ProjectList() {
  const projects = listProjects();
  return (
    <section className="narrow">
      <div className="heading-row">
        <h1>Projects</h1>
        {projects.length > 0 && (
          <Link className="button button--primary" href="/projects/new">
            New project
          </Link>
        )}
      </div>

      {projects.length === 0 ? (
        <div className="empty">
          <p className="empty__title">No projects yet</p>
          <p>Create one to see it here, with its due date and the teammate you lined up.</p>
          <Link className="button button--primary" href="/projects/new">
            New project
          </Link>
        </div>
      ) : (
        <ul className="projects">
          {projects.map((project) => (
            <li key={project.id}>
              <Link className="projects__link" href={`/projects/${project.id}`}>
                <span className="projects__name">{project.name}</span>
                <span className="projects__meta">
                  Due <time dateTime={project.dueDate}>{formatDueDate(project.dueDate)}</time>
                </span>
                <span className="projects__meta projects__email">{project.teammateEmail}</span>
                <span className="badge badge--pending">Invite pending</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
