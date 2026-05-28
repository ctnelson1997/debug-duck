import { useQuery } from '@tanstack/react-query';
import { ClassCard } from '../components/ClassCard';
import { Layout } from '../components/Layout';
import { NewClassForm } from '../components/NewClassForm';
import { portalApi } from '../api/portalClient';
import { useCurrentTeacher } from '../hooks/useCurrentTeacher';

export function Dashboard() {
  const { data: teacher } = useCurrentTeacher();
  const classes = useQuery({
    queryKey: ['portal', 'classes'],
    queryFn: () => portalApi.listClasses().then((r) => r.classes),
  });

  if (!teacher) return null;

  return (
    <Layout>
      <div>
        <h1 className="text-2xl font-semibold">Welcome{teacher.name ? `, ${teacher.name}` : ''}.</h1>
        <p className="mt-2 text-sm text-zinc-600">
          You're signed in as <span className="font-mono">{teacher.email}</span>.
        </p>

        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Your classes</h2>
            {classes.data && classes.data.length > 0 && (
              <span className="text-xs text-zinc-500">{classes.data.length} total</span>
            )}
          </div>

          {classes.isLoading && <p className="text-sm text-zinc-500">Loading classes…</p>}
          {classes.isError && (
            <p className="text-sm text-rose-700">Couldn't load classes. Try refreshing.</p>
          )}

          {classes.data && classes.data.length === 0 && (
            <div className="mb-3 rounded-lg border border-zinc-200 bg-white p-6 text-sm text-zinc-600">
              No classes yet. Create your first one below — you'll get a code to share with students.
            </div>
          )}

          {classes.data && classes.data.length > 0 && (
            <div className="mb-3 grid gap-3">
              {classes.data.map((c) => (
                <ClassCard key={c.id} klass={c} />
              ))}
            </div>
          )}

          <NewClassForm />
        </section>
      </div>
    </Layout>
  );
}
