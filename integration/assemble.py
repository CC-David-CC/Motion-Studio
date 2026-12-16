"""Build a Motion Studio account preview in a new scratch directory only.

Adapted from CC-David-CC/general-webos-app-templates. Work only in new clones.
No server target, login, gateway configuration or production database is used.
"""

import argparse
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys

APP = Path(__file__).resolve().parents[1]
PARENTS = {
    "release": "606acebea3f984b77183b6495985ebc9f09691d0",
    "windows": "4d132562a761d10ccf106565481cb7ec0003f362",
    "story": "b72817a8bd86ed61a6349afd2a690959bcbe2b21",
    "drawing": "adf56bf75254974644a5b395c6b39b79e71b66cb",
    "routing": "c71eaa981ed593c2a6162b0a94c1ed63dce1e1f4",
    "base": "c96c53fcc598594715e8d210d7c1cc4779b92377",
    "template": "01f69992619c79bcdb42d89ebec3107f9e349808",
}
URL = "https://github.com/CC-David-CC/Motion-Studio.git"
COMPONENT = "apps/motion-studio"


def git(directory, *args):
    return sp.check_output(["git", "--no-optional-locks", "-c", "core.hooksPath=/dev/null",
                            "-C", directory, *args], text=True).strip()


def clone(source, destination, pin):
    if not (source / ".git").exists():
        raise ValueError(f"Initialize the component at {source} first")
    git(source, "clone", "--quiet", "--shared", "--no-checkout", str(source), str(destination))
    # A shallow cache can contain a second pinned fetch outside its branch tips.
    # Git may omit that object during clone. Read it directly from the same local cache.
    if sp.run(["git", "--no-optional-locks", "-C", destination, "cat-file", "-e", pin + "^{commit}"],
              capture_output=True).returncode:
        git(destination, "fetch", "--quiet", "--no-tags", "--depth=1", str(source), pin)
    git(destination, "checkout", "--quiet", "--detach", pin)
    git(destination, "remote", "remove", "origin")
    if git(destination, "rev-parse", "HEAD") != pin:
        raise ValueError(f"Incorrect checkout at {destination}")


def commit(directory, *files, message=None):
    git(directory, "add", "--", *files)
    if message:
        branch = "webos/motion-studio"
        if git(directory, "branch", "--list", branch):
            if git(directory, "rev-parse", branch) != git(directory, "rev-parse", "HEAD"):
                raise ValueError("The cached branch points to a different base")
            git(directory, "switch", "-q", branch)
        else:
            git(directory, "switch", "-q", "-c", branch)
        git(directory, "-c", "commit.gpgSign=false", "commit", "-qm", message)
        return
    git(directory, "-c", "user.name=Local fixture", "-c", "user.email=fixture@example.invalid",
        "-c", "commit.gpgSign=false", "commit", "-qm", "Assemble local Motion Studio preview")


def edit(file, *pairs):
    data = file.read_text()
    for old, new in pairs:
        if data.count(old) != 1:
            raise ValueError(f"Review integration point in {file}: {old}")
        data = data.replace(old, new)
    file.write_text(data)


def register_launcher(entry):
    category = "{name:'Animation & Video',icon:'image-editor',children:["
    restore = "'mailcraft','account-management','ledger','gpu-text','image-studio'].includes(win.app)) win.ownerSub"
    opened = "'mailcraft','ledger','gpu-text','image-studio'].includes(app))w.ownerSub"
    edit(entry,
         ("const integratedEditors = [", "const integratedEditors = [\n  ['motion-studio','Motion Studio','Animation & Video','image-editor'],"),
         (category, category + "...editorMenu('Animation & Video'),"),
         ("const signedInMenuApps=new Set([", "const signedInMenuApps=new Set(['motion-studio',"),
         ("if(app==='turnover'&&!signedInSubject())",
          "if(app==='motion-studio'&&!signedInSubject()){feedback('Sign in to use Motion Studio.');return null;}\n"
          "    if(app==='turnover'&&!signedInSubject())"),
         (restore, "'motion-studio'," + restore),
         (opened, "'motion-studio'," + opened),
         ("const life=[...Object.keys(drakonApps)", "const life=['motion-studio',...Object.keys(drakonApps)"))


