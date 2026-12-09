import { State } from '../state';
import { showPanel } from '../webview';
import { confirm } from '../util';

export async function openPages(st: State, project: string) {
  const acc = await st.account();
  const base = `/accounts/${acc.id}/pages/projects/${encodeURIComponent(project)}`;
  showPanel(st, 'pages:' + project, `Pages · ${project}`, 'pages.js', { project }, {
    load: async () => {
      const p = await st.api.req<any>('GET', base);
      const deps = await st.api.req<any[]>('GET', `${base}/deployments`, { query: { per_page: 25 } });
      let domains: any[] = []; try { domains = await st.api.req<any[]>('GET', `${base}/domains`); } catch { /* ignore */ }
      const envOf = (e: string) => Object.entries(p.deployment_configs?.[e]?.env_vars ?? {}).map(([k, v]: any) => ({ key: k, type: v?.type, value: v?.type === 'secret_text' ? '(secret)' : v?.value }));
      return {
        info: { name: p.name, subdomain: p.subdomain, production_branch: p.production_branch, source: p.source?.config ? `${p.source.type}: ${p.source.config.owner}/${p.source.config.repo_name}` : 'Direct upload (no Git)', created: p.created_on, build: p.build_config },
        deployments: deps.map(d => ({ id: d.id, env: d.environment, url: d.url, status: d.latest_stage?.name + ' · ' + d.latest_stage?.status, stage: d.latest_stage?.status, created: d.created_on, branch: d.deployment_trigger?.metadata?.branch, commit: d.deployment_trigger?.metadata?.commit_message })),
        domains: domains.map(d => ({ name: d.name, status: d.status })),
        env: { production: envOf('production'), preview: envOf('preview') },
      };
    },
    newDeployment: async () => {
      if (!(await confirm('Trigger deployment', `Start a new production deployment of "${project}" from its connected Git branch.\nOnly works for Git-connected projects (Direct Upload projects deploy via wrangler).`, 'Deploy'))) return { cancelled: true };
      const d = await st.api.req<any>('POST', `${base}/deployments`); st.log('pages.deploy', project, true, d.id); return { ok: true };
    },
    retry: async ({ id }: any) => { if (!(await confirm('Retry deployment', `Retry deployment ${id}?`, 'Retry'))) return { cancelled: true }; await st.api.req('POST', `${base}/deployments/${id}/retry`); st.log('pages.retry', project, true, id); return { ok: true }; },
    rollback: async ({ id }: any) => { if (!(await confirm('Roll back production', `Make deployment ${id} the live production deployment of "${project}"?`, 'Roll back'))) return { cancelled: true }; await st.api.req('POST', `${base}/deployments/${id}/rollback`); st.log('pages.rollback', project, true, id); return { ok: true }; },
    removeDeployment: async ({ id }: any) => { if (!(await confirm('Delete deployment', `Delete deployment ${id}? Production deployments that are live cannot be deleted.`, 'Delete'))) return { cancelled: true }; await st.api.req('DELETE', `${base}/deployments/${id}`); st.log('pages.delete-deployment', project, true, id); return { ok: true }; },
    logs: async ({ id }: any) => { const r = await st.api.req<any>('GET', `${base}/deployments/${id}/history/logs`); return (r.data ?? []).map((l: any) => `${l.ts ?? ''}  ${l.line}`).join('\n') || '(no logs)'; },
    setEnv: async ({ env, key, value, secret }: any) => {
      const v = secret ? { type: 'secret_text', value } : { type: 'plain_text', value };
      await st.api.req('PATCH', base, { body: { deployment_configs: { [env]: { env_vars: { [key]: v } } } } }); st.log('pages.env', `${project}/${env}/${key}`); return { ok: true };
    },
    delEnv: async ({ env, key }: any) => {
      if (!(await confirm('Delete variable', `Remove ${key} from ${env}?`, 'Delete'))) return { cancelled: true };
      await st.api.req('PATCH', base, { body: { deployment_configs: { [env]: { env_vars: { [key]: null } } } } }); st.log('pages.env-delete', `${project}/${env}/${key}`); return { ok: true };
    },
    addDomain: async ({ name }: any) => { await st.api.req('POST', `${base}/domains`, { body: { name } }); st.log('pages.domain', project, true, name); return { ok: true }; },
    delDomain: async ({ name }: any) => { if (!(await confirm('Remove custom domain', `Remove ${name} from ${project}?`, 'Remove'))) return { cancelled: true }; await st.api.req('DELETE', `${base}/domains/${encodeURIComponent(name)}`); st.log('pages.domain-delete', project, true, name); return { ok: true }; },
  });
}
