import { executeJob } from "../../src/jobs/run";
import { secretsEgaux } from "../../src/lib/secret-egal";

// Fonction d'arrière-plan Netlify (suffixe « -background ») : jusqu'à 15 minutes d'exécution.
// Déclenchée par l'application avec le secret partagé JOB_SECRET, comparé en temps constant (secretsEgaux).
export default async function jobsBackground(req: Request) {
  if (!secretsEgaux(req.headers.get("x-job-secret"), process.env.JOB_SECRET)) {
    return new Response("Interdit", { status: 403 });
  }
  const { jobId } = (await req.json()) as { jobId?: string };
  if (jobId) await executeJob(jobId);
}
