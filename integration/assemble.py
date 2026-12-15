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
    "release": "b72817a8bd86ed61a6349afd2a690959bcbe2b21",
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


def commit(directory, *files):
    git(directory, "add", "--", *files)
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


def desktop(host):
    folder = host / "platform/desktop"
    register_launcher(folder / "active-system/app.js")
    edit(folder / "active-system/desktop-apps.js",
         ("id==='gpu-text'||id==='image-studio'?{compute:async(kind,signal)=>{",
          "id==='gpu-text'||id==='image-studio'||id==='motion-studio'?{compute:async(kind,signal)=>{\n"
          "    if(id==='motion-studio'&&kind!=='llm')throw Error('Motion Studio uses text generation only.');"),
         ("accountFileContext:serverFileContext},kind,signal);",
          "accountFileContext:serverFileContext},kind,signal,id==='motion-studio'?':motion-studio':'');"))
    commit(folder, "active-system/app.js", "active-system/desktop-apps.js")
    # Preserve the original pending-job keys for GPU Text and Image Studio.
    runtime = host / "platform/runtime"
    client = "active-system/assets/desktop/compute-client.mjs"
    edit(runtime / client,
         ("createComputeClient(storage, kind, signal)", "createComputeClient(storage, kind, signal, scope='')"),
         ("+ owner + ':' + kind;", "+ owner + ':' + kind + scope;"))
    commit(runtime, client)


def integrate(host, pin, rehearsal):
    lock = host / "component-sources.json"
    data = json.loads(lock.read_text())
    if COMPONENT in data["components"]:
        raise ValueError("Motion Studio already registered")
    data["components"][COMPONENT] = {"url": URL, "objectFormat": "sha256", "commit": pin}
    lock.write_text(json.dumps(data, indent=2) + "\n")
    with (host / ".gitignore").open("a") as ignore:
        ignore.write("\n/apps/motion-studio/\n")
    files = [".gitignore", "component-sources.json", "platform/desktop", "platform/runtime", "scripts/build_viewer.mjs"]
    if rehearsal:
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
         ("const appSpecificFileOpeners = new Set([", "const appSpecificFileOpeners = new Set(['motion-studio',"),
         (target, target + "\n      if (target==='motion-studio' && !appAvailable(target)) target='text';"))
    files.extend(["assembly/viewer/file-associations.mjs", "assembly/viewer/account-app.mjs"])
    snippet = (APP / "integration/viewer.mjs.in").read_text()
    edit(host / "scripts/build_viewer.mjs",
         ("const knownFlags = [", "const knownFlags = ['--motion-studio',"),
         ("for (const id of browserProjects) {", snippet + "\nfor (const id of browserProjects) {"),
         ("apps:apps.map(a=>a.id),guest:terminalEnabled",
          "apps:apps.map(a=>a.id),accountCanaries:motionStudio?['motion-studio']:[],guest:terminalEnabled"),
         ("...additionalReceipts,", "...additionalReceipts,...(motionStudio?{motionStudio}:{}),"))
    commit(host, *files)


def components(host):
    # Match the pinned Files preview, storage, accounts and backend packaging inputs.
    paths = {p.removesuffix("/webos") for p in json.loads((host / "package.json").read_text())["workspaces"]}
    backend = (host / "scripts/package_viewer_backend.py").read_text()
    paths.update("apps/" + slug for slug in re.findall(r"\('([a-z-]+)', 'webos_.*_backend'", backend))
    paths.update(re.findall(r"'(apps/[a-z-]+)'", backend))
    paths.update(["apps/terminal", "apps/linux", "apps/pohoda", "platform/ledger", "engines/ffmpeg"])
    return sorted(paths)


def assemble(webos, output, profile, offline, snapshot=None):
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
    desktop(host)
    integrate(host, pin, bool(snapshot))
    install(host / COMPONENT)
    sp.run(["node", "scripts/build_viewer.mjs", "--profile", "files-preview",
            "--motion-studio", "preview", "--output", output / "site"], cwd=host, check=True)
    sp.run([sys.executable, "scripts/package_viewer_backend.py", "--pinned-components",
            "--output", output / "backend", "--archive", output / "backend.tgz"], cwd=host, check=True)
    (output / "source.json").write_text(json.dumps({"profile": profile, "parent": PARENTS[profile],
        "desktop": pins["platform/desktop"]["commit"], "app": pin, "engine": pins["engines/ffmpeg"]["commit"]},
        indent=2) + "\n")
    if snapshot:
        rehearse.blend(snapshot, output, register_launcher)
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
    args = parser.parse_args()
    if args.snapshot and args.profile not in ("release", "drawing", "routing"):
        parser.error("A public snapshot requires the matching release overlay")
    assemble(args.webos.resolve(strict=True), args.output.absolute(), args.profile, args.offline, args.snapshot)