def desktop(host, candidate):
    folder = host / "platform/desktop"
    register_launcher(folder / "active-system/app.js")
    edit(folder / "active-system/desktop-apps.js",
         ("id==='gpu-text'||id==='image-studio'?{compute:async(kind,signal)=>{",
          "id==='gpu-text'||id==='image-studio'||id==='motion-studio'?{compute:async(kind,signal)=>{\n"
          "    if(id==='motion-studio'&&kind!=='llm')throw Error('Motion Studio uses text generation only.');"),
         ("accountFileContext:serverFileContext},kind,signal);",
          "accountFileContext:serverFileContext},kind,signal,id==='motion-studio'?':motion-studio':'');"))
    commit(folder, "active-system/app.js", "active-system/desktop-apps.js",
           message="Launch Motion Studio for signed-in accounts with signed text generation" if candidate else None)
    # Preserve the original pending-job keys for GPU Text and Image Studio.
    runtime = host / "platform/runtime"
    client = "active-system/assets/desktop/compute-client.mjs"
    edit(runtime / client,
         ("createComputeClient(storage, kind, signal)", "createComputeClient(storage, kind, signal, scope='')"),
         ("+ owner + ':' + kind;", "+ owner + ':' + kind + scope;"))
    commit(runtime, client, message="Isolate pending text jobs by application within a signed session" if candidate else None)


