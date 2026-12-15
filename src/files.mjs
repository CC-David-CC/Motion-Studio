import { filename, maxBytes, parseProject, serialize } from './project.mjs';

const ext = '.motion.json';
const encoder = new TextEncoder();
const mime = { png:'image/png', jpeg:'image/jpeg', jpg:'image/jpeg', webp:'image/webp' };
export class WorkspaceError extends Error {}

export function workspacePath(input, extensions = [ext]) {
  if (typeof input === 'string') {
    const path = input.replace(/^\//,'');
    if (extensions.some(s => path.toLowerCase().endsWith(s)) && encoder.encode(path).length <= 2048 &&
        path.split('/').every(part => part && part.trim() === part && !part.startsWith('.') &&
          !/[\\%?#\p{Cc}]/u.test(part) && encoder.encode(part).length <= 255)) return path;
  }
  throw new WorkspaceError('Choose a valid filename and folder in My Files.');
}

export function workspace(host, signal) {
  const {storage,ui} = host;
  const session = host.session();
  const owner = storage.workspaceOwner();
  if (session?.public?.kind !== 'registered' || !owner || owner !== session.public.sub)
    throw new WorkspaceError('Sign in to use Motion Studio in WebOS.');
  function check(context) {
    signal.throwIfAborted();
    if (session !== host.session() || storage.workspaceOwner() !== owner ||
        (context && (context.owner !== owner || !context.valid())))
      throw new DOMException('Account changed.', 'AbortError');
  }
  async function open(kind, path) {
    check();
    const isProject = kind === 'project';
    const allowed = isProject ? [ext] : Object.keys(mime).map(s => '.'+s);
    const limit = isProject ? maxBytes : 10*1024*1024;
    const ctx = await storage.workspaceFileContext();
    check(ctx);
    const choice = path ?? await storage.pickWorkspaceFile({extensions:allowed,signal});
    check(ctx);
    if (!choice) return null;
    path = workspacePath(choice,allowed);
    const version = await ctx.files.version(path);
    check(ctx);
    if (version.bytes > limit) throw new WorkspaceError(`Choose a file up to ${limit/1024/1024} MiB.`);
    const file = await ctx.files.read(path);
    check(ctx);
    const {data,sha256,acceptedRevision} = file;
    if (data.byteLength !== version.bytes || data.byteLength > limit ||
        sha256 !== version.sha256 || acceptedRevision !== version.acceptedRevision)
      throw new WorkspaceError('The file changed during opening. Try again.');
    if (isProject) return { project:parseProject(data), binding:{owner,path,sha256,acceptedRevision} };
    return new File([data],path.split('/').at(-1),{type:mime[path.split('.').at(-1).toLowerCase()]});
  }

  async function save(p, binding = null) {
    check();
    const bytes = encoder.encode(serialize(p));
    if (binding && binding.owner !== owner) throw new WorkspaceError('This document belongs to another account.');
    const ctx = await storage.workspaceFileContext();
    check(ctx);
    let path;
    if (binding) path = workspacePath(binding.path);
    else {
      const folder = await storage.pickWorkspaceFile({foldersOnly:true, signal});
      check(ctx);
      if (!folder) return null;
      const name = await ui.prompt('File name', {
        title:'Save project in My Files', value:filename(p,'json'), confirmLabel:'Save',signal,
      });
      check(ctx);
      if (name === null) return null;
      const base = name.trim();
      if (!base || base.includes('/')) throw new WorkspaceError('Enter one filename without folders.');
      path = workspacePath((folder === '/' ? '' : folder + '/') + (base.toLowerCase().endsWith(ext) ? base : base+ext));
    }
    let receipt;
    try {
      receipt = await ctx.files.write(path,bytes,binding?.sha256 ?? null,{
        signal, previousRevision:binding?.acceptedRevision ?? null,
      });
      check(ctx);
    } catch (error) {
      check(ctx);
      if ([404,409,412].includes(error.status)) throw new WorkspaceError(binding
        ? 'File changed or moved. Use Save as to keep both versions, or reopen the saved file.'
        : 'That name is already taken or unavailable. Choose another filename.');
      // A dropped connection can hide a successful commit. Re-read before
      // binding the revision. Never resend an uncertain write automatically.
      if (!error.status || error.status >= 500 || error.status === 408 || error.outcome === 'unknown') {
        try {
          const version = await ctx.files.version(path);
          check(ctx);
          if (version.bytes === bytes.length) {
            const got = await ctx.files.read(path);
            check(ctx);
            if (got.sha256 === version.sha256 && got.acceptedRevision === version.acceptedRevision &&
                got.data.length === bytes.length && bytes.every((n,i) => n === got.data[i])) receipt=got;
          }
        } catch { check(ctx); }
      }
      if (!receipt) throw new WorkspaceError('Save unconfirmed. Keep this draft open or use Save as.');
    }
    if (!receipt?.sha256) throw new WorkspaceError('Missing save receipt. Keep this draft open.');
    return { owner,path,sha256:receipt.sha256,acceptedRevision:receipt.acceptedRevision };
  }
  async function launch() {
    check();
    const target=host.w?.launchContext;
    if (!target) return null;
    if (target.version!==1 || target.storage!=='account' || target.owner!==owner ||
        typeof target.path!=='string' || target.path.startsWith('/') ||
        (target.restore!==true && !/^[0-9a-f]{64}$/.test(target.sha256)))
      throw new WorkspaceError('Choose a project from the current account.');
    const item=await open('project',workspacePath(target.path));
    check();
    if ((target.sha256 && item.binding.sha256!==target.sha256) ||
        (target.acceptedRevision && item.binding.acceptedRevision!==target.acceptedRevision))
      throw new WorkspaceError('The project changed. Choose the current file in My Files.');
    return item;
  }
  function bind(binding) {
    check();
    if (!binding && !host.w?.launchContext) return;
    if (binding && binding.owner!==owner) throw new WorkspaceError('Choose a project from the current account.');
    host.desktop?.updateAccountFileBinding?.(host.w,binding || {owner,path:null,sha256:null});
  }
  return {check,open,save,launch,bind};
}