def integrate(host, pin, rehearsal, candidate):
    lock = host / "component-sources.json"
    data = json.loads(lock.read_text())
    if COMPONENT in data["components"]:
        raise ValueError("Motion Studio already registered")
    data["components"][COMPONENT] = {"url": URL, "objectFormat": "sha256", "commit": pin}
    lock.write_text(json.dumps(data, indent=2) + "\n")
    with (host / ".gitignore").open("a") as ignore:
        ignore.write("\n/apps/motion-studio/\n")
    files = [".gitignore", "component-sources.json", "platform/desktop", "platform/runtime", "scripts/build_viewer.mjs"]
    if rehearsal and not candidate:
        # The 21 existing previews fill the slot limit. Permit one more only
        # when Motion Studio is present. All session/admission checks stay intact.
        path = "scripts/app_previews.py"
        edit(host / path, ("len(declared) > 21", "len(declared) > 21 + int('motion-studio' in declared)"))
        files.append(path)
    if (host / "apps/launchers.json").exists():
        catalog = host / "apps/launchers.json"
        data = json.loads(catalog.read_text())
        data["apps"].append({"id": "motion-studio", "path": ["Animation & Video", "Motion Studio"],
                             "guest": False, "source": COMPONENT})
        catalog.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
        files.append("apps/launchers.json")
    # Limit routing to this compound extension. Generic JSON keeps its existing default.
    viewer = host / "assembly/viewer"
    associations = viewer / "file-associations.mjs"
    choices = re.search(r"export function accountFileOpenChoices\(path(?:, data)?\) \{",
                        associations.read_text()).group()
    edit(associations,
         (choices, choices + "\n  if (/[.]motion[.]json$/i.test(path)) return "
          "[{id:'motion-studio',label:'Motion Studio'},{id:'text',label:'Text Editor'}];"),
         ("export function accountFileApp(path, sourceApp, data) {",
          "export function accountFileApp(path, sourceApp, data) {\n"
          "  if (sourceApp==='files' && /[.]motion[.]json$/i.test(path)) return 'motion-studio';"))
    target = "let target = file.openWith ?? accountFileApp(file.path,kind,file.data);"
    edit(viewer / "account-app.mjs",
         ("const appAvailable = id => host.desktop.appAvailable?.(id) ?? window.CODI_VIEWER_PROFILE?.apps.includes(id);",
          "const appAvailable = id => !(guest && id==='motion-studio') && "
          "(host.desktop.appAvailable?.(id) ?? window.CODI_VIEWER_PROFILE?.apps.includes(id));"),
         ("const appSpecificFileOpeners = new Set([", "const appSpecificFileOpeners = new Set(['motion-studio',"),
         (target, target + "\n      if (target==='motion-studio' && !appAvailable(target)) target='text';"))
    files.extend(["assembly/viewer/file-associations.mjs", "assembly/viewer/account-app.mjs"])
    if candidate:
        # Tools are fetched by the loader without creating a user-facing launcher.
        verifier = "scripts/verify_viewer_apps.py"
        edit(host / verifier, ("    if packages != expected:", """    tools = profile.get('backgroundTools', [])
    if any(doc.get('backgroundTools', []) != tools for doc in (build, release)):
        raise ValueError('Inconsistent background tools')
    if tools != (['ffmpeg'] if 'motion-studio' in ids else []) or 'ffmpeg' in ids:
        raise ValueError('Unexpected background tools')
    expected.update(tools)
    if packages != expected:"""))
        packager = "scripts/package_viewer.py"
        edit(host / packager, ("    receipt.update(release_provenance", """    if 'motionStudio' in build:
        receipt['motionStudio'] = build['motionStudio']
        receipt['backgroundTools'] = build['backgroundTools']
    receipt.update(release_provenance"""))
        # The upstream package test predates the profile and catalog checks.
        # Supply the same required inputs as the real builder without bypassing the checks.
        fixture = "tests/test_component_sources.py"
        edit(host / fixture, ("        archive = self.work / 'release.tar.gz'", """        (site / 'viewer-profile.json').write_text(json.dumps({'apps': build['apps']}))
        registry = site / 'assets/desktop/apps.json'
        registry.parent.mkdir(parents=True)
        registry.write_text(json.dumps({'apps': [{'id': key} for key in build['apps']]}))
        archive = self.work / 'release.tar.gz'"""))
        check = "tests/test_viewer_apps.py"
        edit(host / check, ("    def test_stale_catalog(self):", """    def test_motion_tool_is_a_package_without_a_menu_entry(self):
        apps = {'apps': ['motion-studio'], 'backgroundTools': ['ffmpeg']}
        catalog = {'apps': [{'id': 'motion-studio'}, {'id': 'ffmpeg'}]}
        self.assertEqual(check_apps(apps, apps, apps, catalog), {'launchers': 1, 'bundles': 2})
        with self.assertRaises(ValueError):
            check_apps(apps, apps, apps, {'apps': catalog['apps'][:1]})
        with self.assertRaises(ValueError):
            check_apps(apps, apps, {'apps': apps['apps']}, catalog)
        for invalid in ([], ['ffmpeg', 'other'], ['other']):
            changed = dict(apps, backgroundTools=invalid)
            with self.assertRaises(ValueError):
                check_apps(changed, changed, changed, catalog)

    def test_stale_catalog(self):"""))
        routes = "tests/office-file-associations.test.mjs"
        edit(host / routes, ("test('Files routes supported account formats", """test('Motion Studio keeps the normal JSON and text routes',()=>{
  assert.equal(accountFileApp('Documents/Ad.MOTION.JSON','files'),'motion-studio');
  assert.deepEqual(accountFileOpenChoices('Documents/Ad.motion.json').map(a=>a.id),['motion-studio','text']);
  assert.equal(accountFileApp('Documents/Ad.json','files'),'text');
  assert.equal(accountFileApp('Documents/Ad.motion.json.txt','files'),'text');
});
test('Files routes supported account formats"""))
        files.extend([verifier, packager, fixture, check, routes])
    snippet = (APP / "integration/viewer.mjs.in").read_text()
    edit(host / "scripts/build_viewer.mjs",
         ("const knownFlags = [", "const knownFlags = ['--motion-studio',"),
         ("for (const id of browserProjects) {", snippet + "\nfor (const id of browserProjects) {"),
         ("apps:apps.map(a=>a.id),guest:terminalEnabled",
          "apps:apps.map(a=>a.id),accountCanaries:motionStudio?['motion-studio']:[],guest:terminalEnabled"),
         ("...additionalReceipts,", "...additionalReceipts,...(motionStudio?{motionStudio}:{}),"))
    if candidate:
        edit(host / "scripts/build_viewer.mjs",
             ("flags['--motion-studio'] !== 'preview'", "flags['--motion-studio'] !== 'signed-in'"),
             ("Expected account preview.", "Expected a signed-in release."),
             ("let motionStudio;", """const launcherIds=()=>apps.map(a=>a.id).filter(id=>!motionStudio || id!=='ffmpeg');
const background=()=>motionStudio?{backgroundTools:['ffmpeg']}:{};
let motionStudio;"""),
             ("apps:apps.map(a=>a.id),accountCanaries:motionStudio?['motion-studio']:[],guest:terminalEnabled",
              "apps:launcherIds(),...background(),guest:terminalEnabled"),
             ("apps:apps.map(a=>a.id),qualification:", "apps:launcherIds(),...background(),qualification:"))
    commit(host, *files, message="Register Motion Studio, My Files routing and the shared FFmpeg tool" if candidate else None)


def components(host):
    # Match the pinned Files preview, storage, accounts and backend packaging inputs.
    paths = {p.removesuffix("/webos") for p in json.loads((host / "package.json").read_text())["workspaces"]}
    backend = (host / "scripts/package_viewer_backend.py").read_text()
    paths.update("apps/" + slug for slug in re.findall(r"\('([a-z-]+)', 'webos_.*_backend'", backend))
    paths.update(re.findall(r"'(apps/[a-z-]+)'", backend))
    paths.update(["apps/terminal", "apps/linux", "apps/pohoda", "platform/ledger", "engines/ffmpeg"])
    return sorted(paths)


def assemble(webos, output, profile, offline, snapshot=None, candidate=False):
    if candidate and (profile != "release" or not snapshot):
        raise ValueError("A release candidate requires the current profile and a verified snapshot")
    pin = git(APP, "rev-parse", "HEAD")
    if not re.fullmatch("[a-f0-9]{64}", pin):
        raise ValueError("Use a SHA-256 Motion Studio clone for the WebOS component lock.")
    if git(APP, "status", "--porcelain", "--", "src", "scripts", "integration", "legal", "package*.json"):
        raise ValueError("Commit the app and fixture source before assembling a pin.")
    output.mkdir(mode=0o700)
    host = output / "host"
    clone(webos, host, PARENTS[profile])
    pins = json.loads(sp.check_output([sys.executable, "scripts/component_sources.py", "list"], cwd=host))
    for path in components(host):
        clone(webos / path, host / path, pins[path]["commit"])
    def install(cwd):
        sp.run(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", *(["--offline"] if offline else [])],
               cwd=cwd, check=True)
    install(host)
    if snapshot:
        import rehearse
        rehearse.inspect(snapshot, host, PARENTS[profile], pins)
        sp.run(["node", "scripts/build_viewer.mjs", "--profile", "files-preview",
                "--output", output / "baseline"], cwd=host, check=True)
    clone(APP, host / COMPONENT, pin)
    desktop(host, candidate)
    integrate(host, pin, bool(snapshot), candidate)
    install(host / COMPONENT)
    sp.run(["node", "scripts/build_viewer.mjs", "--profile", "files-preview",
            "--motion-studio", "signed-in" if candidate else "preview", "--output", output / "site"], cwd=host, check=True)
    sp.run([sys.executable, "scripts/package_viewer_backend.py", "--pinned-components",
            "--output", output / "backend", "--archive", output / "backend.tgz"], cwd=host, check=True)
    (output / "source.json").write_text(json.dumps({"profile": profile, "parent": PARENTS[profile],
        "desktop": pins["platform/desktop"]["commit"], "app": pin, "engine": pins["engines/ffmpeg"]["commit"]},
        indent=2) + "\n")
    if snapshot:
        rehearse.blend(snapshot, output, register_launcher, candidate)
    print("Built local preview from", pin)


if __name__ == "__main__":
    os.umask(0o077)
    os.environ.update(GIT_LFS_SKIP_SMUDGE="1", GIT_TERMINAL_PROMPT="0", GIT_OPTIONAL_LOCKS="0")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("webos", type=Path, help="Initialized local WebOS checkout")
    parser.add_argument("output", type=Path, help="New private scratch directory")
    parser.add_argument("--profile", choices=PARENTS, default="release")
    parser.add_argument("--offline", action="store_true", help="Use only the local npm cache")
    parser.add_argument("--snapshot", type=Path, help="Also rehearse the full catalog using a local public snapshot")
    parser.add_argument("--candidate", action="store_true", help="Commit local WebOS integration branches for packaging")
    args = parser.parse_args()
    if args.snapshot and args.profile not in ("release", "windows", "story", "drawing", "routing"):
        parser.error("A public snapshot requires the matching release overlay")
    assemble(args.webos.resolve(strict=True), args.output.absolute(), args.profile, args.offline, args.snapshot, args.candidate)
